// 免费翻译引擎适配器
import { withTimeout } from './net';
import { looksLikeDictionaryEntry } from './snake-case';
import { loadLlmKeyMemory, loadLlmSettings, type LlmSettings } from './llm-settings';
import { translateWithDeepSeek } from './deepseek';

export type EngineId = 'auto' | 'deepseek' | 'youdao' | 'mymemory';

// 免费引擎超时（ms）
export const TRANSLATE_TIMEOUT_MS = 8000;

// 有道查词超时（ms）
const YOUDAO_TIMEOUT_MS = 3000;

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

/** MyMemory 用 ISO 639-1 + 地区 */
const MYMEMORY_LANG_MAP: Record<string, string> = {
  auto: 'zh-CN',
  'zh-CN': 'zh-CN',
  'zh-TW': 'zh-TW',
  en: 'en-US',
  ja: 'ja-JP',
  ko: 'ko-KR',
  fr: 'fr-FR',
  de: 'de-DE',
  es: 'es-ES',
  pt: 'pt-BR',
  ru: 'ru-RU',
  ar: 'ar-SA',
  it: 'it-IT',
  vi: 'vi-VN',
  th: 'th-TH',
  id: 'id-ID',
};

/** 引擎的**人类可读名**（错误信息里要报得出是谁失败了） */
export const ENGINE_LABEL: Record<Exclude<EngineId, 'auto'>, string> = {
  deepseek: 'DeepSeek',
  youdao: '网易有道词典',
  mymemory: 'MyMemory',
};

// 有道查词翻译
async function viaYoudao(text: string, _target: string, _source: string): Promise<string> {
  const url =
    `https://dict.youdao.com/jsonapi?q=${encodeURIComponent(text)}` +
    `&dicts=${encodeURIComponent('{"count":99,"dicts":[["web_trans"]]}')}`;

  const resp = await fetch(url, {
    method: 'GET',
    headers: { 'User-Agent': BROWSER_UA, Referer: 'https://dict.youdao.com/' },
  });
  if (!resp.ok) {
    throw new Error(`有道 HTTP ${resp.status}`);
  }

  const data = (await resp.json()) as {
    web_trans?: { 'web-translation'?: { trans?: { value?: string }[] }[] };
  };
  const wt = data.web_trans?.['web-translation'];
  if (!Array.isArray(wt) || wt.length === 0) {
    throw new Error('有道未收录该词（生僻短语），自动切换兜底引擎');
  }

  const raw = wt[0]?.trans?.[0]?.value;
  // 去掉接口返回的 HTML 标签
  const result = String(raw ?? '')
    .replace(/<[^>]+>/g, '')
    .trim();

  if (!result) {
    throw new Error('有道返回数据为空');
  }
  if (result.toLowerCase() === text.trim().toLowerCase()) {
    throw new Error('有道未提供有效翻译');
  }
  return result;
}

async function viaMyMemory(text: string, target: string, source: string): Promise<string> {
  const from = source === 'auto' ? 'zh-CN' : MYMEMORY_LANG_MAP[source] || source;
  const to = MYMEMORY_LANG_MAP[target] || target;
  const url =
    `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}` +
    `&langpair=${encodeURIComponent(`${from}|${to}`)}`;

  const resp = await fetch(url, { method: 'GET' });
  if (!resp.ok) {
    throw new Error(`MyMemory HTTP ${resp.status}`);
  }

  const data = (await resp.json()) as {
    responseStatus?: number | string;
    responseDetails?: string;
    responseData?: { translatedText?: string };
  };
  if (Number(data.responseStatus) !== 200) {
    throw new Error(`MyMemory: ${data.responseDetails || data.responseStatus}`);
  }
  const result = data.responseData?.translatedText;
  if (!result) {
    throw new Error('MyMemory 返回数据为空');
  }
  if (result.includes('MYMEMORY WARNING') || result.toUpperCase().includes('QUOTA')) {
    throw new Error('MyMemory 今日免费额度已用完');
  }
  return result;
}

type FreeEngineId = Exclude<EngineId, 'auto' | 'deepseek'>;

const IMPL: Record<FreeEngineId, (t: string, tg: string, s: string) => Promise<string>> = {
  youdao: viaYoudao,
  mymemory: viaMyMemory,
};

// 免费引擎尝试顺序
const FREE_ENGINES: readonly FreeEngineId[] = ['youdao', 'mymemory'];

/** 每一路自己的超时：查词不该陪整句一起等满 8s */
function timeoutOf(id: FreeEngineId): number {
  return id === 'youdao' ? YOUDAO_TIMEOUT_MS : TRANSLATE_TIMEOUT_MS;
}

// 读本地 DeepSeek Key
async function loadDeepSeekSettings(): Promise<LlmSettings | null> {
  try {
    return await loadLlmSettings();
  } catch {
    return null;
  }
}

function describeError(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export interface TranslateResult {
  text: string;
  engine: Exclude<EngineId, 'auto'>;
  /** 自动模式因“曾配置的 Key 已随会话清除”而改走免费引擎时的提醒 */
  notice?: string;
}

export const DEEPSEEK_KEY_CLEARED_NOTICE =
  'DeepSeek Key 已随本次会话清除，本次改用免费引擎。到翻译面板的 DeepSeek 设置可重新填写。';

// 自动模式串行翻译
async function translateAuto(text: string, target: string, source: string): Promise<TranslateResult> {
  const errors: string[] = [];
  let keyClearedNotice = '';

  // 取 DeepSeek 设置并翻译
  const llm = await loadDeepSeekSettings();
  if (llm?.api_key) {
    try {
      return {
        text: await translateWithDeepSeek(text, target, source, llm),
        engine: 'deepseek',
      };
    } catch (e) {
      errors.push(`${ENGINE_LABEL.deepseek}: ${describeError(e)}`);
    }
  } else if (await loadLlmKeyMemory().catch(() => null)) {
    // 从未配置过不发提醒；只有“曾经配置、但本次会话的 Key 不见了”才说明是会话清理导致的回落。
    keyClearedNotice = DEEPSEEK_KEY_CLEARED_NOTICE;
  }

  for (const id of FREE_ENGINES) {
    try {
      const out = await withTimeout(
        IMPL[id](text, target, source),
        timeoutOf(id),
        ENGINE_LABEL[id],
      );
      if (looksLikeDictionaryEntry(out)) {
        throw new Error(`${ENGINE_LABEL[id]} 返回的是词典释义（含「/」或「sth/sb」），不是可用译文`);
      }
      return {
        text: out,
        engine: id,
        ...(keyClearedNotice ? { notice: keyClearedNotice } : {}),
      };
    } catch (e) {
      errors.push(`${ENGINE_LABEL[id]}: ${describeError(e)}`);
    }
  }

  throw new Error(`所有翻译引擎均不可用，请检查网络。\n详情: ${errors.join(' | ')}`);
}

// 按设置翻译
export async function translate(
  text: string,
  target: string,
  source: string,
  engine: EngineId,
): Promise<TranslateResult> {
  if (engine === 'auto') {
    return translateAuto(text, target, source);
  }

  if (engine === 'deepseek') {
    const llm = await loadDeepSeekSettings();
    if (!llm?.api_key) {
      if (await loadLlmKeyMemory().catch(() => null)) {
        throw new Error(
          '未配置 DeepSeek API Key：上次配置的 Key 已随本次会话清除'
          + '（扩展更新、重新加载或关闭浏览器会清除）。'
          + '请在「翻译面板 → DeepSeek」重新填写并保存',
        );
      }
      throw new Error('未配置 DeepSeek API Key，请在「翻译面板 → DeepSeek」中填写');
    }
    return { text: await translateWithDeepSeek(text, target, source, llm), engine: 'deepseek' };
  }

  const out = await withTimeout(IMPL[engine](text, target, source), timeoutOf(engine), ENGINE_LABEL[engine]);
  return { text: out, engine };
}

// 旧引擎值向后兼容
export function normalizeEngineId(raw: unknown): EngineId {
  const legacy: Record<string, EngineId> = {
    tencent_web: 'auto',
    google_free: 'auto',
    transmart: 'auto',
    lingva: 'auto',
  };
  const v = String(raw ?? '');
  if (v in legacy) return legacy[v];
  if (v === 'youdao' || v === 'mymemory' || v === 'deepseek' || v === 'auto') {
    return v;
  }
  return 'auto';
}

// 翻译设置唯一定义处
import { normalizeEngineId, type EngineId } from './engines';

// 目标语言白名单
export const TARGET_LANGUAGES = [
  { code: 'en', label: '英语 (English)' },
  { code: 'zh-CN', label: '中文简体' },
  { code: 'zh-TW', label: '中文繁体' },
  { code: 'ja', label: '日语' },
  { code: 'ko', label: '韩语' },
  { code: 'fr', label: '法语' },
  { code: 'de', label: '德语' },
  { code: 'es', label: '西班牙语' },
  { code: 'pt', label: '葡萄牙语' },
  { code: 'ru', label: '俄语' },
  { code: 'ar', label: '阿拉伯语' },
  { code: 'it', label: '意大利语' },
  { code: 'vi', label: '越南语' },
  { code: 'th', label: '泰语' },
  { code: 'id', label: '印尼语' },
] as const;

export interface TranslationSettings {
  /** 翻译功能总开关（关掉后：图标不出现、Ctrl+X 不响应） */
  translate_enabled: boolean;
  floating_icon_enabled: boolean;
  icon_fill_enabled: boolean;
  target_language: string;
  source_language: string;
  translation_provider: EngineId;
}

// 翻译设置默认值：翻译与页面注入涉及外部传输/读取，必须由用户在隐私告知后主动开启。
export const TRANSLATION_DEFAULTS: TranslationSettings = {
  translate_enabled: false,
  floating_icon_enabled: false,
  icon_fill_enabled: false,
  target_language: 'en',
  source_language: 'auto',
  translation_provider: 'auto',
};

const SYNC_KEYS = Object.keys(TRANSLATION_DEFAULTS) as (keyof TranslationSettings)[];

/** 语言码白名单（防止把手改过的野值直接喂给引擎拼 URL） */
const LANG_CODES = new Set<string>(TARGET_LANGUAGES.map((l) => l.code));

// 把设置归一成可用形态
export function normalizeTranslationSettings(raw: unknown): TranslationSettings {
  const r = (raw ?? {}) as Partial<Record<keyof TranslationSettings, unknown>>;
  const lang = String(r.target_language ?? '');
  return {
    translate_enabled: r.translate_enabled === true,
    floating_icon_enabled: r.floating_icon_enabled === true,
    icon_fill_enabled: r.icon_fill_enabled === true,
    target_language: LANG_CODES.has(lang) ? lang : TRANSLATION_DEFAULTS.target_language,
    source_language: String(r.source_language ?? TRANSLATION_DEFAULTS.source_language),
    translation_provider: normalizeEngineId(r.translation_provider),
  };
}

// 读翻译设置（已归一）
export async function loadTranslationSettings(
  area: chrome.storage.StorageArea = chrome.storage.sync,
): Promise<TranslationSettings> {
  const stored = await area.get(TRANSLATION_DEFAULTS as unknown as Record<string, unknown>);
  return normalizeTranslationSettings(stored);
}

// 写翻译设置（只写白名单键）
export async function saveTranslationSettings(
  patch: Partial<TranslationSettings>,
  area: chrome.storage.StorageArea = chrome.storage.sync,
): Promise<void> {
  const out: Record<string, unknown> = {};
  for (const k of SYNC_KEYS) {
    if (k in patch) {
      out[k] = patch[k];
    }
  }
  await area.set(out);
}

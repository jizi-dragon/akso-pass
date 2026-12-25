// DeepSeek 设置存储（仅本机扩展存储，不参与浏览器账号同步）

// DeepSeek 可用模型列表
export const DEEPSEEK_MODELS = [
  {
    id: 'deepseek-flash',
    label: 'DeepSeek Flash（推荐）',
    desc: '快、便宜，适合日常翻译；非思考模式。',
  },
  {
    id: 'deepseek-v4-pro',
    label: 'DeepSeek V4 Pro',
    desc: '质量更高、价格更贵，适合长文/术语密集内容。',
  },
] as const;

export type DeepSeekModel = (typeof DEEPSEEK_MODELS)[number]['id'];

export interface LlmSettings {
  api_key: string;
  model: DeepSeekModel;
}

export const LLM_SETTINGS_KEY = 'ql:llmSettings';

/** 4.9.7–4.9.13 的会话丢失提醒标记；读取或保存本机设置时顺手清理。 */
export const LLM_KEY_MEMORY_KEY = 'ql:llmKeyMemory';

export const LLM_DEFAULTS: LlmSettings = {
  api_key: '',
  model: 'deepseek-flash',
};

const MODEL_IDS = new Set<string>(DEEPSEEK_MODELS.map((m) => m.id));

/** 修成一定可用的形状；手改 storage/旧版本值都走这里。 */
export function normalizeLlmSettings(raw: unknown): LlmSettings {
  const r = (raw ?? {}) as Partial<Record<keyof LlmSettings, unknown>>;
  const model = String(r.model ?? '');
  return {
    api_key: typeof r.api_key === 'string' ? r.api_key.trim() : '',
    model: MODEL_IDS.has(model) ? (model as DeepSeekModel) : LLM_DEFAULTS.model,
  };
}

export async function loadLlmSettings(
  area: chrome.storage.StorageArea = chrome.storage.local,
): Promise<LlmSettings> {
  const stored = await area.get(LLM_SETTINGS_KEY);
  let raw = stored[LLM_SETTINGS_KEY];
  // 4.9.7–4.9.13 把 Key 放在 session，升级后首次读取时迁回本机存储并删掉旧副本。
  if (raw === undefined && area === chrome.storage.local) {
    let legacy: Record<string, unknown> = {};
    try {
      legacy = await chrome.storage.session.get(LLM_SETTINGS_KEY);
    } catch {
      // 读不到 session 时按从未配置处理
    }
    if (legacy[LLM_SETTINGS_KEY] !== undefined) {
      raw = normalizeLlmSettings(legacy[LLM_SETTINGS_KEY]);
      await area.set({ [LLM_SETTINGS_KEY]: raw });
      await chrome.storage.session.remove(LLM_SETTINGS_KEY).catch(() => undefined);
    }
  }
  if (area === chrome.storage.local) {
    await chrome.storage.session.remove(LLM_SETTINGS_KEY).catch(() => undefined);
    await chrome.storage.local.remove(LLM_KEY_MEMORY_KEY).catch(() => undefined);
  }
  return normalizeLlmSettings(raw);
}

// 保存 LLM 设置（白名单字段）；Key 留在本机 local，扩展更新/重启浏览器后仍保留。
export async function saveLlmSettings(
  patch: Partial<LlmSettings>,
  area: chrome.storage.StorageArea = chrome.storage.local,
): Promise<void> {
  const stored = await area.get(LLM_SETTINGS_KEY);
  const current = normalizeLlmSettings(stored[LLM_SETTINGS_KEY]);
  const next: LlmSettings = normalizeLlmSettings({ ...current, ...patch });
  await area.set({ [LLM_SETTINGS_KEY]: next });
  if (area === chrome.storage.local) {
    await chrome.storage.session.remove(LLM_SETTINGS_KEY).catch(() => undefined);
    await chrome.storage.local.remove(LLM_KEY_MEMORY_KEY).catch(() => undefined);
  }
}

export function hasDeepSeekKey(settings: LlmSettings): boolean {
  return settings.api_key.length > 0;
}

// Key 脱敏回显
export function maskKey(key: string): string {
  if (!key) return '';
  if (key.length <= 10) return '已配置（长度 ' + key.length + '）';
  return key.slice(0, 6) + '…' + key.slice(-4);
}

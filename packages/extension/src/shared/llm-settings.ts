// DeepSeek 设置存储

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

/**
 * 不含密钥的本地提醒记忆。
 *
 * API Key 本身只驻留 chrome.storage.session（更新/重载扩展或关闭浏览器就会清空）。
 * 为了在清空后还能分辨「以前配置过、现在掉了」与「从未配置」，只在 local 留下
 * 最近一次填写有效 Key 的时间；这里永远不写 api_key。
 */
export const LLM_KEY_MEMORY_KEY = 'ql:llmKeyMemory';

export const LLM_DEFAULTS: LlmSettings = {
  api_key: '',
  model: 'deepseek-flash',
};

const MODEL_IDS = new Set<string>(DEEPSEEK_MODELS.map((m) => m.id));

export interface LlmKeyMemory {
  /** 最近一次有效保存 Key 的本机时间（epoch ms） */
  configuredAt: number;
}

export function normalizeLlmKeyMemory(raw: unknown): LlmKeyMemory | null {
  const r = (raw ?? {}) as Partial<Record<keyof LlmKeyMemory, unknown>>;
  const configuredAt = typeof r.configuredAt === 'number'
    && Number.isFinite(r.configuredAt)
    && r.configuredAt > 0
    ? Math.floor(r.configuredAt)
    : 0;
  return configuredAt > 0 ? { configuredAt } : null;
}

export async function loadLlmKeyMemory(
  area: chrome.storage.StorageArea = chrome.storage.local,
): Promise<LlmKeyMemory | null> {
  const stored = await area.get(LLM_KEY_MEMORY_KEY);
  return normalizeLlmKeyMemory(stored[LLM_KEY_MEMORY_KEY]);
}

async function rememberLlmKeyConfigured(area: chrome.storage.StorageArea = chrome.storage.local): Promise<void> {
  await area.set({ [LLM_KEY_MEMORY_KEY]: { configuredAt: Date.now() } });
}

export async function forgetLlmKeyMemory(
  area: chrome.storage.StorageArea = chrome.storage.local,
): Promise<void> {
  await area.remove(LLM_KEY_MEMORY_KEY);
}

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
  area: chrome.storage.StorageArea = chrome.storage.session,
): Promise<LlmSettings> {
  const stored = await area.get(LLM_SETTINGS_KEY);
  let raw = stored[LLM_SETTINGS_KEY];
  // 4.10 起 API Key 只驻留内存会话；升级后首次读取把旧 local 值搬走并擦除落盘副本。
  if (raw === undefined && area === chrome.storage.session) {
    const legacy = await chrome.storage.local.get(LLM_SETTINGS_KEY);
    if (legacy[LLM_SETTINGS_KEY] !== undefined) {
      raw = normalizeLlmSettings(legacy[LLM_SETTINGS_KEY]);
      await area.set({ [LLM_SETTINGS_KEY]: raw });
      await chrome.storage.local.remove(LLM_SETTINGS_KEY).catch(() => undefined);
      if (raw.api_key) {
        // 老版本落盘的 Key 迁入内存后，也要能在这之后丢失时提醒用户。
        await rememberLlmKeyConfigured().catch(() => undefined);
      }
    }
  }
  return normalizeLlmSettings(raw);
}

// 保存 LLM 设置（白名单字段）
export async function saveLlmSettings(
  patch: Partial<LlmSettings>,
  area: chrome.storage.StorageArea = chrome.storage.session,
): Promise<void> {
  const stored = await area.get(LLM_SETTINGS_KEY);
  const current = normalizeLlmSettings(stored[LLM_SETTINGS_KEY]);
  const next: LlmSettings = normalizeLlmSettings({ ...current, ...patch });
  // 用户明确清除 Key 时先忘掉提醒标记，避免 storage.onChanged 之间短暂闪现“Key 已丢失”。
  if (area === chrome.storage.session && typeof patch.api_key === 'string' && !hasDeepSeekKey(next)) {
    await forgetLlmKeyMemory().catch(() => undefined);
  }
  await area.set({ [LLM_SETTINGS_KEY]: next });
  if (area === chrome.storage.session) {
    await chrome.storage.local.remove(LLM_SETTINGS_KEY).catch(() => undefined);
    // 只记「有/何时配置过」；Key 明文仍然只在上面的 session 里。
    if (hasDeepSeekKey(next)) {
      const suppliedKey = typeof patch.api_key === 'string' && patch.api_key.trim().length > 0;
      // 只换模型/语言不应刷新“上次填写 Key”的时间；但若只有 Key 没有标记（旧会话），补记一次。
      const remembered = await loadLlmKeyMemory().catch(() => null);
      if (suppliedKey || !remembered) {
        await rememberLlmKeyConfigured().catch(() => undefined);
      }
    }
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

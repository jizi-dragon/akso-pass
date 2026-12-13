// 功能使用统计（个人中心「数据统计」的唯一数据源）
//
// 口径（2026-12-11 用户口径）：**只要次数，不要图表** —— 按单个功能的累计用量记一笔，
// 不记日期、不记页面、不记账号、不记结果（统计不是留痕，和翻译统计同一个口径）。
//
// 只统计四个走快捷键的功能：
//   ① 快速登录账号（Alt+Q 账号轮盘里选中一个账号）
//   ② 快速切换生命周期状态（Alt+W 实例状态轮盘里切换成功）
//   ③ 快速跳转对象页面（Alt+2 里点开任意一格）
//   ④ 翻译（Ctrl+X 翻译成功）
//
// 所有写入都走 recordUsage()，页面只读不改；读失败一律回落空结构、写失败也不抛
// —— 统计坏掉不能连带把功能打挂。
import { LOCAL_KEYS } from './constants';

/** 会被统计的功能（新增功能时先在这里登记，再在调用点 recordUsage） */
export const USAGE_FEATURES = [
  {
    id: 'quickLogin',
    name: '快速登录账号',
    shortcut: 'Alt+Q',
    hint: '在账号轮盘里选中一个账号（打开/切换到它的页签）记一次',
  },
  {
    id: 'quickStatus',
    name: '快速切换生命周期状态',
    shortcut: 'Alt+W',
    hint: '实例状态轮盘里切换成功记一次（失败不计）',
  },
  {
    id: 'quickJump',
    name: '快速跳转对象页面',
    shortcut: 'Alt+2',
    hint: '调试跳转里点开任意一格记一次',
  },
  {
    id: 'translate',
    name: '翻译',
    shortcut: 'Ctrl+X',
    hint: '翻译成功记一次（失败、空输入不计）',
  },
] as const;

export type UsageFeatureId = (typeof USAGE_FEATURES)[number]['id'];

export interface UsageStats {
  /** 所有功能累计之和 */
  total: number;
  /** 功能 id → 累计次数（只有登记过的 id 会出现在这里） */
  features: Partial<Record<UsageFeatureId, number>>;
}

const EMPTY: UsageStats = { total: 0, features: {} };

const FEATURE_IDS = new Set<string>(USAGE_FEATURES.map((f) => f.id));

function sanitize(raw: unknown): UsageStats {
  const value = (raw ?? {}) as Partial<UsageStats>;
  const stats: UsageStats = { total: 0, features: {} };
  if (typeof value.total === 'number' && Number.isFinite(value.total) && value.total >= 0) {
    stats.total = Math.floor(value.total);
  }
  if (value.features && typeof value.features === 'object') {
    for (const [id, count] of Object.entries(value.features)) {
      // 未登记的功能 id 直接丢弃：功能下线后统计不该留幽灵行
      if (!FEATURE_IDS.has(id)) continue;
      if (typeof count !== 'number' || !Number.isFinite(count) || count <= 0) continue;
      stats.features[id as UsageFeatureId] = Math.floor(count);
    }
  }
  return stats;
}

/** 读统计（总是返回合法结构，读失败回落空结构，不抛） */
export async function readUsage(
  area: chrome.storage.StorageArea = chrome.storage.local,
): Promise<UsageStats> {
  try {
    const stored = await area.get({ [LOCAL_KEYS.usageStats]: EMPTY });
    return sanitize(stored[LOCAL_KEYS.usageStats]);
  } catch {
    return { total: 0, features: {} };
  }
}

/**
 * 记一次使用并落盘，返回更新后的快照（页面可直接用，不必再读一次）。
 * 未登记的 id 静默忽略 —— 统计写错不该在业务路径上抛异常。
 */
export async function recordUsage(
  id: UsageFeatureId,
  area: chrome.storage.StorageArea = chrome.storage.local,
): Promise<UsageStats> {
  const stats = await readUsage(area);
  if (!FEATURE_IDS.has(id)) return stats;

  stats.features[id] = (stats.features[id] ?? 0) + 1;
  stats.total += 1;

  try {
    await area.set({ [LOCAL_KEYS.usageStats]: stats });
  } catch {
    // 写不进去也不影响功能：内存里的快照照样返回，页面下次刷新会重新读盘
  }
  return stats;
}

// 写入串行化：多个入口几乎同时记一笔时，并发 read-modify-write 会互相覆盖。
// 统一在 service worker 里排队（内容脚本 / 扩展页经 reportUsage 发消息过来）。
let writeChain: Promise<unknown> = Promise.resolve();

/** 排队记一笔（只在 service worker 里调用；resolve 时已写完） */
export function recordUsageQueued(id: UsageFeatureId): Promise<void> {
  const next = writeChain
    .then(async () => {
      await recordUsage(id);
    })
    .catch(() => {
      // 统计坏掉不能连带把功能打挂
    });
  writeChain = next;
  return next;
}

/** 非 service worker 上下文（内容脚本 / 扩展页）记一笔：交给 SW 串行写入 */
export async function reportUsage(id: UsageFeatureId): Promise<void> {
  try {
    await chrome.runtime.sendMessage({ kind: 'usage.record', feature: id });
  } catch {
    // 统计坏掉不能连带把功能打挂
  }
}

/** 清空统计（个人中心的「清空」按钮；不可撤销） */
export async function clearUsage(
  area: chrome.storage.StorageArea = chrome.storage.local,
): Promise<void> {
  await area.set({ [LOCAL_KEYS.usageStats]: EMPTY });
}

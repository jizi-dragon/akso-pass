// 功能使用统计（个人中心「数据统计」的唯一数据源）
//
// 只记「哪个功能被用了多少次 / 最后一次什么时候用的 / 每天总共多少次」，
// **不记页面内容、不记账号、不记结果**（与翻译统计同一个口径：统计不是留痕）。
// 所有写入都走 recordUsage()，页面只读不改；读失败一律回落到空结构，不抛异常
// —— 统计坏掉不能连带把功能打挂。
import { LOCAL_KEYS } from './constants';

/** 会被统计的功能（新增功能时先在这里登记，再在调用点 recordUsage） */
export const USAGE_FEATURES = [
  { id: 'translate', name: '翻译', group: '翻译面板', hint: '每次翻译成功记一次' },
  { id: 'screenshot', name: '自动截图', group: '自动截图', hint: '截到一张图记一次' },
  { id: 'openTabs', name: '打开账号页签', group: '账号中心', hint: '打开一个账号的页签记一次' },
  { id: 'addAccount', name: '添加账号', group: '账号中心', hint: '成功保存一个新账号记一次' },
  { id: 'debugJump', name: '调试跳转', group: '快捷键', hint: 'Alt+2 里点开任意一格记一次' },
  { id: 'menuLocate', name: '菜单设置定位', group: '快捷键', hint: '定位并选中目标菜单记一次' },
] as const;

export type UsageFeatureId = (typeof USAGE_FEATURES)[number]['id'];

export interface UsageFeatureStat {
  /** 累计次数 */
  total: number;
  /** 最后一次使用的时间戳（毫秒） */
  last: number;
}

export interface UsageStats {
  /** 所有功能累计之和 */
  total: number;
  /** `YYYY-MM-DD` → 当天总次数（保留 90 天，够画 30 天趋势） */
  days: Record<string, number>;
  /** 功能 id → 该功能的次数与最后一次使用 */
  features: Record<string, UsageFeatureStat>;
}

/** 日常序列保留窗口（天）；按字典序截断，和翻译统计同一套做法 */
export const USAGE_KEEP_DAYS = 90;

const EMPTY: UsageStats = { total: 0, days: {}, features: {} };

const FEATURE_IDS = new Set<string>(USAGE_FEATURES.map((f) => f.id));

/** 本地日期键 `YYYY-MM-DD` */
export function usageDayKey(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function sanitize(raw: unknown): UsageStats {
  const value = (raw ?? {}) as Partial<UsageStats>;
  const stats: UsageStats = { total: 0, days: {}, features: {} };
  if (typeof value.total === 'number' && Number.isFinite(value.total) && value.total >= 0) {
    stats.total = Math.floor(value.total);
  }
  if (value.days && typeof value.days === 'object') {
    for (const [day, count] of Object.entries(value.days)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
      if (typeof count !== 'number' || !Number.isFinite(count) || count <= 0) continue;
      stats.days[day] = Math.floor(count);
    }
  }
  if (value.features && typeof value.features === 'object') {
    for (const [id, stat] of Object.entries(value.features)) {
      // 未登记的功能 id 直接丢弃：功能下线后统计不该留幽灵行
      if (!FEATURE_IDS.has(id)) continue;
      const total = typeof stat?.total === 'number' && stat.total > 0 ? Math.floor(stat.total) : 0;
      const last = typeof stat?.last === 'number' && stat.last > 0 ? Math.floor(stat.last) : 0;
      if (total === 0 && last === 0) continue;
      stats.features[id] = { total, last };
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
    return { total: 0, days: {}, features: {} };
  }
}

/**
 * 记一次使用并落盘，返回更新后的快照（页面可直接用，不必再读一次）。
 * 未登记的 id 静默忽略 —— 统计写错不该在业务路径上抛异常。
 */
export async function recordUsage(
  id: UsageFeatureId,
  area: chrome.storage.StorageArea = chrome.storage.local,
  now: Date = new Date(),
): Promise<UsageStats> {
  const stats = await readUsage(area);
  if (!FEATURE_IDS.has(id)) return stats;

  const day = usageDayKey(now);
  const at = now.getTime();
  const prev = stats.features[id] ?? { total: 0, last: 0 };
  stats.features[id] = { total: prev.total + 1, last: at };
  stats.total += 1;
  stats.days[day] = (stats.days[day] ?? 0) + 1;

  const days = Object.keys(stats.days).sort();
  if (days.length > USAGE_KEEP_DAYS) {
    for (const key of days.slice(0, days.length - USAGE_KEEP_DAYS)) delete stats.days[key];
  }

  try {
    await area.set({ [LOCAL_KEYS.usageStats]: stats });
  } catch {
    // 写不进去也不影响功能：内存里的快照照样返回，页面下次刷新会重新读盘
  }
  return stats;
}

/** 清空统计（个人中心的「清空」按钮；不可撤销） */
export async function clearUsage(
  area: chrome.storage.StorageArea = chrome.storage.local,
): Promise<void> {
  await area.set({ [LOCAL_KEYS.usageStats]: EMPTY });
}

/** 近 N 天的连续序列（缺的日子补 0，供页面画条形） */
export function recentDays(
  stats: UsageStats,
  days = 30,
  now: Date = new Date(),
): Array<{ day: string; count: number }> {
  const out: Array<{ day: string; count: number }> = [];
  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const key = usageDayKey(d);
    out.push({ day: key, count: stats.days[key] ?? 0 });
  }
  return out;
}

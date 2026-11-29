// 翻译次数统计
import { TRANSLATION_STATS_KEY } from './constants';

export interface TranslationStats {
  total: number;
  /** `YYYY-MM` → 次数 */
  months: Record<string, number>;
  /** `YYYY-MM-DD` → 次数 */
  days: Record<string, number>;
}

const EMPTY_STATS: TranslationStats = { total: 0, months: {}, days: {} };

// 统计保留窗口（天）
export const STATS_KEEP_DAYS = 90;
export const STATS_KEEP_MONTHS = 12;

// 本地日期键
export function dateKeys(now: Date = new Date()): { day: string; month: string } {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return { day: `${y}-${m}-${d}`, month: `${y}-${m}` };
}

/** 读统计（总是返回合法结构，不返回 undefined） */
export async function readStats(
  area: chrome.storage.StorageArea = chrome.storage.local,
): Promise<TranslationStats> {
  const stored = await area.get({ [TRANSLATION_STATS_KEY]: EMPTY_STATS });
  const raw = stored[TRANSLATION_STATS_KEY] as Partial<TranslationStats> | undefined;
  return {
    total: typeof raw?.total === 'number' ? raw.total : 0,
    months: raw?.months && typeof raw.months === 'object' ? raw.months : {},
    days: raw?.days && typeof raw.days === 'object' ? raw.days : {},
  };
}

/** +1并落盘，返回更新后的快照（供UI立即刷新，避免再读一次） */
export async function incrementStats(
  area: chrome.storage.StorageArea = chrome.storage.local,
  now: Date = new Date(),
): Promise<TranslationStats> {
  const stats = await readStats(area);
  const { day, month } = dateKeys(now);

  stats.total += 1;
  stats.months[month] = (stats.months[month] ?? 0) + 1;
  stats.days[day] = (stats.days[day] ?? 0) + 1;

  // 按字典序取日期键
  const days = Object.keys(stats.days).sort();
  if (days.length > STATS_KEEP_DAYS) {
    for (const k of days.slice(0, days.length - STATS_KEEP_DAYS)) {
      delete stats.days[k];
    }
  }
  const months = Object.keys(stats.months).sort();
  if (months.length > STATS_KEEP_MONTHS) {
    for (const k of months.slice(0, months.length - STATS_KEEP_MONTHS)) {
      delete stats.months[k];
    }
  }

  await area.set({ [TRANSLATION_STATS_KEY]: stats });
  return stats;
}

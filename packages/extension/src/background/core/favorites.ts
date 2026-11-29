// 常用页面的持久化
import { DEFAULT_FAVORITES, FAVORITES_MAX, LOCAL_KEYS } from '../../shared/constants';
import { getLogger } from '../../shared/log';
import type { FavoriteItem, FavoritesSaveResult } from '../../shared/messages';

// 本模块 logger
const log = getLogger('favorites');

// 名称与路径长度上限
const MAX_NAME = 60;
const MAX_PATH = 2048;

// 归一化书签路径（只放行 http）
function normalizePath(raw: unknown): string | null {
  const path = String(raw ?? '').trim();
  if (!path || path.length > MAX_PATH) {
    return null;
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(path)) {
    try {
      const u = new URL(path);
      return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : null;
    } catch {
      return null;
    }
  }
  if (path.startsWith('//') || path.includes('\\')) {
    return null;
  }
  return path.startsWith('/') ? path : `/${path}`;
}

function normalizeOne(raw: unknown): FavoriteItem | null {
  const o = (raw ?? {}) as Record<string, unknown>;
  const name = String(o.name ?? '').trim().slice(0, MAX_NAME);
  const path = normalizePath(o.path);
  if (!name || !path) {
    return null; // 名称与路径缺一不可：没有路径的条目点不动
  }
  return { name, path };
}

// 读书签（未配置回默认）
export async function listFavorites(): Promise<FavoriteItem[]> {
  let stored: unknown;
  try {
    const o = await chrome.storage.local.get(LOCAL_KEYS.favorites);
    stored = o[LOCAL_KEYS.favorites];
  } catch (e) {
    //
    //
    //     他会以为扩展改了他的数据（而其实一个字节都没动）。
    //
    log.warn('listFavorites 读 storage.local 失败 ⇒ 回落到内置默认书签（用户的收藏这次看不到）：%s',
      (e as Error)?.message ?? e);
    stored = undefined;
  }
  const configured = Array.isArray(stored);
  const items = configured
    ? (stored as unknown[]).map(normalizeOne).filter((x): x is FavoriteItem => x !== null)
    : DEFAULT_FAVORITES.map((d) => ({ ...d }));
  if (items.length > FAVORITES_MAX) {
    log.warn('书签 %d 条超过上限 %d ⇒ 只取前 %d 条（请在管理页精简）', items.length, FAVORITES_MAX, FAVORITES_MAX);
  }
  return items.slice(0, FAVORITES_MAX);
}

// 保存书签（唯一归一化入口）
export async function saveFavorites(items: unknown): Promise<FavoritesSaveResult> {
  const arr = Array.isArray(items) ? items : [];
  const seen = new Set<string>();
  const clean: FavoriteItem[] = [];
  let skipped = 0;
  let duplicates = 0;
  for (const raw of arr) {
    const item = normalizeOne(raw);
    if (!item) {
      skipped++;
      continue;
    }
    if (seen.has(item.path)) {
      duplicates++;
      continue;
    }
    seen.add(item.path);
    clean.push(item);
  }
  const truncated = Math.max(0, clean.length - FAVORITES_MAX);
  const kept = clean.slice(0, FAVORITES_MAX);
  await chrome.storage.local.set({ [LOCAL_KEYS.favorites]: kept });
  log.info('保存书签 %d 条（忽略 %d、合并重复 %d、截断 %d）', kept.length, skipped, duplicates, truncated);
  return { items: kept, skipped, duplicates, truncated };
}

// 恢复内置默认书签
export async function resetFavorites(): Promise<FavoriteItem[]> {
  await chrome.storage.local.remove(LOCAL_KEYS.favorites);
  log.info('书签已恢复内置默认（%d 条）', DEFAULT_FAVORITES.length);
  return DEFAULT_FAVORITES.map((d) => ({ ...d }));
}

/** 当前活动页签的 origin（用于相对路径书签的基准） */
async function activeOrigin(): Promise<string> {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.url) {
      return '';
    }
    const u = new URL(tab.url);
    return /^https?:$/.test(u.protocol) ? u.origin : '';
  } catch (e) {
    log.warn(
      '取活动页签失败 ⇒ 相对路径书签失去基准（界面会报「路径无效」）: %s',
      e instanceof Error ? e.message : String(e),
    );
    return '';
  }
}

// 书签解析成可打开 URL
export async function resolveFavoriteUrl(path: string, baseOrigin?: string): Promise<string | null> {
  // 先把路径归一化再判空
  const raw = normalizePath(path);
  if (!raw) {
    return null;
  }
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) {
    return raw;
  }
  let base = String(baseOrigin ?? '').trim();
  if (!base) {
    base = await activeOrigin();
  }
  if (!base) {
    //   否则用户报"书签打不开"时我们只能看到那句与真因无关的提示。
    log.warn('相对路径书签没有可用基准（取不到活动页签）⇒ 界面将报「路径无效」: %s', raw);
    return null;
  }
  try {
    base = new URL(base).origin;
  } catch {
    log.warn('书签基准不是合法 URL ⇒ 界面将报「路径无效」（真因是基准坏）: %s', base);
    return null;
  }
  return base + raw;
}

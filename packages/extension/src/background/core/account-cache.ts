// 只读账号快照缓存

import { db } from '../../storage/db';
import { getLogger } from '../../shared/log';
import type { ParallelAccount } from '../../shared/types';

// 本模块 logger
const log = getLogger('account-cache');

// 缓存的一行账号（不含凭据）
export type CachedAccount = Omit<ParallelAccount, 'credentials'>;

export interface CacheMeta {
  /** 写入时刻（毫秒） */
  savedAt: number;
  revision: number;
  /** 条数冗余存一份，便于"列表与元数据是否配套"的自检 */
  count: number;
  /** 产生这份快照的用户邮箱（换账号登录时据此判断缓存该不该丢） */
  email?: string;
}

export interface CacheSnapshot {
  accounts: CachedAccount[];
  meta: CacheMeta;
}

/** 账号快照元数据的 storage key；内容脚本同步也监听它来发现新增/删除的账号站点。 */
export const CACHE_META_KEY = 'ql:cacheMeta';

// 读缓存，异常视为无缓存
export async function loadSnapshot(): Promise<CacheSnapshot | null> {
  try {
    const stored = await chrome.storage.local.get(CACHE_META_KEY);
    const meta = stored[CACHE_META_KEY] as CacheMeta | undefined;
    if (!meta || typeof meta.savedAt !== 'number') {
      return null;
    }
    const accounts = (await db.accounts.list()) as CachedAccount[];
    if (!Array.isArray(accounts)) {
      return null;
    }
    if (accounts.length !== meta.count) {
      return null;
    }
    return { accounts, meta };
  } catch (e) {
    //
    //   而两者的原因完全不同：
    //
    //   ★ 没有这一行时的归因是错的：用户报"离线时列表空了"，
    //     我们会去查网络与云端，而真因是本机缓存**读不出来**。
    //
    //     不是主流程失败 —— 在线时一切照常。
    //     那就等于没加（规则 25）。
    //
    //     "写失败有留痕、读失败没有"曾是这里的一个不对称。
    log.warn('loadSnapshot 读缓存失败 ⇒ 离线时没有可回落的数据：%s', (e as Error)?.message ?? e);
    return null;
  }
}

// 写缓存（先账号后元数据）
export async function saveSnapshot(
  accounts: ParallelAccount[],
  meta: { revision: number; email?: string },
): Promise<void> {
  // 把账号行收窄到无凭据形状
  const rows: CachedAccount[] = accounts;
  await db.accounts.replaceAll(rows);
  await chrome.storage.local.set({
    [CACHE_META_KEY]: {
      savedAt: Date.now(),
      revision: meta.revision,
      count: rows.length,
      email: meta.email,
    } satisfies CacheMeta,
  });
}

export async function clearSnapshot(): Promise<void> {
  await db.accounts.replaceAll([]);
  await chrome.storage.local.remove(CACHE_META_KEY);
}

// 缓存是否属于当前登录账号
export function cacheBelongsTo(meta: CacheMeta, email: string | undefined): boolean {
  if (!email) {
    // 拿不到当前邮箱（未登录/离线）⇒ 无法判断归属。
    //   而缓存内容只可能来自本机上一次成功的登录。
    return true;
  }
  return !meta.email || meta.email === email;
}

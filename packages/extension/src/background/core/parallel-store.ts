// 并行账号的内存存储

import { SESSION_COLORS } from '../../shared/constants';
import { cloudStore, fetchPlaintextPassword } from './cloud-store';
import { cacheBelongsTo, loadSnapshot, saveSnapshot } from './account-cache';
import type {
  CloudDeleteProjectResult,
  CloudDeleteSiteResult,
  CloudProjectSummary,
  CloudSiteSummary,
  CloudUiState,
  ParallelAccount,
  SiteKind,
} from '../../shared/types';

/** 新增账号的入参 */
export interface ParallelAccountInput {
  siteHost: string;
  tabName: string;
  username: string;
  password: string;
  box?: string;
  scheme?: 'http' | 'https';
}

// 数据层门面契约（全部数据访问面）
export interface ParallelStore {
  list(): Promise<ParallelAccount[]>;
  get(id: string): Promise<ParallelAccount>;
  create(input: ParallelAccountInput): Promise<ParallelAccount>;
  updateScheme(id: string, scheme: 'http' | 'https'): Promise<ParallelAccount>;
  updateTabName(id: string, tabName: string): Promise<ParallelAccount>;
  updateAccount(
    id: string,
    patch: {
      username?: string;
      tabName?: string;
      siteId?: string;
      box?: string;
      password?: string;
      note?: string;
    },
  ): Promise<ParallelAccount>;
  batchDelete(ids: string[]): Promise<number>;
  updateBox(id: string, box: string): Promise<ParallelAccount>;
  renameBox(from: string, to: string): Promise<number>;
  clearBox(name: string): Promise<number>;
  delete(id: string): Promise<void>;
  listSites(force?: boolean): Promise<CloudSiteSummary[]>;
  uiState(): Promise<CloudUiState>;
  upsertSite(
    host: string,
    name: string,
    createBox?: boolean,
    scheme?: 'http' | 'https',
    extra?: { projectId?: string; siteKind?: SiteKind | '' },
  ): Promise<void>;
  updateSite(
    siteId: string,
    patch: { name?: string; baseUrl?: string; note?: string; projectId?: string; siteKind?: SiteKind | '' },
  ): Promise<CloudSiteSummary>;
  deleteSite(host: string, force?: boolean): Promise<CloudDeleteSiteResult>;
  /* ---- 项目（2026-12-14）---- */
  listProjects(): Promise<CloudProjectSummary[]>;
  createProject(name: string, note?: string): Promise<CloudProjectSummary>;
  updateProject(projectId: string, patch: { name?: string; note?: string }): Promise<CloudProjectSummary>;
  deleteProject(projectId: string, password: string): Promise<CloudDeleteProjectResult>;
  reorderProjects(ids: string[]): Promise<void>;
  reorderBoxes(projectId: string, ids: string[]): Promise<void>;
  reorderAccounts(box: string, ids: string[]): Promise<void>;
  /** 新建盒子（**打到云端**；重名时抛可读错误） */
  createBox(name: string, projectId?: string): Promise<{ name: string }>;
  /** 禁用/启用（**服务端权威**；返回切换后的状态） */
  toggleBox(name: string): Promise<{ disabled: boolean }>;
  bindBoxSite(name: string, siteId: string): Promise<{ siteId: string; changed: boolean }>;
}

export { OfflineError, isOfflineError } from './offline';
import { isOfflineError } from './offline';
import { getLogger } from '../../shared/log';

const log = getLogger('parallel-store');

// 上次 list 是否回落只读副本
let lastListFellBack: boolean | undefined;

// 读账号列表：云端优先，失败回落缓存
async function listWithFallback(): Promise<ParallelAccount[]> {
  try {
    const rows = await cloudStore.list();
    // 成功即**刷新缓存**。这是缓存唯一的写入点。
    void persistSnapshot(rows).catch(() => undefined);
    // ★ 这一步是"在线"的**定义**：真的从云端拿到了数据。
    lastListFellBack = false;
    return rows;
  } catch (e) {
    if (!isOfflineError(e)) {
      throw e;
    }
    const snap = await loadSnapshot();
    if (!snap) {
      //   两者在界面上长得像（都是"没数据"），而原因完全不同 ——
      //   是"第一次离线且从未同步过"的正常分支。
      //
      //   那是比不显示更坏的误导。
      log.warn('list() 离线且**无缓存** ⇒ 如实报错（这一支不给只读副本）');
      throw e; // 没有缓存 ⇒ 离线就是没法用，如实报错
    }
    //   以及"为什么改不了"，都源于这一行。
    //
    //   **发生地**。记下来，界面就不需要靠"快照年龄"去猜。
    lastListFellBack = true;
    log.warn('list() 离线 ⇒ 回落只读副本（%d 个账号）', snap.accounts.length);
    return snap.accounts as ParallelAccount[];
  }
}

async function persistSnapshot(rows: ParallelAccount[]): Promise<void> {
  try {
    const { getCloudAuth } = await import('./cloud-store');
    const auth = await getCloudAuth();
    const snap = await loadSnapshot();
    if (snap && !cacheBelongsTo(snap.meta, auth?.email)) {
      await saveSnapshot(rows, { revision: -1, email: auth?.email });
      return;
    }
    await saveSnapshot(rows, { revision: -1, email: auth?.email });
  } catch {
    /* 缓存写失败不影响主流程 */
    log.error('persistSnapshot 失败 ⇒ 离线时将没有可回落的数据（写失败不影响主流程）');
  }
}

// 数据层门面（单云端实现）
export const parallelStore: ParallelStore = {
  async list(): Promise<ParallelAccount[]> {
    return listWithFallback();
  },

  async get(id: string): Promise<ParallelAccount> {
    try {
      return await cloudStore.get(id);
    } catch (e) {
      if (!isOfflineError(e)) {
        throw e;
      }
      const snap = await loadSnapshot();
      const hit = snap?.accounts.find((a) => a.id === id);
      if (!hit) {
        //   （例如副本是换账号之前的、或那个账号是刚在别的设备上建的）。
        //   记下 id 才能区分"缓存里没有"与"缓存整个没有"。
        log.warn('get(%s) 离线且副本里没有这条 ⇒ 如实报错', id);
        throw e;
      }
      log.warn('get(%s) 离线 ⇒ 回落只读副本', id);
      return hit as ParallelAccount;
    }
  },

  create(input: ParallelAccountInput): Promise<ParallelAccount> {
    return cloudStore.create(input);
  },

  updateScheme(id: string, scheme: 'http' | 'https'): Promise<ParallelAccount> {
    return cloudStore.updateScheme(id, scheme);
  },

  updateTabName(id: string, tabName: string): Promise<ParallelAccount> {
    return cloudStore.updateTabName(id, tabName);
  },

  updateAccount(
    id: string,
    patch: {
      username?: string;
      tabName?: string;
      siteId?: string;
      box?: string;
      password?: string;
      note?: string;
    },
  ): Promise<ParallelAccount> {
    return cloudStore.updateAccount(id, patch);
  },

  batchDelete(ids: string[]): Promise<number> {
    return cloudStore.batchDelete(ids);
  },

  updateBox(id: string, box: string): Promise<ParallelAccount> {
    return cloudStore.updateBox(id, box);
  },

  renameBox(from: string, to: string): Promise<number> {
    return cloudStore.renameBox(from, to);
  },

  clearBox(name: string): Promise<number> {
    return cloudStore.clearBox(name);
  },

  listSites(force = false): Promise<CloudSiteSummary[]> {
    return cloudStore.listSites(force);
  },

  uiState(): Promise<CloudUiState> {
    return cloudStore.uiState();
  },

  upsertSite(
    host: string,
    name: string,
    createBox = false,
    scheme?: 'http' | 'https',
    extra?: { projectId?: string; siteKind?: SiteKind | '' },
  ): Promise<void> {
    return cloudStore.upsertSite(host, name, createBox, scheme, extra);
  },

  updateSite(
    siteId: string,
    patch: { name?: string; baseUrl?: string; note?: string; projectId?: string; siteKind?: SiteKind | '' },
  ): Promise<CloudSiteSummary> {
    return cloudStore.updateSite(siteId, patch);
  },

  deleteSite(host: string, force = false): Promise<CloudDeleteSiteResult> {
    return cloudStore.deleteSite(host, force);
  },

  listProjects(): Promise<CloudProjectSummary[]> {
    return cloudStore.listProjects();
  },

  createProject(name: string, note = ''): Promise<CloudProjectSummary> {
    return cloudStore.createProject(name, note);
  },

  updateProject(projectId: string, patch: { name?: string; note?: string }): Promise<CloudProjectSummary> {
    return cloudStore.updateProject(projectId, patch);
  },

  deleteProject(projectId: string, password: string): Promise<CloudDeleteProjectResult> {
    return cloudStore.deleteProject(projectId, password);
  },

  reorderProjects(ids: string[]): Promise<void> {
    return cloudStore.reorderProjects(ids);
  },

  reorderBoxes(projectId: string, ids: string[]): Promise<void> {
    return cloudStore.reorderBoxes(projectId, ids);
  },

  reorderAccounts(box: string, ids: string[]): Promise<void> {
    return cloudStore.reorderAccounts(box, ids);
  },

  createBox(name: string, projectId = ''): Promise<{ name: string }> {
    return cloudStore.createBox(name, projectId);
  },

  toggleBox(name: string): Promise<{ disabled: boolean }> {
    return cloudStore.toggleBox(name);
  },

  bindBoxSite(name: string, siteId: string): Promise<{ siteId: string; changed: boolean }> {
    return cloudStore.bindBoxSite(name, siteId);
  },

  delete(id: string): Promise<void> {
    return cloudStore.delete(id);
  },
};

// 当场取账号明文口令
export async function resolveAccountPlaintext(
  account: ParallelAccount,
): Promise<{ username: string; password: string } | null> {
  if (!account.hasPassword) {
    return null;
  }
  try {
    const password = await fetchPlaintextPassword(account.id);
    return password ? { username: account.username, password } : null;
  } catch {
    //   不是错误路径。绝不能因为取不到口令就让"打开账号"整个失败。
    return null;
  }
}

/** 供界面用：这份列表是不是离线副本，以及它有多旧。 */
export interface OfflineStatus {
  offline: boolean;
  savedAt?: number;
  ageMs?: number;
  revision?: number;
}

// 离线副本状态
export async function getOfflineStatus(): Promise<OfflineStatus> {
  const snap = await loadSnapshot();
  if (!snap) {
    // 没有副本 ⇒ 无论连线与否，都不存在"正在看副本"这回事
    return { offline: false };
  }
  const ageMs = Date.now() - snap.meta.savedAt;
  const base = { savedAt: snap.meta.savedAt, ageMs, revision: snap.meta.revision };
  // ★ 主判据：发生地记的账
  if (lastListFellBack === true) {
    return { offline: true, ...base };
  }
  if (lastListFellBack === false) {
    return { offline: false };
  }
  // ★ 本轮还没问过（`undefined`）⇒ 不报离线。
  //   宁可不说，也不要错说 —— 而这一支正是旧实现会误报的地方。
  return { offline: false };
}

export { SESSION_COLORS };

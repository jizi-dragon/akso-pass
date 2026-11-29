// 共享类型定义

/** 加密后的账号密码 */
export interface SiteGrant {
  host: string;
  grantedAt: number;
}

// 浏览器并行账号
export interface ParallelAccount {
  id: string;
  /** 绑定的站点 host */
  siteHost: string;
  scheme?: 'http' | 'https';
  /** 自定义页签名 —— 该账号标签页的标题 */
  tabName: string;
  /** 账号名（登录用户名） */
  username: string;
  hasPassword?: boolean;
  color: string;
  /** 所属盒子（收纳分组）；缺省 = 「默认盒子」 */
  box?: string;
  siteId?: string;
  note?: string;
  createdAt: number;
  updatedAt: number;
}

// 并行账号运行时状态
export interface ParallelAccountStatus {
  tabIds: number[];
  hasToken: boolean;
  enforcementOff?: boolean;
}

// 云端权威盒子
export interface ParBox {
  name: string;
  isDefault: boolean;
  disabled: boolean;
  autoDisabled: boolean;
  /** 盒内账号数（未归盒的账号计入默认盒）。 */
  count: number;
  renameable: boolean;
  deletable: boolean;
  bindable: boolean;
  /** 关联站点（空串 = 未关联）。默认盒**永远**是空串。 */
  siteId: string;
  /** 站点名（给人看）。站点被删之后，服务端会把它清成空串。 */
  siteName: string;
}

// 云端站点只读摘要
export interface CloudSiteSummary {
  id: string;
  host: string;
  name: string;
  displayName: string;
  baseUrl: string;
  note: string;
  accountCount: number;
}

// 一次原子读取的 UI 状态
export interface CloudUiState {
  revision: number;
  accounts: ParallelAccount[];
  sites: CloudSiteSummary[];
  boxes: ParBox[];
  defaultBox: string;
}

// 删除站点结果（四态）
export type CloudDeleteSiteResult =
  | { kind: 'deleted'; accountsDeleted: number }
  | { kind: 'missing' }
  | { kind: 'offline'; reason: string }
  | { kind: 'blocked'; accountCount: number; usernames: string[] };

/** ISOLATED 桥 → background 的上行载荷 */
export type BridgeUpPayload =
  | { op: 'hello'; url: string }
  | { op: 'storageWrite'; key: string; value: string | null }
  | {
      op: 'patchReport';
      all: string;
      failed: string;
      failedCount: number;
      ua: string;
    }
  | { op: 'authHeader'; value: string }
  | { op: 'journalRollbackDone' }
  | { op: 'needsReload'; reason: string }
  | { op: 'bagChanged'; bag: Record<string, string> }
  | { op: 'nsWipeSharedDone'; dbsDropped: number; cachesDropped: number; error?: string };

// 桥上行消息的来源 frame
export interface BridgeSender {
  tabId?: number;
  frameId?: number;
  url?: string;
  origin?: string;
}

/** background → ISOLATED 桥的下行载荷 */
export type BridgeDownPayload =
  | {
      op: 'bind';
      accountId: string;
      tabId?: number;
      host?: string;
      seed?: Record<string, string>;
      bag?: Record<string, string>;
    }
  | { op: 'unbound' }
  | { op: 'hold' }
  | { op: 'journalRollback' }
  | { op: 'nsWipeShared' };

/** 一次录制里「一步」的动作类型 */
export type ShotKind = 'click' | 'input';

// 时间线上的一帧（不含图片）
export interface ShotStepMeta {
  id: string;
  sessionId: string;
  /** 1 起，仅用于展示与导出排序 */
  seq: number;
  kind: ShotKind;
  at: number;
  url: string;
  title: string;
  vw: number;
  vh: number;
  dpr: number;
  /** 目标元素在视口内的矩形（CSS px，左上角 + 宽高） */
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  selector: string;
  value?: string;
  hasImage: boolean;
  /** 标注后图片的像素尺寸（导出 Word 时按比例排版） */
  imageW?: number;
  imageH?: number;
  /** 用户可编辑的说明 */
  caption: string;
  /** 导出时是否包含 */
  include: boolean;
}

/** IDB 里的一帧（含图片 blob） */
export interface ShotStepRecord extends ShotStepMeta {
  image?: Blob;
}

/** 一次录制（会话） */
export interface ShotSessionMeta {
  id: string;
  name: string;
  startedAt: number;
  endedAt?: number;
  /** 开录时的页签；后续跟随同一窗口里新开/切换的页签 */
  tabId: number;
  /** 录制范围：整个浏览器窗口，而不是单个页面 */
  windowId: number;
  /** 录制期间挂过录制器的页签（用于停止时统一摘监听） */
  tabIds: number[];
  host: string;
  accountId?: string;
  stepCount: number;
}

// 录制中状态
export interface ShotRunningState {
  sessionId: string;
  tabId: number;
  windowId: number;
  /** 录制期间挂过录制器的页签（用于停止时统一摘监听） */
  tabIds: number[];
  host: string;
  startedAt: number;
  stepCount: number;
}

/** content → background 的单步事件载荷 */
export interface ShotEventPayload {
  sessionId: string;
  kind: ShotKind;
  at: number;
  url: string;
  title: string;
  vw: number;
  vh: number;
  dpr: number;
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  selector: string;
  value?: string;
}

/** background → 扩展页的进度推送 */
export interface ShotProgressPayload {
  sessionId: string;
  stepCount: number;
  step: ShotStepMeta;
}

// 消息协议的请求响应类型

import type { LogLevel, LogRecord } from './log';
import type {
  CloudDeleteProjectResult,
  CloudDeleteSiteResult,
  CloudProjectSummary,
  CloudSiteSummary,
  CloudUiState,
  ParallelAccount,
  ParallelAccountStatus,
  ParBox,
  SiteKind,
} from './types';
import type { ShotRunningState, ShotSessionMeta, ShotStepMeta } from './types';
import type { UpdateState } from './update-logic';

type Result<T> = { ok: true; data: T } | { ok: false; error: string };

// par.state 的账号（含运行态）
type UiStateAccount = ParallelAccount & ParallelAccountStatus & { password: boolean };
export type UiStatePayload = Omit<CloudUiState, 'accounts'> & { accounts: UiStateAccount[] };

// UI/content ⇄ background 请求协议
export type RuntimeRequest =
  | { kind: 'par.list' }
  | { kind: 'par.state' }
  | { kind: 'par.offline' }
  | { kind: 'par.boxes' }
  | { kind: 'par.sites' }
  | { kind: 'par.projects' }
  | { kind: 'par.upsertSite'; host: string; name: string; createBox?: boolean; scheme?: 'http' | 'https'; projectId?: string; siteKind?: SiteKind | '' }
  | { kind: 'par.updateSite'; siteId: string; name?: string; baseUrl?: string; note?: string; projectId?: string; siteKind?: SiteKind | '' }
  | { kind: 'par.createProject'; name: string; note?: string }
  | { kind: 'par.updateProject'; projectId: string; name?: string; note?: string }
  | { kind: 'par.deleteProject'; projectId: string; password: string }
  | { kind: 'par.reorderProjects'; ids: string[] }
  | { kind: 'par.reorderBoxes'; projectId: string; ids: string[] }
  | { kind: 'par.reorderAccounts'; box: string; ids: string[] }
  | { kind: 'par.wheelContext'; host?: string }
  | { kind: 'par.deleteSite'; host: string; force?: boolean }
  | { kind: 'par.create'; siteHost: string; tabName: string; username: string; password: string; open: boolean; box?: string; scheme?: 'http' | 'https' }
  | { kind: 'par.probeScheme'; host: string }
  | {
      kind: 'par.update';
      id: string;
      patch: {
        username?: string;
        tabName?: string;
        siteId?: string;
        box?: string;
        password?: string;
        note?: string;
      };
    }
  | { kind: 'par.moveBox'; id: string; box: string }
  | { kind: 'par.batchDelete'; ids: string[] }
  | { kind: 'par.renameBox'; from: string; to: string }
  | { kind: 'par.deleteBox'; name: string }
  | { kind: 'par.createBox'; name: string; projectId?: string }
  | { kind: 'par.toggleBox'; name: string }
  | { kind: 'par.bindBoxSite'; name: string; siteId: string }
  | { kind: 'par.delete'; id: string }
  | { kind: 'par.open'; id: string; forceNewTab?: boolean; source?: 'wheel' }
  | { kind: 'par.openWheel'; host?: string; accountId?: string }
  | { kind: 'par.grantChanged' }
  | { kind: 'shot.start'; tabId: number }
  | { kind: 'shot.stop'; sessionId: string }
  /** 当前是否在录制（UI 刷新/重开时恢复按钮状态） */
  | { kind: 'shot.running' }
  | { kind: 'shot.sessions' }
  | { kind: 'shot.steps'; sessionId: string }
  | { kind: 'shot.updateStep'; id: string; caption?: string; include?: boolean }
  | { kind: 'shot.deleteStep'; id: string }
  | { kind: 'shot.deleteSession'; id: string }
  | { kind: 'shot.rename'; id: string; name: string }
  | { kind: 'ql.diag' }
  | { kind: 'ql.log'; records: LogRecord[] }
  | { kind: 'ql.logs' }
  | { kind: 'data.export' }
  | { kind: 'data.import'; data: DataBackup }
  /* ---- 数据源（本地 ↔ 云端，v3.14）---- */
  | { kind: 'cloud.state' }
  | { kind: 'cloud.sync' }
  | { kind: 'cloud.account.login'; email: string; password: string }
  | { kind: 'cloud.account.registerCode'; email: string }
  | { kind: 'cloud.account.register'; email: string; password: string; code: string }
  | { kind: 'cloud.account.resetCode'; email: string }
  | { kind: 'cloud.account.verifyResetCode'; email: string; code: string }
  | { kind: 'cloud.account.resetPassword'; email: string; code: string; newPassword: string }
  | { kind: 'cloud.account.revealPassword'; accountId: string; password: string }
  | { kind: 'cloud.account.profile' }
  | { kind: 'cloud.account.saveProfile'; displayName: string; avatar?: string | null }
  | { kind: 'cloud.account.password'; oldPassword: string; newPassword: string }
  | { kind: 'cloud.account.logout' }
  | { kind: 'cloud.account.dingtalkConfig' }
  | { kind: 'cloud.account.dingtalkLogin'; authCode: string; state: string }
  | { kind: 'cloud.account.dingtalkBindStart' }
  | { kind: 'cloud.account.dingtalkBindStatus' }
  | { kind: 'cloud.account.dingtalkBindAck' }
  | { kind: 'cloud.account.dingtalkUnbind' }
  | { kind: 'cloud.account.dingtalkActivate' }
  /** 管理台页面通过后台访问管理员 API（不把云端令牌交给页面）。 */
  | { kind: 'cloud.admin.access' }
  | { kind: 'cloud.admin.request'; method: 'GET' | 'POST' | 'PATCH' | 'DELETE'; path: string; body?: unknown }
  | { kind: 'cloud.admin.feedbackImage'; imageId: string }
  /* ---- 实例状态轮盘（v3.15：Alt+W）---- */
  | { kind: 'status.context' }
  | { kind: 'status.load' }
  | { kind: 'status.change'; code: string; name: string }
  /* ---- 常用页面书签轮盘（v3.16：Alt+1）---- */
  | { kind: 'favorites.list' }
  | { kind: 'favorites.save'; items: FavoriteItem[] }
  | { kind: 'favorites.reset' }
  | { kind: 'favorites.open'; path: string; baseOrigin?: string }
  | { kind: 'favorites.resolve'; path: string }
  /* ---- 调试跳转（v4.2.45：Alt+2）---- */
  | { kind: 'debug.resolve'; tabId?: number }
  | { kind: 'debug.open'; url: string }
  /** 列该对象上**启用**的工作流（v4.2.50，浮层第二层） */
  | { kind: 'debug.workflows'; objectId: string }
  /* ---- 扩展自更新（4.9.19）---- */
  | { kind: 'update.state' }
  | { kind: 'update.check'; force?: boolean }
  | { kind: 'update.resolveDownload' };

// 备份文件结构（不含凭据）
export interface DataBackup {
  format: 'quicklogin-backup';
  version: 1;
  exportedAt: string;
  /** 授权站点 host 清单 */
  sites: string[];
  boxes: { default?: string; remembered?: string[]; disabled?: string[] };
  accounts: Array<{
    siteHost: string;
    tabName: string;
    box?: string;
    username?: string;
  }>;
}

export type RuntimeResponse =
  | { kind: 'par.list'; result: Result<Array<ParallelAccount & ParallelAccountStatus & { password: boolean }>> }
  | { kind: 'par.state'; result: Result<UiStatePayload> }
  | { kind: 'par.offline'; result: Result<{ offline: boolean; savedAt?: number; ageMs?: number; revision?: number }> }
  | { kind: 'par.boxes'; result: Result<{ boxes: ParBox[]; default: string } | null> }
  | { kind: 'par.sites'; result: Result<CloudSiteSummary[] | null> }
  | { kind: 'par.projects'; result: Result<CloudProjectSummary[] | null> }
  | { kind: 'par.upsertSite'; result: Result<{ host: string; name: string; displayName: string }> }
  | { kind: 'par.updateSite'; result: Result<CloudSiteSummary> }
  | { kind: 'par.createProject'; result: Result<CloudProjectSummary> }
  | { kind: 'par.updateProject'; result: Result<CloudProjectSummary> }
  | { kind: 'par.deleteProject'; result: Result<CloudDeleteProjectResult> }
  | { kind: 'par.reorderProjects'; result: Result<{ ok: true }> }
  | { kind: 'par.reorderBoxes'; result: Result<{ ok: true }> }
  | { kind: 'par.reorderAccounts'; result: Result<{ ok: true }> }
  | { kind: 'par.wheelContext'; result: Result<{ host: string; preferredBox: string; matched: boolean }> }
  | { kind: 'par.deleteSite'; result: Result<CloudDeleteSiteResult> }
  | { kind: 'par.create'; result: Result<ParallelAccount> }
  | { kind: 'par.probeScheme'; result: Result<'http' | 'https'> }
  | { kind: 'par.update'; result: Result<ParallelAccount> }
  | { kind: 'par.batchDelete'; result: Result<{ deleted: number }> }
  | { kind: 'par.moveBox'; result: Result<ParallelAccount> }
  | { kind: 'par.renameBox'; result: Result<{ moved: number }> }
  | { kind: 'par.deleteBox'; result: Result<{ moved: number }> }
  | { kind: 'par.createBox'; result: Result<{ name: string }> }
  | { kind: 'par.toggleBox'; result: Result<{ disabled: boolean }> }
  | { kind: 'par.bindBoxSite'; result: Result<{ siteId: string; changed: boolean }> }
  | { kind: 'par.delete'; result: Result<void> }
  | { kind: 'par.open'; result: Result<{ tabId: number; reused: boolean }> }
  | { kind: 'par.openWheel'; result: Result<{ opened: boolean }> }
  | { kind: 'par.grantChanged'; result: Result<boolean> }
  /* ---- 自动截图（v4.5.1）---- */
  | { kind: 'shot.start'; result: Result<ShotRunningState> }
  | { kind: 'shot.stop'; result: Result<{ stepCount: number }> }
  | { kind: 'shot.running'; result: Result<ShotRunningState | null> }
  | { kind: 'shot.sessions'; result: Result<ShotSessionMeta[]> }
  | { kind: 'shot.steps'; result: Result<ShotStepMeta[]> }
  | { kind: 'shot.updateStep'; result: Result<ShotStepMeta> }
  | { kind: 'shot.deleteStep'; result: Result<void> }
  | { kind: 'shot.deleteSession'; result: Result<void> }
  | { kind: 'shot.rename'; result: Result<ShotSessionMeta> }
  | { kind: 'ql.diag'; result: Result<Record<string, unknown>> }
  | { kind: 'ql.log'; result: Result<{ accepted: number }> }
  | { kind: 'ql.logs'; result: Result<{ records: LogRecord[]; level: LogLevel }> }
  | { kind: 'data.export'; result: Result<DataBackup> }
  | { kind: 'data.import'; result: Result<{ created: number; skipped: number; hosts: string[] }> }
  /* ---- 数据源（本地 ↔ 云端，v3.14）---- */
  | { kind: 'cloud.state'; result: Result<CloudState> }
  | { kind: 'cloud.sync'; result: Result<{ accounts: number; sites: number }> }
  | { kind: 'cloud.account.login'; result: Result<CloudLoginResult> }
  | { kind: 'cloud.account.registerCode'; result: Result<CloudRegisterCodeResult> }
  | { kind: 'cloud.account.register'; result: Result<CloudLoginResult> }
  | { kind: 'cloud.account.resetCode'; result: Result<CloudRegisterCodeResult> }
  | { kind: 'cloud.account.verifyResetCode'; result: Result<{ ok: true }> }
  | { kind: 'cloud.account.resetPassword'; result: Result<{ ok: true }> }
  | { kind: 'cloud.account.revealPassword'; result: Result<{ username: string; password: string }> }
  | { kind: 'cloud.account.profile'; result: Result<CloudAccountProfile> }
  | { kind: 'cloud.account.saveProfile'; result: Result<CloudAccountProfile> }
  | { kind: 'cloud.account.password'; result: Result<{ ok: true }> }
  | { kind: 'cloud.account.logout'; result: Result<CloudLogoutResult> }
  | { kind: 'cloud.account.dingtalkConfig'; result: Result<CloudDingTalkLoginConfig> }
  | { kind: 'cloud.account.dingtalkLogin'; result: Result<CloudLoginResult> }
  | { kind: 'cloud.account.dingtalkBindStart'; result: Result<CloudDingTalkBindStart> }
  | { kind: 'cloud.account.dingtalkBindStatus'; result: Result<CloudDingTalkBindStatus> }
  | { kind: 'cloud.account.dingtalkBindAck'; result: Result<{ ok: true }> }
  | { kind: 'cloud.account.dingtalkUnbind'; result: Result<CloudDingTalkBindState> }
  | { kind: 'cloud.account.dingtalkActivate'; result: Result<CloudDingTalkBindState> }
  | { kind: 'cloud.admin.access'; result: Result<{ admin: boolean }> }
  | { kind: 'cloud.admin.request'; result: Result<unknown> }
  | { kind: 'cloud.admin.feedbackImage'; result: Result<{ dataUrl: string }> }
  /* ---- 实例状态轮盘（v3.15：Alt+W）---- */
  | { kind: 'status.context'; result: Result<StatusContext> }
  | { kind: 'status.load'; result: Result<StatusList> }
  | { kind: 'status.change'; result: Result<{ name: string }> }
  /* ---- 常用页面书签轮盘（v3.16：Alt+1）---- */
  | { kind: 'favorites.list'; result: Result<FavoriteItem[]> }
  | { kind: 'favorites.save'; result: Result<FavoritesSaveResult> }
  | { kind: 'favorites.reset'; result: Result<FavoriteItem[]> }
  | { kind: 'favorites.open'; result: Result<{ url: string }> }
  | { kind: 'favorites.resolve'; result: Result<{ url: string }> }
  | { kind: 'debug.resolve'; result: Result<DebugLinks> }
  | { kind: 'debug.open'; result: Result<null> }
  | { kind: 'debug.workflows'; result: Result<{ workflows: DebugWorkflowRef[] }> }
  /* ---- 扩展自更新（4.9.19）---- */
  | { kind: 'update.state'; result: Result<UpdateState> }
  | { kind: 'update.check'; result: Result<UpdateState> }
  | { kind: 'update.resolveDownload'; result: Result<UpdateDownloadInfo> };

/** 预签名下载信息：短时效 URL；ZIP 字节由页面校验后落入用户选择的目录。 */
export interface UpdateDownloadInfo {
  version: string;
  fileName: string;
  url: string;
  zipSha256: string;
  zipBytes: number;
  releaseUrl: string;
}

// 实例状态上下文
export interface StatusContext {
  href: string;
  origin: string;
  objectId: string;
  instanceId: string;
  menuId: string;
  operable: boolean;
  /** 不可操作时的可读原因（浮层空态直接显示它） */
  reason: string;
}

/** 一个实例的生命周期状态列表 */
export interface StatusList {
  /** 生命周期名（可能为空：服务端没给） */
  lifecycleName: string;
  currentName: string;
  statuses: Array<{ id: string; code: string; name: string }>;
  hiddenCount?: number;
  currentDisabled?: boolean;
}

/** 数据源现状（管理页选择器据此渲染；不回传 token 本身） */
export interface CloudState {
  /** 是否已持有云端会话（缺省 false = 需要授权码登录） */
  authorized: boolean;
  /** 已登录账号邮箱（未知时为空串） */
  email: string;
  displayName: string;
  avatar: string;
  /** 云端服务地址（缺省 = 内置地址） */
  baseUrl: string;
}

/** 邮箱密码登录 / 注册成功后的脱敏会话摘要（与 cloud.state 同形）。 */
export type CloudLoginResult = CloudState;

/** GET/PATCH /api/auth/profile 供个人中心使用的字段（不包含令牌、密钥等其它字段）。 */
export interface CloudAccountProfile {
  email: string;
  displayName: string;
  avatar: string;
  maxAvatarBytes: number;
  /** GET /api/auth/profile 还会带钉钉绑定状态；PATCH 资料与登录初始态不一定有。 */
  dingtalk?: CloudDingTalkBindState;
}

/** 钉钉绑定状态（来自 GET /api/auth/profile 的 dingtalk 字段）。 */
export interface CloudDingTalkBindState {
  enabled: boolean;
  bound: boolean;
  unionId: string;
  activated: boolean;
}

/** 钉钉扫码登录配置：iframe 地址由后台拼好（含一次性 state），页面只负责加载。 */
export interface CloudDingTalkLoginConfig {
  enabled: boolean;
  iframeUrl: string;
  state: string;
  stateExpiresInSeconds: number;
}

/** 发起钉钉绑定后，后台在新标签页打开整页授权。 */
export interface CloudDingTalkBindStart {
  status: 'waiting';
  /** epoch ms；超过后后台会报超时。 */
  expiresAt: number;
}

export interface CloudDingTalkBindStatus {
  status: 'idle' | 'waiting' | 'working' | 'done' | 'error';
  dingtalk?: CloudDingTalkBindState;
  error?: string;
}

export interface CloudRegisterCodeResult {
  ok: boolean;
  sentTo: string;
  expiresInSeconds: number;
  resendAfterSeconds: number;
}

export interface CloudLogoutResult {
  /** 云端吊销已确认；false 时本机已清，但要在界面上如实说明未确认。 */
  revoked: boolean;
  warning?: string;
}

// 常用页面书签条目
export interface FavoriteItem {
  name: string;
  path: string;
}

/* ---- 调试跳转（v4.2.45：Alt+2）---- */

// 当前业务页对应的对象
export interface DebugObjectRef {
  id: string;
  code?: string;
  name?: string;
}

/** 对象绑定的生命周期；对象没启用生命周期时为 null */
export interface DebugLifecycleRef {
  id: string;
  name?: string;
}

// 对象上的一个工作流
export interface DebugWorkflowRef {
  id: string;
  name: string;
  code?: string;
  configId?: string;
}

// 指向该对象的业务菜单
export interface DebugMenuRef {
  id: string;
  name: string;
  code?: string;
  path: string;
  /** 从根到本节点的菜单名序列（菜单树里只有名称，用它消歧） */
  parentNames?: string[];
}

// 表格视图（平台的「视图设置」编辑的就是它）
export interface DebugViewRef {
  id: string;
  name?: string;
  code?: string;
  /** true = 页面或菜单给出的视图；false = 回落到对象默认视图 */
  bound?: boolean;
  /** 这个 id 从哪来：page=页面正在用、menu=菜单行、default=默认视图 */
  source?: 'page' | 'menu' | 'default';
}

// 调试跳转的一个候选格
export interface DebugTarget {
  kind: string;
  title: string;
  subtitle: string;
  hint?: string;
  href: string | null;
  /** 左侧色条颜色 */
  accent: string;
  /** href 为 null 时展示的原因 */
  disabledReason?: string;
  subview?: 'workflows';
}

// 当前业务页可跳转目标
export interface DebugLinks {
  object: DebugObjectRef;
  lifecycle: DebugLifecycleRef | null;
  targets: DebugTarget[];
  /** 当前菜单的表格视图；拿不到视图 id 时为 null */
  view: DebugViewRef | null;
  /** 当前页所在的菜单（菜单设置定位用）；管理端页面没有 mid 时为 null */
  menu?: DebugMenuRef | null;
}

// 保存结果（含被丢弃原因）
export interface FavoritesSaveResult {
  items: FavoriteItem[];
  /** 名称/路径为空或路径不合法而被忽略的条数 */
  skipped: number;
  /** 路径重复而被合并的条数（保留第一次出现的） */
  duplicates: number;
  /** 超出上限而被截掉的条数 */
  truncated: number;
}

export type { Result };

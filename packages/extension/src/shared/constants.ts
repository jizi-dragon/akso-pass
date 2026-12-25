// 版本号与存储键常量
export const EXT_VERSION = '4.9.21';
export const IDB_NAME = 'sessionbox-reborn';
export const IDB_VERSION = 2;
export const IDB_STORE_SESSIONS = 'sessions';
export const IDB_STORE_ACCOUNTS = 'accounts';

// session 存储键
export const SESSION_KEYS = {
  sessionTabBindings: 'sb:tabBindings',
  pendingAutoLogins: 'sb:pendingAutoLogins',
  /** 并行账号的 tabId ↔ accountId 绑定表 */
  parTabBindings: 'ql:parTabBindings',
  parTokens: 'ql:parTokens',
  /** 等待钉钉整页授权回调的绑定流程（MV3 service worker 重启后也不能丢） */
  dingtalkBind: 'ql:dingtalkBindPending',
} as const;

/** 存在chrome.storage.local中的站点清单键 */
export const LOCAL_KEYS = {
  siteGrants: 'sb:siteGrants',
  blockedHosts: 'ql:blockedHosts',
  parallelTab: 'ql:parallelTab',
  hiddenHosts: 'ql:hiddenHosts',
  /** 记忆的盒子清单（空盒子也保留；缺省「默认盒子」不入库） */
  boxList: 'ql:boxes',
  /** 默认盒子的自定义名称（未归盒账号的归宿；缺省「默认盒子」） */
  defaultBox: 'ql:defaultBox',
  /** 被禁用的盒子名单（轮盘跳过切换；空默认盒自动禁用） */
  disabledBoxes: 'ql:disabledBoxes',
  boxDetails: 'ql:boxDetails',
  siteSchemes: 'ql:siteSchemes',
  favorites: 'ql:favorites',
  forensics: 'ql:forensics',
  logPersist: 'ql:log',
  cloudAuth: 'ql:cloudAuth',
  /** 旧版自更新检查遗留的状态键名（仅用于升级清理） */
  legacyUpdateState: 'ql:updateState',
  /** 自更新：云端清单快照、上次检查时间与错误（不含凭据） */
  updateState: 'ql:selfUpdateState',
  usageStats: 'ql:usageStats',
} as const;

//      这次漏的是**源码注释**里的说明文字，第四处的变体。

// 常用页面默认书签
export const DEFAULT_FAVORITES: ReadonlyArray<{ name: string; path: string }> = [
  { name: '用户管理', path: '/admin/user-mgmt/users/list' },
  { name: '角色列表', path: '/admin/user-mgmt/role-mgmt/list' },
  { name: '工作流', path: '/admin/config/workflow' },
  { name: '菜单', path: '/admin/config/menu-mgmt?__edit=2' },
  { name: '视图', path: '/admin/config/view-management' },
  { name: 'TraceLog', path: '/admin/secret-page/trace-log' },
];

// 常用页面书签上限
export const FAVORITES_MAX = 60;

// 翻译链路消息协议
export const TRANSLATE_MESSAGE = {
  request: 'ql:translateRequest',
  testDeepseek: 'ql:deepseekTest',
  hotkey: 'ql:translateHotkey',
} as const;

// 翻译命令名
export const TRANSLATE_COMMAND = 'translate-input';

/** 翻译次数统计在 `storage.local` 里的键 */
export const TRANSLATION_STATS_KEY = 'ql:translateStats';

// 翻译历史存储键
export const TRANSLATION_HISTORY_KEY = 'ql:translateHistory';

/** 翻译历史最多保留多少条（面板只展示最近 20 条） */
export const TRANSLATION_HISTORY_MAX = 100;

// 页面内翻译 UI 元素 id
export const TRANSLATE_UI_ID = {
  icon: 'ql_translate_icon',
  toast: 'ql_translate_toast',
} as const;

/** background 向内容脚本下发的消息 type */
export const CONTENT_MESSAGE = {
  setTitle: 'sb:setTitle',
  autoLogin: 'sb:autoLogin',
  autoLoginRequest: 'sb:autoLoginRequest',
  autoLoginEvent: 'sb:autoLoginEvent',
  bridgeUp: 'ql:bridgeUp',
  /** background → ISOLATED 桥（下行） */
  bridgeDown: 'ql:bridgeDown',
} as const;

// 调试热键消息名
export const DEBUG_HOTKEY_MESSAGE = 'ql:debugHotkey';

// postMessage source 标识
export const WINDOW_CHANNEL = {
  pageToBridge: 'QL_PAGE_TO_BRIDGE',
  bridgeToPage: 'QL_BRIDGE_TO_PAGE',
} as const;

// 需隔离并上报的共享键
export const SHIELD_WATCH_KEYS = ['__auth_token__', '__auth_user__', '__device_fp__'] as const;

// 虚拟 Cookie 袋存储键
export const SHIELD_COOKIE_BAG_KEY = '__ql_cookies__';

// 截图链路消息协议
export const SHOT_MESSAGE = {
  start: 'ql:shotStart',
  /** background → content：停止录制 */
  stop: 'ql:shotStop',
  event: 'ql:shotEvent',
  progress: 'ql:shotProgress',
  stopped: 'ql:shotStopped',
} as const;

// 录制中状态存储键
export const SHOT_ACTIVE_KEY = 'ql:shotActive';

// 截图独立 IDB 名
export const SHOT_DB_NAME = 'akso-pass-shots';
export const SHOT_DB_VERSION = 1;
export const SHOT_STORE_SESSIONS = 'sessions';
export const SHOT_STORE_STEPS = 'steps';

// 单次录制最大帧数
export const SHOT_MAX_STEPS = 300;

// 截图最长边（px）
export const SHOT_MAX_EDGE = 1600;

/** 新会话默认配色（蓝白主题内的强调色轮换） */
export const SESSION_COLORS = [
  '#1E6FFF',
  '#0FA3B1',
  '#7C5CFF',
  '#FF7A1A',
  '#22C55E',
] as const;

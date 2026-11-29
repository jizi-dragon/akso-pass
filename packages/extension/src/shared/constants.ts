// 版本号与存储键常量
export const EXT_VERSION = '4.6.8';
export const IDB_NAME = 'sessionbox-reborn';
export const IDB_VERSION = 2;
export const IDB_STORE_SESSIONS = 'sessions';
export const IDB_STORE_ACCOUNTS = 'accounts';

export const SESSION_KEYS = {
  sessionTabBindings: 'sb:tabBindings',
  pendingAutoLogins: 'sb:pendingAutoLogins',
  /** 并行账号的 tabId ↔ accountId 绑定表 */
  parTabBindings: 'ql:parTabBindings',
  parTokens: 'ql:parTokens',
} as const;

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
  updateState: 'ql:updateState',
} as const;

//      这次漏的是**源码注释**里的说明文字，第四处的变体。

export const DEFAULT_FAVORITES: ReadonlyArray<{ name: string; path: string }> = [
  { name: '用户管理', path: '/admin/user-mgmt/users/list' },
  { name: '角色列表', path: '/admin/user-mgmt/role-mgmt/list' },
  { name: '工作流', path: '/admin/config/workflow' },
  { name: '菜单', path: '/admin/config/menu-mgmt?__edit=2' },
  { name: '视图', path: '/admin/config/view-management' },
  { name: 'TraceLog', path: '/admin/secret-page/trace-log' },
];

export const FAVORITES_MAX = 60;

export const TRANSLATE_MESSAGE = {
  request: 'ql:translateRequest',
  testDeepseek: 'ql:deepseekTest',
  hotkey: 'ql:translateHotkey',
} as const;

export const TRANSLATE_COMMAND = 'translate-input';

/** 翻译次数统计在 `storage.local` 里的键 */
export const TRANSLATION_STATS_KEY = 'ql:translateStats';

export const TRANSLATION_HISTORY_KEY = 'ql:translateHistory';

/** 翻译历史最多保留多少条（面板只展示最近 20 条） */
export const TRANSLATION_HISTORY_MAX = 100;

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

export const DEBUG_HOTKEY_MESSAGE = 'ql:debugHotkey';

export const WINDOW_CHANNEL = {
  pageToBridge: 'QL_PAGE_TO_BRIDGE',
  bridgeToPage: 'QL_BRIDGE_TO_PAGE',
} as const;

export const SHIELD_WATCH_KEYS = ['__auth_token__', '__auth_user__', '__device_fp__'] as const;

export const SHIELD_COOKIE_BAG_KEY = '__ql_cookies__';

export function shieldNsPrefix(accountId: string): string {
  return `__ql_ns_${accountId}__`;
}

export const SHOT_MESSAGE = {
  start: 'ql:shotStart',
  /** background → content：停止录制 */
  stop: 'ql:shotStop',
  event: 'ql:shotEvent',
  progress: 'ql:shotProgress',
  stopped: 'ql:shotStopped',
} as const;

export const SHOT_ACTIVE_KEY = 'ql:shotActive';

export const SHOT_DB_NAME = 'akso-pass-shots';
export const SHOT_DB_VERSION = 1;
export const SHOT_STORE_SESSIONS = 'sessions';
export const SHOT_STORE_STEPS = 'steps';

export const SHOT_MAX_STEPS = 300;

export const SHOT_MAX_EDGE = 1600;

/** 新会话默认配色（蓝白主题内的强调色轮换） */
export const SESSION_COLORS = [
  '#1E6FFF',
  '#0FA3B1',
  '#7C5CFF',
  '#FF7A1A',
  '#22C55E',
] as const;

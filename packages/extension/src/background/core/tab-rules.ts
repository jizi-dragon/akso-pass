// DNR 会话规则管理

/** AUTH 规则 id 区间 */
import { getLogger } from '../../shared/log';
import { redact } from '../../shared/redact';
import { appendRing } from './ring-write';
import { stampLocal } from '../../shared/time';

const AUTH_BASE = 100_000;
/** COOKIE 规则 id 区间 */
const COOKIE_BASE = 200_000;

interface RuleMeta {
  authId?: number;
  cookieId?: number;
  cookieNavId?: number;
  cookieSubId?: number;
  token: string | null;
  cookieValue: string | null;
  cookieScheme?: 'http' | 'https';
  scheme?: 'http' | 'https';
}

const installed = new Map<number, RuleMeta>();

// 最近一次装规则失败的原因（写进最终判据，避免只看到「未装上」却不知道为什么）
let lastRuleError: string | null = null;

// 本模块 logger
const log = getLogger('tab-rules');

// 诊断埋点（共用 ql:diag 环）
async function diag(msg: string): Promise<void> {
  appendRing('ql:diag', 60, redact(`${stampLocal()} ${msg}`));
}

let nextAuthId = AUTH_BASE;
let nextCookieId = COOKIE_BASE;

const ALL_MATCH_TYPES: chrome.declarativeNetRequest.ResourceType[] = [
  'main_frame',
  'sub_frame',
  'xmlhttprequest',
  'websocket',
  'script',
  'stylesheet',
  'image',
  'font',
  'media',
  'object',
  'ping',
  'csp_report',
  'other',
] as chrome.declarativeNetRequest.ResourceType[];

// COOKIE 回放·导航条资源类型
const COOKIE_NAV_TYPES: chrome.declarativeNetRequest.ResourceType[] = [
  'main_frame',
  'other',
] as chrome.declarativeNetRequest.ResourceType[];

// COOKIE 回放·子资源条类型
const COOKIE_SUB_TYPES = ALL_MATCH_TYPES.filter((t) => !COOKIE_NAV_TYPES.includes(t));

// Authorization 规则的资源类型
const AUTH_MATCH_TYPES: chrome.declarativeNetRequest.ResourceType[] = [
  'main_frame',
  'sub_frame',
  'xmlhttprequest',
  'websocket',
  'other',
] as chrome.declarativeNetRequest.ResourceType[];

function asRule(raw: unknown): chrome.declarativeNetRequest.Rule {
  return raw as unknown as chrome.declarativeNetRequest.Rule;
}

// 常见二级后缀集合
const MULTI_LABEL_SUFFIXES = new Set([
  'co.uk', 'org.uk', 'me.uk', 'ltd.uk', 'plc.uk', 'ac.uk', 'gov.uk', 'nhs.uk', 'police.uk', 'sch.uk',
  'com.cn', 'net.cn', 'org.cn', 'gov.cn', 'edu.cn', 'ac.cn',
  'com.au', 'net.au', 'org.au', 'edu.au', 'gov.au', 'id.au',
  'co.jp', 'ne.jp', 'or.jp', 'ac.jp', 'go.jp', 'ed.jp',
  'co.kr', 'or.kr', 'ne.kr', 'go.kr', 'ac.kr',
  'com.br', 'net.br', 'org.br', 'gov.br', 'edu.br',
  'com.mx', 'org.mx', 'gob.mx', 'edu.mx',
  'co.in', 'net.in', 'org.in', 'gov.in', 'ac.in',
  'co.nz', 'net.nz', 'org.nz', 'govt.nz', 'ac.nz',
  'co.za', 'org.za', 'gov.za', 'ac.za',
  'com.sg', 'net.sg', 'org.sg', 'gov.sg', 'edu.sg',
  'com.hk', 'net.hk', 'org.hk', 'gov.hk', 'edu.hk',
  'com.tw', 'net.tw', 'org.tw', 'gov.tw', 'edu.tw',
  'com.tr', 'net.tr', 'org.tr', 'gov.tr', 'edu.tr',
  'com.my', 'net.my', 'org.my', 'gov.my', 'edu.my',
  'co.id', 'or.id', 'go.id', 'ac.id', 'web.id',
  'com.vn', 'net.vn', 'org.vn', 'gov.vn', 'edu.vn',
  'com.ar', 'net.ar', 'org.ar', 'gov.ar', 'edu.ar',
  'com.co', 'net.co', 'org.co', 'gov.co', 'edu.co',
  'com.pe', 'org.pe', 'gob.pe', 'edu.pe',
  'com.sa', 'net.sa', 'org.sa', 'gov.sa', 'edu.sa',
  'com.eg', 'net.eg', 'org.eg', 'gov.eg', 'edu.eg',
  'co.il', 'org.il', 'gov.il', 'ac.il',
  'com.ua', 'net.ua', 'org.ua', 'gov.ua', 'edu.ua',
  'com.pl', 'net.pl', 'org.pl', 'gov.pl', 'edu.pl',
  'com.ru', 'net.ru', 'org.ru', 'msk.ru', 'spb.ru',
]);

// 托管平台后缀（公共租户域）
const HOSTING_SUFFIXES = [
  'github.io', 'gitlab.io', 'gitee.io', 'herokuapp.com', 'appspot.com', 'cloudfront.net',
  'azurewebsites.net', 'netlify.app', 'vercel.app', 'pages.dev', 'workers.dev', 'web.app',
  'firebaseapp.com', 's3.amazonaws.com', 'r2.dev', 'deno.dev', 'fly.dev', 'onrender.com',
  'glitch.me', 'repl.co', 'surge.sh', 'now.sh',
];

// 取 DNR 语义下的父域
export function parentDomainOf(host: string): string {
  const parts = host.split('.');
  if (parts.length > 2 && parts.every((p) => /^\d+$/.test(p))) {
    return host;
  }
  const lower = host.toLowerCase();
  if (HOSTING_SUFFIXES.some((s) => lower === s || lower.endsWith(`.${s}`))) {
    return host;
  }
  if (parts.length <= 2) {
    return host;
  }
  const last2 = parts.slice(-2).join('.').toLowerCase();
  if (MULTI_LABEL_SUFFIXES.has(last2)) {
    return parts.length > 3 ? parts.slice(-3).join('.') : host;
  }
  return parts.slice(-2).join('.');
}

// 剥掉 host 的端口
export function hostNoPortOf(host: string): string {
  const idx = host.indexOf(':');
  return idx >= 0 ? host.slice(0, idx) : host;
}

function buildAuthRule(
  ruleId: number,
  host: string,
  tabId: number,
  token: string,
  scheme?: 'http' | 'https',
): chrome.declarativeNetRequest.Rule {
  return asRule({
    id: ruleId,
    priority: 1,
    action: {
      type: 'modifyHeaders',
      requestHeaders: [{ header: 'Authorization', operation: 'set', value: `Bearer ${token}` }],
    },
    condition: {
      //
      //   正则本身只锚 scheme，不重复写 host。
      ...(scheme === 'https' ? { regexFilter: '^https://' } : {}),
      //   无 Bearer 的子框架会被服务端当匿名拒入）；
      //   token 多送进几个日志。
      resourceTypes: AUTH_MATCH_TYPES,
      requestDomains: [hostNoPortOf(host), parentDomainOf(hostNoPortOf(host))],
      //
      //   状态变更请求，且请求在服务端看是"账号本人"）。
      //     Bearer 仍在，不会因这条收窄而掉登录。
      initiatorDomains: [hostNoPortOf(host)],
      tabIds: [tabId],
    },
  });
}

// 构造 COOKIE 规则
function buildCookieRule(
  ruleId: number,
  host: string,
  tabId: number,
  cookieHeader: string | null,
  kind: 'strip' | 'nav' | 'sub' = 'strip',
  scheme?: 'http' | 'https',
): chrome.declarativeNetRequest.Rule {
  return asRule({
    id: ruleId,
    priority: kind === 'strip' ? 1 : 2,
    action: {
      type: 'modifyHeaders',
      requestHeaders: [
        cookieHeader
          ? { header: 'Cookie', operation: 'set', value: cookieHeader }
          : { header: 'Cookie', operation: 'remove' },
      ],
    },
    condition: {
      // nav/sub：只覆盖各自那一半（见上方分层说明）。
      resourceTypes: kind === 'strip'
        ? ALL_MATCH_TYPES
        : kind === 'nav' ? COOKIE_NAV_TYPES : COOKIE_SUB_TYPES,
      requestDomains: [hostNoPortOf(host), parentDomainOf(hostNoPortOf(host))],
      ...(kind === 'sub' ? { initiatorDomains: [hostNoPortOf(host)] } : {}),
      ...(kind !== 'strip' && scheme === 'https' ? { regexFilter: '^https://' } : {}),
      tabIds: [tabId],
    },
  });
}

// 记账里仍有效的规则 id
function trackedRuleIds(): Set<number> {
  const ids = new Set<number>();
  for (const m of installed.values()) {
    for (const id of [m.authId, m.cookieId, m.cookieNavId, m.cookieSubId]) {
      if (id !== undefined) ids.add(id);
    }
  }
  return ids;
}

// 读浏览器现存的 session 规则
async function readSessionRules(): Promise<chrome.declarativeNetRequest.Rule[] | null> {
  let existing: chrome.declarativeNetRequest.Rule[];
  try {
    existing = await chrome.declarativeNetRequest.getSessionRules();
  } catch (e) {
    log.error('getSessionRules 失败 ⇒ 孤儿规则无法清理、且规则 id 将从 %d 重新分配（会撞上旧规则，'
      + '整批 updateSessionRules 可能被拒）：%s', AUTH_BASE, e instanceof Error ? e.message : String(e));
    return null;
  }
  return existing;
}

// 摘掉本页签的陈旧规则
async function dropStaleRules(tabId: number): Promise<number> {
  const existing = await readSessionRules();
  if (!existing) {
    void diag('撞车自愈：读 session 规则失败 ⇒ 只能换号重试');
    return 0;
  }
  const known = trackedRuleIds();
  const stale = existing
    .filter((r) => r.id >= AUTH_BASE
      && !known.has(r.id)
      && (r.condition.tabIds ?? []).includes(tabId))
    .map((r) => r.id);
  if (!stale.length) {
    return 0;
  }
  try {
    await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: stale });
    return stale.length;
  } catch (e) {
    log.error('摘除陈旧规则**失败** ids=%s：%s',
      stale.join(','), e instanceof Error ? e.message : String(e));
    return 0;
  }
}

// 把规则 id 计数器推到现有之后
async function bumpCountersPastExisting(): Promise<boolean> {
  const existing = await readSessionRules();
  if (!existing) {
    void diag('撞车兜底：读 session 规则失败 ⇒ 换号也无从下手');
    return false;
  }
  nextAuthId = Math.max(nextAuthId, AUTH_BASE,
    ...existing.filter((r) => r.id >= AUTH_BASE && r.id < COOKIE_BASE).map((r) => r.id + 1));
  nextCookieId = Math.max(nextCookieId, COOKIE_BASE,
    ...existing.filter((r) => r.id >= COOKIE_BASE).map((r) => r.id + 1));
  return true;
}

// 装单条规则并返回实际 id
async function addOne(
  build: (id: number) => chrome.declarativeNetRequest.Rule,
  kind: 'auth' | 'cookie',
  tabId: number,
): Promise<number | null> {
  const alloc = (): number => (kind === 'auth' ? nextAuthId++ : nextCookieId++);
  let id = alloc();
  for (let attempt = 0; attempt < 3; attempt++) {
    const rule = build(id);
    try {
      await chrome.declarativeNetRequest.updateSessionRules({ addRules: [rule] });
      lastRuleError = null;
      log.debug('addRule #%d 装上（%s）', rule.id, rule.condition?.tabIds?.join(',') ?? '-');
      return id;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      lastRuleError = msg;
      if (!/unique ID/i.test(msg)) {
        // ★ 失败同时走两条：`diag()`（进诊断包的人读文本）
        //     而当时唯一的信号就是这一行 —— 它必须显眼。
        log.error('addRule #%d **失败**：%s', id, msg);
        void diag(`addRule #${id} 失败：${msg}`);
        return null;
      }
      const swept = attempt === 0 ? await dropStaleRules(tabId) : 0;
      const bumped = swept > 0 ? true : await bumpCountersPastExisting();
      log.warn('addRule #%d 撞车（%s）：摘陈旧 %d 条 / 计数器推后 %s，换号重试',
        id, msg, swept, bumped ? '成功' : '失败');
      void diag(`addRule #${id} 撞车（${msg}）：摘陈旧 ${swept} 条 / 计数器推后 ${bumped ? '成功' : '失败'}`);
      if (!bumped) {
        log.error('addRule #%d **失败**：%s（撞车后无法换号）', id, msg);
        return null;
      }
      id = alloc();
    }
  }
  log.error('addRule 连续撞车 3 次仍装不上（tab=%d kind=%s）⇒ 该页签网络平面不完整', tabId, kind);
  return null;
}

export const tabRules = {
  async applyBinding(
    host: string,
    tabId: number,
    token: string | null,
    cookieHeader?: string | null,
    scheme?: 'http' | 'https',
  ): Promise<void> {
    const wanted = cookieHeader ?? null;
    const meta: RuleMeta = installed.get(tabId) ?? { token: null, cookieValue: null };

    const removes: number[] = [];

    //   所以这里只清 authId，不动 cookieId。
    if (meta.scheme !== scheme && meta.authId !== undefined) {
      removes.push(meta.authId);
      meta.authId = undefined;
      meta.token = null;
    }

    if (meta.cookieId === undefined) {
      // 取 addOne 分配的规则 id
      const installedId = await addOne((ruleId) => buildCookieRule(ruleId, host, tabId, null, 'strip'), 'cookie', tabId);
      if (installedId !== null) {
        meta.cookieId = installedId;
      }
    }

    // 或从回放切到剥离，都要把两条旧 set 规则摘掉重装。
    if (wanted === null) {
      if (meta.cookieNavId !== undefined) {
        removes.push(meta.cookieNavId);
        meta.cookieNavId = undefined;
      }
      if (meta.cookieSubId !== undefined) {
        removes.push(meta.cookieSubId);
        meta.cookieSubId = undefined;
      }
      meta.cookieValue = null;
      meta.cookieScheme = scheme;
    } else if (
      meta.cookieValue !== wanted
      || meta.cookieScheme !== scheme
      || meta.cookieNavId === undefined
      || meta.cookieSubId === undefined
    ) {
      if (meta.cookieNavId !== undefined) {
        removes.push(meta.cookieNavId);
        meta.cookieNavId = undefined;
      }
      if (meta.cookieSubId !== undefined) {
        removes.push(meta.cookieSubId);
        meta.cookieSubId = undefined;
      }
      const navInstalled = await addOne((navId) => buildCookieRule(navId, host, tabId, wanted, 'nav', scheme), 'cookie', tabId);
      if (navInstalled !== null) {
        meta.cookieNavId = navInstalled;
      }
      const subInstalled = await addOne((subId) => buildCookieRule(subId, host, tabId, wanted, 'sub', scheme), 'cookie', tabId);
      if (subInstalled !== null) {
        meta.cookieSubId = subInstalled;
      }
      meta.cookieValue = navInstalled !== null && subInstalled !== null ? wanted : null;
      meta.cookieScheme = scheme;
    }

    // AUTH 规则
    if (token === null) {
      if (meta.authId !== undefined) {
        removes.push(meta.authId);
        meta.authId = undefined;
      }
      meta.token = null;
    } else if (meta.token !== token) {
      if (meta.authId !== undefined) {
        removes.push(meta.authId);
        meta.authId = undefined;
      }
      const authInstalled = await addOne((ruleId) => buildAuthRule(ruleId, host, tabId, token, scheme), 'auth', tabId);
      if (authInstalled !== null) {
        meta.authId = authInstalled;
        meta.token = token;
      }
    }
    meta.scheme = scheme;

    if (removes.length) {
      try {
        await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: removes });
      } catch (e) {
        //   而移除失败会让**本该失效的旧规则继续生效** ——
        //   表现是"已经切了账号/已解绑，但请求还带着上一个账号的头"。
        log.error('移除规则**失败** ids=%s：%s',
          removes.join(','), e instanceof Error ? e.message : String(e));
        void diag(`updateRules 移除失败 ids=${removes.join(',')}：${e instanceof Error ? e.message : String(e)}`);
      }
    }
    installed.set(tabId, meta);
    //
    //     平台照样能打开，只是**以错误的身份**在跑。
    const authApplied = meta.authId !== undefined;
    // 判断回放规则是否装齐
    const cookieApplied = meta.cookieId !== undefined
      && (wanted === null || (meta.cookieNavId !== undefined && meta.cookieSubId !== undefined));
    log.debug('applyBinding tab=%d token=%s cookie=%s → cookieId=%s navId=%s subId=%s authId=%s',
      tabId,
      token ? '有' : '无',
      wanted ? `回放${wanted.length}B` : '剥离',
      meta.cookieId ?? '-',
      meta.cookieNavId ?? '-',
      meta.cookieSubId ?? '-',
      meta.authId ?? '-');
    if (token !== null && !authApplied) {
      log.error('applyBinding tab=%d 有 token 但 AUTH 规则**未装上** ⇒ 页签将以错误身份请求',
        tabId);
    }
    if (!cookieApplied) {
      log.error(
        'applyBinding tab=%d COOKIE 规则**未装上** ⇒ 网络平面不完整（%s；cookieId=%s navId=%s subId=%s；最近失败：%s）',
        tabId,
        wanted ? '应回放但未回放' : '应剥离但未剥离',
        meta.cookieId ?? '-',
        meta.cookieNavId ?? '-',
        meta.cookieSubId ?? '-',
        lastRuleError ?? '-',
      );
      void diag(
        `COOKIE 未装上 tab=${tabId} cookieId=${meta.cookieId ?? '-'} navId=${meta.cookieNavId ?? '-'} subId=${meta.cookieSubId ?? '-'} err=${lastRuleError ?? '-'}`,
      );
    }
    void diag(
      `applyBinding tab=${tabId} token=${token ? '有' : '无'} cookie=${wanted ? `回放${wanted.length}B` : '剥离'} cookieId=${meta.cookieId ?? '-'} navId=${meta.cookieNavId ?? '-'} subId=${meta.cookieSubId ?? '-'} authId=${meta.authId ?? '-'}`,
    );
  },

  /** 标签关闭 / 解绑：摘除其全部规则 */
  async clearTab(tabId: number): Promise<void> {
    const meta = installed.get(tabId);
    if (!meta) {
      return;
    }
    const removes: number[] = [];
    if (meta.cookieId !== undefined) {
      removes.push(meta.cookieId);
    }
    if (meta.cookieNavId !== undefined) {
      removes.push(meta.cookieNavId);
    }
    if (meta.cookieSubId !== undefined) {
      removes.push(meta.cookieSubId);
    }
    if (meta.authId !== undefined) {
      removes.push(meta.authId);
    }
    try {
      if (removes.length) {
        await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: removes });
      }
    } catch {
      // 忽略
    }
    installed.delete(tabId);
    void diag(`clearTab tab=${tabId} del=${removes.length}`);
  },

  async restore(persisted: Map<number, {
    host: string;
    token: string | null;
    cookie?: string | null;
    scheme?: 'http' | 'https';
  }>): Promise<void> {
    //   （只留一条，措辞统一）。
    const existing = (await readSessionRules()) ?? [];

    //
    const ours = existing.filter((r) => r.id >= AUTH_BASE);
    let swept = false;
    if (ours.length) {
      try {
        await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: ours.map((r) => r.id) });
        swept = true;
        void diag(`tabRules.restore 摘除旧规则 ${ours.length} 条（重建，避免叠加）`);
      } catch (e) {
        log.error('restore 摘除旧规则**失败**（%d 条）⇒ 本轮只能叠加重建：%s',
          ours.length, e instanceof Error ? e.message : String(e));
        void diag(`tabRules.restore 摘除旧规则失败：${e instanceof Error ? e.message : String(e)}`);
      }
    }
    const kept = swept ? existing.filter((r) => r.id < AUTH_BASE) : existing;

    // 清理不在记账里的孤儿规则
    const desiredTabs = new Set(persisted.keys());
    const removals: number[] = [];
    for (const rule of kept) {
      const inOurs = rule.id >= AUTH_BASE;
      const orphans = (rule.condition.tabIds ?? []).every((t) => !desiredTabs.has(t));
      if (inOurs && orphans) {
        removals.push(rule.id);
      }
    }
    if (removals.length) {
      try {
        await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: removals });
      } catch {
        // 忽略
      }
    }

    nextAuthId = Math.max(
      AUTH_BASE,
      ...kept.filter((r) => r.id >= AUTH_BASE && r.id < COOKIE_BASE).map((r) => r.id + 1),
      AUTH_BASE,
    );
    nextCookieId = Math.max(
      COOKIE_BASE,
      ...kept.filter((r) => r.id >= COOKIE_BASE).map((r) => r.id + 1),
      COOKIE_BASE,
    );

    installed.clear();
    for (const [tabId, info] of persisted) {
      await this.applyBinding(info.host, tabId, info.token ?? null, info.cookie ?? null, info.scheme);
    }
    void diag(`tabRules.restore persisted=${persisted.size}`);
  },

  /** 诊断用内部状态快照（经 ql.diag 消息暴露给台架） */
  debugState(): Record<string, unknown> {
    return {
      installed: Array.from(installed.entries()).map(([t, m]) => ({
        t,
        authId: m.authId ?? null,
        cookieId: m.cookieId ?? null,
        cookieNavId: m.cookieNavId ?? null,
        cookieSubId: m.cookieSubId ?? null,
        token: m.token ? '有' : '无',
        cookie: m.cookieValue ? `回放${m.cookieValue.length}B` : '剥离',
      })),
      nextAuthId,
      nextCookieId,
    };
  },
};

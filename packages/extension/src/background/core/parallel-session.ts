// 账号页签的会话管理

import { CONTENT_MESSAGE, LOCAL_KEYS, SESSION_KEYS } from '../../shared/constants';
import type { Scheme } from './site-auth';
import type {
  BridgeDownPayload,
  BridgeSender,
  BridgeUpPayload,
  ParallelAccount,
  SiteKind,
} from '../../shared/types';
import { setTabTitle } from '../tabs/tab-title';
import { parallelStore, resolveAccountPlaintext } from './parallel-store';
import { tabRules, parentDomainOf, hostNoPortOf } from './tab-rules';
import { redact, redactDetail } from '../../shared/redact';
import { getLogger } from '../../shared/log';
import { stampLocal } from '../../shared/time';
import { appendRing } from './ring-write';

// 本模块 logger（热路径）
const log = getLogger('parallel-session');

interface ParBinding {
  accountId: string;
  host: string;
  scheme?: 'http' | 'https';
  adopted?: boolean;
}

interface TokenSnapshot {
  token?: string;
  authUser?: string;
  deviceFp?: string;
  cookies?: { name: string; value: string }[];
}

const bindings = new Map<number, ParBinding>();
// 亲子继承候选（授权前不动作）
const pendingAdoptions = new Map<number, { accountId: string; host: string; expires: number }>();
const PENDING_ADOPT_TTL = 30_000;
// 继承页签落登录页的重来额度
const loginGrace = new Map<number, number>();
const LOGIN_GRACE_LIMIT = 2;
// 新页签亲缘待判窗口
const adoptProbe = new Map<number, { openerId: number; at: number }>();
// 站点开窗证据：新页签→来源
const pageOpenTargets = new Map<number, number>();
// 判断页签是否正在导航
function isNavigating(tab: chrome.tabs.Tab): boolean {
  const pending = (tab.pendingUrl || '').trim();
  const current = (tab.url || '').trim();
  return Boolean(pending) && pending !== current;
}
// 亲缘待判窗口毫秒数
const ADOPT_PROBE_DELAY = 40;
/** 待判表兜底 TTL：页签被立刻关掉、或事件没来时靠它清 */
const ADOPT_PROBE_TTL = 10_000;
// 冷启动门：等 restore 完成
let readyPromise: Promise<void> | undefined;
const tokens = new Map<string, TokenSnapshot>();
/** 授权健康缓存：host→是否可执行（已授权且未被手动停用） */
const enforcement = new Map<string, boolean>();
// MAIN 壳 Cookie 袋键名
const COOKIE_BAG_KEY = '__ql_cookies__';

// 诊断埋点写 ql:diag 环
async function diag(msg: string): Promise<void> {
  // ★ 落盘前强制打码（见 `forensics` 的说明）。
  appendRing('ql:diag', 60, redact(`${stampLocal()} ${msg}`));
}

// 登录失败现场取证写 ql:forensics
export async function forensics(ev: string, detail: Record<string, unknown> = {}): Promise<void> {
  appendRing(LOCAL_KEYS.forensics, 120, {
    t: Date.now(),
    ev: redact(ev),
    ...(redactDetail(detail) as Record<string, unknown>),
  });
}

async function readBlockedHosts(): Promise<Set<string>> {
  const stored = await chrome.storage.local.get(LOCAL_KEYS.blockedHosts);
  return new Set((stored[LOCAL_KEYS.blockedHosts] as string[] | undefined) ?? []);
}

// 判断 host 网络平面是否可执行
async function isEnforceable(host: string): Promise<boolean> {
  const cached = enforcement.get(host);
  if (cached !== undefined) {
    //
    // 请求判定**上都会被调用 ⇒ 这是个**热路径**。
    //
    // 而写它的有 45 个调用点。也就是说 ——
    // 会在几秒内被这一类"缓存命中"刷出缓冲。**
    //
    // ⇒ 分工是有意的，不是顺手：
    //   | 通道 | 存储 | 用途 |
    //   |---|---|---|
    //
    log.debug('isEnforceable(%s) → 缓存 %s', host, cached);
    return cached;
  }
  const blocked = await readBlockedHosts();
  if (blocked.has(host)) {
    enforcement.set(host, false);
    void diag(`isEnforceable(${host}) → false（本地停用名单）`);
    return false;
  }
  let granted = false;
  try {
    granted = await chrome.permissions.contains({ origins: [`*://${host}/*`] });
  } catch {
    granted = false;
  }
  // 更宽泛的通配授权也算可用
  if (!granted) {
    try {
      granted = await chrome.permissions.contains({ origins: ['*://*/*'] });
    } catch {
      granted = false;
    }
  }
  enforcement.set(host, granted);
  void diag(`isEnforceable(${host}) → ${granted}（permissions.contains 实查）`);
  return granted;
}

/** 强制刷新授权缓存（授权增撤后调用） */
export function invalidateEnforcementCache(): void {
  enforcement.clear();
}

// 预热授权健康缓存
export async function warmEnforcementCache(hosts: string[]): Promise<void> {
  await Promise.all([...new Set(hosts)].map((h) => isEnforceable(h).catch(() => undefined)));
}

async function readState(): Promise<void> {
  const [bindStored, tokenStored] = await Promise.all([
    chrome.storage.session.get(SESSION_KEYS.parTabBindings),
    chrome.storage.session.get(SESSION_KEYS.parTokens),
  ]);
  bindings.clear();
  const bindMap = bindStored[SESSION_KEYS.parTabBindings] as Record<string, ParBinding> | undefined;
  if (bindMap) {
    for (const [tabId, b] of Object.entries(bindMap)) {
      bindings.set(Number(tabId), b);
    }
  }
  tokens.clear();
  const tokenMap = tokenStored[SESSION_KEYS.parTokens] as Record<string, TokenSnapshot> | undefined;
  if (tokenMap) {
    for (const [id, t] of Object.entries(tokenMap)) {
      tokens.set(id, t);
    }
  }
}

async function persistBindings(): Promise<void> {
  const map: Record<string, ParBinding> = {};
  for (const [tabId, b] of bindings) {
    map[String(tabId)] = b;
  }
  await chrome.storage.session.set({ [SESSION_KEYS.parTabBindings]: map });
}

async function persistTokens(): Promise<void> {
  const map: Record<string, TokenSnapshot> = {};
  for (const [id, t] of tokens) {
    map[id] = t;
  }
  await chrome.storage.session.set({ [SESSION_KEYS.parTokens]: map });
}

// 标题 + 页签标记一起下发（标记决定 favicon 颜色，见 content/title-hook.ts）
async function applyTitle(
  tabId: number,
  account: { tabName: string; siteKind?: SiteKind | '' },
): Promise<void> {
  const tabName = account.tabName;
  await setTabTitle(tabId, tabName);
  try {
    await chrome.tabs.sendMessage(tabId, {
      type: CONTENT_MESSAGE.setTitle,
      alias: tabName,
      // ★ 显式下发（含空串）：空串表示"用户清掉了标记 ⇒ 把图标还原"
      siteKind: account.siteKind ?? '',
    });
  } catch {
  }
}

// 按 tabId 缓存待登录凭证
async function setPendingAutoLogin(tabId: number, username: string, password: string): Promise<void> {
  await chrome.storage.session.set({
    [`${SESSION_KEYS.pendingAutoLogins}:${tabId}`]: { username, password, at: Date.now() },
  });
}

function boundTabsOf(accountId: string): number[] {
  const out: number[] = [];
  for (const [tabId, b] of bindings) {
    if (b.accountId === accountId) {
      out.push(tabId);
    }
  }
  return out;
}

async function captureToken(accountId: string, host: string, rawToken: string): Promise<void> {
  const token = rawToken.startsWith('Bearer ') ? rawToken.slice(7).trim() : rawToken.trim();
  if (!token || !/^[\w-]+\.[\w-]+\.[\w-]*$/.test(token)) {
    return; // 仅接受形如 JWT 的值，避免把页面噪声写进规则
  }
  const snap = tokens.get(accountId) ?? {};
  if (snap.token === token) {
    return; // 去重
  }
  if (snap.token) {
    const oldId = jwtStableIdentity(snap.token);
    const newId = jwtStableIdentity(token);
    if (oldId && newId && oldId !== newId) {
      void diag(`captureToken(${accountId}) 拦截异账号 token（身份主体变更）`);
      return;
    }
  }
  const isFirstCapture = !snap.token; // 首次捕获 = 登录刚完成：此刻真实 jar 即该账号会话
  snap.token = token;
  tokens.set(accountId, snap);
  await persistTokens();
  void forensics('token-captured', {
    accountId,
    first: isFirstCapture,
    tokenLen: token.length,
    cookieCount: snap.cookies?.length ?? 0,
  });
  if (isFirstCapture) {
    await snapshotLoginCookies(accountId, host);
  }
  await syncAccountRules(accountId, host);
}

// JWT 载荷稳定标识（去时效字段）
function jwtStableIdentity(token: string): string | null {
  try {
    const part = token.split('.')[1];
    if (!part) {
      return null;
    }
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const json = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
    const claims = JSON.parse(json) as Record<string, unknown>;
    if (typeof claims !== 'object' || claims === null) {
      return null;
    }
    const VOLATILE = new Set([
      'exp',
      'iat',
      'nbf',
      'jti',
      'sid',
      'auth_time',
      'loginTime',
      'timestamp',
      'nonce',
      'authcode',
      'authCode',
      'AuthCode',
    ]);
    const stable: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(claims)) {
      if (!VOLATILE.has(k)) {
        stable[k] = v;
      }
    }
    return sortedStringify(stable);
  } catch {
    return null;
  }
}

// 键序无关的规范化序列化
function sortedStringify(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((v) => sortedStringify(v)).join(',')}]`;
  }
  if (typeof value === 'object' && value !== null) {
    const obj = value as Record<string, unknown>;
    return `{${Object.keys(obj).sort().map((k) => `${JSON.stringify(k)}:${sortedStringify(obj[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

// 从 auth_user 值取用户名主体
function authUserIdentity(value: string): string | null {
  try {
    const obj = JSON.parse(value) as Record<string, unknown>;
    for (const key of ['username', 'userName', 'loginName', 'account', 'name', 'mobile', 'phone', 'email', 'uid', 'userId', 'id']) {
      const v = obj[key];
      if (typeof v === 'string' && v) {
        return v;
      }
      if (typeof v === 'number') {
        return String(v);
      }
    }
    return null;
  } catch {
    return null;
  }
}

// 把叛逃页签转回原始页签
async function defectTabToRaw(tabId: number, accountId: string, host: string, reason: string): Promise<void> {
  void diag(`defect(${tabId}) 账号=${accountId} @${host} 身份叛逃（${reason}）→ 转为原始页签`);
  void forensics('defect', { tabId, accountId, reason });
  await pushDown(tabId, { op: 'journalRollback' });
  await pushDown(tabId, { op: 'nsWipeShared' });
  const snap = tokens.get(accountId);
  if (snap) {
    delete snap.authUser;
    tokens.set(accountId, snap);
    await persistTokens();
  }
  for (const other of boundTabsOf(accountId)) {
    if (other !== tabId) {
      await pushBind(other); // 防御性重灌：种子键恢复为本账号值
    }
  }
  await parallelSession.unbindTab(tabId);
  void chrome.tabs.reload(tabId).catch(() => undefined);
}

// 身份类 Cookie 黑名单
const IDENTITY_COOKIE_BLACKLIST = new Set(['__auth_token__', '__auth_user__', '__device_fp__']);

interface JarCookie {
  name: string;
  value: string;
  domain: string;
  path: string;
  secure: boolean;
}

// 登录前 jar 基线（按账号）
const preJarMap = new Map<string, JarCookie[]>();

// 取账号站点协议（缺省 https）
async function schemeOfAccount(accountId: string): Promise<Scheme> {
  try {
    const account = await parallelStore.get(accountId);
    return account.scheme ?? 'https';
  } catch (e) {
    log.warn('schemeOfAccount(%s) 读账号失败 ⇒ 按 https 兜底（内网 http 站点会打不开）：%s',
      accountId, e instanceof Error ? e.message : String(e));
    return 'https';
  }
}

async function capturePreJar(accountId: string, host: string): Promise<void> {
  try {
    const scheme = await schemeOfAccount(accountId);
    preJarMap.set(accountId, (await chrome.cookies.getAll({ url: `${scheme}://${host}/` })) as JarCookie[]);
  } catch {
    preJarMap.delete(accountId);
  }
}

function cookieUrl(c: { domain: string; path: string; secure: boolean }): string {
  const host = c.domain.startsWith('.') ? c.domain.slice(1) : c.domain;
  return `${c.secure ? 'https' : 'http'}://${host}${c.path || '/'}`;
}

// 从真实 jar 移除一枚 Cookie
async function removeJarCookie(c: { name: string; domain: string; path: string; secure: boolean }): Promise<void> {
  try {
    await chrome.cookies.remove({ url: cookieUrl(c), name: c.name });
  } catch {
    // 幂等目标，失败忽略
  }
}

// 按差集清扫本次登录新写的 Cookie
async function sweepLoginCookiesFromJar(accountId: string, host: string, captured: Array<{ name: string; value: string }>): Promise<void> {
  const pre = preJarMap.get(accountId);
  if (!pre) {
    void diag(`sweep(${accountId}) 跳过：无登录前基线（SW 重启）——依赖 onChanged 驱逐兜底`);
    return;
  }
  const scheme = await schemeOfAccount(accountId);
  const preKeys = new Set(pre.map((c) => `${c.name}|${c.value}`));
  const jarNow = (await chrome.cookies.getAll({ url: `${scheme}://${host}/` }).catch(() => [])) as JarCookie[];
  let removed = 0;
  let protectedCount = 0;
  for (const c of jarNow) {
    if (!preKeys.has(`${c.name}|${c.value}`) && captured.some((k) => k.name === c.name && k.value === c.value)) {
      const attr = cookieAttribution.get(`${c.name}|${c.value}`);
      if (!attr || !attr.bound) {
        protectedCount++;
        continue; // 非绑定页签写入：原生会话，受根本原则保护
      }
      await removeJarCookie(c);
      removed++;
    }
  }
  preJarMap.delete(accountId);
  void diag(`sweep(${accountId}) 差集清扫 ${removed} 枚（jar 现存 ${jarNow.length}，原生保护 ${protectedCount}）`);
}

// Cookie 写入者归属表
const cookieAttribution = new Map<string, { bound: boolean; at: number }>();
const ATTRIBUTION_LIMIT = 800;

function trackCookieAttribution(details: { tabId: number; responseHeaders?: { name: string; value?: string }[] }): void {
  const sets = (details.responseHeaders ?? []).filter((h) => h.name.toLowerCase() === 'set-cookie');
  if (!sets.length) {
    return;
  }
  const bound = bindings.has(details.tabId);
  for (const h of sets) {
    const parsed = parseSetCookie(h.value ?? '');
    if (!parsed || parsed.remove) {
      continue; // 作废指令不是「写入」
    }
    cookieAttribution.set(`${parsed.name}|${parsed.value}`, { bound, at: Date.now() });
  }
  while (cookieAttribution.size > ATTRIBUTION_LIMIT) {
    const oldest = cookieAttribution.keys().next().value;
    if (oldest === undefined) {
      break;
    }
    cookieAttribution.delete(oldest);
  }
}

// 最后一个绑定页签关闭时终结登录态
async function terminateLoginState(accountId: string, host: string): Promise<void> {
  const snap = tokens.get(accountId);
  if (!snap || (!snap.token && !snap.cookies?.length && !snap.authUser)) {
    return; // 无登录态可终结
  }
  void forensics('terminate', {
    accountId,
    hadToken: Boolean(snap.token),
    cookieCount: snap.cookies?.length ?? 0,
  });
  void diag(
    `terminateLoginState(${accountId}) 最后页签关闭：终结登录态（token=${snap.token ? '有' : '无'} cookie=${snap.cookies?.length ?? 0}）`,
  );
  try {
    const scheme = await schemeOfAccount(accountId).catch(() => 'https' as const);
    const jarNow = (await chrome.cookies.getAll({ url: `${scheme}://${hostNoPortOf(host)}/` }).catch(() => [])) as JarCookie[];
    for (const c of jarNow) {
      if (IDENTITY_COOKIE_BLACKLIST.has(c.name)) {
        continue;
      }
      const attr = cookieAttribution.get(`${c.name}|${c.value}`);
      if (attr?.bound && (snap.cookies ?? []).some((k) => k.name === c.name && k.value === c.value)) {
        await removeJarCookie(c);
      }
    }
  } catch (e) {
    log.warn('terminateLoginState(%s) jar 清扫失败 ⇒ 该账号的 Cookie 可能仍留在真实 jar 里：%s',
      accountId, e instanceof Error ? e.message : String(e));
    void diag(`terminateLoginState(${accountId}) jar 清扫失败（规则 4 的不变量这次没维持住）`);
  }
  delete snap.token;
  delete snap.cookies;
  delete snap.authUser;
  tokens.set(accountId, snap);
  await persistTokens();
}

// 持续驱逐撞快照的 jar 写入
async function evictJarCookie(change: chrome.cookies.CookieChangeInfo): Promise<void> {
  const c = change.cookie;
  if (!c.value) {
    return; // 移除事件本身
  }
  const key = `${c.name}|${c.value}`;
  const known = new Set<string>();
  for (const snap of tokens.values()) {
    for (const k of snap.cookies ?? []) {
      known.add(`${k.name}|${k.value}`);
    }
    if (snap.token) {
      known.add(`__auth_token__|${snap.token}`);
    }
  }
  if (!known.has(key)) {
    return;
  }
  // 原始页签写 jar 一律保留
  const attr = cookieAttribution.get(key);
  if (!attr || !attr.bound) {
    void diag(`evict 跳过 ${c.name}（写入者非绑定页签——原生会话受保护）`);
    return;
  }
  await removeJarCookie(c);
  void diag(`evict jar cookie ${c.name}（命中账号快照·绑定页签写入）@ ${c.domain}`);
}

// 登录时点快照站内 Cookie
async function snapshotLoginCookies(accountId: string, host: string): Promise<void> {
  const snap = tokens.get(accountId);
  if (!snap?.token) {
    return;
  }
  try {
    const scheme = await schemeOfAccount(accountId);
    const list = await chrome.cookies.getAll({ url: `${scheme}://${host}/` });
    const before = list.length;
    const jarCookies = list.filter((c) => !IDENTITY_COOKIE_BLACKLIST.has(c.name));
    if (snap.cookies?.length) {
      // 合并登录时点 jar 与暂存袋值
      const merged = new Map(snap.cookies.map((c) => [c.name, c.value]));
      for (const c of jarCookies) {
        merged.set(c.name, c.value);
      }
      snap.cookies = [...merged.entries()].map(([name, value]) => ({ name, value }));
    } else {
      snap.cookies = jarCookies.map((c) => ({ name: c.name, value: c.value }));
    }
    tokens.set(accountId, snap);
    await persistTokens();
    void diag(`snapshotLoginCookies(${accountId}) 快照 ${snap.cookies.length} 条（jar 共 ${before}，剔身份类 ${before - jarCookies.length}）`);
    await sweepLoginCookiesFromJar(accountId, host, snap.cookies);
  } catch (e) {
    void diag(`snapshotLoginCookies(${accountId}) 失败：${e instanceof Error ? e.message : String(e)}`);
  }
}

// 合并 Cookie 快照（增删改）
async function mergeCookieSnapshot(
  accountId: string,
  host: string,
  updates: { name: string; value: string }[],
  removals: Set<string>,
): Promise<boolean> {
  // 取快照供登录请求回放
  const snap = tokens.get(accountId) ?? {};
  const next = new Map((snap.cookies ?? []).map((c) => [c.name, c.value]));
  let changed = false;
  for (const name of removals) {
    if (IDENTITY_COOKIE_BLACKLIST.has(name) || !next.has(name)) {
      continue;
    }
    next.delete(name);
    changed = true;
  }
  for (const u of updates) {
    if (IDENTITY_COOKIE_BLACKLIST.has(u.name)) {
      continue;
    }
    if (next.get(u.name) !== u.value) {
      next.set(u.name, u.value);
      changed = true;
    }
  }
  if (!changed) {
    return false;
  }
  snap.cookies = [...next.entries()].map(([name, value]) => ({ name, value }));
  tokens.set(accountId, snap);
  await persistTokens();
  void diag(`mergeCookieSnapshot(${accountId}) +${updates.length} -${removals.size} → ${snap.cookies.length} 条${snap.token ? '' : '（登录前窗口）'}，热更新回放`);
  await syncAccountRules(accountId, host);
  return true;
}

// 解析 Set-Cookie（含作废）
function parseSetCookie(raw: string): { name: string; value: string; remove: boolean } | null {
  const first = raw.split(';')[0] ?? '';
  const eq = first.indexOf('=');
  if (eq <= 0) {
    return null;
  }
  const name = first.slice(0, eq).trim();
  const value = first.slice(eq + 1).trim();
  if (!name) {
    return null;
  }
  let remove = false;
  for (const attr of raw.split(';').slice(1)) {
    const [k, v] = attr.split('=');
    const key = (k ?? '').trim().toLowerCase();
    if (key === 'max-age' && Number.parseInt(v?.trim() ?? '', 10) <= 0) {
      remove = true;
    } else if (key === 'expires') {
      const t = Date.parse((v ?? '').trim());
      if (!Number.isNaN(t) && t <= Date.now()) {
        remove = true;
      }
    }
  }
  return { name, value, remove };
}

/** 请求失败埋点的分桶限流窗口（毫秒） */
const FAIL_DIAG_WINDOW = 5_000;
/** 分桶上限：host 再多也不会让这张表一直涨 */
const FAIL_DIAG_BUCKETS_MAX = 64;
// 失败取证限流计数表
const failDiagBuckets = new Map<string, { at: number; skipped: number }>();

// 绑定页签失败响应留痕
async function reportFailureStatus(details: {
  tabId: number;
  url: string;
  statusCode?: number;
  type?: string;
}): Promise<void> {
  const status = details.statusCode ?? 0;
  if (status < 400) {
    return;
  }
  const binding = details.tabId > 0 ? bindings.get(details.tabId) : undefined;
  if (!binding) {
    return; // 未绑定页签的失败与本扩展无关
  }
  let urlHostname = '';
  try {
    urlHostname = new URL(details.url).hostname;
  } catch {
    return;
  }
  const bindHostname = hostNoPortOf(binding.host);
  const parent = parentDomainOf(bindHostname);
  const covered = urlHostname === bindHostname || urlHostname.endsWith(`.${parent}`);
  if (status === 401 || status === 403 || details.type === 'main_frame' || details.type === 'other') {
    //   那种关键行挤出缓冲（规则 22：diag 是稀缺资源）。
    //     下一条（窗口过后的）把"期间又被抑制了几次"一并补报。
    //       此时补报一条反而又是噪声。
    const bucket = `${status}|${details.type ?? '?'}|${urlHostname}`;
    const now = Date.now();
    const seen = failDiagBuckets.get(bucket);
    if (seen !== undefined && now - seen.at < FAIL_DIAG_WINDOW) {
      seen.skipped += 1;
      return;
    }
    const skipped = seen?.skipped ?? 0;
    if (failDiagBuckets.size > FAIL_DIAG_BUCKETS_MAX) {
      failDiagBuckets.clear();
    }
    failDiagBuckets.set(bucket, { at: now, skipped: 0 });
    const more = skipped > 0 ? `（近 ${FAIL_DIAG_WINDOW / 1000}s 同型又 ${skipped} 次）` : '';
    void diag(
      `⚠ 页签请求失败 status=${status} type=${details.type ?? '?'} covered=${covered} host=${urlHostname}${more} url=${details.url.slice(0, 180)}`,
    );
  }
}

async function captureResponseCookies(
  details: { tabId: number; url: string; responseHeaders?: { name: string; value?: string }[] },
): Promise<void> {
  let accountId: string | undefined;
  let bindHost: string | undefined;
  if (details.tabId > 0) {
    const binding = bindings.get(details.tabId);
    accountId = binding?.accountId;
    bindHost = binding?.host;
  } else if (details.tabId <= 0) {
    // 只有唯一归属账号才可判定
    const unique = new Set([...bindings.values()].map((b) => b.accountId));
    if (unique.size === 1) {
      const only = [...bindings.values()][0];
      accountId = only.accountId;
      bindHost = only.host;
      log.debug(
        'captureResponseCookies：无页签响应(%s)归属唯一绑定账号 %s',
        new URL(details.url, 'https://x').host,
        accountId,
      );
    } else {
      return;
    }
  }
  if (!accountId || !bindHost) {
    return;
  }
  let urlHostname = '';
  try {
    urlHostname = new URL(details.url).hostname;
  } catch {
    return;
  }
  const bindHostname = hostNoPortOf(bindHost);
  const parent = parentDomainOf(bindHostname);
  if (urlHostname !== bindHostname && !urlHostname.endsWith(`.${parent}`)) {
    // 记录响应头供现场诊断
    const headers = details.responseHeaders ?? [];
    const cd = headers.find((h) => h.name.toLowerCase() === 'content-disposition');
    const ct = headers.find((h) => h.name.toLowerCase() === 'content-type');
    if (cd && /attachment/i.test(cd.value ?? '')) {
      void diag(`⚠ 绑定页签的下载响应来自未覆盖域 ${urlHostname}（attachment）——账号 Cookie 不回放到该域，需平台侧确认或扩展覆盖策略`);
    } else if (ct && /octet-stream|application\/pdf/i.test(ct.value ?? '')) {
      void diag(`ℹ 绑定页签的文件类响应来自未覆盖域 ${urlHostname}（${ct.value?.slice(0, 40)}）`);
    }
    return;
  }
  const sets = (details.responseHeaders ?? []).filter((h) => h.name.toLowerCase() === 'set-cookie');
  if (!sets.length) {
    return;
  }
  const updates: { name: string; value: string }[] = [];
  const removals = new Set<string>();
  for (const h of sets) {
    const parsed = parseSetCookie(h.value ?? '');
    if (!parsed || IDENTITY_COOKIE_BLACKLIST.has(parsed.name)) {
      continue;
    }
    if (parsed.remove) {
      removals.add(parsed.name);
    } else {
      removals.delete(parsed.name);
      updates.push({ name: parsed.name, value: parsed.value });
    }
  }
  if (!updates.length && !removals.size) {
    return;
  }
  try {
    await mergeCookieSnapshot(accountId, bindHost, updates, removals);
  } catch (e) {
    void diag(`captureResponseCookies(tab=${details.tabId}) 异常：${e instanceof Error ? e.message : String(e)}`);
  }
}

// 合法 Cookie 名字符集正则
const COOKIE_NAME_RE = /^[!#$%&\x27*+\-.^_\x60|~0-9A-Za-z]+$/;
const MAX_COOKIE_VALUE = 4096;
const MAX_COOKIE_PAIRS = 200;

function saneCookiePair(name: string, value: string): boolean {
  if (!name || name.length > 128 || !COOKIE_NAME_RE.test(name)) return false;
  if (value.length > MAX_COOKIE_VALUE) return false;
  return !/[\x00-\x1f\x7f;]/.test(value);
}

// 合并 MAIN 壳上报的 Cookie 袋
async function mergeBagIntoSnapshot(accountId: string, host: string, bag: Record<string, string>): Promise<void> {
  const updates: { name: string; value: string }[] = [];
  let rejected = 0;
  for (const [name, value] of Object.entries(bag)) {
    if (name === COOKIE_BAG_KEY || IDENTITY_COOKIE_BLACKLIST.has(name) || !value) {
      continue;
    }
    if (!saneCookiePair(name, value) || updates.length >= MAX_COOKIE_PAIRS) {
      rejected++;
      continue;
    }
    updates.push({ name, value });
  }
  if (rejected) {
    void diag(`bagChanged 丢弃 ${rejected} 个非法/超限 cookie 项（tab host=${host}）`);
  }
  if (!updates.length) {
    return;
  }
  await mergeCookieSnapshot(accountId, host, updates, new Set());
}

function cookieHeaderOf(accountId: string): string | null {
  const cs = tokens.get(accountId)?.cookies;
  if (!cs || !cs.length) {
    return null;
  }
  // 无需用户重新登录即生效
  const filtered = cs
    .filter((c) => !IDENTITY_COOKIE_BLACKLIST.has(c.name) && saneCookiePair(c.name, c.value))
    .slice(0, MAX_COOKIE_PAIRS);
  if (!filtered.length) {
    return null;
  }
  return filtered.map((c) => `${c.name}=${c.value}`).join('; ');
}

// 同步账号 token 到各绑定页签
async function syncAccountRules(accountId: string, host: string): Promise<void> {
  await ensureReady();
  const bound = boundTabsOf(accountId);
  void diag(`syncAccountRules(${accountId}) 绑定标签=${bound.join(',') || '无'}`);
  if (!(await isEnforceable(host))) {
    void diag(`syncAccountRules(${accountId}) 跳过：授权不可执行`);
    return;
  }
  const token = tokens.get(accountId)?.token ?? null;
  const cookieHeader = cookieHeaderOf(accountId);
  try {
    await Promise.all(
      bound.map((tabId) =>
        tabRules.applyBinding(host, tabId, token, cookieHeader, bindings.get(tabId)?.scheme),
      ),
    );
    void diag(
      `syncAccountRules(${accountId}) 完成：applyBinding ×${bound.length}（token=${token ? '有' : '无'} cookie=${cookieHeader ? `${cookieHeader.length}B` : '剥离'}）`,
    );
  } catch (e) {
    void diag(`syncAccountRules(${accountId}) 异常：${e instanceof Error ? e.message : String(e)}`);
    throw e;
  }
}

// 冷启动门（复用同一 promise）
function ensureReady(): Promise<void> {
  if (!readyPromise) {
    readyPromise = parallelSession.restore().catch(() => undefined);
  }
  return readyPromise;
}

export const parallelSession = {
  async open(
    accountId: string,
    forceNewTab = false,
    opts: { targetUrl?: string; stageCredentials?: boolean } = {},
  ): Promise<{ tabId: number; reused: boolean }> {
    void diag(`open(${accountId}) 入口`);
    const account = await parallelStore.get(accountId);
    if (!account.siteHost) {
      throw new Error(
        `账号「${account.tabName || account.username}」没有解析出站点域名。`
          + '常见原因是云端这条账号的站点记录缺失（或站点名是中文显示名而地址为空）。'
          + '请在账号中心重新确认它的所属站点，或到云端控制台检查该站点。',
      );
    }
    if (opts.targetUrl) {
      let target: URL;
      try {
        target = new URL(opts.targetUrl);
      } catch {
        throw new Error('目标地址无法解析：不是合法的 URL');
      }
      if (target.protocol !== 'http:' && target.protocol !== 'https:') {
        throw new Error(`目标地址必须是 http 或 https（当前 ${target.protocol}）`);
      }
    }
    let tabId: number | null = null;

    if (!forceNewTab) {
      const existing = boundTabsOf(accountId)[0];
      if (existing !== undefined && (await tabStillAlive(existing))) {
        tabId = existing;
      }
    }
    // 是否复用了已有页签
    const reused = tabId !== null;
    void forensics('open', {
      accountId,
      forceNewTab,
      reused,
      hasCredentials: account.hasPassword === true,
      box: account.box ?? null,
    });

    // 登录前 jar 基线只记一次
    const preJarDone = { v: false };
    const capturePreJarOnce = async (): Promise<void> => {
      if (preJarDone.v) {
        return;
      }
      preJarDone.v = true;
      await capturePreJar(account.id, account.siteHost);
    };

    // 绑定与待登录凭证先于导航落地
    const bindAndStage = async (
      targetTabId: number,
      withCredentials = true,
    ): Promise<'ready' | 'no-creds' | 'skipped'> => {
      void diag(`open(${accountId}) 预绑定 tab=${targetTabId} host=${account.siteHost}`);
      bindings.set(targetTabId, {
        accountId: account.id,
        host: account.siteHost,
        scheme: account.scheme ?? 'https',
      });
      await persistBindings();
      if (!withCredentials) {
        //   （见 `open()` 的 opts 说明）
        void diag(`open(${accountId}) 直达页：跳过待登录凭证下发`);
        return 'skipped';
      }
      if (!account.hasPassword) {
        void diag(`open(${accountId}) 无凭证字段`);
        return 'no-creds';
      }
      try {
        const creds = await resolveAccountPlaintext(account);
        if (!creds) {
          void diag(`open(${accountId}) 取不到凭证（云端无口令或口令为空）`);
          return 'no-creds';
        }
        await setPendingAutoLogin(targetTabId, creds.username, creds.password);
        void diag(`open(${accountId}) 凭证就绪并下发待登录（早于导航）`);
        return 'ready';
      } catch (e) {
        void diag(`open(${accountId}) 凭证解析失败：${e instanceof Error ? e.message : String(e)}`);
        return 'no-creds';
      }
    };

    // 建页签并依次绑定、落凭证、导航
    const newTab = async (url: string): Promise<{ tab: chrome.tabs.Tab; staged: string }> => {
      await capturePreJarOnce();
      const tab = await chrome.tabs.create({ url: 'about:blank' });
      const tid = tab.id;
      if (tid === undefined) {
        throw new Error(`新建标签页失败：${account.siteHost}`);
      }
      let staged = 'skipped';
      try {
        staged = await bindAndStage(tid, opts.stageCredentials !== false);
        await chrome.tabs.update(tid, { url });
      } catch (e) {
        // 如实导航过去，用户至少能自己输密码；失败原因已在上面留痕。
        await chrome.tabs.update(tid, { url }).catch(() => undefined);
        staged = 'failed';
        void diag(`open(${accountId}) 预绑定失败，已如实放行导航：${e instanceof Error ? e.message : String(e)}`);
      }
      return { tab, staged };
    };

    if (tabId === null) {
      //
      // ⇒ 只有**真的没有活页签**时才废弃残留登录态。
      const hasLiveSibling = boundTabsOf(accountId).length > 0;
      const stale = tokens.get(accountId);
      const staleCleared =
        !hasLiveSibling && Boolean(stale && (stale.token || stale.cookies?.length || stale.authUser));
      if (!hasLiveSibling && stale && staleCleared) {
        delete stale.token;
        delete stale.cookies;
        delete stale.authUser;
        tokens.set(accountId, stale);
        await persistTokens();
        void diag(`open(${accountId}) 无活页签：废弃残留登录态（v3.12.0 生命周期），走登录页自动填表`);
      }
      const scheme = account.scheme ?? 'https';
      //   缺省仍是"有活页签直达根路径，否则走登录页"。
      const url = opts.targetUrl?.trim()
        || `${scheme}://${account.siteHost}${hasLiveSibling ? '/' : '/login'}`;
      const { tab, staged } = await newTab(url);
      tabId = tab.id!;
      void diag(`open(${accountId}) 新建 tab=${tabId} staged=${staged} url=${url}`);
      void forensics('open-tab', {
        accountId,
        tabId,
        url,
        hasLiveSibling,
        staleCleared,
        staged,
        cookieSnapshot: stale?.cookies?.length ?? 0,
        hadToken: Boolean(stale?.token),
      });
    } else {
      // 等待凭证实际写入的标记
      const staged = await bindAndStage(tabId);
      await chrome.tabs.update(tabId, { active: true });
      void diag(`open(${accountId}) 复用 tab=${tabId} staged=${staged}`);
    }

    await pushBind(tabId);
    void diag(`open(${accountId}) pushBind 完成`);
    await applyTitle(tabId, account);
    await syncAccountRules(account.id, account.siteHost);
    void diag(`open(${accountId}) 完成 tabId=${tabId}`);
    return { tabId, reused: reused };
  },

  async unbindTab(tabId: number): Promise<void> {
    loginGrace.delete(tabId); // 绑定终结：登录页重来额度一并作废
    const binding = bindings.get(tabId);
    if (bindings.delete(tabId)) {
      await persistBindings();
    }
    await tabRules.clearTab(tabId);
    try {
      await pushDown(tabId, { op: 'unbound' });
    } catch {
      // 页面可能已关闭
    }
    if (binding && boundTabsOf(binding.accountId).length === 0) {
      await terminateLoginState(binding.accountId, binding.host);
    }
  },

  async adoptFromOpener(tab: chrome.tabs.Tab): Promise<void> {
    const openerId = tab.openerTabId;
    const tabId = tab.id;
    if (openerId === undefined || tabId === undefined) {
      return;
    }
    await ensureReady();
    if (bindings.has(tabId)) {
      return;
    }
    //   「创建那一刻**前台**的页签」：
    const pendingUrl = ((tab as { pendingUrl?: string }).pendingUrl || '').trim();
    if (!pendingUrl || pendingUrl === 'about:blank') {
      const parent = bindings.get(openerId);
      if (!parent) {
        return;
      }
      registerAdoptCandidate(tabId, parent.accountId, parent.host, `opener=${openerId}`);
      return;
    }
    if (!adoptProbe.has(tabId)) {
      adoptProbe.set(tabId, { openerId, at: Date.now() });
      void forensics('adopt-probe', { tabId, openerId, pendingUrl: pendingUrl.slice(0, 200) });
      setTimeout(() => {
        void decideAdoption(tabId);
      }, ADOPT_PROBE_DELAY);
    }
  },

  /** 删除账号：关闭其全部绑定标签页、摘除规则、清 token */
  async deleteAccount(accountId: string): Promise<void> {
    await this.closeAccountTabs(accountId);
    await parallelStore.delete(accountId);
  },

  async closeAccountTabs(accountId: string): Promise<void> {
    const tabs = boundTabsOf(accountId);
    for (const tabId of tabs) {
      await this.unbindTab(tabId);
    }
    if (tabs.length) {
      await chrome.tabs.remove(tabs).catch(() => undefined);
    }
    tokens.delete(accountId);
    await persistTokens();
  },

  async handleBridge(payload: BridgeUpPayload, sender: BridgeSender): Promise<BridgeDownPayload | undefined> {
    const tabId = sender.tabId;
    if (payload.op === 'hello') {
      if (tabId !== undefined) {
        const binding = bindings.get(tabId);
        if (binding) {
          if (!senderMatchesBinding(sender, binding)) {
            log.debug(
              'handleBridge(hello) 拒绝：tab=%d frame=%d url=%s 不属于绑定站点 %s',
              tabId,
              sender.frameId ?? -1,
              sender.url ?? '(none)',
              binding.host,
            );
            return { op: 'unbound' };
          }
          return buildBindPayload(binding.accountId, tabId, binding.host);
        }
        //   （判了之后迟到的 bind 会被壳忽略，页签再也收不回来）。
        await ensureReady();
        await ensureAdoptionCandidate(tabId);
        if (pendingAdoptions.has(tabId) || adoptProbe.has(tabId)) {
          // URL 确认授权后再正式收编（防止候选期的种子流入外部域）。
          //   时已经晚了（直通模式忽略迟到的 bind）⇒ 登录页。
          return { op: 'hold' };
        }
      }
      return { op: 'unbound' };
    }
    if (tabId === undefined) {
      return undefined;
    }
    const binding = bindings.get(tabId);
    if (!binding) {
      return undefined;
    }
    if (!senderMatchesBinding(sender, binding)) {
      log.debug(
        'handleBridge(%s) 拒绝：tab=%d frame=%d url=%s 不属于绑定站点 %s',
        payload.op,
        tabId,
        sender.frameId ?? -1,
        sender.url ?? '(none)',
        binding.host,
      );
      return undefined;
    }
    //   不上行回包。
    if (payload.op === 'needsReload') {
      const reason = String((payload as unknown as { reason?: string }).reason ?? '');
      if (!allowReloadForRecover(tabId)) {
        void diag(`needsReload 被限流(tab=${tabId})：60s 内已有多次刷新请求`);
        return undefined;
      }
      await reloadForRecover(tabId, reason);
      return undefined;
    }
    //   于是"隔离开着但没生效"与"一切正常"在诊断上无法区分。
    if (payload.op === 'patchReport') {
      const p = payload as unknown as {
        failedCount?: number; failed?: string; all?: string; ua?: string; browser?: string;
      };
      void forensics('shieldPatch', {
        tabId,
        failedCount: p.failedCount ?? -1,
        failed: (p.failed ?? '').slice(0, 400),
        all: (p.all ?? '').slice(0, 600),
        ua: (p.ua ?? '').slice(0, 160),
        browser: (p.browser ?? '').slice(0, 40),
      });
      return undefined;
    }
    if (payload.op === 'storageWrite') {
      const snap = tokens.get(binding.accountId) ?? {};
      if (payload.key === '__auth_token__') {
        if (payload.value === null) {
          // 页面内登出：清 token + 摘规则
          delete snap.token;
          delete snap.cookies;
          tokens.set(binding.accountId, snap);
          await persistTokens();
          await syncAccountRules(binding.accountId, binding.host);
          void forensics('logout', { accountId: binding.accountId, tabId });
        } else if (
          snap.token &&
          payload.value !== snap.token &&
          (() => {
            const a = jwtStableIdentity(snap.token!);
            const b = jwtStableIdentity(payload.value!);
            return a !== null && b !== null && a !== b;
          })()
        ) {
          // 身份叛逃：绑定页签被用户用于登录另一个账号（稳定载荷不同）
          await defectTabToRaw(tabId!, binding.accountId, binding.host, 'token 主体变更');
          return undefined;
        } else {
          await captureToken(binding.accountId, binding.host, payload.value);
        }
      } else if (payload.key === '__auth_user__') {
        if (
          payload.value !== null &&
          snap.authUser &&
          (() => {
            const a = authUserIdentity(snap.authUser!);
            const b = authUserIdentity(payload.value!);
            // 一律放行（原文比对会因时间戳差异把同账号误判为叛逃）
            return a !== null && b !== null && a !== b;
          })()
        ) {
          await defectTabToRaw(tabId!, binding.accountId, binding.host, '用户主体变更');
          return undefined;
        }
        snap.authUser = payload.value ?? undefined;
        tokens.set(binding.accountId, snap);
        await persistTokens();
      } else if (payload.key === '__device_fp__') {
        snap.deviceFp = payload.value ?? undefined;
        tokens.set(binding.accountId, snap);
        await persistTokens();
      }
      return undefined;
    }
    if (payload.op === 'authHeader') {
      await captureToken(binding.accountId, binding.host, payload.value);
      return undefined;
    }
    if (payload.op === 'bagChanged') {
      try {
        await mergeBagIntoSnapshot(binding.accountId, binding.host, payload.bag ?? {});
      } catch (e) {
        void diag(`bagChanged(tab=${tabId}) 异常：${e instanceof Error ? e.message : String(e)}`);
      }
      return undefined;
    }
    if (payload.op === 'journalRollbackDone') {
      void forensics('journalRollbackDone', { accountId: binding.accountId, tabId });
      return undefined;
    }
    if (payload.op === 'nsWipeSharedDone') {
      void forensics('nsWipeSharedDone', {
        accountId: binding.accountId,
        tabId,
        dbsDropped: payload.dbsDropped,
        cachesDropped: payload.cachesDropped,
        ...(payload.error ? { error: payload.error } : {}),
      });
      if (payload.error) {
        void diag(`nsWipeShared(tab=${tabId}) 清扫出错：${payload.error}`);
      }
      return undefined;
    }
    return undefined;
  },

  statusOf(account: ParallelAccount): { tabIds: number[]; hasToken: boolean; enforcementOff: boolean } {
    const tabs = boundTabsOf(account.id);
    const host = tabs.length ? bindings.get(tabs[0])?.host : account.siteHost;
    // 取 host 的授权暂停缓存值
    const enforcementOff = host ? enforcement.get(host) === false : true;
    return { tabIds: tabs, hasToken: Boolean(tokens.get(account.id)?.token), enforcementOff };
  },

  /** 账号改名后刷新所有绑定标签页标题 */
  async refreshTitle(accountId: string): Promise<void> {
    const account = await parallelStore.get(accountId);
    await Promise.all(boundTabsOf(accountId).map((t) => applyTitle(t, account)));
  },

  /** 站点改名/改地址/改标记后，刷新该 host 下所有绑定页签的标题与图标 */
  async refreshTitlesOfHost(host: string): Promise<void> {
    const ids = new Set<string>();
    for (const [, b] of bindings) {
      if (b.host === host) {
        ids.add(b.accountId);
      }
    }
    for (const id of ids) {
      const account = await parallelStore.get(id).catch(() => null);
      if (account) {
        await Promise.all(boundTabsOf(id).map((t) => applyTitle(t, account)));
      }
    }
  },

  boundHostOf(tabId: number): string | undefined {
    return bindings.get(tabId)?.host;
  },

  boundAccountOf(tabId: number): string | undefined {
    return bindings.get(tabId)?.accountId;
  },

  /** 诊断用内部状态快照（经 ql.diag 消息暴露给台架） */
  debugState(): Record<string, unknown> {
    return {
      bindings: Array.from(bindings.entries()).map(([t, b]) => ({ t, accountId: b.accountId, host: b.host })),
      tokenAccounts: Array.from(tokens.keys()),
      tokens: Array.from(tokens.entries()).map(([id, t]) => ({ id, hasToken: Boolean(t.token), authUser: t.authUser ?? null })),
      enforcement: Array.from(enforcement.entries()).map(([h, ok]) => `${h}=${ok}`),
    };
  },

  async onNavigation(tabId: number): Promise<void> {
    //   页签会被判成"未绑定"）。
    await ensureReady();
    // 取该页签的继承候选
    const pending = pendingAdoptions.get(tabId);
    if (pending) {
      if (Date.now() > pending.expires) {
        // 候选超时（30s 内未发生真实导航）：放弃并让壳回直通
        pendingAdoptions.delete(tabId);
        void pushDown(tabId, { op: 'unbound' });
        return;
      }
      let url = '';
      try {
        const tab = await chrome.tabs.get(tabId);
        url = (tab as { pendingUrl?: string }).pendingUrl || tab.url || '';
      } catch {
        pendingAdoptions.delete(tabId);
        return;
      }
      if (!/^https?:\/\//i.test(url)) {
        void diag(`adopt-candidate tab=${tabId} URL 尚未落地（${url || '空'}）：保留候选继续等`);
        return; // 尚未发生真实导航（about:blank 等），继续等待
      }
      void diag(`adopt-candidate tab=${tabId} 结算 url=${url} 账号=${pending.accountId}`);
      pendingAdoptions.delete(tabId);
      let urlHost = '';
      let path = '';
      try {
        const u = new URL(url);
        urlHost = u.hostname;
        path = u.pathname.toLowerCase();
      } catch {
        void diag(`adopt-candidate tab=${tabId} URL 不可解析：丢弃候选`);
        void pushDown(tabId, { op: 'unbound' });
        return;
      }
      // 判断候选 URL 是否同站
      const sameSite = ownedBy(url, pending.host);
      if (!sameSite) {
        void diag(`adopt-candidate tab=${tabId} 目标 ${urlHost} 非授权域：丢弃候选（根本原则）`);
        void forensics('adopt-dropped', { tabId, accountId: pending.accountId, host: urlHost, reason: 'external-domain' });
        void pushDown(tabId, { op: 'unbound' });
        return;
      }
      if (path.includes('login') && !tokens.get(pending.accountId)?.token) {
        void diag(`adopt-candidate tab=${tabId} 进入登录页：丢弃候选（转原始）`);
        void pushDown(tabId, { op: 'unbound' });
        return;
      }
      if (path.includes('login')) {
        void forensics('adopt-login-landing', { tabId, accountId: pending.accountId, path });
        void diag(`adopt-candidate tab=${tabId} 落登录页但账号仍有 token：照常收编（种子晚到的典型形态）`);
      }
      if (!tokens.get(pending.accountId)?.token) {
        await capturePreJar(pending.accountId, pending.host);
      }
      try {
        bindings.set(tabId, {
          accountId: pending.accountId,
          host: pending.host,
          scheme: url.startsWith('https:') ? 'https' : 'http',
          adopted: true,
        });
        await persistBindings();
        await syncAccountRules(pending.accountId, pending.host);
        await pushBind(tabId);
        void forensics('adopt', { tabId, accountId: pending.accountId, host: pending.host, url });
        void diag(`adopt tab=${tabId} ← 账号=${pending.accountId}（URL 确认后立即收编）`);
      } catch (e) {
        // 看起来像"偶发丢账号"，而 diag 里一条记录都没有。
        void diag(`adopt tab=${tabId} 账号=${pending.accountId} 收编失败：${String(e)}`);
        void forensics('adopt-failed', { tabId, accountId: pending.accountId, error: String(e) });
        return;
      }
      // 取候选账号（不在了就解绑）
      const account = await parallelStore.get(pending.accountId).catch(() => undefined);
      if (!account) {
        void diag(`adopt tab=${tabId} 账号 ${pending.accountId} 已不存在：解绑转原始`);
        void forensics('adopt-dropped', { tabId, accountId: pending.accountId, reason: 'account-missing' });
        await this.unbindTab(tabId);
        void chrome.tabs.reload(tabId).catch(() => undefined);
        return;
      }
      await applyTitle(tabId, account);
      return;
    }

    const binding = bindings.get(tabId);
    if (!binding) {
      return;
    }
    // 记录待判 URL，防种子外流
    let url = '';
    try {
      url = (await chrome.tabs.get(tabId)).url ?? '';
    } catch {
      return;
    }
    if (/^https?:\/\//i.test(url)) {
      if (!ownedBy(url, binding.host)) {
        // ★★ v4.2.32：归属判定与**权限**解耦。
        let host = url;
        try {
          host = new URL(url).hostname;
        } catch {
          // 保留原 URL 供取证
        }
        void diag(`onNavigation 越界 ${host}（绑定 ${binding.host}）：解除 tab=${tabId} 绑定`);
        void forensics('bind-escape', {
          tabId,
          accountId: binding.accountId,
          host,
          bound: binding.host,
        });
        await this.unbindTab(tabId);
        return;
      }
      // 仅限亲子继承页签；账号自己的页签会话过期重登不受影响。
      if (binding.adopted) {
        let path = '';
        try {
          path = new URL(url).pathname.toLowerCase();
        } catch {
          path = '';
        }
        if (path.includes('login')) {
          // ★★ 2026-10-28：**落登录页先别判死**。
          //
          //
          //     额度按页签计、绑定生命周期内不重置：不会变成无限重载。
          const snapToken = tokens.get(binding.accountId)?.token;
          const used = loginGrace.get(tabId) ?? 0;
          if (snapToken && used < LOGIN_GRACE_LIMIT) {
            loginGrace.set(tabId, used + 1);
            void diag(`onNavigation 继承页签 tab=${tabId} 落登录页 ${path}（第 ${used + 1} 次）：重灌种子，暂不解绑`);
            void forensics('adopt-login-grace', { tabId, accountId: binding.accountId, attempt: used + 1, path });
            await pushBind(tabId);
            return;
          }
          void diag(`onNavigation 继承页签 tab=${tabId} 进入登录页 ${path}：转原始页签`);
          await this.unbindTab(tabId);
          void chrome.tabs.reload(tabId).catch(() => undefined);
          return;
        }
      }
    }
    const account = await parallelStore.get(binding.accountId).catch(() => undefined);
    if (!account) {
      return;
    }
    await pushBind(tabId);
    await applyTitle(tabId, account);
  },

  async restore(): Promise<void> {
    void diag('parallelSession.restore 开始');
    await readState();
    enforcement.clear();
    const persisted = new Map<number, {
      host: string;
      token: string | null;
      cookie: string | null;
      scheme?: 'http' | 'https';
    }>();
    for (const [tabId, b] of bindings) {
      if (await isEnforceable(b.host)) {
        persisted.set(tabId, {
          host: b.host,
          token: tokens.get(b.accountId)?.token ?? null,
          cookie: cookieHeaderOf(b.accountId),
          scheme: b.scheme,
        });
      }
    }
    await tabRules.restore(persisted);
    void diag(`parallelSession.restore 完成 persisted=${persisted.size}`);
  },

  async handleTabRemoved(tabId: number): Promise<void> {
    pendingAdoptions.delete(tabId); // 候选页签关闭：清理（未正式收编无残留）
    adoptProbe.delete(tabId);
    pageOpenTargets.delete(tabId);
    loginGrace.delete(tabId);
    reloadRequests.delete(tabId); // v4.2.32：needsReload 令牌桶随页签销毁
    if (bindings.has(tabId)) {
      await this.unbindTab(tabId);
    }
  },
};

async function tabStillAlive(tabId: number): Promise<boolean> {
  try {
    await chrome.tabs.get(tabId);
    return true;
  } catch {
    return false;
  }
}

// 构造带种子快照的绑定载荷
function buildBindPayload(accountId: string, tabId: number | undefined, host: string): BridgeDownPayload {
  const snap = tokens.get(accountId);
  const seed: Record<string, string> = {};
  if (snap?.token) {
    seed['__auth_token__'] = snap.token;
  } else {
    seed['__auth_token__'] = '';
  }
  seed['__auth_user__'] = snap?.authUser ?? '';
  if (snap?.deviceFp) {
    seed['__device_fp__'] = snap.deviceFp;
  }
  // 收集 Cookie 袋（清陈旧值）
  const bag: Record<string, string> = {};
  for (const c of snap?.cookies ?? []) {
    if (!IDENTITY_COOKIE_BLACKLIST.has(c.name)) {
      bag[c.name] = c.value;
    }
  }
  return { op: 'bind', accountId, tabId, host, seed, bag };
}

// URL 是否属于账号站点自己的域
function ownedBy(url: string, siteHost: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    return false;
  }
  const bare = bareHostOf(siteHost);
  const host = bareHostOf(u.hostname);
  if (host !== bare && !host.endsWith(`.${bare}`)) {
    return false;
  }
  const wantPort = portOfHost(siteHost);
  if (wantPort === null) {
    return true;
  }
  const actual = u.port || (u.protocol === 'https:' ? '443' : '80');
  return actual === wantPort;
}

// host 去端口去方括号转小写
function bareHostOf(host: string): string {
  const h = host.trim().toLowerCase();
  if (h.startsWith('[')) {
    const end = h.indexOf(']');
    return end >= 0 ? h.slice(1, end) : h;
  }
  const idx = h.indexOf(':');
  return idx >= 0 ? h.slice(0, idx) : h;
}

// 取 host 的显式端口
function portOfHost(host: string): string | null {
  const idx = host.lastIndexOf(':');
  if (idx < 0) {
    return null;
  }
  const tail = host.slice(idx + 1);
  return /^\d+$/.test(tail) ? tail : null;
}

// 桥消息是否来自绑定站点 frame
function senderMatchesBinding(sender: BridgeSender, binding: ParBinding): boolean {
  const raw = sender.url ?? '';
  if (!raw) {
    return false;
  }
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    return false;
  }
  if (bareHostOf(u.hostname) !== bareHostOf(binding.host)) {
    return false;
  }
  const wantPort = portOfHost(binding.host);
  if (wantPort === null) {
    return true;
  }
  const actual = u.port || (u.protocol === 'https:' ? '443' : '80');
  return actual === wantPort;
}

// needsReload 限流窗口
const RELOAD_WINDOW_MS = 60_000;
const RELOAD_MAX_PER_WINDOW = 3;
const RELOAD_MIN_GAP_MS = 4_000;
const reloadRequests = new Map<number, number[]>();

function allowReloadForRecover(tabId: number): boolean {
  const now = Date.now();
  const hits = (reloadRequests.get(tabId) ?? []).filter((t) => now - t < RELOAD_WINDOW_MS);
  const last = hits.length ? hits[hits.length - 1]! : 0;
  if (hits.length >= RELOAD_MAX_PER_WINDOW || (last !== 0 && now - last < RELOAD_MIN_GAP_MS)) {
    reloadRequests.set(tabId, hits);
    return false;
  }
  hits.push(now);
  reloadRequests.set(tabId, hits);
  return true;
}

// 比对文档时忽略 hash
function stripHash(url: string): string {
  const i = url.indexOf('#');
  return (i >= 0 ? url.slice(0, i) : url).trim();
}

// 登记收编候选并立即结算
function registerAdoptCandidate(tabId: number, accountId: string, host: string, via: string): void {
  if (bindings.has(tabId) || pendingAdoptions.has(tabId)) {
    return;
  }
  pendingAdoptions.set(tabId, { accountId, host, expires: Date.now() + PENDING_ADOPT_TTL });
  void forensics('adopt-candidate', { tabId, accountId, host, via });
  void diag(`adopt-candidate tab=${tabId} ← ${via} 账号=${accountId}（候选，待 URL 确认）`);
  void (async () => {
    try {
      await parallelSession.onNavigation(tabId); // URL 已落地就地收编；没落地会原样保留候选
    } catch {
    }
    reapCandidateLater(tabId, 0); // 还没落地 ⇒ 800ms×3 后按直通放行
  })();
}

// 找复制页签的源页签
async function findDuplicateSource(
  tab: chrome.tabs.Tab,
): Promise<{ tabId: number; binding: ParBinding } | undefined> {
  const tabId = tab.id;
  if (tabId === undefined) {
    return undefined;
  }
  const wanted = stripHash((tab as { pendingUrl?: string }).pendingUrl || tab.url || '');
  if (!wanted) {
    return undefined;
  }
  let siblings: chrome.tabs.Tab[];
  try {
    siblings = await chrome.tabs.query({ windowId: tab.windowId });
  } catch {
    return undefined;
  }
  for (const index of [tab.index - 1, tab.index + 1]) {
    if (index < 0) {
      continue;
    }
    const cand = siblings.find((t) => t.id !== tabId && t.index === index);
    if (!cand || cand.id === undefined) {
      continue;
    }
    const binding = bindings.get(cand.id);
    if (!binding) {
      continue;
    }
    if (stripHash(cand.url || '') !== wanted) {
      continue;
    }
    return { tabId: cand.id, binding };
  }
  return undefined;
}

// 壳请求刷新时的唯一执行点
async function reloadForRecover(tabId: number, reason: string): Promise<void> {
  const tab = await chrome.tabs.get(tabId).catch(() => undefined);
  if (tab && isNavigating(tab)) {
    void forensics('recover-skipped', {
      tabId,
      reason,
      why: 'navigating',
      pending: tab.pendingUrl ?? '',
      current: tab.url ?? '',
    });
    void diag(`recover tab=${tabId} 跳过刷新：页签正在导航（新文档会自己 hello）`);
    return;
  }
  void forensics('recover-reload', { tabId, reason });
  void diag(`recover tab=${tabId} 刷新重来（${reason || 'late-bind'}）`);
  await chrome.tabs.reload(tabId).catch(() => undefined);
}

// 待判页签的定夺
async function decideAdoption(tabId: number): Promise<void> {
  const probe = adoptProbe.get(tabId);
  if (!probe) {
    return;
  }
  if (Date.now() - probe.at > ADOPT_PROBE_TTL) {
    adoptProbe.delete(tabId);
    return;
  }
  await ensureReady();
  if (bindings.has(tabId) || pendingAdoptions.has(tabId)) {
    adoptProbe.delete(tabId);
    return;
  }
  let tab: chrome.tabs.Tab;
  try {
    tab = await chrome.tabs.get(tabId);
  } catch {
    adoptProbe.delete(tabId); // 页签已关
    return;
  }
  const sourceTabId = pageOpenTargets.get(tabId);
  pageOpenTargets.delete(tabId);
  adoptProbe.delete(tabId);
  if (sourceTabId !== undefined) {
    const parent = bindings.get(sourceTabId) ?? bindings.get(probe.openerId);
    if (!parent) {
      void pushDown(tabId, { op: 'unbound' });
      return;
    }
    registerAdoptCandidate(tabId, parent.accountId, parent.host, `page-open←${sourceTabId}`);
    return;
  }
  // 复制页签的源页签（别用 opener）
  const source = await findDuplicateSource(tab);
  if (!source) {
    void forensics('adopt-duplicate-unresolved', { tabId, openerId: probe.openerId });
    void diag(`adopt-probe tab=${tabId} 判为复制页签但找不到源页签：保持原生（绝不串号）`);
    void pushDown(tabId, { op: 'unbound' });
    return;
  }
  void forensics('adopt-duplicate', {
    tabId,
    openerId: probe.openerId,
    sourceTabId: source.tabId,
    accountId: source.binding.accountId,
  });
  void diag(`adopt-probe tab=${tabId} 判为复制页签：源=${source.tabId} 账号=${source.binding.accountId}`);
  registerAdoptCandidate(tabId, source.binding.accountId, source.binding.host, `duplicate←${source.tabId}`);
}

// 用 openerTabId 补登记候选
async function ensureAdoptionCandidate(tabId: number): Promise<void> {
  const existing = pendingAdoptions.get(tabId);
  if (existing) {
    if (Date.now() <= existing.expires) {
      return;
    }
    pendingAdoptions.delete(tabId);
  }
  await ensureReady();
  if (bindings.has(tabId)) {
    return;
  }
  if (adoptProbe.has(tabId)) {
    return;
  }
  let tab: chrome.tabs.Tab;
  try {
    tab = await chrome.tabs.get(tabId);
  } catch {
    return; // 页签已关
  }
  const openerId = tab.openerTabId;
  if (openerId === undefined) {
    return;
  }
  const parent = bindings.get(openerId);
  if (!parent) {
    return;
  }
  // ★ 只给"可能是本账号站点"的子页签发 hold。
  const pending = (tab as { pendingUrl?: string }).pendingUrl || tab.url || '';
  if (pending && pending !== 'about:blank') {
    let host = '';
    try {
      host = new URL(pending).host;
    } catch {
      host = '';
    }
    if (host && host !== parent.host) {
      return;
    }
  }
  pendingAdoptions.set(tabId, {
    accountId: parent.accountId,
    host: parent.host,
    expires: Date.now() + PENDING_ADOPT_TTL,
  });
  void forensics('adopt-candidate', { tabId, accountId: parent.accountId, host: parent.host, via: 'hello' });
  void diag(`adopt-candidate tab=${tabId} ← opener=${openerId} 账号=${parent.accountId}（hello 兜底登记）`);
  reapCandidateLater(tabId, 0);
}

// 兜底候选的收尾（最多重试 3 次）
function reapCandidateLater(tabId: number, attempt: number): void {
  setTimeout(() => {
    const pending = pendingAdoptions.get(tabId);
    if (!pending) {
      return; // 已被 onNavigation 结算，或页签已关/候选已撤
    }
    void (async () => {
      let tab: chrome.tabs.Tab | undefined;
      try {
        tab = await chrome.tabs.get(tabId);
      } catch {
        pendingAdoptions.delete(tabId); // 页签已关
        return;
      }
      const url = (tab as { pendingUrl?: string }).pendingUrl || tab.url || '';
      if (/^https?:\/\//i.test(url)) {
        await parallelSession.onNavigation(tabId); // 复用同一条判定：收编或丢弃都会 pushDown
        return;
      }
      if (attempt < 3) {
        reapCandidateLater(tabId, attempt + 1);
        return;
      }
      pendingAdoptions.delete(tabId);
      void diag(`adopt-candidate tab=${tabId} 等待 URL 超时：按直通放行`);
      void pushDown(tabId, { op: 'unbound' });
    })();
  }, 800);
}

async function pushBind(tabId: number): Promise<void> {
  const binding = bindings.get(tabId);
  if (!binding) {
    return;
  }
  await pushDown(tabId, buildBindPayload(binding.accountId, tabId, binding.host));
}

async function pushDown(tabId: number, payload: BridgeDownPayload): Promise<void> {
  try {
    //
    //
    await chrome.tabs.sendMessage(
      tabId,
      { type: CONTENT_MESSAGE.bridgeDown, payload },
      { frameId: 0 },
    );
  } catch {
  }
}

/** 装载事件监听；由 service-worker 调用一次 */
export function registerParallelHandlers(): void {
  void ensureReady();

  chrome.runtime.onStartup?.addListener(() => {
    readyPromise = undefined;
    void ensureReady();
  });

  chrome.tabs.onRemoved.addListener((tabId) => {
    void parallelSession.handleTabRemoved(tabId);
  });

  chrome.tabs.onCreated.addListener((tab) => {
    void parallelSession.adoptFromOpener(tab);
  });

  chrome.webNavigation.onCreatedNavigationTarget.addListener((details) => {
    const tabId = details.tabId;
    const sourceTabId = details.sourceTabId;
    if (typeof tabId !== 'number' || typeof sourceTabId !== 'number' || sourceTabId < 0) {
      return;
    }
    pageOpenTargets.set(tabId, sourceTabId);
    if (pageOpenTargets.size > 200) {
      pageOpenTargets.clear();
      pageOpenTargets.set(tabId, sourceTabId);
    }
  });

  chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
    if (changeInfo.status === 'loading') {
      void parallelSession.onNavigation(tabId);
    }
  });

  chrome.cookies.onChanged.addListener((change) => {
    void evictJarCookie(change);
  });

  if (chrome.webRequest?.onHeadersReceived) {
    chrome.webRequest.onHeadersReceived.addListener(
      (details: {
        tabId: number;
        url: string;
        statusCode?: number;
        type?: string;
        responseHeaders?: { name: string; value?: string }[];
      }) => {
        trackCookieAttribution(details);
        void captureResponseCookies(details);
        void reportFailureStatus(details);
      },
      { urls: ['*://*/*'] },
      ['responseHeaders', 'extraHeaders'],
    );
  }

  void cleanupStaleBindings();
}

const SCHEME_FLIP_ERRORS = new Set([
  'net::ERR_SSL_PROTOCOL_ERROR',
  'net::ERR_CONNECTION_REFUSED',
  'net::ERR_CONNECTION_RESET',
  'net::ERR_EMPTY_RESPONSE',
]);
const schemeFlipAt = new Map<string, number>();

// 判断是否 scheme 类网络错误
export function isSchemeFlipError(error: string): boolean {
  return SCHEME_FLIP_ERRORS.has(error);
}

export async function handleOpenError(tabId: number, error: string): Promise<boolean> {
  const binding = bindings.get(tabId);
  if (!binding || !SCHEME_FLIP_ERRORS.has(error)) {
    return false;
  }
  const account = await parallelStore.get(binding.accountId).catch(() => null);
  if (!account) {
    return false;
  }
  const now = Date.now();
  if (now - (schemeFlipAt.get(binding.accountId) ?? 0) < 15_000) {
    return false; // 翻转冷却中：让当前重开结果先落地
  }
  const current = account.scheme ?? 'https';
  const flipped: Scheme = current === 'https' ? 'http' : 'https';
  schemeFlipAt.set(binding.accountId, now);
  await parallelStore.updateScheme(binding.accountId, flipped);
  const hasToken = Boolean(tokens.get(binding.accountId)?.token);
  const url = `${flipped}://${account.siteHost}${hasToken ? '/' : '/login'}`;
  void diag(`handleOpenError(${binding.accountId}) ${error} → scheme 自学习 ${current}→${flipped}，重开 ${url}`);
  await chrome.tabs.update(tabId, { url });
  return true;
}

/** 恢复时清理指向已不存在标签页的陈旧绑定 */
async function cleanupStaleBindings(): Promise<void> {
  for (const tabId of Array.from(bindings.keys())) {
    const alive = await tabStillAlive(tabId);
    if (!alive) {
      await parallelSession.handleTabRemoved(tabId);
    }
  }
}

// 云端账号数据读写

import { LOCAL_KEYS, SESSION_COLORS } from '../../shared/constants';
import type {
  CloudDeleteProjectResult,
  CloudDeleteSiteResult,
  CloudProjectSummary,
  CloudSiteSummary,
  CloudUiState,
  ParallelAccount,
  ParBox,
  SiteKind,
} from '../../shared/types';
import { isOfflineError, OfflineError } from './offline';
import { deriveSiteNameFromHost } from '../../shared/snake-case';
import { resolveCloudAvatarUrl } from '../../shared/avatar-url';
//     （诊断包里）。分工见 AGENTS.md 规则 22。
import { getLogger } from '../../shared/log';

const log = getLogger('cloud-store');
import type { ParallelStore } from './parallel-store';

// 云端服务默认地址
export const CLOUD_DEFAULT_BASE_URL = 'https://www.dragonrain.top';

// 云端会话令牌与口令密钥
export interface CloudAuth {
  baseUrl: string;
  token: string;
  fernetKey?: string;
  email?: string;
  displayName?: string;
  avatar?: string;
}

const ACCOUNTS_TTL_MS = 5000;
// 站点/盒子表缓存 TTL
const META_TTL_MS = 30_000;
const REQUEST_TIMEOUT_MS = 15_000;

export async function getCloudAuth(): Promise<CloudAuth | null> {
  const stored = await chrome.storage.local.get(LOCAL_KEYS.cloudAuth);
  let auth = stored[LOCAL_KEYS.cloudAuth] as CloudAuth | null | undefined;
  // 4.9.4：云端登录态恢复跨重启保存（只存本机扩展存储，不参与同步）。
  // 升级兼容：4.9.1–4.9.3 把令牌暂存在 session；同一浏览器会话内升级时接回 local。
  if (auth === undefined) {
    const legacy = await chrome.storage.session.get(LOCAL_KEYS.cloudAuth).catch(() => ({} as Record<string, unknown>));
    auth = legacy[LOCAL_KEYS.cloudAuth] as CloudAuth | null | undefined;
    if (auth !== undefined) {
      await chrome.storage.local.set({ [LOCAL_KEYS.cloudAuth]: auth });
      await chrome.storage.session.remove(LOCAL_KEYS.cloudAuth).catch(() => undefined);
    }
  }
  if (!auth || typeof auth.token !== 'string' || !auth.token.trim()) {
    return null;
  }
  const baseUrl = normalizeBaseUrl(auth.baseUrl);
  return {
    ...auth,
    baseUrl,
    token: auth.token.trim(),
    avatar: resolveCloudAvatarUrl(baseUrl, auth.avatar),
  };
}

export async function setCloudAuth(auth: CloudAuth | null): Promise<void> {
  await chrome.storage.local.set({ [LOCAL_KEYS.cloudAuth]: auth });
  await chrome.storage.session.remove(LOCAL_KEYS.cloudAuth).catch(() => undefined);
}

function normalizeBaseUrl(raw: string | undefined): string {
  const t = (raw ?? '').trim() || CLOUD_DEFAULT_BASE_URL;
  try {
    const u = new URL(t);
    if (u.hostname === 'www.dragonrain.top' && u.port === '8443') {
      u.port = '';
      return u.origin;
    }
  } catch {
  }
  return t.replace(/\/+$/, '');
}

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

function asArray(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

/** 兼容「裸数组」与「{ key: [...] }」两种信封 */
function pickArray(data: unknown, key: string): unknown[] {
  if (Array.isArray(data)) {
    return data;
  }
  const rec = asRecord(data);
  return asArray(rec[key]);
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

function num(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

const HOST_RE = /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?(?::\d{1,5})?$/i;

// 从 URL 取 host（含端口）
export function hostOfUrl(raw: unknown): string {
  const t = str(raw).trim();
  if (!t) {
    return '';
  }
  let host = '';
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? t : `https://${t}`);
    host = u.host.toLowerCase();
  } catch {
    host = t.replace(/\/.*$/, '').toLowerCase();
  }
  return HOST_RE.test(host) ? host : '';
}

// 判断字符串是否像 host
function looksLikeHost(raw: unknown): string {
  const t = str(raw).trim().toLowerCase();
  return HOST_RE.test(t) ? t : '';
}

// 按账号 id 稳定取色
function colorOf(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  }
  return SESSION_COLORS[hash % SESSION_COLORS.length];
}

function errorDetail(data: unknown, raw: string): string {
  const rec = asRecord(data);
  const rawDetail = rec.detail ?? rec.error ?? rec.message;
  // 从响应体提取可读错误说明
  const detail =
    typeof rawDetail === 'string'
      ? rawDetail
      : str(asRecord(rawDetail).message) || str(asRecord(rawDetail).error);
  if (detail) {
    return detail.slice(0, 300);
  }
  return raw.trim().slice(0, 200);
}

function originPattern(baseUrl: string): string | null {
  try {
    return `${new URL(baseUrl).origin}/*`;
  } catch {
    return null;
  }
}

// 非 https 云端地址的拒绝原因
function insecureBaseReason(base: string): string | null {
  let u: URL;
  try {
    u = new URL(base);
  } catch {
    return `云端地址不可解析：${base}（请检查设置里的服务地址）`;
  }
  if (u.protocol === 'https:') return null;
  if (u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost' || u.hostname === '[::1]')) {
    return null;
  }
  return `云端地址必须使用 https（当前 ${u.protocol}//${u.host}）：登录令牌不能经明文 HTTP 传输`;
}

// 检查是否已授权该 host
async function hasHostAccess(baseUrl: string): Promise<boolean> {
  const pattern = originPattern(baseUrl);
  if (!pattern) return false;
  try {
    return await chrome.permissions.contains({ origins: [pattern] });
  } catch {
    return false;
  }
}

// 发一次性 JSON 请求
async function requestJson<T>(
  baseUrl: string,
  path: string,
  init: { method?: string; token?: string; body?: unknown; preserveSessionOnAuthError?: boolean } = {},
): Promise<T> {
  // 云端请求唯一出口（地址校验）
  const base = normalizeBaseUrl(baseUrl);
  const insecure = insecureBaseReason(base);
  if (insecure) {
    log.error('拒绝非 https 云端请求 %s %s', init.method ?? 'GET', path);
    throw new Error(insecure);
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(`${base}${path}`, {
      method: init.method ?? 'GET',
      headers: {
        ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}),
        ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }),
        'X-Akso-Client': 'akso-pass',
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      cache: 'no-store',
      signal: ctrl.signal,
    });
  } catch {
    //   而不是一句普通的 `Error`。理由：门面要靠它区分
    //   「网络不通」（读路径可以回落到只读副本）与
    //   看着一份旧数据以为还能用，于是不去重新登录）。
    //   在此之前二者都只是一句 `Error`，无法区分。
    //
    log.warn('网络层失败 %s %s → 抛 OfflineError（读路径可回落只读副本）', init.method ?? 'GET', path);
    throw new OfflineError('读取云端');
  } finally {
    clearTimeout(timer);
  }

  const text = await res.text().catch(() => '');
  let data: unknown;
  try {
    data = text ? JSON.parse(text) : undefined;
  } catch {
    data = undefined;
  }

  if (!res.ok) {
    // 403 也有「不是会话失效」的一种：删除项目时二次校验 akso-cloud 登录密码失败
    // （服务端回 `{code:'bad_password'}`）。这种不能清会话，否则用户输错一次口令就被登出。
    const structuredDetail = asRecord(asRecord(data).detail);
    const passwordMismatch = res.status === 403 && structuredDetail.code === 'bad_password';
    if ((res.status === 401 || res.status === 403) && !passwordMismatch && !init.preserveSessionOnAuthError) {
      if (init.token) {
        log.warn('云端 %s %s → %d：会话已失效，清 cloudAuth（数据源保持 cloud）',
          init.method ?? 'GET', path, res.status);
        await setCloudAuth(null);
        invalidateCloudCache();
      }
      throw new Error(`登录已过期（HTTP ${res.status}）：请在管理页点「重新登录」重新登录云端账号库`);
    }
    const detail = errorDetail(data, text);
    log.error('云端 %s %s → %d（非离线，读路径不会回落）',
      init.method ?? 'GET', path, res.status);
    // 把服务端 detail 挂到 Error
    const err = new Error(`云端请求失败（HTTP ${res.status}）${detail ? `：${detail}` : ''}`) as Error & {
      status?: number;
      detail?: unknown;
    };
    err.status = res.status;
    // 云端大多数接口用 `detail: string`，少数用对象（如 bad_password）；两者都保留，
    // 否则账号页面的 friendlyError 只能退回泛化提示，用户看不到“登录密码不正确”等原因。
    err.detail = asRecord(data).detail ?? (detail || undefined);
    throw err;
  }
  if (data === undefined && text.trim()) {
    log.error('云端 %s %s → 200 但响应不是 JSON（疑似代理/门户劫持）',
      init.method ?? 'GET', path);
    throw new Error('云端响应不是合法 JSON（可能被网络代理拦截），已中止以免误读数据');
  }
  return data as T;
}

/** 带会话令牌的业务请求 */
export async function cloudRequest<T>(
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<T> {
  const auth = await getCloudAuth();
  if (!auth) {
    throw new Error('云端未授权：请先在管理页点「重新登录」登录云端账号库');
  }
  if (!(await hasHostAccess(auth.baseUrl))) {
    throw new Error(`云端不可用：扩展尚未获得 ${auth.baseUrl} 的访问授权（请在管理页点「重新登录」重新发起授权）`);
  }
  return requestJson<T>(auth.baseUrl, path, { ...init, token: auth.token });
}

/**
 * 个人中心的账号请求：401/403 由调用方按接口语义处理，**不能**因为
 * 「原密码不正确」或登录时的一次 401 就把本机 cloudAuth 清掉。
 */
export async function cloudAccountRequest<T>(
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<T> {
  const auth = await getCloudAuth();
  if (!auth) {
    throw new Error('请先登录 Akso Cloud。');
  }
  if (!(await hasHostAccess(auth.baseUrl))) {
    throw new Error(`云端不可用：扩展尚未获得 ${auth.baseUrl} 的访问授权。`);
  }
  return requestJson<T>(auth.baseUrl, path, { ...init, token: auth.token, preserveSessionOnAuthError: true });
}

/** 登录/注册/验证码接口：尚未持有（或无需）会话，也不能触发会话过期清理。 */
export async function cloudPublicAccountRequest<T>(
  path: string,
  init: { method?: string; body?: unknown } = {},
  baseUrl: string = CLOUD_DEFAULT_BASE_URL,
  token?: string,
): Promise<T> {
  const base = normalizeBaseUrl(baseUrl);
  if (!(await hasHostAccess(base))) {
    throw new Error(`云端不可用：扩展尚未获得 ${base} 的访问授权。`);
  }
  return requestJson<T>(base, path, {
    ...init,
    ...(token ? { token } : {}),
    preserveSessionOnAuthError: true,
  });
}

/** 管理台读取反馈图片：带会话在后台取二进制，页面只接收 data URL。 */
export async function cloudAccountDataUrl(path: string): Promise<{ dataUrl: string }> {
  const auth = await getCloudAuth();
  if (!auth) throw new Error('请先登录 Akso Cloud。');
  if (!(await hasHostAccess(auth.baseUrl))) throw new Error('云端不可用：扩展尚未获得 Akso Cloud 的访问授权。');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(`${auth.baseUrl}${path}`, {
      headers: { Authorization: `Bearer ${auth.token}`, 'X-Akso-Client': 'akso-pass' },
      cache: 'no-store',
      signal: ctrl.signal,
    });
  } catch {
    throw new OfflineError('读取云端');
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    let data: unknown;
    try { data = text ? JSON.parse(text) : undefined; } catch { data = undefined; }
    const err = new Error(`云端请求失败（HTTP ${res.status}）`) as Error & { status?: number; detail?: unknown };
    err.status = res.status;
    err.detail = asRecord(data).detail ?? errorDetail(data, text);
    throw err;
  }
  const mime = (res.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(mime)) throw new Error('反馈图片格式不受支持');
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length > 5 * 1024 * 1024) throw new Error('反馈图片过大，无法预览');
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return { dataUrl: `data:${mime};base64,${btoa(binary)}` };
}

// 取已登录账号邮箱（失败空串）
export async function fetchMeEmail(): Promise<string> {
  try {
    const me = asRecord(await cloudRequest<unknown>('/api/auth/me'));
    return str(asRecord(me.user).email) || str(me.email);
  } catch {
    return '';
  }
}

interface CloudSite {
  id: string;
  name: string;
  baseUrl: string;
  host: string;
  /** 用户备注（云端控制台可编辑；扩展的站点编辑弹窗也带这一格）。 */
  note: string;
  /** 站点标记（'' = 未标记；旧服务端没有这一列时也是 ''） */
  kind: SiteKind | '';
  /** 归属项目（'' = 未分组） */
  projectId: string;
  projectName: string;
  accountCount: number;
  displayName: string;
}

/** 云端项目（2026-12-14；旧服务端没有项目时列表为空） */
interface CloudProject {
  id: string;
  name: string;
  note: string;
  siteCount: number;
  accountCount: number;
  sortOrder: number;
}

let accountCache: { at: number; rows: Record<string, unknown>[] } | null = null;
let siteCache: { at: number; rows: CloudSite[] } | null = null;
let boxCache: { at: number; rows: ParBox[]; default: string } | null = null;

// 写操作后让下一次读重拉
export function invalidateCloudCache(): void {
  accountCache = null;
  siteCache = null;
  boxCache = null;
}

async function loadRawAccounts(force = false): Promise<Record<string, unknown>[]> {
  if (!force && accountCache && Date.now() - accountCache.at < ACCOUNTS_TTL_MS) {
    return accountCache.rows;
  }
  const data = await cloudRequest<unknown>('/api/accounts');
  const rows = pickArray(data, 'accounts').map(asRecord);
  accountCache = { at: Date.now(), rows };
  return rows;
}

function mapCloudSite(raw: unknown): CloudSite {
  const rec = asRecord(raw);
  const baseUrl = str(rec.baseUrl);
  const host = hostOfUrl(baseUrl) || hostOfUrl(rec.host);
  const name = str(rec.name);
  const kindRaw = str(rec.kind);
  return {
    id: str(rec.id),
    name,
    baseUrl,
    host,
    note: str(rec.note),
    kind: SITE_KIND_SET.has(kindRaw) ? (kindRaw as SiteKind) : '',
    projectId: str(rec.projectId),
    projectName: str(rec.projectName),
    accountCount: num(rec.accountCount) ?? 0,
    // 直接用 name 就等于永远显示一长串域名）。
    displayName: name && name !== host ? name : deriveSiteNameFromHost(host),
  };
}

const SITE_KIND_SET = new Set<string>(['cloud', 'config', 'verify', 'prod', 'other']);

function siteSummary(site: CloudSite): CloudSiteSummary {
  return {
    id: site.id,
    host: site.host,
    name: site.name,
    displayName: site.displayName,
    baseUrl: site.baseUrl,
    note: site.note,
    kind: site.kind,
    projectId: site.projectId,
    projectName: site.projectName,
    accountCount: site.accountCount,
  };
}

function mapCloudProject(raw: unknown): CloudProject {
  const rec = asRecord(raw);
  return {
    id: str(rec.id),
    name: str(rec.name),
    note: str(rec.note),
    siteCount: num(rec.siteCount) ?? 0,
    accountCount: num(rec.accountCount) ?? 0,
    sortOrder: num(rec.sortOrder) ?? 0,
  };
}

function projectSummary(p: CloudProject): CloudProjectSummary {
  return {
    id: p.id,
    name: p.name,
    note: p.note,
    siteCount: p.siteCount,
    accountCount: p.accountCount,
    sortOrder: p.sortOrder,
  };
}

function mapParBox(raw: unknown): ParBox {
  const rec = asRecord(raw);
  return {
    name: str(rec.name),
    isDefault: rec.isDefault === true,
    disabled: rec.disabled === true,
    autoDisabled: rec.autoDisabled === true,
    count: num(rec.count) ?? 0,
    renameable: rec.renameable !== false,
    deletable: rec.deletable !== false,
    bindable: rec.bindable !== false,
    siteId: str(rec.siteId),
    siteName: str(rec.siteName),
    projectId: str(rec.projectId),
    projectName: str(rec.projectName),
    sortOrder: num(rec.sortOrder) ?? 0,
  };
}

async function loadSites(force = false): Promise<CloudSite[]> {
  if (!force && siteCache && Date.now() - siteCache.at < META_TTL_MS) {
    return siteCache.rows;
  }
  const rows = pickArray(await cloudRequest<unknown>('/api/sites'), 'sites')
    .map(mapCloudSite)
    .filter((s) => Boolean(s.id));
  siteCache = { at: Date.now(), rows };
  return rows;
}

async function loadBoxes(force = false): Promise<{ rows: ParBox[]; default: string }> {
  if (!force && boxCache && Date.now() - boxCache.at < META_TTL_MS) {
    return boxCache;
  }
  const data = asRecord(await cloudRequest<unknown>('/api/boxes'));
  // 照抄服务端盒子字段
  const rows = pickArray(data, 'boxes').map(mapParBox).filter((b) => Boolean(b.name));
  const def = str(data.default) || rows.find((b) => b.isDefault)?.name || '';
  boxCache = { at: Date.now(), rows, default: def };
  return boxCache;
}

// 拉云端权威盒子名单
export async function fetchCloudBoxes(force = false): Promise<{ boxes: ParBox[]; default: string } | null> {
  try {
    const { rows, default: def } = await loadBoxes(force);
    return { boxes: rows.filter((b) => Boolean(b.name)), default: def };
  } catch (e) {
    log.warn(
      '取云端盒子失败 ⇒ 对账跳过（界面可能显示旧盒子列表 / 轮盘少盒子）: %s',
      e instanceof Error ? e.message : String(e),
    );
    return null;
  }
}

// 新建盒子（写云端）
async function createBoxOnCloud(name: string, projectId = ''): Promise<{ name: string }> {
  const trimmed = name.trim();
  if (!trimmed) {
    throw new Error('盒子名不能为空');
  }
  const existing = await loadBoxes(true);
  if (existing.rows.some((b) => b.name === trimmed)) {
    throw new Error(`盒子「${trimmed}」已存在`);
  }
  const res = asRecord(
    await cloudRequest<unknown>('/api/boxes', {
      method: 'POST',
      body: { name: trimmed, projectId: projectId.trim() },
    }),
  );
  invalidateCloudCache();
  return { name: str(res.name) || trimmed };
}

// 禁用/启用盒子（写云端）
async function toggleBoxOnCloud(name: string): Promise<{ disabled: boolean }> {
  const trimmed = name.trim();
  if (!trimmed) {
    throw new Error('盒子名为空');
  }
  const { rows, default: def } = await loadBoxes(true);
  const box = rows.find((b) => b.name === trimmed);
  if (box?.isDefault || trimmed === def) {
    throw new Error('默认盒子不能手动禁用 —— 它只在自己为空时自动跳过');
  }
  const res = asRecord(
    await cloudRequest<unknown>('/api/boxes/toggle', { method: 'POST', body: { name: trimmed } }),
  );
  invalidateCloudCache();
  return { disabled: res.disabled === true };
}

// 盒子关联站点（空串=解绑）
async function bindBoxSiteOnCloud(name: string, siteId: string): Promise<{ siteId: string; changed: boolean }> {
  const trimmed = name.trim();
  if (!trimmed) {
    throw new Error('盒子名为空');
  }
  const res = asRecord(
    await cloudRequest<unknown>('/api/boxes/bind-site', {
      method: 'POST',
      body: { name: trimmed, siteId: (siteId || '').trim() },
    }),
  );
  invalidateCloudCache();
  return { siteId: str(res.siteId), changed: res.changed === true };
}

/** 默认盒名（上传时要把等于它的 box 名翻译回空串） */
async function defaultBoxName(): Promise<string> {
  try {
    return (await loadBoxes()).default;
  } catch {
    return ''; // 拿不到默认盒名时不翻译（宁可原样传，也不猜一个名字）
  }
}

// 云端账号记录转账号对象
function toAccount(rec: Record<string, unknown>, siteById: Map<string, CloudSite>, defaultBox: string): ParallelAccount {
  const id = str(rec.id);
  const username = str(rec.username);
  const siteId = str(rec.siteId) || str(asRecord(rec.site).id);
  const site = siteById.get(siteId);
  const host =
    looksLikeHost(rec.siteHost) ||
    hostOfUrl(rec.baseUrl) ||
    hostOfUrl(asRecord(rec.site).baseUrl) ||
    site?.host ||
    looksLikeHost(rec.siteName) ||
    '';
  const boxName = str(rec.box).trim();
  // 默认盒名还原成无 box 字段
  const box = boxName && boxName !== defaultBox ? boxName : '';
  const schemeRaw = str(rec.scheme);
  const updatedAt = num(rec.updatedAt) ?? num(rec.createdAt) ?? 0;
  return {
    id,
    siteHost: host,
    ...(schemeRaw === 'http' || schemeRaw === 'https' ? { scheme: schemeRaw } : {}),
    tabName: str(rec.tabName) || username,
    username,
    color: colorOf(id),
    ...(box ? { box } : {}),
    ...(siteId ? { siteId } : {}),
    ...(site?.kind ? { siteKind: site.kind } : {}),
    ...(str(rec.note) ? { note: str(rec.note) } : {}),
    sortOrder: num(rec.sortOrder) ?? 0,
    hasPassword: rec.hasPassword === true || Boolean(str(rec.passwordEnc)),
    createdAt: num(rec.createdAt) ?? updatedAt,
    updatedAt,
  };
}

async function listAll(): Promise<ParallelAccount[]> {
  const [rows, sites, boxes] = await Promise.all([loadRawAccounts(), loadSites(), loadBoxes()]);
  const byId = new Map(sites.map((s) => [s.id, s] as const));
  const accounts = rows.map((rec) => toAccount(rec, byId, boxes.default));
  const broken = accounts.filter((a) => !a.id).length;
  if (broken > 0) {
    throw new Error(`云端返回的 ${broken} 条账号缺少 id：数据格式不符，已中止（避免误读列表）`);
  }
  return accounts;
}

async function fetchUiState(): Promise<CloudUiState> {
  const data = asRecord(await cloudRequest<unknown>('/api/ui/state'));
  if (str(data.format) !== 'akso-cloud-ui-state') {
    throw new Error('云端 UI 状态格式不识别（可能是旧服务端）');
  }
  const sites = pickArray(data, 'sites').map(mapCloudSite).filter((s) => Boolean(s.id));
  const boxes = pickArray(data, 'boxes').map(mapParBox).filter((b) => Boolean(b.name));
  const defaultBox = str(data.defaultBox) || boxes.find((b) => b.isDefault)?.name || '';
  const siteById = new Map(sites.map((s) => [s.id, s] as const));
  const accounts = pickArray(data, 'accounts')
    .map(asRecord)
    .map((rec) => toAccount(rec, siteById, defaultBox));
  const broken = accounts.filter((a) => !a.id).length;
  if (broken > 0) {
    throw new Error(`云端 UI 状态有 ${broken} 条账号缺少 id：已中止，避免误读列表`);
  }
  return {
    revision: num(data.revision) ?? 0,
    accounts,
    sites: sites.map(siteSummary),
    projects: pickArray(data, 'projects').map(mapCloudProject).filter((p) => Boolean(p.id)).map(projectSummary),
    boxes,
    defaultBox,
  };
}

async function getOne(id: string): Promise<ParallelAccount> {
  const hit = (await listAll()).find((a) => a.id === id);
  if (!hit) {
    throw new Error(`账号不存在: ${id}`);
  }
  return hit;
}

async function patchAccount(id: string, patch: Record<string, unknown>): Promise<void> {
  await cloudRequest(`/api/accounts/${encodeURIComponent(id)}`, { method: 'PATCH', body: patch });
  invalidateCloudCache();
}

// 站点清单（host→自定义名）
async function loadSiteNames(force = false): Promise<CloudSiteSummary[]> {
  const sites = await loadSites(force);
  return sites.map(siteSummary);
}

// 建站时顺带落名（存在则更新）
async function upsertSiteOnCloud(
  host: string,
  name: string,
  createBox = false,
  scheme: 'http' | 'https' = 'https',
  extra: { projectId?: string; siteKind?: SiteKind | '' } = {},
): Promise<void> {
  const wanted = host.trim().toLowerCase();
  const name2 = name.trim() || wanted;
  const sites = await loadSites(true);
  const hit = sites.find((s) => s.host === wanted);
  if (hit) {
    const body: Record<string, string> = {};
    if (hit.name !== name2) {
      body.name = name2;
    }
    // 只有调用方明确带了项目/标记才提交（建账号路径不带，不能把已有标记清掉）
    if (extra.projectId !== undefined && hit.projectId !== extra.projectId) {
      body.projectId = extra.projectId;
    }
    if (extra.siteKind !== undefined && hit.kind !== extra.siteKind) {
      body.kind = extra.siteKind;
    }
    if (Object.keys(body).length) {
      await cloudRequest(`/api/sites/${encodeURIComponent(hit.id)}`, {
        method: 'PATCH',
        body,
      });
      invalidateCloudCache();
    }
    return;
  }
  const body: Record<string, unknown> = { name: name2, baseUrl: `${scheme}://${wanted}`, note: '', createBox };
  if (extra.projectId) {
    body.projectId = extra.projectId;
  }
  if (extra.siteKind) {
    body.kind = extra.siteKind;
  }
  await cloudRequest('/api/sites', {
    method: 'POST',
    body,
  });
  invalidateCloudCache();
}

// 编辑站点（只提交改动字段）
async function updateSiteOnCloud(
  siteId: string,
  patch: { name?: string; baseUrl?: string; note?: string; projectId?: string; siteKind?: SiteKind | '' },
): Promise<CloudSiteSummary> {
  const id = siteId.trim();
  if (!id) {
    throw new Error('缺少站点 id，无法保存');
  }
  const body: Record<string, string> = {};
  if (patch.name !== undefined) {
    body.name = patch.name;
  }
  if (patch.baseUrl !== undefined) {
    body.baseUrl = patch.baseUrl;
  }
  if (patch.note !== undefined) {
    body.note = patch.note;
  }
  if (patch.projectId !== undefined) {
    body.projectId = patch.projectId;
  }
  if (patch.siteKind !== undefined) {
    body.kind = patch.siteKind;
  }
  if (!Object.keys(body).length) {
    throw new Error('没有要修改的字段');
  }
  await cloudRequest(`/api/sites/${encodeURIComponent(id)}`, { method: 'PATCH', body });
  invalidateCloudCache();
  const hit = (await loadSites(true)).find((s) => s.id === id);
  if (!hit) {
    throw new Error('站点已保存，但重新读取时找不到它（请刷新确认）');
  }
  return {
    id: hit.id,
    host: hit.host,
    name: hit.name,
    displayName: hit.displayName,
    baseUrl: hit.baseUrl,
    note: hit.note,
    accountCount: hit.accountCount,
    kind: hit.kind,
    projectId: hit.projectId,
    projectName: hit.projectName,
  };
}

// 转出云删除站点结果类型
export type { CloudDeleteSiteResult } from '../../shared/types';

// 删除站点（云端那一行）
async function deleteSiteOnCloud(host: string, force = false): Promise<CloudDeleteSiteResult> {
  const wanted = host.trim().toLowerCase();
  let id: string | undefined;
  try {
    const sites = await loadSites(true);
    id = sites.find((s) => s.host === wanted)?.id;
  } catch (e) {
    return { kind: 'offline', reason: e instanceof Error ? e.message : String(e) };
  }
  if (!id) {
    return { kind: 'missing' };
  }
  try {
    const qs = force ? '?force=true' : '';
    const res = asRecord(
      await cloudRequest<unknown>(`/api/sites/${encodeURIComponent(id)}${qs}`, { method: 'DELETE' }),
    );
    invalidateCloudCache();
    // 读服务端删掉的账号数
    const n = Number(res.deletedAccounts ?? res.accountsDeleted ?? res.accounts_deleted ?? 0);
    return { kind: 'deleted', accountsDeleted: Number.isFinite(n) ? n : 0 };
  } catch (e) {
    if (isOfflineError(e)) {
      return { kind: 'offline', reason: e instanceof Error ? e.message : String(e) };
    }
    // 409 冲突响应里取账号名单
    const detail = (e as { detail?: unknown })?.detail;
    const structured = asRecord(detail);
    if (structured.code === 'site_has_accounts') {
      return {
        kind: 'blocked',
        accountCount: Number(structured.accountCount ?? 0) || 0,
        usernames: Array.isArray(structured.usernames) ? structured.usernames.map((u) => String(u)) : [],
      };
    }
    throw e;
  }
}

// 按 host 找站点，没有就建
async function ensureSite(host: string, scheme?: 'http' | 'https', createBox = false): Promise<string> {
  const wanted = host.trim().toLowerCase();
  const sites = await loadSites(true);
  const hit = sites.find((s) => s.host === wanted);
  if (hit) {
    return hit.id;
  }
  const created = asRecord(
    await cloudRequest<unknown>('/api/sites', {
      method: 'POST',
      body: { name: wanted, baseUrl: `${scheme ?? 'https'}://${wanted}`, note: '', createBox },
    }),
  );
  const id = str(asRecord(created.site).id) || str(created.id);
  invalidateCloudCache();
  if (id) {
    return id;
  }
  const again = await loadSites(true);
  const found = again.find((s) => s.host === wanted);
  if (!found) {
    throw new Error(`云端站点创建失败：${wanted}`);
  }
  return found.id;
}

// 项目清单（2026-12-14；旧服务端没有 /api/projects ⇒ 抛错由调用方降级成空列表）
async function listProjectsOnCloud(): Promise<CloudProject[]> {
  const data = asRecord(await cloudRequest<unknown>('/api/projects'));
  return pickArray(data, 'projects').map(mapCloudProject).filter((p) => Boolean(p.id));
}

async function createProjectOnCloud(name: string, note = ''): Promise<CloudProjectSummary> {
  const res = asRecord(
    await cloudRequest<unknown>('/api/projects', {
      method: 'POST',
      body: { name: name.trim(), note: note.trim() },
    }),
  );
  invalidateCloudCache();
  return projectSummary(mapCloudProject(asRecord(res.project)));
}

async function reorderProjectsOnCloud(ids: string[]): Promise<void> {
  await cloudRequest('/api/projects/sort', { method: 'POST', body: { ids } });
  invalidateCloudCache();
}

async function reorderBoxesOnCloud(projectId: string, ids: string[]): Promise<void> {
  await cloudRequest('/api/boxes/sort', { method: 'POST', body: { projectId, ids } });
  invalidateCloudCache();
}

async function reorderAccountsOnCloud(box: string, ids: string[]): Promise<void> {
  await cloudRequest('/api/accounts/sort', { method: 'POST', body: { box, ids } });
  invalidateCloudCache();
}

async function updateProjectOnCloud(
  projectId: string,
  patch: { name?: string; note?: string },
): Promise<CloudProjectSummary> {
  const id = projectId.trim();
  if (!id) {
    throw new Error('缺少项目 id，无法保存');
  }
  const body: Record<string, string> = {};
  if (patch.name !== undefined) {
    body.name = patch.name;
  }
  if (patch.note !== undefined) {
    body.note = patch.note;
  }
  if (!Object.keys(body).length) {
    throw new Error('没有要修改的字段');
  }
  const res = asRecord(
    await cloudRequest<unknown>(`/api/projects/${encodeURIComponent(id)}`, { method: 'PATCH', body }),
  );
  invalidateCloudCache();
  return projectSummary(mapCloudProject(asRecord(res.project)));
}

// 删除项目：服务端要再验一次 akso-cloud 登录密码，并级联删站点/盒子/账号
async function deleteProjectOnCloud(projectId: string, password: string): Promise<CloudDeleteProjectResult> {
  const id = projectId.trim();
  if (!id) {
    return { kind: 'missing' };
  }
  try {
    const res = asRecord(
      await cloudRequest<unknown>(`/api/projects/${encodeURIComponent(id)}/delete`, {
        method: 'POST',
        body: { password },
      }),
    );
    invalidateCloudCache();
    return {
      kind: 'deleted',
      deletedSites: num(res.deletedSites) ?? 0,
      deletedAccounts: num(res.deletedAccounts) ?? 0,
      deletedBoxes: num(res.deletedBoxes) ?? 0,
    };
  } catch (e) {
    if (isOfflineError(e)) {
      return { kind: 'offline', reason: e instanceof Error ? e.message : String(e) };
    }
    const err = e as { status?: number; detail?: unknown; message?: string };
    const detail = asRecord(err.detail);
    if (err.status === 404) {
      return { kind: 'missing' };
    }
    if (err.status === 403 && detail.code === 'bad_password') {
      return { kind: 'bad-password', message: str(detail.message) || 'akso-cloud 登录密码不正确' };
    }
    if (err.status === 429) {
      return { kind: 'locked', message: err.message || '密码校验失败次数过多，请 10 分钟后再试' };
    }
    throw e;
  }
}

// 保证云端盒子存在
async function ensureBox(name: string): Promise<void> {
  const boxes = await loadBoxes(true);
  if (boxes.rows.some((b) => b.name === name)) {
    return;
  }
  await cloudRequest('/api/boxes', { method: 'POST', body: { name } }).catch(() => undefined);
  invalidateCloudCache();
}

async function uploadBoxName(box: string | undefined): Promise<string> {
  const name = (box ?? '').trim();
  if (!name) {
    return '';
  }
  const def = await defaultBoxName();
  return name === def ? '' : name;
}

async function clearBoxImpl(name: string): Promise<number> {
  const res = asRecord(
    await cloudRequest<unknown>('/api/boxes/delete', {
      method: 'POST',
      body: { name, deleteAccounts: false },
    }),
  );
  invalidateCloudCache();
  return num(res.movedToDefault) ?? num(res.moved) ?? num(res.count) ?? 0;
}

export const cloudStore = {
  async list(): Promise<ParallelAccount[]> {
    return listAll();
  },

  async get(id: string): Promise<ParallelAccount> {
    return getOne(id);
  },

  async create(input: {
    siteHost: string;
    tabName: string;
    username: string;
    password: string;
    box?: string;
    scheme?: 'http' | 'https';
  }): Promise<ParallelAccount> {
    const siteHost = input.siteHost.trim();
    const siteId = await ensureSite(siteHost, input.scheme);
    const box = await uploadBoxName(input.box);
    if (box) {
      await ensureBox(box);
    }
    await cloudRequest('/api/accounts', {
      method: 'POST',
      body: {
        siteId,
        username: input.username,
        password: input.password,
        tabName: input.tabName || input.username,
        box,
        ...(input.scheme ? { scheme: input.scheme } : {}),
      },
    });
    invalidateCloudCache();
    const all = await listAll();
    const hit = all.find((a) => a.siteHost === siteHost && a.username === input.username);
    if (!hit) {
      throw new Error('云端已受理新增，但账号列表里还没看到它，请刷新确认');
    }
    return hit;
  },

  async updateScheme(id: string, scheme: 'http' | 'https'): Promise<ParallelAccount> {
    await patchAccount(id, { scheme });
    return getOne(id);
  },

  async updateTabName(id: string, tabName: string): Promise<ParallelAccount> {
    await patchAccount(id, { tabName });
    return getOne(id);
  },

  async updateAccount(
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
    const body: Record<string, unknown> = {};
    if (patch.username !== undefined) {
      const u = patch.username.trim();
      if (!u) {
        throw new Error('账号名不能为空');
      }
      body.username = u;
    }
    if (patch.tabName !== undefined) {
      body.tabName = patch.tabName.trim();
    }
    if (patch.siteId !== undefined && patch.siteId) {
      body.siteId = patch.siteId;
    }
    if (patch.box !== undefined) {
      // 空串与"默认盒名"都翻成服务端的存储形态（空串 = 未归盒）
      body.box = await uploadBoxName(patch.box);
    }
    if (patch.password !== undefined) {
      // 取新口令（空串=不改）
      const pw = patch.password;
      if (pw) {
        body.password = pw;
      }
    }
    if (patch.note !== undefined) {
      body.note = patch.note;
    }
    if (!Object.keys(body).length) {
      return getOne(id);
    }
    await patchAccount(id, body);
    return getOne(id);
  },

  async batchDelete(ids: string[]): Promise<number> {
    const clean = [...new Set(ids.filter(Boolean))];
    if (!clean.length) {
      return 0;
    }
    const res = asRecord(
      await cloudRequest<unknown>('/api/accounts/batch-delete', { method: 'POST', body: { ids: clean } }),
    );
    invalidateCloudCache();
    return num(res.deleted) ?? num(res.count) ?? 0;
  },

  async updateBox(id: string, box: string): Promise<ParallelAccount> {
    const name = box.trim();
    const target = name ? await uploadBoxName(name) : '';
    if (target) {
      await ensureBox(target);
    }
    await patchAccount(id, { box: target });
    return getOne(id);
  },

  async renameBox(from: string, to: string): Promise<number> {
    const fromName = from.trim();
    const toName = to.trim();
    if (!fromName) {
      throw new Error('源盒子名为空');
    }
    // 读盒子表并拦默认盒改名
    const { rows, default: def } = await loadBoxes(true);
    if (fromName === def || rows.find((b) => b.name === fromName)?.isDefault) {
      throw new Error('默认盒子不能改名 —— 它是固定的默认盒（只能往里面放账号）');
    }
    if (fromName === toName) {
      return 0;
    }
    if (!toName) {
      return clearBoxImpl(fromName);
    }
    const res = asRecord(
      await cloudRequest<unknown>('/api/boxes/rename', {
        method: 'POST',
        body: { source: fromName, target: toName },
      }),
    );
    invalidateCloudCache();
    return num(res.moved) ?? num(res.count) ?? 0;
  },

  async clearBox(name: string): Promise<number> {
    const trimmed = name.trim();
    if (!trimmed) {
      throw new Error('盒子名为空');
    }
    return clearBoxImpl(trimmed);
  },

  async listSites(force = false): Promise<CloudSiteSummary[]> {
    return loadSiteNames(force);
  },

  async uiState(): Promise<CloudUiState> {
    return fetchUiState();
  },

  async upsertSite(
    host: string,
    name: string,
    createBox = false,
    scheme: 'http' | 'https' = 'https',
    extra: { projectId?: string; siteKind?: SiteKind | '' } = {},
  ): Promise<void> {
    return upsertSiteOnCloud(host, name, createBox, scheme, extra);
  },

  async updateSite(
    siteId: string,
    patch: { name?: string; baseUrl?: string; note?: string; projectId?: string; siteKind?: SiteKind | '' },
  ): Promise<CloudSiteSummary> {
    return updateSiteOnCloud(siteId, patch);
  },

  async listProjects(): Promise<CloudProjectSummary[]> {
    const rows = await listProjectsOnCloud();
    return rows.map(projectSummary);
  },

  async createProject(name: string, note = ''): Promise<CloudProjectSummary> {
    return createProjectOnCloud(name, note);
  },

  async updateProject(projectId: string, patch: { name?: string; note?: string }): Promise<CloudProjectSummary> {
    return updateProjectOnCloud(projectId, patch);
  },

  async deleteProject(projectId: string, password: string): Promise<CloudDeleteProjectResult> {
    return deleteProjectOnCloud(projectId, password);
  },

  async reorderProjects(ids: string[]): Promise<void> {
    return reorderProjectsOnCloud(ids);
  },

  async reorderBoxes(projectId: string, ids: string[]): Promise<void> {
    return reorderBoxesOnCloud(projectId, ids);
  },

  async reorderAccounts(box: string, ids: string[]): Promise<void> {
    return reorderAccountsOnCloud(box, ids);
  },

  async deleteSite(host: string, force = false): Promise<CloudDeleteSiteResult> {
    return deleteSiteOnCloud(host, force);
  },

  async updateCredentials(id: string, password: string): Promise<void> {
    await patchAccount(id, { password });
  },

  async delete(id: string): Promise<void> {
    await cloudRequest(`/api/accounts/${encodeURIComponent(id)}`, { method: 'DELETE' });
    invalidateCloudCache();
  },

  async createBox(name: string, projectId = ''): Promise<{ name: string }> {
    return createBoxOnCloud(name, projectId);
  },

  async toggleBox(name: string): Promise<{ disabled: boolean }> {
    return toggleBoxOnCloud(name);
  },

  /** 关联/解除关联站点（`siteId` 空串 = 解除） */
  async bindBoxSite(name: string, siteId: string): Promise<{ siteId: string; changed: boolean }> {
    return bindBoxSiteOnCloud(name, siteId);
  },
};

// 取账号明文口令（自动填表用）
export async function fetchPlaintextPassword(id: string): Promise<string> {
  const data = asRecord(
    await cloudRequest<unknown>(`/api/accounts/${encodeURIComponent(id)}/credential`, {
      method: 'POST',
      body: {},
    }),
  );
  return str(data.password);
}

// 编译期校验云端实现同形
export const cloudStoreContract: ParallelStore = cloudStore;

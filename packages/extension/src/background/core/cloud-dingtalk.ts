// 个人中心的钉钉扫码登录与绑定：akso-cloud 只提供接口，扩展负责交互与流程状态。
// 令牌只留在已有的 cloudAuth（chrome.storage.local）里；本模块不打印、不回传任何密钥。

import { getLogger } from '../../shared/log';
import { SESSION_KEYS } from '../../shared/constants';
import type {
  CloudDingTalkBindStart,
  CloudDingTalkBindState,
  CloudDingTalkBindStatus,
  CloudDingTalkLoginConfig,
  CloudLoginResult,
} from '../../shared/messages';
import { dingTalkStateFromWire, finishSignIn, friendlyError } from './cloud-account';
import {
  CLOUD_DEFAULT_BASE_URL,
  cloudAccountRequest,
  cloudPublicAccountRequest,
  getCloudAuth,
} from './cloud-store';

const log = getLogger('cloud-dingtalk');

/** 钉钉的扫码授权页（与云端前台使用的地址相同，扩展不加载外链 SDK 脚本）。 */
const DINGTALK_AUTHORIZE_URL = 'https://login.dingtalk.com/oauth2/auth';

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function positiveSeconds(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}

/** 绑定流程跨标签页与多次事件，放 storage.session：MV3 service worker 被回收也不丢。 */
interface DingTalkBindPending {
  phase: 'waiting' | 'working' | 'done' | 'error';
  tabId: number;
  baseUrl: string;
  email: string;
  state: string;
  createdAt: number;
  expiresAt: number;
  dingtalk?: CloudDingTalkBindState;
  error?: string;
}

function parsePending(raw: unknown): DingTalkBindPending | null {
  const value = asRecord(raw);
  const phase = value.phase;
  if (phase !== 'waiting' && phase !== 'working' && phase !== 'done' && phase !== 'error') return null;
  if (typeof value.tabId !== 'number' || !Number.isFinite(value.tabId)) return null;
  const createdAt = typeof value.createdAt === 'number' ? value.createdAt : 0;
  const expiresAt = typeof value.expiresAt === 'number' ? value.expiresAt : 0;
  const error = str(value.error);
  return {
    phase,
    tabId: value.tabId,
    baseUrl: str(value.baseUrl),
    email: str(value.email),
    state: str(value.state),
    createdAt,
    expiresAt,
    ...(value.dingtalk ? { dingtalk: dingTalkStateFromWire(value.dingtalk, true) } : {}),
    ...(error ? { error } : {}),
  };
}

async function readPending(): Promise<DingTalkBindPending | null> {
  const key = SESSION_KEYS.dingtalkBind;
  const box = await chrome.storage.session.get(key);
  return parsePending(box[key]);
}

async function writePending(pending: DingTalkBindPending | null): Promise<void> {
  const key = SESSION_KEYS.dingtalkBind;
  if (pending) await chrome.storage.session.set({ [key]: pending });
  else await chrome.storage.session.remove(key);
}

function authorizeUrl(params: {
  redirectUri: string;
  clientId: string;
  state: string;
  iframe: boolean;
}): string {
  const query = new URLSearchParams({
    ...(params.iframe ? { iframe: 'true' } : {}),
    redirect_uri: params.redirectUri,
    response_type: 'code',
    client_id: params.clientId,
    scope: 'openid',
    prompt: 'consent',
    state: params.state,
  });
  return `${DINGTALK_AUTHORIZE_URL}?${query.toString()}`;
}

export async function getDingTalkLoginConfig(): Promise<CloudDingTalkLoginConfig> {
  try {
    const wire = asRecord(
      await cloudPublicAccountRequest<unknown>('/api/auth/dingtalk/config', {}, CLOUD_DEFAULT_BASE_URL),
    );
    if (wire.enabled !== true) {
      return { enabled: false, iframeUrl: '', state: '', stateExpiresInSeconds: 0 };
    }
    const clientId = str(wire.clientId).trim();
    const state = str(wire.state).trim();
    if (!clientId || !state) throw new Error('云端没有返回完整的钉钉登录配置。');
    return {
      enabled: true,
      iframeUrl: authorizeUrl({
        redirectUri: new URL('/', CLOUD_DEFAULT_BASE_URL).href,
        clientId,
        state,
        iframe: true,
      }),
      state,
      stateExpiresInSeconds: positiveSeconds(wire.stateExpiresInSeconds, 600),
    };
  } catch (error) {
    throw friendlyError(error, '获取钉钉登录配置失败，请稍后重试。');
  }
}

export async function loginCloudAccountByDingTalk(
  authCode: string,
  state: string,
): Promise<CloudLoginResult> {
  const codeValue = authCode.trim();
  const stateValue = state.trim();
  if (!codeValue || !stateValue) throw new Error('钉钉没有返回完整的授权信息，请重新扫码。');
  try {
    const raw = await cloudPublicAccountRequest('/api/auth/dingtalk/exchange', {
      method: 'POST',
      body: { authCode: codeValue, state: stateValue, purpose: 'login' },
    });
    const result = await finishSignIn(raw);
    log.info('钉钉扫码登录成功，会话已落盘');
    return result;
  } catch (error) {
    log.warn('钉钉扫码登录失败');
    throw friendlyError(error, '钉钉扫码登录失败，请稍后重试。');
  }
}

export async function startDingTalkBind(): Promise<CloudDingTalkBindStart> {
  const auth = await getCloudAuth();
  if (!auth) throw new Error('请先登录 Akso Cloud。');
  try {
    const wire = asRecord(
      await cloudAccountRequest('/api/auth/dingtalk/bind/start', { method: 'POST', body: {} }),
    );
    const clientId = str(wire.clientId).trim();
    const state = str(wire.state).trim();
    if (!clientId || !state) throw new Error('云端没有返回完整的钉钉绑定配置。');
    const ttl = positiveSeconds(wire.stateExpiresInSeconds, 600);
    await writePending(null);
    const tab = await chrome.tabs.create({
      url: authorizeUrl({
        redirectUri: new URL('/profile', auth.baseUrl).href,
        clientId,
        state,
        iframe: false,
      }),
      active: true,
    });
    if (typeof tab.id !== 'number') throw new Error('无法打开钉钉授权页。');
    const now = Date.now();
    const pending: DingTalkBindPending = {
      phase: 'waiting',
      tabId: tab.id,
      baseUrl: auth.baseUrl,
      email: auth.email ?? '',
      state,
      createdAt: now,
      expiresAt: now + ttl * 1000,
    };
    await writePending(pending);
    log.info('已打开钉钉授权页，等待回调');
    return { status: 'waiting', expiresAt: pending.expiresAt };
  } catch (error) {
    log.warn('发起钉钉绑定失败');
    throw friendlyError(error, '发起钉钉绑定失败，请稍后重试。');
  }
}

export async function getDingTalkBindStatus(): Promise<CloudDingTalkBindStatus> {
  const pending = await readPending();
  if (!pending) return { status: 'idle' };
  if (
    (pending.phase === 'waiting' || pending.phase === 'working') &&
    pending.expiresAt > 0 &&
    Date.now() > pending.expiresAt
  ) {
    const message = '钉钉授权已超时，请回到个人中心重新点击「绑定钉钉」。';
    await writePending({ ...pending, phase: 'error', error: message });
    return { status: 'error', error: message };
  }
  if (pending.phase === 'done') {
    return { status: 'done', ...(pending.dingtalk ? { dingtalk: pending.dingtalk } : {}) };
  }
  if (pending.phase === 'error') {
    return { status: 'error', error: pending.error || '钉钉绑定失败，请重新尝试。' };
  }
  return { status: pending.phase };
}

export async function ackDingTalkBind(): Promise<{ ok: true }> {
  const pending = await readPending();
  if (pending && (pending.phase === 'done' || pending.phase === 'error')) {
    await writePending(null);
  }
  return { ok: true };
}

export async function unbindDingTalk(): Promise<CloudDingTalkBindState> {
  try {
    const wire = asRecord(
      await cloudAccountRequest('/api/auth/dingtalk/unbind', { method: 'POST', body: {} }),
    );
    log.info('钉钉绑定已解除');
    return dingTalkStateFromWire(wire.dingtalk, true);
  } catch (error) {
    log.warn('解除钉钉绑定失败');
    throw friendlyError(error, '解除钉钉绑定失败，请稍后重试。');
  }
}

export async function activateDingTalk(): Promise<CloudDingTalkBindState> {
  try {
    const wire = asRecord(
      await cloudAccountRequest('/api/auth/dingtalk/activate', { method: 'POST', body: {} }),
    );
    log.info('钉钉通知激活已确认');
    return dingTalkStateFromWire(wire.dingtalk, true);
  } catch (error) {
    log.warn('激活钉钉通知失败');
    throw friendlyError(error, '激活钉钉通知失败，请稍后重试。');
  }
}

/* ============================== 整页授权回调（绑定） ============================== */

interface BindRedirect {
  authCode: string;
  state: string;
  failed: boolean;
}

function isBindCallback(rawUrl: string, baseUrl: string): boolean {
  try {
    const url = new URL(rawUrl);
    const base = new URL(baseUrl);
    if (url.origin !== base.origin) return false;
    const expected = new URL('/profile', base).pathname.replace(/\/+$/, '');
    return (url.pathname.replace(/\/+$/, '') || '/') === expected;
  } catch {
    return false;
  }
}

function parseBindRedirect(rawUrl: string): BindRedirect {
  const query = new URL(rawUrl).searchParams;
  const errorValue = (
    query.get('error') ||
    query.get('errorCode') ||
    query.get('errorMsg') ||
    ''
  ).trim();
  return {
    authCode: (query.get('authCode') || query.get('code') || '').trim(),
    state: (query.get('state') || '').trim(),
    failed: Boolean(errorValue),
  };
}

let bindBusy = false;

async function handleBindNavigation(tabId: number, rawUrl: string): Promise<void> {
  if (bindBusy) return;
  const pending = await readPending();
  if (!pending || pending.phase !== 'waiting' || pending.tabId !== tabId) return;
  if (!isBindCallback(rawUrl, pending.baseUrl)) return;
  if (bindBusy) return;
  bindBusy = true;
  try {
    await writePending({ ...pending, phase: 'working' });
    try {
      const redirect = parseBindRedirect(rawUrl);
      if (redirect.failed) throw new Error('钉钉授权未完成，请在钉钉里确认授权后重试。');
      if (!redirect.authCode || !redirect.state) {
        throw new Error('钉钉没有返回完整的授权信息，请重新绑定。');
      }
      if (redirect.state !== pending.state) {
        throw new Error('钉钉授权校验失败，请重新绑定。');
      }
      const auth = await getCloudAuth();
      if (!auth) throw new Error('登录状态已失效，请重新登录后再绑定钉钉。');
      if (pending.email && auth.email && auth.email !== pending.email) {
        throw new Error('登录账号已经变化，请重新开始钉钉绑定。');
      }
      const exchanged = asRecord(
        await cloudPublicAccountRequest(
          '/api/auth/dingtalk/exchange',
          { method: 'POST', body: { authCode: redirect.authCode, state: redirect.state, purpose: 'bind' } },
          pending.baseUrl,
        ),
      );
      const ticket = str(exchanged.ticket).trim();
      if (!ticket) throw new Error('云端没有返回钉钉绑定凭证，请重新绑定。');
      const bound = asRecord(
        await cloudAccountRequest('/api/auth/dingtalk/bind', { method: 'POST', body: { ticket } }),
      );
      const dingtalk = dingTalkStateFromWire(bound.dingtalk, true);
      if (!dingtalk.bound) throw new Error('钉钉绑定还没有生效，请稍后重试。');
      await writePending({ ...pending, phase: 'done', dingtalk });
      log.info('钉钉绑定成功');
    } catch (error) {
      const message = friendlyError(error, '钉钉绑定失败，请回到个人中心重试。').message;
      log.warn('钉钉绑定失败：%s', message);
      await writePending({ ...pending, phase: 'error', error: message });
    }
  } finally {
    bindBusy = false;
  }
  try {
    await chrome.tabs.remove(pending.tabId);
  } catch {
    // 用户已经自己关掉了授权标签页。
  }
}

async function handleBindTabClosed(tabId: number): Promise<void> {
  if (bindBusy) return;
  const pending = await readPending();
  if (!pending || pending.tabId !== tabId || pending.phase !== 'waiting') return;
  await writePending({ ...pending, phase: 'error', error: '已取消钉钉授权，绑定没有完成。' });
}

export function registerDingTalkHandlers(): void {
  chrome.webNavigation.onCommitted.addListener((details) => {
    if (details.frameId !== 0) return;
    void handleBindNavigation(details.tabId, details.url);
  });
  chrome.tabs.onRemoved.addListener((tabId) => {
    void handleBindTabClosed(tabId);
  });
}

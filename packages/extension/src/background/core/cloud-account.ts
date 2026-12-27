// 个人中心内的云端账号操作：邮箱密码登录、注册、资料、改密与注销。
// 令牌只留在已有的 cloudAuth（chrome.storage.local）里；本模块不打印、不回传任何密钥。

import { getLogger } from '../../shared/log';
import { resolveCloudAvatarUrl } from '../../shared/avatar-url';
import type {
  CloudAccountProfile,
  CloudDingTalkBindState,
  CloudLoginResult,
  CloudLogoutResult,
  CloudRegisterCodeResult,
} from '../../shared/messages';
import { clearSnapshot } from './account-cache';
import { clearAllPendingAutoLogin } from './auto-login-cache';
import { isOfflineError } from './offline';
import {
  CLOUD_DEFAULT_BASE_URL,
  cloudAccountRequest,
  cloudPublicAccountRequest,
  getCloudAuth,
  invalidateCloudCache,
  setCloudAuth,
} from './cloud-store';

const log = getLogger('cloud-account');

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function num(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function errorDetail(error: unknown): string {
  const detail = (error as { detail?: unknown } | null)?.detail;
  if (typeof detail === 'string') return detail.trim();
  if (detail && typeof detail === 'object') return str((detail as { message?: unknown }).message).trim();
  return '';
}

/** 账号接口的错误直接对应字段旁的提示；不要把 HTTP 前缀和内部路径带给用户。 */
export function friendlyError(error: unknown, fallback: string): Error {
  if (isOfflineError(error)) return new Error('网络不可用，请检查网络后重试。');
  const detail = errorDetail(error);
  if (detail) return new Error(/[。！？.!?]$/.test(detail) ? detail : `${detail}。`);
  return new Error(fallback);
}

function statusOf(error: unknown): number | undefined {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === 'number' ? status : undefined;
}

interface SessionSeed {
  baseUrl: string;
  token: string;
  fernetKey: string;
  email: string;
  displayName: string;
  avatar: string;
}

function stateFromSeed(seed: SessionSeed): CloudLoginResult {
  return {
    authorized: true,
    email: seed.email,
    displayName: seed.displayName,
    avatar: resolveCloudAvatarUrl(seed.baseUrl, seed.avatar),
    baseUrl: seed.baseUrl,
  };
}

/** 登录与注册共用：拿令牌 → 取 Fernet 密钥 → 写 cloudAuth（先不把旧账号快照留给新账号）。 */
export async function finishSignIn(raw: unknown): Promise<CloudLoginResult> {
  const data = asRecord(raw);
  const token = str(data.token).trim();
  const user = asRecord(data.user);
  if (!token) {
    throw new Error('云端没有返回登录令牌，请稍后重试。');
  }
  const baseUrl = CLOUD_DEFAULT_BASE_URL;
  let fernetKey = '';
  try {
    const key = asRecord(
      await cloudPublicAccountRequest('/api/auth/key', { method: 'GET' }, baseUrl, token),
    );
    fernetKey = str(key.fernetKey).trim();
  } catch (error) {
    throw friendlyError(error, '获取账号密钥失败，请稍后重试。');
  }
  if (!fernetKey) {
    throw new Error('云端没有返回账号密钥，请稍后重试。');
  }
  const seed: SessionSeed = {
    baseUrl,
    token,
    fernetKey,
    email: str(user.email),
    displayName: str(user.displayName),
    avatar: str(user.avatar),
  };
  await clearSnapshot();
  await setCloudAuth(seed);
  invalidateCloudCache();
  return stateFromSeed(seed);
}

export async function loginCloudAccount(email: string, password: string): Promise<CloudLoginResult> {
  try {
    const raw = await cloudPublicAccountRequest('/api/auth/login', {
      method: 'POST',
      body: { email: email.trim().toLowerCase(), password },
    });
    const state = await finishSignIn(raw);
    log.info('账号密码登录成功，会话已落盘');
    return state;
  } catch (error) {
    log.warn('账号密码登录失败');
    throw friendlyError(error, '登录失败，请稍后重试。');
  }
}

async function sendEmailCode(
  path: '/api/auth/register-code' | '/api/auth/password-reset-code',
  email: string,
  fallback: string,
): Promise<CloudRegisterCodeResult> {
  try {
    const raw = asRecord(
      await cloudPublicAccountRequest(path, {
        method: 'POST',
        body: { email: email.trim().toLowerCase() },
      }),
    );
    return {
      ok: raw.ok !== false,
      sentTo: str(raw.sentTo),
      expiresInSeconds: num(raw.expiresInSeconds) ?? 600,
      resendAfterSeconds: num(raw.resendAfterSeconds) ?? 60,
    };
  } catch (error) {
    throw friendlyError(error, fallback);
  }
}

export function sendCloudRegisterCode(email: string): Promise<CloudRegisterCodeResult> {
  return sendEmailCode('/api/auth/register-code', email, '验证码发送失败，请稍后重试。');
}

export function sendCloudPasswordResetCode(email: string): Promise<CloudRegisterCodeResult> {
  return sendEmailCode('/api/auth/password-reset-code', email, '重置验证码发送失败，请稍后重试。');
}

export async function verifyCloudPasswordResetCode(email: string, code: string): Promise<{ ok: true }> {
  try {
    await cloudPublicAccountRequest('/api/auth/password-reset/verify', {
      method: 'POST',
      body: { email: email.trim().toLowerCase(), code: code.trim() },
    });
    return { ok: true };
  } catch (error) {
    throw friendlyError(error, '验证码校验失败，请稍后重试。');
  }
}

export async function registerCloudAccount(
  email: string,
  password: string,
  code: string,
): Promise<CloudLoginResult> {
  try {
    const raw = await cloudPublicAccountRequest('/api/auth/register', {
      method: 'POST',
      body: { email: email.trim().toLowerCase(), password, code: code.trim() },
    });
    const state = await finishSignIn(raw);
    log.info('注册成功，会话已落盘');
    return state;
  } catch (error) {
    log.warn('注册失败');
    throw friendlyError(error, '注册失败，请稍后重试。');
  }
}

export async function resetCloudAccountPassword(
  email: string,
  code: string,
  newPassword: string,
): Promise<{ ok: true }> {
  try {
    await cloudPublicAccountRequest('/api/auth/password-reset', {
      method: 'POST',
      body: { email: email.trim().toLowerCase(), code: code.trim(), newPassword },
    });
    return { ok: true };
  } catch (error) {
    throw friendlyError(error, '重置密码失败，请稍后重试。');
  }
}

/** 仅在查看密码的弹窗里短暂返回到扩展页面，不写存储也不记日志。 */
export async function revealCloudAccountPassword(
  accountId: string,
  password: string,
): Promise<{ username: string; password: string }> {
  let raw: Record<string, unknown>;
  try {
    raw = asRecord(
      await cloudAccountRequest(`/api/accounts/${encodeURIComponent(accountId)}/password`, {
        method: 'POST',
        body: { password },
      }),
    );
  } catch (error) {
    throw friendlyError(error, '查看密码失败，请稍后重试。');
  }
  const secret = str(raw.password);
  if (!secret) throw new Error('云端没有返回可查看的密码，请更新平台账号后再试。');
  return { username: str(raw.username), password: secret };
}

function profileFromWire(
  rawProfile: Record<string, unknown>,
  baseUrl: string,
  previous: { email: string; displayName: string; avatar: string },
): CloudAccountProfile & { rawAvatar: string } {
  const email = str(rawProfile.email) || previous.email;
  const displayName = str(rawProfile.displayName) || previous.displayName;
  const rawAvatar = rawProfile.avatar === undefined ? previous.avatar : str(rawProfile.avatar);
  return {
    email,
    displayName,
    avatar: resolveCloudAvatarUrl(baseUrl, rawAvatar),
    maxAvatarBytes: 5 * 1024 * 1024,
    rawAvatar,
  };
}

/** 云端 GET /api/auth/profile 的 dingtalk 字段（缺字段按未启用/未绑定处理）。 */
/**
 * 绑定/解绑/激活接口只回 `dtPublic`（bound/unionId/activated），**不带 enabled**；
 * 只有 /api/auth/profile 的 dingtalk 才带 enabled。调用动作接口时传 `fallbackEnabled: true`，
 * 避免把“响应没带 enabled”误读成“云端停用了钉钉”。
 */
export function dingTalkStateFromWire(raw: unknown, fallbackEnabled = false): CloudDingTalkBindState {
  const value = asRecord(raw);
  return {
    enabled: typeof value.enabled === 'boolean' ? value.enabled : fallbackEnabled,
    bound: value.bound === true,
    unionId: str(value.unionId),
    activated: value.activated === true,
  };
}

export async function getCloudAccountProfile(): Promise<CloudAccountProfile> {
  const auth = await getCloudAuth();
  if (!auth) throw new Error('请先登录 Akso Cloud。');
  try {
    const wire = asRecord(await cloudAccountRequest('/api/auth/profile'));
    const rawProfile = asRecord(wire.profile);
    const next = profileFromWire(rawProfile, auth.baseUrl, {
      email: auth.email ?? '',
      displayName: auth.displayName ?? '',
      avatar: auth.avatar ?? '',
    });
    const maxAvatarBytes = num(wire.maxAvatarBytes) ?? 5 * 1024 * 1024;
    const unchanged =
      next.email === (auth.email ?? '') &&
      next.displayName === (auth.displayName ?? '') &&
      next.avatar === (auth.avatar ?? '');
    if (!unchanged) {
      await setCloudAuth({
        ...auth,
        email: next.email,
        displayName: next.displayName,
        avatar: next.rawAvatar,
      });
    }
    return {
      email: next.email,
      displayName: next.displayName,
      avatar: next.avatar,
      maxAvatarBytes,
      dingtalk: dingTalkStateFromWire(wire.dingtalk),
    };
  } catch (error) {
    throw friendlyError(error, '读取云端资料失败，请稍后重试。');
  }
}

export async function saveCloudAccountProfile(input: {
  displayName: string;
  /** undefined = 不改头像；null = 移除头像；字符串 = 新选择的 data URL。 */
  avatar?: string | null;
}): Promise<CloudAccountProfile> {
  const auth = await getCloudAuth();
  if (!auth) throw new Error('请先登录 Akso Cloud。');
  const displayName = input.displayName.trim();
  if (!displayName) throw new Error('显示名不能为空。');
  if (Array.from(displayName).length > 60) throw new Error('显示名不能超过 60 个字符。');

  const body: Record<string, unknown> = { displayName };
  if (input.avatar === null) {
    body.avatar = '';
  } else if (typeof input.avatar === 'string') {
    const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/i.exec(input.avatar);
    if (!match) throw new Error('头像格式不支持，只支持 PNG / JPEG / WebP。');
    try {
      const uploaded = asRecord(
        await cloudAccountRequest('/api/me/avatar/upload', {
          method: 'POST',
          body: { contentType: match[1]!.toLowerCase(), data: match[2]! },
        }),
      );
      const key = str(uploaded.key);
      if (!key) throw new Error('云端没有返回头像标识，请稍后重试。');
      body.avatarKey = key;
    } catch (error) {
      // 自建环境未配置对象存储时，云端允许内嵌 data URL；其余上传错误不掩盖。
      if (statusOf(error) === 503) {
        body.avatar = input.avatar;
      } else {
        throw friendlyError(error, '头像上传失败，请稍后重试。');
      }
    }
  }

  try {
    const wire = asRecord(
      await cloudAccountRequest('/api/auth/profile', { method: 'PATCH', body }),
    );
    const rawProfile = asRecord(wire.profile);
    const next = profileFromWire(rawProfile, auth.baseUrl, {
      email: auth.email ?? '',
      displayName: auth.displayName ?? '',
      avatar: auth.avatar ?? '',
    });
    await setCloudAuth({
      ...auth,
      email: next.email,
      displayName: next.displayName,
      avatar: next.rawAvatar,
    });
    log.info('个人资料已保存');
    return {
      email: next.email,
      displayName: next.displayName,
      avatar: next.avatar,
      maxAvatarBytes: 5 * 1024 * 1024,
    };
  } catch (error) {
    throw friendlyError(error, '保存资料失败，请稍后重试。');
  }
}

export async function changeCloudAccountPassword(
  oldPassword: string,
  newPassword: string,
): Promise<{ ok: true }> {
  try {
    await cloudAccountRequest('/api/auth/password', {
      method: 'POST',
      body: { oldPassword, newPassword },
    });
    log.info('云端账号密码已更新（当前会话保留）');
    return { ok: true };
  } catch (error) {
    throw friendlyError(error, '密码更新失败，请稍后重试。');
  }
}

export async function logoutCloudAccount(): Promise<CloudLogoutResult> {
  const auth = await getCloudAuth();
  let revoked = true;
  let warning = '';
  if (auth) {
    try {
      await cloudAccountRequest('/api/auth/logout', { method: 'POST', body: {} });
    } catch (error) {
      revoked = false;
      warning = friendlyError(error, '云端没有应答。').message;
      log.warn('云端会话吊销未确认，仍继续清理本机登录态');
    }
  }
  await setCloudAuth(null);
  await clearSnapshot();
  invalidateCloudCache();
  try {
    await clearAllPendingAutoLogin();
  } catch {
    // 清临时待登录缓存失败不应阻止退出；本机令牌已经移除。
  }
  log.info('退出登录：本机凭据与缓存已清除（云端吊销=%s）', revoked ? '已确认' : '未确认');
  return {
    revoked,
    ...(warning ? { warning } : {}),
  };
}

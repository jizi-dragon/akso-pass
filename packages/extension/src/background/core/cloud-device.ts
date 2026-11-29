// 云端设备流授权

import type { CloudDevicePoll, CloudDeviceStart } from '../../shared/messages';
import {
  CLOUD_DEFAULT_BASE_URL,
  anonymousRequest,
  fetchMeEmail,
  invalidateCloudCache,
  setCloudAuth,
} from './cloud-store';
// ★ 日志（AGENTS.md 规则 22 / 25）。
import { getLogger } from '../../shared/log';

const log = getLogger('cloud-device');

// 设备自报名（批准页显示）
export const DEVICE_CLIENT_NAME = 'Chrome 扩展 · Akso Pass';
// 服务端 interval 缺省秒数
const FALLBACK_INTERVAL_S = 3;

interface DeviceSession {
  /** ★ 凭据：换令牌用的长随机串。只在内存里，绝不外传 */
  deviceCode: string;
  baseUrl: string;
  userCode: string;
  verificationUrl: string;
  /** 当前轮询间隔（秒），服务端每次回包都可以修订它 */
  interval: number;
  expiresAt: number;
}

// 当前设备授权会话（null=无）
let session: DeviceSession | null = null;

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

// 读秒数字段，非法回退
function seconds(v: unknown, fallback: number): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : fallback;
}

// 发起设备授权（弃旧会话）
export async function startDeviceFlow(clientName: string = DEVICE_CLIENT_NAME): Promise<CloudDeviceStart> {
  // 上一会话是否被顶掉
  const replaced = session !== null;
  session = null;
  log.debug('device-start 发起（clientName=%s，丢弃上一个会话=%s）', clientName, replaced);

  const data = asRecord(
    await anonymousRequest<unknown>('/api/auth/device-start', {
      method: 'POST',
      body: { clientName },
    }),
  );

  const deviceCode = str(data.deviceCode) || str(data.device_code);
  const userCode = str(data.userCode) || str(data.user_code);
  const verificationUrl = str(data.verificationUrl) || str(data.verification_uri);
  const expiresIn = seconds(data.expiresIn ?? data.expires_in, 600);
  const interval = seconds(data.interval, FALLBACK_INTERVAL_S);

  if (!deviceCode || !verificationUrl) {
    log.warn('device-start 响应不完整（deviceCode=%s verificationUrl=%s）⇒ 中止',
      deviceCode ? '有' : '缺', verificationUrl ? '有' : '缺');
    throw new Error('云端未返回完整的设备授权信息（deviceCode / verificationUrl 缺失），请重新发起');
  }
  if (!/^https?:\/\//i.test(verificationUrl)) {
    log.error('device-start 的批准页地址不是 http(s) ⇒ 已中止（未打开任何页面）');
    throw new Error('云端返回的批准页地址不是 http(s)，已中止（未打开任何页面）');
  }

  session = {
    deviceCode,
    baseUrl: CLOUD_DEFAULT_BASE_URL,
    userCode,
    verificationUrl,
    interval,
    expiresAt: Date.now() + expiresIn * 1000,
  };
  //   "这次授权有多久窗口期"。
  log.debug('device-start 成功：expiresIn=%ds interval=%ds（userCode %d 字符，不回显）',
    expiresIn, interval, userCode.length);
  return {
    verificationUrl,
    userCode,
    expiresIn,
    interval,
    clientName: str(data.clientName) || clientName,
  };
}

// 轮询一次授权状态
export async function pollDeviceFlow(): Promise<CloudDevicePoll> {
  const current = session;
  if (!current) {
    //   它不是缺陷，但排障时"为什么轮询立刻报错"的答案就在这里。
    log.debug('device-poll：无进行中的会话（已取消 / 已到终态 / 已批准过）');
    throw new Error('设备授权会话已结束（已取消 / 已超时 / 已批准过），请重新发起登录');
  }
  if (Date.now() >= current.expiresAt) {
    session = null;
    //   这与"用户点了拒绝"在界面上都是"登录没成"，而原因完全不同
    //   （一个是他没来得及，一个是他明确拒绝）—— 必须能分开。
    log.warn('device-poll：授权窗口已过期（用户未在批准页操作）⇒ 会话作废');
    return { status: 'expired' };
  }

  const data = asRecord(
    await anonymousRequest<unknown>(
      '/api/auth/device-poll',
      { method: 'POST', body: { deviceCode: current.deviceCode } },
      current.baseUrl,
    ),
  );

  if (session !== current) {
    //
    //     令牌**被刻意丢掉**（这是对的，否则取消就成了摆设），
    //
    //     用户会看到"登录没成功"，而原因不在服务端也不在网络。
    log.warn('device-poll：会话已被取消/替换 ⇒ 丢弃本次结果（若服务端已批准，令牌按纪律作废）');
    return { status: 'stopped' };
  }

  const nextInterval = seconds(data.interval, current.interval);
  current.interval = nextInterval;
  const status = str(data.status).toLowerCase();

  if (status === 'approved') {
    const token = str(data.token) || str(asRecord(data.session).token);
    if (!token) {
      session = null;
      log.error('device-poll：服务端已批准但未下发令牌 ⇒ 中止（会话作废）');
      throw new Error('服务端已批准，但没有下发令牌：请重新发起登录');
    }
    const fernetKey = str(data.fernetKey) || str(asRecord(data.user).fernetKey);
    const user = asRecord(data.user);
    let email = str(data.email) || str(user.email);
    // 记下展示名与头像
    const displayName = str(user.displayName);
    const avatar = str(user.avatar);
    const baseUrl = current.baseUrl;
    session = null;
    await setCloudAuth({ baseUrl, token, fernetKey, email, displayName, avatar });
    invalidateCloudCache();
    // ★ 只记"拿到了什么种类的凭据"，**绝不记值**。
    //   所以这里记的是"有没有"，那正是排障需要的粒度。
    log.info('device-poll：approved ⇒ 会话已落盘（token=%s fernetKey=%s email=%s）',
      token ? '有' : '无', fernetKey ? '有' : '无', email ? '有' : '无');
    if (!email) {
      email = await fetchMeEmail();
      if (email) {
        await setCloudAuth({ baseUrl, token, fernetKey, email, displayName, avatar });
        log.debug('device-poll：补取到邮箱（界面可显示"已登录谁"）');
      } else {
        log.warn('device-poll：补取邮箱失败 ⇒ 界面不显示"已登录谁"（不影响可用性）');
      }
    }
    return { status: 'approved', email };
  }

  if (status === 'pending') {
    //   它是"轮询还活着"的证据 —— 生产静默，排障时才需要。
    log.debug('device-poll：pending（用户尚未在批准页操作，interval=%ds）', nextInterval);
    return { status: 'pending', interval: nextInterval };
  }

  // 终态：凭据用完即弃
  session = null;
  if (status === 'denied' || status === 'expired' || status === 'consumed' || status === 'unknown') {
    log.warn('device-poll：终态 %s ⇒ 会话作废（denied=用户拒绝 / expired=服务端超时 / '
      + 'consumed=码已被用过 / unknown=服务端状态名不认识）', status);
    return { status };
  }
  //   记它才能发现"服务端加了新状态而扩展没跟上"。
  log.error('device-poll：未知状态「%s」⇒ 停止轮询（服务端契约漂移？）', status || '(空)');
  throw new Error(`设备授权返回了未知状态「${status || '(空)'}」：已停止轮询，请重新发起登录`);
}

// 放弃本次授权，返回是否取消
export function cancelDeviceFlow(): boolean {
  const had = session !== null;
  session = null;
  log.debug('cancelDeviceFlow：丢掉了会话=%s', had);
  return had;
}

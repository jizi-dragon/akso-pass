// 待登录凭据临时缓存

import { SESSION_KEYS } from '../../shared/constants';
import { getLogger } from '../../shared/log';

// 本模块 logger
const log = getLogger('auto-login-cache');

const AUTO_LOGIN_TTL = 60_000;

// 待登录凭据只驻留 Service Worker 内存，不写入 storage.session 或磁盘。
const pending = new Map<number, { username: string; password: string; at: number }>();

/** ★ 唯一拼这个键的地方（见文件头）。 */
export function pendingAutoLoginKey(tabId: number): string {
  return `${SESSION_KEYS.pendingAutoLogins}:${tabId}`;
}

// 缓存待自动登录凭证
export async function setPendingAutoLogin(
  tabId: number,
  username: string,
  password: string,
): Promise<void> {
  pending.set(tabId, { username, password, at: Date.now() });
}

// 页面就绪后索取待登录凭证
export async function getPendingAutoLogin(
  tabId: number,
): Promise<{ username: string; password: string } | null> {
  const key = pendingAutoLoginKey(tabId);
  let entry = pending.get(tabId);
  if (!entry) {
    // 兼容旧版本/旧测试写入的 storage.session 临时值：只读取一次并立刻清除。
    try {
      const stored = await chrome.storage.session.get(key);
      entry = stored[key] as { username: string; password: string; at: number } | undefined;
      if (entry) await chrome.storage.session.remove(key);
    } catch {
      entry = undefined;
    }
  }
  if (!entry) {
    return null;
  }
  if (Date.now() - entry.at > AUTO_LOGIN_TTL) {
    pending.delete(tabId);
    return null;
  }
  return { username: entry.username, password: entry.password };
}

/** 标签关闭/登出时清掉，避免凭据在session里滞留到过期。 */
export async function clearPendingAutoLogin(tabId: number): Promise<void> {
  pending.delete(tabId);
  await chrome.storage.session.remove(pendingAutoLoginKey(tabId)).catch(() => undefined);
}

/** 退出云端账号时清空所有待自动登录凭据（内存与旧版本遗留的 session 键）。 */
export async function clearAllPendingAutoLogin(): Promise<void> {
  pending.clear();
  const prefix = `${SESSION_KEYS.pendingAutoLogins}:`;
  const all = await chrome.storage.session.get(null).catch(() => ({} as Record<string, unknown>));
  const keys = Object.keys(all).filter((key) => key.startsWith(prefix));
  if (keys.length) await chrome.storage.session.remove(keys).catch(() => undefined);
}

// 清空扩展页签的 localStorage
export async function clearPageLoginState(tabId: number): Promise<void> {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      func: () => window.localStorage.clear(),
      world: 'MAIN',
    });
  } catch (e) {
    //   而它原来是完全静默的（规则 29）。
    log.warn(
      '清理页签 localStorage 失败 ⇒ 页面上可能残留上一个账号的状态（登录会覆盖）: %s',
      e instanceof Error ? e.message : String(e),
    );
  }
}

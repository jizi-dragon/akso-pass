// 待登录凭据临时缓存

import { SESSION_KEYS } from '../../shared/constants';
import { getLogger } from '../../shared/log';

const log = getLogger('auto-login-cache');

const AUTO_LOGIN_TTL = 60_000;

/** ★ 唯一拼这个键的地方（见文件头）。 */
export function pendingAutoLoginKey(tabId: number): string {
  return `${SESSION_KEYS.pendingAutoLogins}:${tabId}`;
}

export async function setPendingAutoLogin(
  tabId: number,
  username: string,
  password: string,
): Promise<void> {
  await chrome.storage.session.set({
    [pendingAutoLoginKey(tabId)]: { username, password, at: Date.now() },
  });
}

export async function getPendingAutoLogin(
  tabId: number,
): Promise<{ username: string; password: string } | null> {
  const key = pendingAutoLoginKey(tabId);
  const stored = await chrome.storage.session.get(key);
  const entry = stored[key] as { username: string; password: string; at: number } | undefined;
  if (!entry) {
    return null;
  }
  if (Date.now() - entry.at > AUTO_LOGIN_TTL) {
    await chrome.storage.session.remove(key);
    return null;
  }
  return { username: entry.username, password: entry.password };
}

export async function clearPendingAutoLogin(tabId: number): Promise<void> {
  await chrome.storage.session.remove(pendingAutoLoginKey(tabId));
}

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

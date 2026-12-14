// 新版本检查与提醒
import { EXT_VERSION, LOCAL_KEYS } from '../shared/constants';
import {
  applyUpdateDefaults,
  emptyUpdateState,
  normalizeVersion,
  parseReleasePayload,
  shouldAutoCheck,
  shouldPrompt,
  UPDATE_FEED_URL,
  UPDATE_CHECK_INTERVAL_MS,
  UPDATE_DOWNLOAD_PAGE_URL,
  updatePackageName,
  type UpdateState,
} from '../shared/update-logic';
import { getCloudAuth, type CloudAuth } from './core/cloud-store';

const ALARM_NAME = 'akso-pass:update-check';
const ALARM_PERIOD_MINUTES = UPDATE_CHECK_INTERVAL_MS / 60_000;
const FETCH_TIMEOUT_MS = 8_000;

async function readState(): Promise<UpdateState> {
  try {
    const stored = await chrome.storage.local.get(LOCAL_KEYS.updateState);
    return applyUpdateDefaults(stored[LOCAL_KEYS.updateState], EXT_VERSION);
  } catch {
    return emptyUpdateState(EXT_VERSION);
  }
}

async function writeState(state: UpdateState): Promise<void> {
  try {
    await chrome.storage.local.set({ [LOCAL_KEYS.updateState]: state });
  } catch {
    // 存储失败不影响提醒的"本次会话"语义；下次会重新读默认值
  }
}

/** 角标：有新版本才亮；不修改图标。 */
export function applyUpdateBadge(state: UpdateState): void {
  const pending = shouldPrompt(state);
  try {
    void chrome.action.setBadgeText({ text: pending ? '1' : '' });
    if (pending) {
      void chrome.action.setBadgeBackgroundColor({ color: '#B00020' });
      void chrome.action.setTitle({
        title: `发现新版本 v${state.latestVersion}（当前 v${state.currentVersion}）· 点击查看`,
      });
    } else {
      void chrome.action.setTitle({ title: `Akso Pass v${state.currentVersion}` });
    }
  } catch {
  }
}

export async function getUpdateState(): Promise<UpdateState> {
  const state = await readState();
  if (state.currentVersion !== EXT_VERSION) {
    state.currentVersion = EXT_VERSION;
    await writeState(state);
  }
  applyUpdateBadge(state);
  return state;
}

// 检查一次更新（可强制）
export async function checkForUpdate(options: { force?: boolean } = {}): Promise<UpdateState> {
  const state = await readState();
  state.currentVersion = EXT_VERSION;
  const now = Date.now();
  if (options.force !== true && !shouldAutoCheck(state, now)) {
    applyUpdateBadge(state);
    return state;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(UPDATE_FEED_URL, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
      cache: 'no-store',
    });
    // 写回前重读状态，避免覆盖
    const next = await readState();
    next.currentVersion = EXT_VERSION;
    next.checkedAt = now;
    if (!response.ok) {
      next.error = `HTTP ${response.status}`;
      await writeState(next);
      applyUpdateBadge(next);
      return next;
    }
    const release = parseReleasePayload(await response.json());
    if (release === null) {
      next.error = '发布信息格式不正确';
      await writeState(next);
      applyUpdateBadge(next);
      return next;
    }
    next.latestVersion = release.version;
    next.releaseUrl = release.url !== '' ? release.url : UPDATE_DOWNLOAD_PAGE_URL;
    next.releaseName = release.name;
    next.publishedAt = release.publishedAt;
    next.error = null;
    await writeState(next);
    applyUpdateBadge(next);
    return next;
  } catch (error) {
    const next = await readState();
    next.currentVersion = EXT_VERSION;
    next.checkedAt = now;
    next.error = error instanceof Error ? error.message : String(error);
    await writeState(next);
    applyUpdateBadge(next);
    return next;
  } finally {
    clearTimeout(timer);
  }
}

// 忽略此版本（换版本重提醒）
export async function dismissUpdate(version?: string): Promise<UpdateState> {
  const state = await readState();
  state.currentVersion = EXT_VERSION;
  const target = typeof version === 'string' && version !== '' ? version : state.latestVersion;
  if (target !== null) state.dismissedVersion = target;
  await writeState(state);
  applyUpdateBadge(state);
  return state;
}

const PRESIGN_TIMEOUT_MS = 8_000;

/** 用云端会话换 COS 预签名链接；拿不到就返回 null（调用方回落下载页）。 */
async function presignedPackageUrl(auth: CloudAuth, file: string): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PRESIGN_TIMEOUT_MS);
  try {
    const response = await fetch(`${auth.baseUrl}/api/downloads/akso-pass/${encodeURIComponent(file)}`, {
      headers: { Accept: 'application/json', Authorization: `Bearer ${auth.token}` },
      signal: controller.signal,
      cache: 'no-store',
    });
    if (!response.ok) return null;
    const body = (await response.json()) as { url?: unknown };
    const url = typeof body.url === 'string' ? body.url : '';
    return url.startsWith('https://') ? url : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 下载最新发布版（v4.8.1 起）：用云端会话换 COS 预签名链接，直接开一个下载页，
 * 浏览器落到 COS 下载 zip；没有会话/换链接失败时退回云端下载页。
 * ★ 任何路径都不再指向 GitHub Releases —— 更新包只从 COS 出。
 */
export async function downloadLatestRelease(): Promise<{ url: string; target: 'cos' | 'page' }> {
  const state = await readState();
  const version = normalizeVersion(state.latestVersion ?? '');
  if (version !== '') {
    const auth = await getCloudAuth().catch(() => null);
    if (auth !== null) {
      const signed = await presignedPackageUrl(auth, updatePackageName(version));
      if (signed !== null) {
        await chrome.tabs.create({ url: signed });
        return { url: signed, target: 'cos' };
      }
    }
  }
  await chrome.tabs.create({ url: UPDATE_DOWNLOAD_PAGE_URL });
  return { url: UPDATE_DOWNLOAD_PAGE_URL, target: 'page' };
}

/** 注册所有触发点；在 SW 顶层调用一次。 */
export function registerUpdateCheck(): void {
  try {
    chrome.runtime.onStartup.addListener(() => {
      void checkForUpdate();
    });
    chrome.runtime.onInstalled.addListener((details) => {
      if (details.reason === 'install' || details.reason === 'update') {
        void checkForUpdate({ force: true });
      }
    });
    chrome.alarms.onAlarm.addListener((alarm) => {
      if (alarm.name === ALARM_NAME) void checkForUpdate();
    });
    void chrome.alarms.get(ALARM_NAME).then((existing) => {
      if (existing === undefined) {
        chrome.alarms.create(ALARM_NAME, { periodInMinutes: ALARM_PERIOD_MINUTES });
      }
    }).catch(() => {
    });
    void checkForUpdate();
  } catch {
    // 更新提醒是附加能力，任何一步失败都不能影响 SW 的主体逻辑
  }
}

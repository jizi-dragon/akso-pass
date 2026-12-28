// 扩展自更新的主机侧：检查云端清单、维护更新状态与角标、按登录身份换取短时 ZIP 地址。
// 注意：ZIP 下载后的校验、解压与写盘都在用户手势驱动的个人中心页面完成（见 ui/profile/update-*.ts）。

import { EXT_VERSION, LOCAL_KEYS } from '../../shared/constants';
import { getLogger } from '../../shared/log';
import type { UpdateDownloadInfo } from '../../shared/messages';
import {
  UPDATE_ALARM,
  UPDATE_CHECK_INTERVAL_MS,
  UPDATE_FEED_URL,
  applyUpdateState,
  isNewerVersion,
  parseReleasePayload,
  shouldAutoCheck,
  updateFileName,
  type UpdateRelease,
  type UpdateState,
} from '../../shared/update-logic';
import { getCloudAuth } from './cloud-store';

const log = getLogger('update');
const CHECK_TIMEOUT_MS = 15_000;
const MAX_FEED_CHARS = 64 * 1024;
const NORMAL_TITLE = 'Akso Pass · 多账号并行';

export async function readUpdateState(): Promise<UpdateState> {
  const stored = await chrome.storage.local.get(LOCAL_KEYS.updateState);
  return applyUpdateState(stored[LOCAL_KEYS.updateState], EXT_VERSION);
}

async function writeUpdateState(state: UpdateState): Promise<void> {
  await chrome.storage.local.set({ [LOCAL_KEYS.updateState]: state });
}

/** 角标只表示“有比当前运行版本更新的版本”，不把失败显示成红点/数字。 */
export async function paintUpdateBadge(state: UpdateState): Promise<void> {
  try {
    if (isNewerVersion(state.release?.version, EXT_VERSION)) {
      await chrome.action.setBadgeBackgroundColor({ color: '#1E6FFF' });
      await chrome.action.setBadgeText({ text: 'NEW' });
      await chrome.action.setTitle({ title: `Akso Pass · 发现新版本 v${state.release?.version}` });
    } else {
      await chrome.action.setBadgeText({ text: '' });
      await chrome.action.setTitle({ title: NORMAL_TITLE });
    }
  } catch (e) {
    log.warn('绘制更新角标失败：%s', e instanceof Error ? e.message : String(e));
  }
}

async function fetchLatestRelease(): Promise<UpdateRelease> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CHECK_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(UPDATE_FEED_URL, { cache: 'no-store', signal: controller.signal });
  } catch (e) {
    throw new Error(`无法连接更新服务：${e instanceof Error ? e.message : String(e)}`);
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok) throw new Error(`检查更新失败（HTTP ${response.status}）`);
  const text = await response.text();
  if (text.length > MAX_FEED_CHARS) throw new Error('更新清单内容异常');
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('更新清单不是有效的 JSON');
  }
  const release = parseReleasePayload(raw);
  if (!release) throw new Error('更新清单缺少版本号或更新包校验信息');
  return release;
}

/** 只有显式手动检查（force）才忽略 6 小时节流；失败也落盘，避免反复打云端。 */
export async function checkForUpdate(options: { force?: boolean } = {}): Promise<UpdateState> {
  const previous = await readUpdateState();
  if (!options.force && !shouldAutoCheck(previous.checkedAt, Date.now())) {
    await paintUpdateBadge(previous);
    return previous;
  }
  try {
    const release = await fetchLatestRelease();
    const state: UpdateState = { currentVersion: EXT_VERSION, release, checkedAt: Date.now(), error: null };
    await writeUpdateState(state);
    await paintUpdateBadge(state);
    log.info('检查更新完成：当前 v%s，云端最新 v%s', EXT_VERSION, release.version);
    return state;
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    const state: UpdateState = { ...previous, currentVersion: EXT_VERSION, checkedAt: Date.now(), error: message };
    await writeUpdateState(state).catch((err) => log.warn('保存更新检查结果失败：%s', String(err)));
    await paintUpdateBadge(state);
    log.warn('检查更新失败：%s', message);
    return state;
  }
}

/**
 * 领取已登录用户的短时下载地址。实际 ZIP 是云端的私有对象，不能把裸 zipUrl 当公开文件抓。
 * 返回前同时核对当前是否确实有更新、文件名与清单版本是否一致。
 */
export async function resolveUpdateDownload(): Promise<UpdateDownloadInfo> {
  const state = await readUpdateState();
  const release = state.release;
  if (!release) throw new Error('还没有可用的更新清单，请先检查更新');
  if (!isNewerVersion(release.version, EXT_VERSION)) throw new Error(`当前已是最新版本（v${EXT_VERSION}）`);
  const auth = await getCloudAuth();
  if (!auth?.token) throw new Error('请先登录 Akso Cloud 账号，再下载更新');

  const fileName = updateFileName(release.version);
  const base = auth.baseUrl.replace(/\/+$/, '');
  let response: Response;
  try {
    response = await fetch(`${base}/api/downloads/akso-pass/${encodeURIComponent(fileName)}`, {
      cache: 'no-store',
      headers: { Authorization: `Bearer ${auth.token}`, Accept: 'application/json' },
    });
  } catch (e) {
    throw new Error(`获取更新包下载地址失败：${e instanceof Error ? e.message : String(e)}`);
  }
  if (response.status === 401) throw new Error('云端登录已失效，请重新登录后再更新');
  if (!response.ok) throw new Error(`获取更新包下载地址失败（HTTP ${response.status}）`);
  let raw: unknown;
  try {
    raw = await response.json();
  } catch {
    throw new Error('云端返回的下载地址格式不正确');
  }
  const url = raw && typeof raw === 'object' && typeof (raw as { url?: unknown }).url === 'string'
    ? (raw as { url: string }).url
    : '';
  try {
    if (!url || new URL(url).protocol !== 'https:') throw new Error('protocol');
  } catch {
    throw new Error('云端返回的下载地址不是 HTTPS 链接');
  }
  return {
    version: release.version,
    fileName,
    url,
    zipSha256: release.zipSha256,
    zipBytes: release.zipBytes,
    releaseUrl: release.releaseUrl,
  };
}

/** 升级后只清理旧版提醒留下的状态与角标；新版自己的状态由 EXT_VERSION 重新核对角标。 */
async function clearLegacyUpdateReminder(): Promise<void> {
  try {
    const stored = await chrome.storage.local.get(LOCAL_KEYS.legacyUpdateState);
    if (stored[LOCAL_KEYS.legacyUpdateState] === undefined) return;
    await chrome.storage.local.remove(LOCAL_KEYS.legacyUpdateState);
    await chrome.action.setBadgeText({ text: '' });
    await chrome.action.setTitle({ title: NORMAL_TITLE });
  } catch (e) {
    log.warn('清理旧版更新提醒失败：%s', e instanceof Error ? e.message : String(e));
  }
}

let initialized = false;

export async function initUpdateManager(): Promise<void> {
  await clearLegacyUpdateReminder();
  if (!initialized) {
    initialized = true;
    chrome.alarms.onAlarm.addListener((alarm) => {
      if (alarm.name === UPDATE_ALARM) void checkForUpdate({ force: false });
    });
  }
  try {
    const existing = await chrome.alarms.get(UPDATE_ALARM);
    if (!existing) {
      await chrome.alarms.create(UPDATE_ALARM, { delayInMinutes: UPDATE_CHECK_INTERVAL_MS / 60_000, periodInMinutes: UPDATE_CHECK_INTERVAL_MS / 60_000 });
    }
  } catch (e) {
    log.warn('注册更新检查定时器失败：%s', e instanceof Error ? e.message : String(e));
  }
  try {
    const state = await readUpdateState();
    await paintUpdateBadge(state);
    if (shouldAutoCheck(state.checkedAt, Date.now())) void checkForUpdate({ force: false });
  } catch (e) {
    log.warn('初始化更新检查失败：%s', e instanceof Error ? e.message : String(e));
  }
}

// 弹窗启动器逻辑

import { EXT_VERSION } from '../../shared/constants';
import type { ShotRunningState } from '../../shared/types';
import { isNewerMinorVersion, UPDATE_DOWNLOAD_PAGE_URL } from '../../shared/update-logic';
import { getForwardingLogger } from '../../shared/log';
import { installLogForwarding } from '../../shared/forward-log';
import { fillHotkeyHints } from '../../shared/shortcuts';

// 弹窗 logger
const log = getForwardingLogger('popup');
installLogForwarding();

document.getElementById('ext-version')!.textContent = `v${EXT_VERSION}`;

function openParallelPage(): void {
  chrome.tabs.create({ url: chrome.runtime.getURL('ui/parallel/parallel.html') });
  window.close();
}

document.getElementById('open-parallel')!.addEventListener('click', openParallelPage);

/* ---- 实时统计：账号 / 在线 / 授权站点 ---- */
function setStat(id: string, value: string | number): void {
  const el = document.getElementById(id);
  if (el) {
    el.textContent = String(value);
  }
}

async function refreshStats(): Promise<void> {
  try {
    const res = (await chrome.runtime.sendMessage({ kind: 'par.list' })) as
      | { kind: 'par.list'; result: { ok: boolean; data?: Array<{ tabIds?: number[] }> } }
      | undefined;
    const accounts = res?.result?.ok && Array.isArray(res.result.data) ? res.result.data : [];
    setStat('stat-accounts', accounts.length);
    setStat('stat-online', accounts.filter((a) => (a.tabIds?.length ?? 0) > 0).length);
  } catch (e) {
    //   的区别 ⇒ 必须留痕（规则 25/29）。
    log.warn('读账号统计失败 ⇒ 弹窗显示 —（与"没有账号"不可分）: %s', e instanceof Error ? e.message : String(e));
    setStat('stat-accounts', '—');
    setStat('stat-online', '—');
  }
  try {
    const all = await chrome.permissions.getAll();
    const hosts = new Set<string>();
    for (const o of all.origins ?? []) {
      const m = /^(?:\*|https?):\/\/([^/]+)(?:\/.*)?$/.exec(o);
      if (m && m[1] !== '*') {
        hosts.add(m[1]);
      }
    }
    setStat('stat-sites', hosts.size);
  } catch (e) {
    log.warn('读授权站点数失败 ⇒ 弹窗显示 —: %s', e instanceof Error ? e.message : String(e));
    setStat('stat-sites', '—');
  }
}

void refreshStats();
void fillHotkeyHints();

// 刷新更新提醒
async function refreshUpdateHint(): Promise<void> {
  const el = document.getElementById('update-hint') as HTMLAnchorElement | null;
  if (el === null) return;
  try {
    const res = (await chrome.runtime.sendMessage({ kind: 'update.state' })) as
      | { kind: 'update.state'; result: { ok: boolean; data?: { currentVersion: string; latestVersion: string | null; releaseUrl: string | null; dismissedVersion: string | null } } }
      | undefined;
    const data = res?.result?.ok ? res.result.data : undefined;
    if (data === undefined || data.latestVersion === null) return;
    if (!isNewerMinorVersion(data.latestVersion, data.currentVersion)) return;
    if (data.dismissedVersion === data.latestVersion) return;
    el.textContent = `发现新版本 v${data.latestVersion} · 下载更新包`;
    el.href = data.releaseUrl !== null && data.releaseUrl !== '' ? data.releaseUrl : UPDATE_DOWNLOAD_PAGE_URL;
    el.classList.remove('hidden');
  } catch (e) {
    log.warn('更新提醒查询失败 ⇒ 弹窗不显示新版本（看着像"已是最新"）: %s', e instanceof Error ? e.message : String(e));
  }
}

void refreshUpdateHint();

// 手动检查按钮
const popupCheck = document.getElementById('popup-check') as HTMLButtonElement | null;
const updateStatus = document.getElementById('update-status') as HTMLSpanElement | null;
const updateHintEl = document.getElementById('update-hint') as HTMLAnchorElement | null;

// 点击更新提示：让后台用云端会话换 COS 预签名链接，直接下载最新发布版（v4.8.1 起不再去 GitHub）
updateHintEl?.addEventListener('click', (event) => {
  event.preventDefault();
  void (async () => {
    if (updateStatus !== null) updateStatus.textContent = '正在准备下载…';
    try {
      const res = (await chrome.runtime.sendMessage({ kind: 'update.download' })) as
        | { kind: 'update.download'; result: { ok: boolean; data?: { url: string; target: 'cos' | 'page' }; error?: string } }
        | undefined;
      if (res === undefined || res.kind !== 'update.download' || !res.result.ok) {
        if (updateStatus !== null) updateStatus.textContent = `下载失败：${res?.result?.error ?? '后台没有响应'}`;
        return;
      }
      if (updateStatus !== null) {
        updateStatus.textContent = res.result.data?.target === 'cos'
          ? '已开始从 COS 下载更新包…'
          : '已打开云端下载页（登录后可下载）';
      }
    } catch (e) {
      if (updateStatus !== null) updateStatus.textContent = '下载失败';
      log.warn('打开更新下载失败: %s', e instanceof Error ? e.message : String(e));
    }
  })();
});

popupCheck?.addEventListener('click', async () => {
  const idleText = popupCheck.textContent ?? '检查更新';
  popupCheck.disabled = true;
  popupCheck.textContent = '检查中…';
  if (updateStatus !== null) updateStatus.textContent = '';
  try {
    const res = (await chrome.runtime.sendMessage({ kind: 'update.check' })) as
      | { kind: 'update.check'; result: { ok: boolean; data?: { currentVersion: string; latestVersion: string | null; releaseUrl: string | null; error: string | null }; error?: string } }
      | undefined;
    if (res === undefined || res.kind !== 'update.check') {
      if (updateStatus !== null) updateStatus.textContent = '检查失败：后台没有响应';
      return;
    }
    if (!res.result.ok) {
      if (updateStatus !== null) updateStatus.textContent = `检查失败：${res.result.error ?? '未知原因'}`;
      return;
    }
    const data = res.result.data;
    if (data === undefined) {
      if (updateStatus !== null) updateStatus.textContent = '检查失败：后台没有返回结果';
      return;
    }
    if (data.error !== null) {
      if (updateStatus !== null) updateStatus.textContent = `检查失败：${data.error}`;
      return;
    }
    if (data.latestVersion !== null && isNewerMinorVersion(data.latestVersion, data.currentVersion)) {
      if (updateStatus !== null) updateStatus.textContent = `发现 v${data.latestVersion}`;
      if (updateHintEl !== null) {
        updateHintEl.textContent = `发现新版本 v${data.latestVersion} · 下载更新包`;
        updateHintEl.href = data.releaseUrl !== null && data.releaseUrl !== '' ? data.releaseUrl : UPDATE_DOWNLOAD_PAGE_URL;
        updateHintEl.classList.remove('hidden');
      }
    } else {
      if (updateStatus !== null) updateStatus.textContent = `已是最新（v${data.currentVersion}）`;
    }
  } catch (e) {
    log.warn('手动检查更新失败（弹出层显示「检查失败」）: %s', e instanceof Error ? e.message : String(e));
    if (updateStatus !== null) updateStatus.textContent = '检查失败';
  } finally {
    popupCheck.disabled = false;
    popupCheck.textContent = idleText;
  }
});
// 录制入口按钮
const shotBtn = document.getElementById('shot-btn') as HTMLButtonElement | null;
const shotBtnText = document.getElementById('shot-btn-text');
const shotStatus = document.getElementById('shot-status');
const shotDot = shotBtn?.querySelector<HTMLElement>('.shot-dot') ?? null;

let shotRunning: ShotRunningState | null = null;
// 录制状态提示（跨重画保留）
let shotHint: string | null = null;

function renderShot(): void {
  const rec = shotRunning !== null;
  shotBtn?.classList.toggle('is-rec', rec);
  if (shotBtnText !== null) shotBtnText.textContent = rec ? '停止录制' : '录制整个浏览器';
  if (shotDot !== null) shotDot.textContent = rec ? '■' : '◉';
  if (shotStatus !== null) {
    shotStatus.textContent = rec
      ? (shotHint ?? `正在录制 ${shotRunning?.host ?? ''} · 已记 ${shotRunning?.stepCount ?? 0} 步`)
      : (shotHint ?? '录制后照常操作：新页签、新窗口都会自动接上，点击与输入各记一步。');
  }
}

async function refreshShotState(): Promise<void> {
  try {
    const res = (await chrome.runtime.sendMessage({ kind: 'shot.running' })) as
      | { kind: 'shot.running'; result: { ok: true; data: ShotRunningState | null } }
      | { kind: 'shot.running'; result: { ok: false; error: string } }
      | undefined;
    shotRunning = res !== undefined && res.result.ok ? res.result.data : null;
  } catch (e) {
    log.warn('读录制状态失败 ⇒ 弹窗按「未在录制」显示: %s', e instanceof Error ? e.message : String(e));
    shotRunning = null;
  }
  renderShot();
}

void refreshShotState();

shotBtn?.addEventListener('click', () => {
  //     · `<all_urls>`          → 通过
  const granting: Promise<boolean> | null =
    shotRunning === null ? chrome.permissions.request({ origins: ['<all_urls>'] }).catch(() => false) : null;

  void (async () => {
    shotBtn.disabled = true;
    shotHint = null;
    if (shotStatus !== null) shotStatus.textContent = '处理中…';
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.id === undefined) {
        shotHint = '找不到当前页签。';
        return;
      }
      if (shotRunning !== null) {
        const res = (await chrome.runtime.sendMessage({ kind: 'shot.stop', sessionId: shotRunning.sessionId })) as
          | { kind: 'shot.stop'; result: { ok: true; data: unknown } }
          | { kind: 'shot.stop'; result: { ok: false; error: string } }
          | undefined;
        if (res !== undefined && res.result.ok) {
          window.close();
          return;
        }
        shotHint = res !== undefined && !res.result.ok ? res.result.error : '后台没有响应。';
        return;
      }
      const res = (await chrome.runtime.sendMessage({ kind: 'shot.start', tabId: tab.id })) as
        | { kind: 'shot.start'; result: { ok: true; data: ShotRunningState } }
        | { kind: 'shot.start'; result: { ok: false; error: string } }
        | undefined;
      if (res !== undefined && res.result.ok) {
        // 申请全站读取授权
        const granted = granting === null ? true : await granting;
        if (!granted) {
          shotHint =
            '已开始录制，但没有「在所有网站上读取数据」权限：新页签里的步骤只会记文字、没有截图。可到「自动截图」页点「授予截图权限」补上。';
          return;
        }
        // 弹窗留着会挡住页面，而且用户下一步要在页面上操作。
        window.close();
        return;
      }
      shotHint = res !== undefined && !res.result.ok ? res.result.error : '后台没有响应。';
    } catch (e) {
      log.warn('切换录制状态失败: %s', e instanceof Error ? e.message : String(e));
      shotHint = '操作失败，请重试。';
    } finally {
      shotBtn.disabled = false;
      await refreshShotState();
    }
  })();
});

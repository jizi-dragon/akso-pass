// 账号轮盘页逻辑
import { LOCAL_KEYS } from '../../shared/constants';
import { getForwardingLogger } from '../../shared/log';
import { installLogForwarding } from '../../shared/forward-log';
import {
  DEFAULT_BOX,
  buildFlatWheelRing,
  buildWheelRing,
  fetchPreferredBox,
  fetchWheelState,
  pageIndexOfBox,
  projectIndexOf,
  switchBoxIndex,
  switchProjectIndex,
  wheelKeyAction,
  type WheelAccount,
  type WheelRing,
} from './wheel-core';
import { buildAccountGrid } from './grid-core';
import { hostPermissionPattern } from '../../shared/site-origin';

// 小窗 logger
const log = getForwardingLogger('wheel');
installLogForwarding();

const wheelEl = document.getElementById('wheel') as HTMLDivElement;
const noticeEl = document.getElementById('wheel-notice') as HTMLDivElement | null;
const PARALLEL_PAGE = chrome.runtime.getURL('ui/parallel/parallel.html');
// 小窗带过来的当前页 host
const bootHost = new URLSearchParams(location.search).get('host') ?? '';
// 由页内浮层转交过来的目标账号：自动翻到它所在的盒子；站点已授权就直接继续打开，
// 只有目标站点尚未授权时才停在目标账号上等用户在扩展窗口里点击（权限申请需要这里的用户手势）
const requestedAccountId = (new URLSearchParams(location.search).get('account') ?? '').trim();

/* 启动宽限后再武装失焦关闭（创建瞬间可能误触发 blur） */
let blurArmed = false;
/* 选中账号后的授权/打开流程可能弹出浏览器原生授权框；弹框会让本窗口失焦。
   这段时间禁止失焦自动关闭，否则窗口先没了、授权请求也随之被取消。 */
let picking = false;
window.setTimeout(() => {
  blurArmed = true;
}, 400);
window.addEventListener('blur', () => {
  if (blurArmed && !picking) {
    window.close();
  }
});
void window.focus();

function showNotice(message: string, kind: 'info' | 'error' = 'info'): void {
  if (!noticeEl) {
    return;
  }
  noticeEl.textContent = message;
  noticeEl.dataset.kind = kind;
  noticeEl.hidden = false;
}

async function fetchAccounts(): Promise<WheelAccount[]> {
  const res = (await chrome.runtime.sendMessage({ kind: 'par.list' })) as
    | { kind: 'par.list'; result: { ok: boolean; data?: WheelAccount[] } }
    | undefined;
  if (!res?.result?.ok || !Array.isArray(res.result.data)) {
    return [];
  }
  // 保持账号固有顺序：盒子内扇区位置稳定，便于肌肉记忆
  return res.result.data;
}

// 读盒子配置（不裸吞）
async function readBoxConfig(): Promise<{
  boxList: string[]; defaultBox: string; disabledBoxes: string[];
}> {
  const [a, b, c] = await Promise.allSettled([
    chrome.storage.local.get(LOCAL_KEYS.boxList),
    chrome.storage.local.get(LOCAL_KEYS.defaultBox),
    chrome.storage.local.get(LOCAL_KEYS.disabledBoxes),
  ]);
  const failed = [a, b, c].filter((r) => r.status === 'rejected').length;
  if (failed > 0) {
    log.warn('读盒子配置失败 %d/3 处 ⇒ 轮盘按默认值渲染（盒子可能少、已停用的可能又出现）：%s',
      failed,
      [a, b, c].map((r) => (r.status === 'rejected' ? String(r.reason) : '')).filter(Boolean).join(' / '));
  }
  const val = <T,>(r: PromiseSettledResult<Record<string, unknown>>, k: string): T | undefined =>
    r.status === 'fulfilled' ? (r.value[k] as T | undefined) : undefined;
  return {
    boxList: val<string[]>(a, LOCAL_KEYS.boxList) ?? [],
    defaultBox: (val<string>(b, LOCAL_KEYS.defaultBox) ?? '').trim(),
    disabledBoxes: val<string[]>(c, LOCAL_KEYS.disabledBoxes) ?? [],
  };
}

async function fetchRing(): Promise<WheelRing> {
  const state = await fetchWheelState();
  if (state) {
    return buildWheelRing(state);
  }
  const cfg = await readBoxConfig();
  const accounts = await fetchAccounts();
  return buildFlatWheelRing(accounts, cfg.defaultBox || DEFAULT_BOX, new Set(cfg.disabledBoxes));
}

async function pick(accountId: string, opts: { permissionGranted?: boolean } = {}): Promise<void> {
  if (picking) {
    return;
  }
  picking = true;
  wheelEl.classList.add('busy');
  wheelEl.setAttribute('aria-busy', 'true');
  const account = ring.pages.flatMap((p) => p.accounts).find((a) => a.id === accountId);
  const siteHost = account?.siteHost?.trim() ?? '';
  const origin = siteHost ? hostPermissionPattern(siteHost) : '';
  const permissionGranted = opts.permissionGranted === true;
  log.info('Alt+Q：快捷登录选中账号 id=%s host=%s%s', accountId, siteHost || '(无)',
    permissionGranted ? '（站点已授权，直接打开）' : '，开始申请');
  showNotice(
    permissionGranted
      ? '正在打开账号…'
      : siteHost
      ? '正在申请站点访问授权，请在浏览器弹窗中点击「允许」；授权后会继续打开账号。'
      : '正在打开账号…',
  );
  try {
    // ★ 必须在 popup 页面自己的点击手势里直接申请：content script / SW 转发都会失去手势，
    //   原生授权框也会让页内浮层失焦关闭。之前旧流程里放在 SW 的权限请求已被删除。
    if (origin && permissionGranted) {
      log.info('Alt+Q：目标账号站点已授权，跳过站点授权申请 id=%s host=%s', accountId, siteHost);
    } else if (origin) {
      let granted = false;
      try {
        const pending = chrome.permissions.request({ origins: [origin] });
        granted = await pending;
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        log.warn('Alt+Q：站点访问授权申请异常 id=%s host=%s：%s', accountId, siteHost, message);
        showNotice(`申请站点访问授权失败：${message}`, 'error');
        return;
      }
      log.info('Alt+Q：站点访问授权结果 id=%s host=%s granted=%s', accountId, siteHost, granted);
      if (!granted) {
        showNotice('未获得站点访问授权，账号没有打开。请再次点击账号，并在浏览器弹窗中选择「允许」。', 'error');
        return;
      }
      showNotice('站点访问授权已获得，正在更新自动填表…');
      const synced = (await chrome.runtime.sendMessage({ kind: 'par.grantChanged' })) as
        | { result?: { ok?: boolean; error?: string } }
        | undefined;
      if (synced?.result?.ok !== true) {
        const reason = synced?.result?.error || '后台未确认授权变更';
        log.warn('Alt+Q：授权后同步站点脚本失败 id=%s host=%s：%s', accountId, siteHost, reason);
        showNotice(`站点已授权，但更新自动填表脚本失败：${reason}。请重试。`, 'error');
        return;
      }
      log.info('Alt+Q：站点授权已生效并已同步内容脚本 id=%s host=%s', accountId, siteHost);
    }
    // ★ source:'wheel' 让 SW 只在真的成功打开/切换后记一次（失败/离线不计）
    const res = (await chrome.runtime.sendMessage({
      kind: 'par.open',
      id: accountId,
      source: 'wheel',
    })) as { result?: { ok?: boolean; error?: string } } | undefined;
    if (!res?.result?.ok) {
      const reason = res?.result?.error || '未能打开账号，请重试。';
      log.warn('Alt+Q：快捷打开账号失败 id=%s host=%s：%s', accountId, siteHost || '(无)', reason);
      showNotice(
        reason.includes('未获得站点访问授权')
          ? `${reason} 请再次点击账号，并在浏览器弹窗中点击「允许」。`
          : reason,
        'error',
      );
      return;
    }
    log.info('Alt+Q：快捷打开账号成功 id=%s host=%s', accountId, siteHost || '(无)');
    window.close();
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    log.warn('Alt+Q：快捷打开账号异常 id=%s host=%s：%s', accountId, siteHost || '(无)', message);
    showNotice(`打开账号失败：${message}`, 'error');
  } finally {
    picking = false;
    wheelEl.classList.remove('busy');
    wheelEl.removeAttribute('aria-busy');
  }
}

let ring: WheelRing = { pages: [], groups: [], defaultBox: '' };
let pageIndex = 0;
function render(): void {
  const page = ring.pages[pageIndex];
  const groupAt = projectIndexOf(ring, pageIndex);
  const group = groupAt >= 0 ? ring.groups[groupAt] : undefined;
  buildAccountGrid(wheelEl, {
    pages: ring.pages,
    pageIndex,
    onPage: (delta) => {
      if (!ring.pages.length) {
        return;
      }
      pageIndex = (pageIndex + delta + ring.pages.length) % ring.pages.length;
      render();
      requestAnimationFrame(() => requestAnimationFrame(() => wheelEl.classList.add('in')));
    },
    onPick: (id) => {
      userPicked = true;
      void pick(id);
    },
    highlightId: requestedAccountId || undefined,
    ...(page && group
      ? {
          projectBar: {
            name: group.projectName || '未归属',
            index: groupAt,
            count: ring.groups.length,
            onPrev: () => goProject(-1),
            onNext: () => goProject(1),
          },
        }
      : {}),
    emptyAction: {
      label: '去并行管理页添加',
      run: async () => {
        await chrome.tabs.create({ url: PARALLEL_PAGE });
        window.close();
      },
    },
  });
  requestAnimationFrame(() => requestAnimationFrame(() => wheelEl.classList.add('in')));
}

function goProject(delta: number): void {
  if (!ring.groups.length) {
    return;
  }
  const next = switchProjectIndex(ring, pageIndex, delta);
  if (next === pageIndex) {
    return;
  }
  pageIndex = next;
  render();
  requestAnimationFrame(() => requestAnimationFrame(() => wheelEl.classList.add('in')));
}

function goBox(delta: number): void {
  const next = switchBoxIndex(ring, pageIndex, delta);
  if (next === pageIndex) {
    return;
  }
  pageIndex = next;
  render();
  requestAnimationFrame(() => requestAnimationFrame(() => wheelEl.classList.add('in')));
}

function onKey(e: KeyboardEvent): void {
  // Esc 关闭；A/D 只在当前项目内循环盒子，W/S 循环项目；数字键快选已移除，避免误触
  if (e.key === 'Escape') {
    e.preventDefault();
    window.close();
    return;
  }
  const action = wheelKeyAction(e.key);
  if (!action) return;
  e.preventDefault();
  e.stopPropagation();
  if (action === 'project-prev') goProject(-1);
  else if (action === 'project-next') goProject(1);
  else goBox(action === 'box-prev' ? -1 : 1);
}

// 3s 轮询指纹
let lastFingerprint = '';
// 起始盒子只应用一次
let preferredApplied = false;
// 目标账号只在首次定位一次，之后用户仍可用 A/D、W/S 自由翻页
let targetApplied = false;
let userPicked = false;
let pendingAutoAccount: WheelAccount | null = null;

async function autoContinueRequestedAccount(account: WheelAccount): Promise<void> {
  const name = account.tabName || account.username || '目标账号';
  const siteHost = account.siteHost?.trim() ?? '';
  const origin = siteHost ? hostPermissionPattern(siteHost) : '';
  if (origin) {
    let granted = false;
    try {
      granted = await chrome.permissions.contains({ origins: [origin] });
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      if (!userPicked) {
        log.warn('Alt+Q：检查目标账号站点授权失败 id=%s host=%s：%s', account.id, siteHost, message);
        showNotice(`无法确认「${name}」的站点授权：${message}。请点击该账号继续。`, 'error');
      }
      return;
    }
    if (userPicked) {
      return;
    }
    if (!granted) {
      log.info('Alt+Q：目标账号站点尚未授权，等待在扩展窗口点击 id=%s host=%s', account.id, siteHost);
      showNotice(`「${name}」的站点尚未授权。请点击该账号，并在浏览器弹窗中选择「允许」。`);
      return;
    }
  }
  if (userPicked) {
    return;
  }
  log.info('Alt+Q：目标账号站点已授权，自动继续打开 id=%s host=%s', account.id, siteHost || '(无)');
  await pick(account.id, { permissionGranted: true });
}

function fingerprint(pages: WheelRing['pages']): string {
  return JSON.stringify(pages.map((p) => [p.label, p.projectId, p.projectName, p.accounts.map((a) => a.id)]));
}
async function refresh(): Promise<void> {
  const next = await fetchRing();
  const fp = fingerprint(next.pages);
  if (fp === lastFingerprint && (preferredApplied || !next.pages.length)) {
    return;
  }
  lastFingerprint = fp;
  ring = next;
  if (pageIndex >= ring.pages.length) {
    pageIndex = Math.max(0, ring.pages.length - 1);
  }
  if (!targetApplied && requestedAccountId && ring.pages.length) {
    targetApplied = true;
    const targetIndex = ring.pages.findIndex((p) => p.accounts.some((a) => a.id === requestedAccountId));
    if (targetIndex >= 0) {
      pageIndex = targetIndex;
      const target = ring.pages[targetIndex].accounts.find((a) => a.id === requestedAccountId);
      log.info('Alt+Q：已定位目标账号 id=%s 到第 %d 个盒子', requestedAccountId, targetIndex + 1);
      if (target) {
        pendingAutoAccount = target;
      }
    } else {
      log.warn('Alt+Q：目标账号 id=%s 不在当前轮盘数据中（可能已删除或未同步）', requestedAccountId);
      showNotice('没有找到要快捷打开的账号，可能已被删除或数据还没同步。请重新按 Alt+Q 选择。', 'error');
    }
  }
  render();
  requestAnimationFrame(() => requestAnimationFrame(() => wheelEl.classList.add('in')));
  if (pendingAutoAccount) {
    const target = pendingAutoAccount;
    pendingAutoAccount = null;
    void autoContinueRequestedAccount(target);
  }

  if (!preferredApplied && ring.pages.length) {
    preferredApplied = true;
    if (!requestedAccountId) {
      void (async () => {
        try {
          const preferred = await fetchPreferredBox(bootHost);
          const idx = pageIndexOfBox(ring, preferred);
          if (idx >= 0 && idx !== pageIndex) {
            pageIndex = idx;
            render();
            requestAnimationFrame(() => requestAnimationFrame(() => wheelEl.classList.add('in')));
          }
        } catch {
          // 取不到就停在默认页
        }
      })();
    }
  }
}

void refresh().then(() => {
  document.addEventListener('keydown', onKey);
});
window.setInterval(() => void refresh(), 3000);

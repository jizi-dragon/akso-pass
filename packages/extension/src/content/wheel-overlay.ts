// 账号轮盘页内浮层
import { LOCAL_KEYS } from '../shared/constants';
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
} from '../ui/wheel/wheel-core';
import { buildAccountGrid } from '../ui/wheel/grid-core';
import { ACCT_GRID_CSS, OVERLAY_CHROME_CSS } from '../ui/wheel/grid-style';
import { getForwardingLogger } from '../shared/log';
import { installLogForwarding } from '../shared/forward-log';

const WIN = window as typeof window & { __QL_WHEEL_ACTIVE__?: boolean };
const PARALLEL_PAGE = chrome.runtime.getURL('ui/parallel/parallel.html');
const log = getForwardingLogger('wheel-overlay');
installLogForwarding();

/* 再次注入 = 关闭 */
if (WIN.__QL_WHEEL_ACTIVE__) {
  closeExisting();
} else {
  void mount();
}

function closeExisting(): void {
  const prev = document.getElementById('ql-wheel-overlay-host') as HTMLDivElement | null;
  if (prev) {
    prev.dataset.forceClose = '1';
    prev.dispatchEvent(new CustomEvent('ql-wheel-close'));
    prev.remove();
  }
  document.documentElement.style.removeProperty('overflow');
  WIN.__QL_WHEEL_ACTIVE__ = false;
}

async function fetchAccounts(): Promise<WheelAccount[]> {
  const res = (await chrome.runtime.sendMessage({ kind: 'par.list' })) as
    | { kind: 'par.list'; result: { ok: boolean; data?: WheelAccount[] } }
    | undefined;
  return res?.result?.ok && Array.isArray(res.result.data) ? res.result.data : [];
}

// 取轮盘环：优先云端实时状态（项目/盒子/账号三级顺序），离线时回退本地缓存
async function fetchRing(): Promise<WheelRing> {
  const state = await fetchWheelState();
  if (state) {
    return buildWheelRing(state);
  }
  const [accounts, defaultBoxStore, disabledStore] = await Promise.all([
    fetchAccounts(),
    chrome.storage.local
      .get(LOCAL_KEYS.defaultBox)
      .then((s) => (s[LOCAL_KEYS.defaultBox] as string | undefined)?.trim() ?? '')
      .catch(() => ''),
    chrome.storage.local
      .get(LOCAL_KEYS.disabledBoxes)
      .then((s) => (s[LOCAL_KEYS.disabledBoxes] as string[] | undefined) ?? [])
      .catch(() => [] as string[]),
  ]);
  return buildFlatWheelRing(accounts, defaultBoxStore || DEFAULT_BOX, new Set(disabledStore));
}

async function mount(): Promise<void> {
  const boot = await fetchRing();
  let ring = boot;
  // 初始停到当前页所属项目的第一个可用盒
  let pageIndex = 0;

  // 宿主节点与 Shadow 根
  const host = document.createElement('div');
  host.id = 'ql-wheel-overlay-host';
  const shadow = host.attachShadow({ mode: 'open' });

  const style = document.createElement('style');
  style.textContent = ACCT_GRID_CSS + OVERLAY_CHROME_CSS;
  shadow.append(style);

  const wheelRoot = document.createElement('div');
  wheelRoot.className = 'wheel-root';

  const hint = document.createElement('div');
  hint.className = 'hint';
  hint.innerHTML = '<span><kbd>A</kbd> <kbd>D</kbd> 项目内切换盒子</span><i></i><span><kbd>W</kbd> <kbd>S</kbd> 切换项目</span><i></i><span>滚轮 / ← → / 点页码切盒</span><i></i><span><kbd>Esc</kbd> 关闭</span>';

  shadow.append(wheelRoot, hint);
  const toast = document.createElement('div');
  toast.className = 'toast';
  shadow.append(toast);
  let toastTimer: number | undefined;
  function notify(message: string): void {
    toast.textContent = message;
    toast.classList.add('show');
    if (toastTimer !== undefined) {
      window.clearTimeout(toastTimer);
    }
    toastTimer = window.setTimeout(() => toast.classList.remove('show'), 4500);
  }

  let closed = false;
  const refreshTimer = window.setInterval(() => void refresh(), 3000);
  function close(): void {
    if (closed) {
      return;
    }
    closed = true;
    window.clearInterval(refreshTimer);
    document.removeEventListener('keydown', onKeyDown, true);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    document.documentElement.style.removeProperty('overflow');
    host.classList.remove('show');
    WIN.__QL_WHEEL_ACTIVE__ = false;
    window.setTimeout(() => host.remove(), 220);
  }

  // 页面隐藏时关闭轮盘
  function onVisibilityChange(): void {
    if (document.visibilityState === 'hidden') {
      close();
    }
  }

  function onKeyDown(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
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

  let picking = false;
  async function pick(accountId: string): Promise<void> {
    if (picking) {
      return;
    }
    picking = true;
    wheelRoot.classList.add('busy');
    wheelRoot.setAttribute('aria-busy', 'true');
    const account = ring.pages.flatMap((p) => p.accounts).find((a) => a.id === accountId);
    const siteHost = account?.siteHost?.trim() ?? '';
    log.info('Alt+Q：页内浮层选中账号 id=%s host=%s，转交扩展窗口', accountId, siteHost || '(无)');
    try {
      // 页内浮层拿不到权限 API，也不能把原生授权框挂在自己的点击上：
      // 只负责转交目标账号；SW 会先查目标站点是否已授权，已授权直接打开，
      // 只有未授权时才开扩展窗口，由用户在窗口里再点一次账号以保留真实用户手势。
      const res = (await chrome.runtime.sendMessage({
        kind: 'par.openWheel',
        host: siteHost,
        accountId,
      })) as { result?: { ok?: boolean; error?: string } } | undefined;
      if (res?.result?.ok) {
        log.info('Alt+Q：已转交并打开扩展快捷窗口 id=%s host=%s', accountId, siteHost || '(无)');
        close();
      } else {
        const reason = res?.result?.error || '后台未确认窗口已打开';
        log.warn('Alt+Q：转交快捷窗口失败 id=%s host=%s：%s', accountId, siteHost || '(无)', reason);
        notify(`未能打开账号：${reason}`);
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      log.warn('Alt+Q：转交快捷窗口异常 id=%s host=%s：%s', accountId, siteHost || '(无)', message);
        notify(`未能打开账号：${message}`);
    } finally {
      picking = false;
      wheelRoot.classList.remove('busy');
      wheelRoot.removeAttribute('aria-busy');
    }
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
    requestAnimationFrame(() => requestAnimationFrame(() => wheelRoot.classList.add('in')));
  }

  function goBox(delta: number): void {
    const next = switchBoxIndex(ring, pageIndex, delta);
    if (next === pageIndex) {
      return;
    }
    pageIndex = next;
    render();
    requestAnimationFrame(() => requestAnimationFrame(() => wheelRoot.classList.add('in')));
  }

  function render(): void {
    const page = ring.pages[pageIndex];
    const groupAt = projectIndexOf(ring, pageIndex);
    const group = groupAt >= 0 ? ring.groups[groupAt] : undefined;
    buildAccountGrid(wheelRoot, {
      pages: ring.pages,
      pageIndex,
      onPage: (delta) => {
        if (!ring.pages.length) {
          return;
        }
        pageIndex = (pageIndex + delta + ring.pages.length) % ring.pages.length;
        render();
        requestAnimationFrame(() => requestAnimationFrame(() => wheelRoot.classList.add('in')));
      },
      onPick: (id) => void pick(id),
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
        run: () => {
          close();
          void chrome.tabs.create({ url: PARALLEL_PAGE });
        },
      },
    });
    requestAnimationFrame(() => requestAnimationFrame(() => wheelRoot.classList.add('in')));
  }

  const fingerprint = (pages: WheelRing['pages']): string =>
    JSON.stringify(pages.map((p) => [p.label, p.projectId, p.projectName, p.accounts.map((a) => a.id)]));
  // 分页指纹，未变不重绘
  let lastFingerprint = fingerprint(ring.pages);
  const refresh = async (): Promise<void> => {
    try {
      const next = await fetchRing();
      const fp = fingerprint(next.pages);
      if (fp === lastFingerprint) {
        return;
      }
      lastFingerprint = fp;
      ring = next;
      if (pageIndex >= ring.pages.length) {
        pageIndex = Math.max(0, ring.pages.length - 1);
      }
      render();
    } catch {
      // 轮询失败静默，下个周期重试
    }
  };
  window.setInterval(() => void refresh(), 3000);

  /* ---------- 挂载 & 入场 ---------- */
  document.addEventListener('keydown', onKeyDown, true);
  document.addEventListener('visibilitychange', onVisibilityChange);
  document.documentElement.style.setProperty('overflow', 'hidden');
  document.documentElement.append(host);
  WIN.__QL_WHEEL_ACTIVE__ = true;
  render();
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      host.classList.add('show');
    }),
  );

  void (async () => {
    try {
      const preferred = await fetchPreferredBox();
      if (closed) {
        return;
      }
      const idx = pageIndexOfBox(ring, preferred);
      if (idx >= 0 && idx !== pageIndex) {
        pageIndex = idx;
        render();
      }
    } catch {
      // 偏好只是锦上添花：取不到就停在全局第一页
    }
  })();
}

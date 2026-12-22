// 账号轮盘页内浮层
import { LOCAL_KEYS } from '../shared/constants';
import {
  DEFAULT_BOX,
  applyPreferredPage,
  fetchPreferredBox,
  groupPagesByBox,
  type WheelAccount,
} from '../ui/wheel/wheel-core';
import { buildAccountGrid } from '../ui/wheel/grid-core';
import { ACCT_GRID_CSS, OVERLAY_CHROME_CSS } from '../ui/wheel/ring-wheel-style';
import { hostPermissionPattern } from '../shared/site-origin';

const WIN = window as typeof window & { __QL_WHEEL_ACTIVE__?: boolean };
const PARALLEL_PAGE = chrome.runtime.getURL('ui/parallel/parallel.html');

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

// 取轮盘分页（盒子+空盒记忆）
async function fetchPages(): Promise<{
  pages: { label: string; accounts: WheelAccount[] }[];
  defaultBox: string;
}> {
  const [accounts, remembered, defaultBoxStore, disabledStore] = await Promise.all([
    fetchAccounts(),
    chrome.storage.local
      .get(LOCAL_KEYS.boxList)
      .then((s) => (s[LOCAL_KEYS.boxList] as string[] | undefined) ?? [])
      .catch(() => [] as string[]),
    chrome.storage.local
      .get(LOCAL_KEYS.defaultBox)
      .then((s) => (s[LOCAL_KEYS.defaultBox] as string | undefined)?.trim() ?? '')
      .catch(() => ''),
    chrome.storage.local
      .get(LOCAL_KEYS.disabledBoxes)
      .then((s) => (s[LOCAL_KEYS.disabledBoxes] as string[] | undefined) ?? [])
      .catch(() => [] as string[]),
  ]);
  const disabled = new Set(disabledStore);
  const def = defaultBoxStore || DEFAULT_BOX;
  // 轮盘分页（滤掉禁用盒）
  const pages = groupPagesByBox(accounts, def).filter((p) => !disabled.has(p.label));
  const seen = new Set(pages.map((p) => p.label));
  for (const name of remembered) {
    if (!seen.has(name) && name !== defaultBoxStore && !disabled.has(name)) {
      pages.push({ label: name, accounts: [] });
    }
  }
  return { pages, defaultBox: def };
}

async function mount(): Promise<void> {
  const boot = await fetchPages();
  let pages = boot.pages;
  // 初始停到本站关联盒子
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
  hint.innerHTML = '<span>滚轮 / ← → / 点页码切盒</span><i></i><span><kbd>Esc</kbd> 关闭</span>';

  shadow.append(wheelRoot, hint);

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
    if (e.key !== 'Escape') {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    close();
  }

  async function pick(accountId: string): Promise<void> {
    const account = pages.flatMap((p) => p.accounts).find((a) => a.id === accountId);
    const siteHost = account?.siteHost?.trim() ?? '';
    close();
    try {
      // 页内浮层是 Alt+Q 的主路径（弹窗只是兜底）；source:'wheel' 让 SW 记一次
      await chrome.runtime.sendMessage({
        kind: 'par.open',
        id: accountId,
        source: 'wheel',
        ...(siteHost ? { permissionOrigin: hostPermissionPattern(siteHost) } : {}),
      });
    } catch {
      // 忽略
    }
  }

  function render(): void {
    buildAccountGrid(wheelRoot, {
      pages,
      pageIndex,
      onPage: (delta) => {
        if (!pages.length) {
          return;
        }
        pageIndex = (pageIndex + delta + pages.length) % pages.length;
        render();
        requestAnimationFrame(() => requestAnimationFrame(() => wheelRoot.classList.add('in')));
      },
      onPick: (id) => void pick(id),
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

  // 分页指纹，未变不重绘
  let lastFingerprint = JSON.stringify(pages.map((p) => [p.label, p.accounts.map((a) => a.id)]));
  const refresh = async (): Promise<void> => {
    try {
      const grouped = (await fetchPages()).pages;
      const fp = JSON.stringify(grouped.map((p) => [p.label, p.accounts.map((a) => a.id)]));
      if (fp === lastFingerprint) {
        return;
      }
      lastFingerprint = fp;
      pages = grouped;
      if (pageIndex >= pages.length) {
        pageIndex = Math.max(0, pages.length - 1);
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
      // 优先盒子（取不到用默认）
      const preferred = (await fetchPreferredBox()) || boot.defaultBox;
      if (closed) {
        return;
      }
      const idx = applyPreferredPage(pages, preferred, boot.defaultBox);
      if (idx > 0) {
        pageIndex = idx;
        render();
      }
    } catch {
      // 偏好只是锦上添花：取不到就停在默认页
    }
  })();
}

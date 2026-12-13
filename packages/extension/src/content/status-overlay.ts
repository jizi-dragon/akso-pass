// 状态轮盘页内浮层
import type { StatusContext, StatusList } from '../shared/messages';
import { reportUsage } from '../shared/usage-stats';
import { ACCT_GRID_CSS, OVERLAY_CHROME_CSS } from '../ui/wheel/ring-wheel-style';
import { buildStatusWheel, type StatusWheelItem } from '../ui/wheel/status-core';

const WIN = window as typeof window & {
  __QL_STATUS_ACTIVE__?: boolean;
  __QL_STATUS_CLEANUP__?: () => void;
};
const HOST_ID = 'ql-status-overlay-host';

// 切换成功后等刷新的宽限
const RELOAD_GRACE_MS = 300;

if (WIN.__QL_STATUS_ACTIVE__) {
  closeExisting();
} else {
  void mount().catch(() => {
    // 挂载失败（宿主页 DOM 异常等，极罕见）→ 复位开关，
    // 否则下一次快捷键只会走「关闭」分支，浮层再也打不开
    WIN.__QL_STATUS_ACTIVE__ = false;
    WIN.__QL_STATUS_CLEANUP__ = undefined;
    document.getElementById(HOST_ID)?.remove();
  });
}

function closeExisting(): void {
  try {
    WIN.__QL_STATUS_CLEANUP__?.();
  } catch {
    // 旧实例清理失败不阻断新实例
  }
  WIN.__QL_STATUS_CLEANUP__ = undefined;
  document.getElementById(HOST_ID)?.remove();
  document.documentElement.style.removeProperty('overflow');
  WIN.__QL_STATUS_ACTIVE__ = false;
}

interface AskResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
}

async function ask<T>(req: unknown): Promise<AskResult<T>> {
  try {
    const res = (await chrome.runtime.sendMessage(req)) as { result?: AskResult<T> } | undefined;
    return res?.result ?? { ok: false, error: '后台无响应' };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

async function mount(): Promise<void> {
  WIN.__QL_STATUS_ACTIVE__ = true;

  // 宿主节点与 Shadow 根
  const host = document.createElement('div');
  host.id = HOST_ID;
  const shadow = host.attachShadow({ mode: 'open' });

  const style = document.createElement('style');
  style.textContent = ACCT_GRID_CSS + OVERLAY_CHROME_CSS;
  shadow.append(style);

  const wheelRoot = document.createElement('div');
  wheelRoot.className = 'wheel-root';

  const hint = document.createElement('div');
  hint.className = 'hint';

  const toast = document.createElement('div');
  toast.className = 'toast';

  shadow.append(wheelRoot, hint, toast);

  let items: StatusWheelItem[] = [];
  let busy = false;
  let closed = false;

  function showToast(text: string, kind: 'info' | 'ok' | 'err'): void {
    toast.textContent = text;
    toast.className = `toast show ${kind}`;
  }

  function setHint(currentName: string): void {
    hint.textContent = '';
    const seg = (html: string): void => {
      const span = document.createElement('span');
      span.innerHTML = html;
      hint.append(span);
    };
    const dot = (): void => hint.append(document.createElement('i'));
    if (currentName) {
      dot();
      seg('当前：<b></b>');
      const b = hint.querySelector('b');
      if (b) {
        b.textContent = currentName;
      }
    }
    dot();
    seg('<kbd>Esc</kbd> 关闭');
  }

  function close(): void {
    if (closed) {
      return;
    }
    closed = true;
    document.removeEventListener('keydown', onKeyDown, true);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    document.documentElement.style.removeProperty('overflow');
    host.classList.remove('show');
    WIN.__QL_STATUS_ACTIVE__ = false;
    WIN.__QL_STATUS_CLEANUP__ = undefined;
    window.setTimeout(() => host.remove(), 220);
  }

  // 页面隐藏时关闭状态浮层
  function onVisibilityChange(): void {
    if (document.visibilityState === 'hidden') {
      close();
    }
  }
  // 让「再次按快捷键」注入的新实例能立刻把本实例的监听器摘掉
  WIN.__QL_STATUS_CLEANUP__ = close;

  function renderEmpty(instanceLabel: string, reason: string): void {
    items = [];
    buildStatusWheel(wheelRoot, {
      statuses: [],
      instanceLabel,
      lifecycleName: '',
      disabledReason: reason,
      onPick: () => undefined,
    });
  }

  function renderWheel(list: StatusList, label: string): void {
    const hidden = list.hiddenCount ?? 0;
    if (!list.statuses.length && hidden) {
      // 只有停用状态：不是"读不到"，而是"都被过滤了"，说清楚原因
      renderEmpty(label, `该生命周期下没有启用的状态（已隐藏 ${hidden} 个停用）`);
      setHint(list.currentDisabled && list.currentName ? `${list.currentName}（已停用）` : '');
      return;
    }
    items = list.statuses.map((s) => ({
      id: s.id,
      code: s.code,
      name: s.name,
      isCurrent: Boolean(list.currentName) && s.name === list.currentName,
    }));
    buildStatusWheel(wheelRoot, {
      statuses: items,
      instanceLabel: label,
      lifecycleName: list.lifecycleName,
      hiddenCount: hidden,
      currentDisabled: list.currentDisabled,
      onPick: (item) => void pick(item),
    });
    setHint(list.currentDisabled && list.currentName ? `${list.currentName}（已停用）` : list.currentName);
  }

  async function pick(item: StatusWheelItem): Promise<void> {
    if (busy || closed || !item.code) {
      return;
    }
    busy = true;
    showToast(`正在切换为「${item.name}」…`, 'info');
    const r = await ask<{ name: string }>({ kind: 'status.change', code: item.code, name: item.name });
    if (closed) {
      return;
    }
    if (r.ok) {
      await reportUsage('quickStatus');
      showToast(`已切换为「${item.name}」，正在刷新页面…`, 'ok');
      window.setTimeout(() => close(), RELOAD_GRACE_MS);
      return;
    }
    showToast(`切换失败：${r.error ?? '未知错误'}`, 'err');
    busy = false;
  }

  function onKeyDown(e: KeyboardEvent): void {
    if (e.key !== 'Escape') {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    close();
  }

  document.addEventListener('keydown', onKeyDown, true);
  document.addEventListener('visibilitychange', onVisibilityChange);
  host.addEventListener('click', (e) => {
    if (e.target === host) {
      close();
    }
  });
  document.documentElement.style.setProperty('overflow', 'hidden');
  (document.body ?? document.documentElement).append(host);
  requestAnimationFrame(() => {
    host.classList.add('show');
    requestAnimationFrame(() => wheelRoot.classList.add('in'));
  });

  /* ---------- 数据加载 ---------- */
  const pageLabel = document.title || location.hostname;
  renderEmpty(pageLabel, '正在读取状态…');

  const ctxRes = await ask<StatusContext>({ kind: 'status.context' });
  if (closed) {
    return;
  }
  if (!ctxRes.ok || !ctxRes.data) {
    renderEmpty(pageLabel, ctxRes.error ?? '无法读取当前页面信息');
    setHint('');
    return;
  }
  const ctx = ctxRes.data;
  if (!ctx.operable) {
    renderEmpty(pageLabel, ctx.reason || '当前页面不是对象实例页');
    setHint('');
    return;
  }

  const listRes = await ask<StatusList>({ kind: 'status.load' });
  if (closed) {
    return;
  }
  if (!listRes.ok || !listRes.data) {
    renderEmpty(pageLabel, listRes.error ?? '读取状态列表失败');
    setHint('');
    return;
  }
  renderWheel(listRes.data, pageLabel);
}

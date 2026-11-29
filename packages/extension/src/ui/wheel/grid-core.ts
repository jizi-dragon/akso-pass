// 账号网格内核

import type { WheelAccount } from './wheel-core';
import { DEFAULT_BOX, truncate } from './wheel-core';
import { GRID_SLOTS, buildItemGrid, h } from './item-grid';
import type { GridItem } from './item-grid';

// 账号选择网格
export interface GridOpts {
  /** 每个盒子一页（**不裁剪**；超过 20 个则网格滚动） */
  pages: { label: string; accounts: WheelAccount[] }[];
  pageIndex: number;
  onPage: (delta: number) => void;
  onPick: (accountId: string) => void;
  emptyAction?: { label: string; run: () => void };
}

// 运行态短语
function statusText(a: WheelAccount): { text: string; cls: 'on' | 'wait' | 'idle' | 'off' } {
  if (a.enforcementOff) {
    return { text: '需要重新打开', cls: 'off' };
  }
  const n = a.tabIds?.length ?? 0;
  if (n > 0 && a.hasToken) {
    return { text: n > 1 ? `在线 ×${n}` : '在线', cls: 'on' };
  }
  if (n > 0) {
    return { text: '待登录', cls: 'wait' };
  }
  return { text: '离线', cls: 'idle' };
}

function toGridItem(a: WheelAccount): GridItem {
  const st = statusText(a);
  return {
    key: a.id,
    label: a.tabName || a.username,
    sub: st.text,
    subKind: st.cls,
    accent: a.color,
    title: `${a.tabName || a.username}${a.username ? `（${a.username}）` : ''}`,
  };
}

export function buildAccountGrid(root: HTMLElement, opts: GridOpts): void {
  root.innerHTML = '';
  root.classList.add('acct-grid');

  const pages = opts.pages;
  const page = pages[opts.pageIndex];
  const accounts = page?.accounts ?? [];
  const pageCount = pages.length;
  const pagePos = pageCount > 0 ? ((opts.pageIndex % pageCount) + pageCount) % pageCount : 0;

  const onlineCount = accounts.filter((a) => (a.tabIds?.length ?? 0) > 0).length;
  // 网格容量（下限 20 格）
  const capacity = Math.max(GRID_SLOTS, accounts.length);
  const meta = accounts.length
    ? `${accounts.length}/${capacity} 个 · 在线 ${onlineCount}${pageCount > 1 ? ` · 盒 ${pagePos + 1}/${pageCount}` : ''}`
    : '空盒子';

  const allEmpty = pages.every((p) => p.accounts.length === 0);
  const wrap = buildItemGrid({
    items: accounts.map(toGridItem),
    pageCount,
    pagePos,
    title: truncate(page?.label ?? DEFAULT_BOX, 12),
    meta,
    onPage: opts.onPage,
    onPick: opts.onPick,
    empty: {
      line1: allEmpty ? '暂无并行账号' : '这个盒子还没有账号',
      line2: allEmpty
        ? undefined
        : pageCount > 1
          ? '滚轮或 ← → 换到别的盒子'
          : '到并行管理页把它加进任意盒子',
      action: opts.emptyAction,
    },
  });
  root.append(wrap);

  if (accounts.length === 0 && pageCount > 1) {
    const wrapEl = root.querySelector('.ag-wrap');
    if (wrapEl) {
      wrapEl.querySelector('.ag-tip')?.replaceChildren(document.createTextNode('滚轮 / ← → 换到别的盒子'));
    }
  }
}

export { h };

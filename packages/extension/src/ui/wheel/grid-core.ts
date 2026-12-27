// 账号网格内核

import type { WheelAccount, WheelPage } from './wheel-core';
import { DEFAULT_BOX, truncate } from './wheel-core';
import { GRID_SLOTS, buildItemGrid, h } from './item-grid';
import type { GridItem } from './item-grid';

// 账号选择网格
export interface GridOpts {
  /** 每个盒子一页（**不裁剪**；超过 20 个则网格滚动） */
  pages: WheelPage[];
  pageIndex: number;
  onPage: (delta: number) => void;
  onPick: (accountId: string) => void;
  /** 按 Alt+Q 带过来的目标账号：只做视觉定位，不会代用户点击/请求权限 */
  highlightId?: string;
  emptyAction?: { label: string; run: () => void };
  /** 当前项目条：只显示当前项目一个入口，左右箭头切上一个/下一个项目 */
  projectBar?: {
    name: string;
    index: number;
    count: number;
    onPrev: () => void;
    onNext: () => void;
  };
}

function buildProjectBar(bar: NonNullable<GridOpts['projectBar']>): HTMLElement {
  const row = h('div', 'ag-project');
  const prev = h('button', 'ag-projnav', { type: 'button', 'aria-label': '上一个项目' }) as HTMLButtonElement;
  prev.textContent = '‹';
  prev.disabled = bar.count <= 1;
  prev.addEventListener('click', () => bar.onPrev());

  const pill = h('div', 'ag-project-pill');
  const cap = h('span', 'ag-project-cap');
  cap.textContent = '当前项目';
  const name = h('span', 'ag-project-name');
  name.textContent = bar.name;
  const pos = h('span', 'ag-project-pos');
  pos.textContent = `${bar.index + 1} / ${bar.count}`;
  pill.append(cap, name, pos);

  const next = h('button', 'ag-projnav', { type: 'button', 'aria-label': '下一个项目' }) as HTMLButtonElement;
  next.textContent = '›';
  next.disabled = bar.count <= 1;
  next.addEventListener('click', () => bar.onNext());

  const hint = h('div', 'ag-project-hint');
  const kbdA = h('kbd', '');
  kbdA.textContent = 'A';
  const kbdD = h('kbd', '');
  kbdD.textContent = 'D';
  const kbdW = h('kbd', '');
  kbdW.textContent = 'W';
  const kbdS = h('kbd', '');
  kbdS.textContent = 'S';
  hint.append(
    kbdA, document.createTextNode(' '), kbdD, document.createTextNode(' 切换项目 · '),
    kbdW, document.createTextNode(' '), kbdS, document.createTextNode(' 项目内切盒'),
  );
  row.append(prev, pill, next, hint);
  return row;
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

function toGridItem(a: WheelAccount, highlightId?: string): GridItem {
  const st = statusText(a);
  return {
    key: a.id,
    current: Boolean(highlightId) && a.id === highlightId,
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
    ? `${accounts.length}/${capacity} 个 · 在线 ${onlineCount}${pageCount > 1 ? ` · 全局盒 ${pagePos + 1}/${pageCount}` : ''}`
    : '空盒子';

  const allEmpty = pages.every((p) => p.accounts.length === 0);
  const wrap = buildItemGrid({
    items: accounts.map((a) => toGridItem(a, opts.highlightId)),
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
  if (opts.projectBar) wrap.prepend(buildProjectBar(opts.projectBar));
  root.append(wrap);

  if (accounts.length === 0 && pageCount > 1) {
    const wrapEl = root.querySelector('.ag-wrap');
    if (wrapEl) {
      wrapEl.querySelector('.ag-tip')?.replaceChildren(document.createTextNode('滚轮 / ← → 换到别的盒子'));
    }
  }
}

export { h };

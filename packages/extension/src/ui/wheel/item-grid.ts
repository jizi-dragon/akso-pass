// 通用定尺网格内核

/** 网格列数（5 列 × 4 行 = 20） */
export const GRID_COLS = 5;

/** 一页的**固定容量** = 5 × 4 */
export const GRID_SLOTS = 20;

// 一个格子的数据
export interface GridItem {
  /** 稳定标识（回传给 onPick） */
  key: string;
  /** 主行文字（账号名 / 状态名 / 书签名） */
  label: string;
  /** 副行文字（运行态 / 说明）。空则不渲染副行 */
  sub?: string;
  /** 副行的语义色 */
  subKind?: 'on' | 'wait' | 'idle' | 'off';
  /** 左侧色条（账号色 / 状态色）。缺省用品牌色 */
  accent?: string;
  current?: boolean;
  /** 只展示不可点（例如"未授权·已暂停"的账号） */
  disabled?: boolean;
  /** 悬停时的 title（放下完整信息，弥补格内截断） */
  title?: string;
}

export interface ItemGridOpts {
  items: GridItem[];
  /** 页数（>1 才渲染页码点与左右箭头） */
  pageCount: number;
  /** 当前页序号（0 基） */
  pagePos: number;
  /** 标题栏主行（盒子名 / 生命周期名 / 基准域名） */
  title: string;
  /** 标题栏右侧的口径（如 `18/20 个 · 在线 10`） */
  meta: string;
  /** 切页 */
  onPage: (delta: number) => void;
  /** 选中 */
  onPick: (key: string) => void;
  /** 空态 */
  empty: { line1: string; line2?: string; action?: { label: string; run: () => void } };
  /** 页脚提示（缺省为「点击选择」） */
  tip?: string;
  /** 是否显示左右箭头（单页时隐藏） */
  showNav?: boolean;
  footStart?: HTMLElement;
}

// 建 HTML 元素
export function h(
  name: string,
  cls: string,
  attrs: Record<string, string | number> = {},
): HTMLElement {
  const node = document.createElement(name);
  node.className = cls;
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  return node;
}

// 判定滚轮意图
export function wheelIntent(
  dir: 1 | -1,
  grid: HTMLElement | null,
): 'scroll' | 'page' {
  if (!grid) {
    return 'page';
  }
  const canScroll = grid.scrollHeight > grid.clientHeight + 1;
  if (!canScroll) {
    return 'page'; // 一屏放得下（含空页）⇒ 没有任何理由拦住切页
  }
  const atTop = grid.scrollTop <= 0;
  const atBottom = grid.scrollTop + grid.clientHeight >= grid.scrollHeight - 1;
  if (dir === 1) {
    return atBottom ? 'page' : 'scroll';
  }
  return atTop ? 'page' : 'scroll';
}

/** 构建定尺网格。返回根元素（调用方负责挂载与`.in`入场）。 */
export function buildItemGrid(opts: ItemGridOpts): HTMLElement {
  const wrap = h('div', 'ag-wrap');

  // 网格标题栏
  const head = h('div', 'ag-head');
  const showNav = opts.showNav !== false && opts.pageCount > 1;

  if (showNav) {
    const prev = h('button', 'ag-nav', { type: 'button', 'aria-label': '上一页' });
    prev.textContent = '‹';
    prev.addEventListener('click', (e) => {
      e.stopPropagation();
      opts.onPage(-1);
    });
    head.append(prev);
  }

  const title = h('div', 'ag-title');
  const name = h('span', 'ag-box');
  name.textContent = opts.title;
  const meta = h('span', 'ag-meta');
  meta.textContent = opts.meta;
  title.append(name, meta);
  head.append(title);

  if (showNav) {
    const next = h('button', 'ag-nav', { type: 'button', 'aria-label': '下一页' });
    next.textContent = '›';
    next.addEventListener('click', (e) => {
      e.stopPropagation();
      opts.onPage(1);
    });
    head.append(next);
  }
  wrap.append(head);

  if (opts.items.length === 0) {
    const empty = h('div', 'ag-empty');
    const l1 = h('div', 'ag-empty-t');
    l1.textContent = opts.empty.line1;
    empty.append(l1);
    if (opts.empty.line2) {
      const l2 = h('div', 'ag-empty-s');
      l2.textContent = opts.empty.line2;
      empty.append(l2);
    }
    if (opts.empty.action) {
      const btn = h('button', 'ag-empty-btn', { type: 'button' });
      btn.textContent = opts.empty.action.label;
      btn.addEventListener('click', () => opts.empty.action!.run());
      empty.append(btn);
    }
    wrap.append(empty);
    const foot0 = h('div', 'ag-foot');
    const tip0 = h('div', 'ag-tip');
    tip0.textContent = opts.pageCount > 1 ? '滚轮 / ← → 换页' : '没有可选项';
    foot0.append(tip0);
    wrap.append(foot0);
    return wrap;
  }

  // 网格与补格
  const grid = h('div', 'ag-grid');
  grid.style.setProperty('--ag-cols', String(GRID_COLS));

  opts.items.forEach((it) => {
    const cell = h('button', `ag-cell${it.current ? ' ag-cell-current' : ''}`, { type: 'button' });
    cell.dataset.itemKey = it.key;
    cell.style.setProperty('--acct', it.accent || 'var(--acc, #1e6fff)');
    cell.title = it.title || it.label;
    if (it.disabled) {
      cell.classList.add('ag-cell-disabled');
      cell.setAttribute('aria-disabled', 'true');
    }

    const nm = h('span', 'ag-name');
    nm.textContent = it.label;
    cell.append(nm);

    if (it.sub) {
      const sub = h('span', `ag-status ${it.subKind ?? 'idle'}`);
      sub.textContent = it.sub;
      cell.append(sub);
    }

    // 数字键快选已移除（v4.2.43）：格子里不再渲染角标

    if (!it.disabled) {
      cell.addEventListener('click', () => opts.onPick(it.key));
    }
    grid.append(cell);
  });

  for (let i = opts.items.length; i < GRID_SLOTS; i++) {
    grid.append(h('div', 'ag-slot'));
  }
  wrap.append(grid);

  // 网格页脚
  const foot = h('div', 'ag-foot');
  if (opts.footStart) {
    foot.append(opts.footStart);
  }
  if (opts.pageCount > 1) {
    const dots = h('div', 'ag-dots');
    for (let i = 0; i < opts.pageCount; i++) {
      const d = h('button', `ag-dot${i === opts.pagePos ? ' on' : ''}`, {
        type: 'button',
        'aria-label': `第 ${i + 1} 页`,
      });
      d.addEventListener('click', (e) => {
        e.stopPropagation();
        opts.onPage(i - opts.pagePos);
      });
      dots.append(d);
    }
    foot.append(dots);
  }
  const tip = h('div', 'ag-tip');
  tip.textContent = opts.tip ?? ('点击选择' + (opts.pageCount > 1 ? ' · 滚轮换页' : ''));
  foot.append(tip);
  wrap.append(foot);

  wrap.addEventListener(
    'wheel',
    (e) => {
      if (opts.pageCount <= 1) {
        return;
      }
      const dir: 1 | -1 = e.deltaY > 0 ? 1 : -1;
      if (wheelIntent(dir, grid) === 'page') {
        e.preventDefault();
        opts.onPage(dir);
      }
    },
    { passive: false },
  );

  return wrap;
}

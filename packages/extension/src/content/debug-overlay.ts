// 调试跳转页内浮层
import type { DebugLinks, DebugWorkflowRef, Result } from '../shared/messages';
import { workflowEditUrl } from '../shared/deeplinks';
import { buildItemGrid, GRID_SLOTS, type GridItem } from '../ui/wheel/item-grid';
import { ACCT_GRID_CSS, OVERLAY_CHROME_CSS } from '../ui/wheel/ring-wheel-style';

const WIN = window as typeof window & {
  __QL_DEBUG_ACTIVE__?: boolean;
  __QL_DEBUG_CLEANUP__?: () => void;
};
const HOST_ID = 'ql-debug-overlay-host';

// 一页容量（复用内核常量）
const PER_PAGE = GRID_SLOTS;

const DEBUG_CSS = `
.dbg-root{width:min(92vw,720px)}
.dbg-copies{display:flex;align-items:center;gap:var(--sp-2,8px);min-width:0;overflow:hidden}
.dbg-copy{
  border:0;background:transparent;color:#66759b;font:inherit;font-size:var(--fs-11,11px);
  cursor:pointer;padding:var(--sp-hair,1px) var(--sp-2,8px);border-radius:var(--sb-radius-sm,8px);
  white-space:nowrap;
}
.dbg-copy:hover{background:#f2f6ff;color:var(--acc,#1e6fff)}
.dbg-copy:disabled{opacity:.45;cursor:default;background:transparent;color:#66759b}
.dbg-msg{
  min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:right;
}
.dbg-msg.bad{color:#dc2626}
.dbg-msg.ok{color:#16a34a}
`;

if (WIN.__QL_DEBUG_ACTIVE__) {
  closeExisting();
} else {
  void mount().catch(() => {
    WIN.__QL_DEBUG_ACTIVE__ = false;
    WIN.__QL_DEBUG_CLEANUP__ = undefined;
    document.getElementById(HOST_ID)?.remove();
  });
}

function closeExisting(): void {
  try {
    WIN.__QL_DEBUG_CLEANUP__?.();
  } catch {
    // 清理失败不阻断新实例
  }
  WIN.__QL_DEBUG_CLEANUP__ = undefined;
  document.getElementById(HOST_ID)?.remove();
  WIN.__QL_DEBUG_ACTIVE__ = false;
}

async function mount(): Promise<void> {
  WIN.__QL_DEBUG_ACTIVE__ = true;

  const host = document.createElement('div');
  host.id = HOST_ID;
  const shadow = host.attachShadow({ mode: 'open' });

  const style = document.createElement('style');
  style.textContent = ACCT_GRID_CSS + OVERLAY_CHROME_CSS + DEBUG_CSS;
  shadow.append(style);

  const root = document.createElement('div');
  root.className = 'wheel-root acct-grid dbg-root';

  const hint = document.createElement('div');
  hint.className = 'hint';
  hint.innerHTML =
    '<b>调试跳转</b><i></i><span data-el="hint-text">正在解析…</span><i></i><span><kbd>Esc</kbd> 关闭</span>';
  shadow.append(root, hint);
  document.documentElement.append(host);

  const hintText = hint.querySelector('[data-el="hint-text"]') as HTMLElement | null;

  // 页脚：复制按钮与消息
  const foot = document.createElement('div');
  foot.className = 'dbg-copies';
  const back = makeCopyButton('← 返回');
  back.classList.add('dbg-back');
  back.hidden = true;
  const copyObj = makeCopyButton('复制 objectId');
  const copyLife = makeCopyButton('复制 lifecycleId');
  const msg = document.createElement('span');
  msg.className = 'dbg-msg';
  foot.append(back, copyObj, copyLife, msg);

  let links: DebugLinks | null = null;
  let page = 0;
  let failText = '';
  let closing = false;
  // 第二层视图：工作流/菜单
  let view: 'targets' | 'workflows' | 'menus' = 'targets';
  let workflows: DebugWorkflowRef[] | null = null;
  let wfFail = '';
  let wfLoading = false;

  const prevOverflow = document.documentElement.style.overflow;
  document.documentElement.style.overflow = 'hidden';

  const setMsg = (text: string, kind: 'ok' | 'bad' | '' = ''): void => {
    msg.textContent = text;
    msg.className = `dbg-msg${kind ? ` ${kind}` : ''}`;
  };

  const close = (): void => {
    if (closing) {
      return;
    }
    closing = true;
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    document.documentElement.style.overflow = prevOverflow;
    host.remove();
    WIN.__QL_DEBUG_ACTIVE__ = false;
    WIN.__QL_DEBUG_CLEANUP__ = undefined;
  };
  WIN.__QL_DEBUG_CLEANUP__ = close;

  // 页面隐藏时关闭调试浮层
  function onVisibilityChange(): void {
    if (document.visibilityState === 'hidden') {
      close();
    }
  }

  function onKey(e: KeyboardEvent): void {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const total = view === 'workflows'
        ? (workflows?.length ?? 0)
        : view === 'menus'
          ? (links?.menus.length ?? 0)
          : (links?.targets.length ?? 0);
      const pages = Math.max(1, Math.ceil(total / PER_PAGE));
      if (pages <= 1) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      page += e.key === 'ArrowRight' ? 1 : -1;
      draw();
      return;
    }
    if (e.key !== 'Escape') {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    close();
  }
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('visibilitychange', onVisibilityChange);

  // 与三个轮盘一致：点遮罩空白处关闭，点面板内部不关。
  host.addEventListener('click', (e) => {
    if (!e.composedPath().includes(root)) {
      close();
    }
  });

  const openTarget = async (url: string | null): Promise<void> => {
    if (!url) {
      setMsg('该对象没有可跳转的目标', 'bad');
      return;
    }
    try {
      const res = (await chrome.runtime.sendMessage({ kind: 'debug.open', url })) as
        | { result?: Result<null> }
        | undefined;
      const r = res?.result;
      if (!r?.ok) {
        setMsg(r?.error ?? '打开失败', 'bad');
      } else {
        close();
      }
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e), 'bad');
    }
  };

  const copyText = async (text: string | undefined): Promise<void> => {
    if (!text) {
      setMsg('没有可复制的 id', 'bad');
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      setMsg('已复制', 'ok');
    } catch {
      setMsg('复制失败（浏览器拒绝剪贴板）', 'bad');
    }
  };

  // 进入工作流第二层
  const openWorkflows = async (): Promise<void> => {
    const objectId = links?.object.id;
    if (!objectId) {
      setMsg('缺少对象 id，无法列工作流', 'bad');
      return;
    }
    view = 'workflows';
    page = 0;
    workflows = null;
    wfFail = '';
    wfLoading = true;
    setMsg('');
    draw();
    try {
      const res = (await Promise.race([
        chrome.runtime.sendMessage({ kind: 'debug.workflows', objectId }) as Promise<
          { result?: Result<{ workflows: DebugWorkflowRef[] }> } | undefined
        >,
        new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 8000)),
      ])) as { result?: Result<{ workflows: DebugWorkflowRef[] }> } | undefined;
      wfLoading = false;
      if (!res) {
        wfFail = '后台没有响应（8 秒超时）';
        draw();
        return;
      }
      const r = res.result;
      if (!r?.ok) {
        wfFail = r?.error ?? '读取失败';
        draw();
        return;
      }
      workflows = r.data.workflows;
      draw();
    } catch (e) {
      wfLoading = false;
      wfFail = e instanceof Error ? e.message : String(e);
      draw();
    }
  };

  // 进入业务菜单第二层
  const openMenus = (): void => {
    if (!links || links.menus.length === 0) {
      setMsg('该对象没有匹配的业务菜单', 'bad');
      return;
    }
    view = 'menus';
    page = 0;
    setMsg('');
    draw();
  };

  // 唯一绘制入口
  function draw(): void {
    const data = links;
    const wfMode = view === 'workflows';
    const menuMode = view === 'menus';
    const total = wfMode
      ? (workflows?.length ?? 0)
      : menuMode
        ? (data?.menus.length ?? 0)
        : (data?.targets.length ?? 0);
    const pages = Math.max(1, Math.ceil(total / PER_PAGE));
    page = Math.min(Math.max(page, 0), pages - 1);
    const slice = wfMode
      ? (workflows ?? []).slice(page * PER_PAGE, page * PER_PAGE + PER_PAGE)
      : menuMode
        ? (data?.menus ?? []).slice(page * PER_PAGE, page * PER_PAGE + PER_PAGE)
        : (data?.targets ?? []).slice(page * PER_PAGE, page * PER_PAGE + PER_PAGE);

    const items: GridItem[] = wfMode
      ? (slice as DebugWorkflowRef[]).map((wf) => ({
          key: wf.id,
          label: wf.name,
          sub: wf.code ?? '工作流',
          accent: '#7c3aed',
          disabled: !wf.configId,
          title: wf.configId ? `打开工作流编辑器：${wf.name}` : '该工作流没有可编辑的当前版本',
        }))
      : menuMode
        ? (slice as DebugLinks['menus']).map((menu) => ({
            key: menu.id,
            label: menu.name,
            sub: menu.code ?? '业务菜单',
            accent: '#0f766e',
            title: `回业务菜单：${menu.name}`,
          }))
        : (slice as DebugLinks['targets']).map((target) => ({
            key: target.kind,
            label: target.title,
            sub: target.subtitle,
            accent: target.accent,
            disabled: !target.href,
            title: target.href
              ? (target.hint ?? `${target.title} — ${target.subtitle}`)
              : (target.disabledReason ?? target.title),
          }));

    back.hidden = view === 'targets';
    copyObj.hidden = view !== 'targets';
    copyLife.hidden = view !== 'targets';
    copyObj.disabled = !data?.object.id;
    copyLife.disabled = !data?.lifecycle?.id;

    const grid = buildItemGrid({
      items,
      pageCount: pages,
      pagePos: page,
      title: data ? data.object.name || data.object.code || data.object.id : '调试跳转',
      meta: wfMode
        ? [
            '工作流',
            `启用 ${workflows?.length ?? 0} 个`,
            pages > 1 ? `第 ${page + 1}/${pages} 页` : '',
          ]
            .filter(Boolean)
            .join(' · ')
        : menuMode
          ? [
              '业务菜单',
              `${data?.menus.length ?? 0} 个入口`,
              pages > 1 ? `第 ${page + 1}/${pages} 页` : '',
            ]
              .filter(Boolean)
              .join(' · ')
          : data
            ? [
                data.object.code,
                data.lifecycle ? `生命周期：${data.lifecycle.name || data.lifecycle.id}` : '未启用生命周期',
                pages > 1 ? `第 ${page + 1}/${pages} 页` : '',
              ]
                .filter(Boolean)
                .join(' · ')
            : '正在解析…',
      onPage: (delta) => {
        page += delta;
        draw();
      },
      onPick: (key) => {
        if (wfMode) {
          const wf = workflows?.find((w) => w.id === key);
          if (!wf) {
            return;
          }
          if (!wf.configId) {
            setMsg('该工作流没有可编辑的当前版本', 'bad');
            return;
          }
          void openTarget(workflowEditUrl(location.origin, wf.configId));
          return;
        }
        if (menuMode) {
          const menu = data?.menus.find((m) => m.id === key);
          if (!menu) {
            return;
          }
          void openTarget(`${location.origin}${menu.path}`);
          return;
        }
        const target = data?.targets.find((t) => t.kind === key);
        if (target?.subview === 'workflows') {
          void openWorkflows();
          return;
        }
        if (target?.subview === 'menus') {
          openMenus();
          return;
        }
        void openTarget(target?.href ?? null);
      },
      empty: wfMode
        ? wfLoading
          ? { line1: '正在读取工作流…', line2: '只显示启用状态的工作流' }
          : wfFail
            ? { line1: '读取工作流失败', line2: wfFail }
            : { line1: '该对象没有启用的工作流', line2: '未启用 / 禁用 / 编辑中的工作流不在这里显示' }
        : menuMode
          ? { line1: '没有匹配的业务菜单', line2: '该对象没有挂在任何菜单下' }
          : data
            ? { line1: '没有可跳转的目标', line2: '当前对象没有可用的管理端入口' }
            : failText
              ? { line1: '无法定位当前对象', line2: failText }
              : { line1: '正在解析当前对象…', line2: '读取页面上下文与菜单权限' },
      tip: wfMode
        ? pages > 1
          ? '点击进入编辑器 · 滚轮 / ← → 翻页'
          : '点击进入编辑器'
        : menuMode
          ? pages > 1
            ? '点击回业务页面 · 滚轮 / ← → 翻页'
            : '点击回业务页面'
          : pages > 1
            ? '点击跳转 · 滚轮 / ← → 翻页'
            : '点击跳转',
      footStart: foot,
    });

    grid.querySelectorAll<HTMLElement>('.ag-cell').forEach((cell) => {
      cell.classList.add('dbg-cell');
      if (cell.dataset.itemKey) {
        cell.dataset.kind = cell.dataset.itemKey;
      }
    });

    root.textContent = '';
    root.append(grid);
    requestAnimationFrame(() => {
      host.classList.add('show');
      root.classList.add('in');
    });
    if (hintText) {
      hintText.textContent = wfMode
        ? pages > 1
          ? '工作流 · 滚轮 / ← → / 点页码翻页'
          : '工作流 · 点击进入编辑器'
        : menuMode
          ? pages > 1
            ? '业务菜单 · 滚轮 / ← → / 点页码翻页'
            : '业务菜单 · 点击回业务页面'
          : pages > 1
            ? '滚轮 / ← → / 点页码翻页'
            : '点击格子跳转';
    }
  }

  copyObj.addEventListener('click', () => void copyText(links?.object.id));
  copyLife.addEventListener('click', () => void copyText(links?.lifecycle?.id));
  back.addEventListener('click', () => {
    view = 'targets';
    page = 0;
    setMsg('');
    draw();
  });

  // 先画「正在解析…」的空态，解析完成再换成候选矩阵
  draw();

  try {
    const res = (await Promise.race([
      chrome.runtime.sendMessage({ kind: 'debug.resolve' }) as Promise<
        { result?: Result<DebugLinks> } | undefined
      >,
      new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 8000)),
    ])) as { result?: Result<DebugLinks> } | undefined;

    if (!res) {
      failText = '后台没有响应（8 秒超时）';
      draw();
      return;
    }
    const r = res.result;
    if (!r?.ok) {
      failText = r?.error ?? '解析失败';
      draw();
      return;
    }
    links = r.data;
    page = 0;
    draw();
    setMsg('');
  } catch (e) {
    failText = e instanceof Error ? e.message : String(e);
    draw();
  }
}

function makeCopyButton(label: string): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'dbg-copy';
  btn.textContent = label;
  btn.disabled = true;
  return btn;
}

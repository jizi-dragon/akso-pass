// 菜单管理页的「自动定位到某个菜单」。
//
// ★ 场景（2026-12-11 用户口径）：在业务页（`/web/view?mid=…&cid=…`）想改某个菜单的
//   **设置**，平台没有可深链的地址 —— 菜单设置是「点中树节点 → 右侧出详情」的纯前端状态，
//   地址栏全程停在 `/admin/config/menu-mgmt?__edit=2`。
//   所以只能把「目标」带过来，由本脚本在页面里把树逐级展开、点中那一行。
//
// ★★ 只挂 `*://*/admin/config/menu-mgmt*` 这一个地址（见 manifest.content_scripts）：
//   antd 树的定位逻辑不需要出现在任何其它页面上，注入体积的账要算清楚。
//
// ★★★ 目标通过 **URL hash** 传递（`#akso-menu=<encodeURIComponent(JSON)>`）：
//   平台不读 hash、也不会上报，刷新后仍然有效；比「打开页签后再 sendMessage 握手」简单可靠
//   （握手要处理 content script 未就绪、页签 id、页面重定向三种时序）。
//
// ★ 判据：点中后该行必须同时出现 `ant-tree-node-selected`（选中态）与右侧详情里出现 Code；
//   两者任一不成立都算没定位成功 —— 只「点了一下」不算数（同名节点会点错行）。

import { recordUsage } from '../shared/usage-stats';

interface LocatePayload {
  /** 从根到叶的菜单名序列（用来消歧：树里只显示名称，名称在不同父级下会重复） */
  names: string[];
  /** 菜单 Code；只用于**校验**，不参与定位（树里没有 Code） */
  code?: string;
}

const TOAST_ID = 'akso-menu-locator-toast';
const OVERALL_TIMEOUT_MS = 12_000;
const STEP_TIMEOUT_MS = 3_000;

function parsePayload(): LocatePayload | null {
  const hash = location.hash.replace(/^#/, '');
  if (!hash) return null;
  const raw = new URLSearchParams(hash).get('akso-menu');
  if (!raw) return null;
  try {
    const parsed = JSON.parse(decodeURIComponent(raw)) as LocatePayload;
    if (!parsed || !Array.isArray(parsed.names) || parsed.names.length === 0) return null;
    const names = parsed.names.map((n) => String(n).trim()).filter((n) => n.length > 0);
    if (names.length === 0) return null;
    const code = typeof parsed.code === 'string' && parsed.code.trim() ? parsed.code.trim() : undefined;
    return { names, code };
  } catch {
    return null;
  }
}

// ---------- 轻量提示条（Shadow DOM，避免被平台样式影响） ----------

let toastRoot: HTMLElement | null = null;

function toast(text: string, kind: 'run' | 'ok' | 'bad' = 'run'): void {
  if (!toastRoot) {
    const host = document.createElement('div');
    host.id = TOAST_ID;
    // 固定右下角、最高层；不含任何业务类名
    host.style.cssText =
    // 提示条固定在**中下方**（2026-12-11 用户口径：原来的右下角会被平台自己的浮层和滚动条挡）
    'position:fixed;left:50%;bottom:28px;transform:translateX(-50%);z-index:2147483647;pointer-events:none;';
    const shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML =
      '<style>'
      + '.t{font:13px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;'
      + 'background:#1f2430;color:#e9edf5;padding:9px 14px;border-radius:var(--sb-radius-sm, 8px);box-shadow:0 6px 20px rgba(0,0,0,.28);'
      + 'max-width:420px;white-space:pre-wrap;word-break:break-word;opacity:0;transition:opacity .18s ease}'
      + '.t.show{opacity:1}'
      + '.t.ok{background:#14532d;color:#d1fae5}'
      + '.t.bad{background:#4c1d1d;color:#fee2e2}'
      + '</style><div class="t"></div>';
    document.documentElement.appendChild(host);
    toastRoot = host;
  }
  const box = toastRoot.shadowRoot?.querySelector<HTMLElement>('.t');
  if (!box) return;
  box.className = `t show${kind === 'ok' ? ' ok' : kind === 'bad' ? ' bad' : ''}`;
  box.textContent = text;
}

function hideToast(delay = 4000): void {
  setTimeout(() => {
    const box = toastRoot?.shadowRoot?.querySelector<HTMLElement>('.t');
    if (box) box.classList.remove('show');
  }, delay);
}

// ---------- DOM 工具 ----------

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

function rows(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>('.ant-tree-treenode'));
}

function depthOf(row: HTMLElement): number {
  return row.querySelectorAll('.ant-tree-indent-unit').length;
}

// 名称：`title` 属性与内层首个 div 的文本**两处一致**才算数。
// ★ 冗余是免费的防错判据：平台若改版导致两者不一致，宁可跳过也不要点错行。
function nameOf(row: HTMLElement): string {
  const wrap = row.querySelector<HTMLElement>('.ant-tree-node-content-wrapper');
  if (!wrap) return '';
  const attr = (wrap.getAttribute('title') ?? '').trim();
  const title = wrap.querySelector<HTMLElement>('.ant-tree-title');
  const inner = title?.querySelector<HTMLElement>('div > div') ?? title;
  const text = (inner?.textContent ?? '').trim();
  if (!attr || !text) return '';
  return attr === text ? attr : '';
}

function switcherOf(row: HTMLElement): HTMLElement | null {
  return row.querySelector<HTMLElement>('.ant-tree-switcher');
}

// 叶子判据看 switcher 的 `-noop`；**不要**看 treenode 上的 `-switcher-close`
// （antd 叶子也会带这个类，会逼着我们对每个叶子都去点一次）。
function isLeaf(row: HTMLElement): boolean {
  const sw = switcherOf(row);
  return !sw || sw.classList.contains('ant-tree-switcher-noop');
}

function isOpen(row: HTMLElement): boolean {
  const sw = switcherOf(row);
  return !!sw && sw.classList.contains('ant-tree-switcher_open');
}

// 虚拟滚动容器（存在时，未挂载的行等于不存在 —— 必须滚）
function holder(): HTMLElement | null {
  return document.querySelector<HTMLElement>('.ant-tree-list-holder');
}

async function waitFor<T>(probe: () => T | null | undefined, timeout = STEP_TIMEOUT_MS): Promise<T | null> {
  const deadline = Date.now() + timeout;
  for (;;) {
    const hit = probe();
    if (hit) return hit;
    if (Date.now() > deadline) return null;
    await sleep(60);
  }
}

// ---------- 定位主流程 ----------

async function expand(row: HTMLElement): Promise<boolean> {
  if (isLeaf(row) || isOpen(row)) return true;
  const sw = switcherOf(row);
  if (!sw) return false;
  sw.click();
  // ★ 条件等待，不定长 sleep：子节点什么时候来由平台的懒加载决定
  const ok = await waitFor(() => (isOpen(row) ? true : null), STEP_TIMEOUT_MS);
  return ok === true;
}

async function locate(payload: LocatePayload): Promise<{ ok: boolean; reason?: string; clicked?: string }> {
  // 1) 等树出现
  await waitFor(() => document.querySelector('.ant-tree-treenode'), STEP_TIMEOUT_MS * 2);
  if (!document.querySelector('.ant-tree-treenode')) {
    return { ok: false, reason: '菜单树没有渲染出来' };
  }

  // 2) 逐级下钻：每级只在上一次命中位置之后、且深度等于该级的行里找
  let from = 0;
  let prevRow: HTMLElement | null = null;
  for (let level = 0; level < payload.names.length; level += 1) {
    const want = payload.names[level];
    const last = level === payload.names.length - 1;

    // 找不到就往下滚一轮再找（虚拟滚动）
    for (let round = 0; round < 6; round += 1) {
      const list = rows();
      let hit: HTMLElement | null = null;
      for (let i = from; i < list.length; i += 1) {
        const row = list[i];
        // 只认「当前层」的行：深度等于 level（根为 0）
        if (depthOf(row) !== level) continue;
        if (nameOf(row) !== want) continue;
        hit = row;
        from = i + 1;
        break;
      }
      if (hit) {
        prevRow = hit;
        if (last) {
          // 3) 点中并校验
          const wrap = hit.querySelector<HTMLElement>('.ant-tree-node-content-wrapper');
          wrap?.click();
          const selected = await waitFor(
            () => (hit?.classList.contains('ant-tree-treenode-selected') ? true : null),
            STEP_TIMEOUT_MS,
          );
          if (!selected) return { ok: false, reason: '点了但没选中（可能是同名节点，继续找下一个）' };
          if (payload.code) {
            const hasCode = await waitFor(
              () => (document.body.innerText.includes(payload.code as string) ? true : null),
              STEP_TIMEOUT_MS,
            );
            if (!hasCode) {
              // 同名不同 Code：撤销本次命中，继续找下一个同名
              return { ok: false, reason: `选中行的详情里没有 ${payload.code}` };
            }
          }
          return { ok: true, clicked: want };
        }
        // 不是最后一级：必须有子节点，否则这条路径不成立，换下一个同名
        if (isLeaf(hit)) {
          prevRow = null;
          break; // 回到外层重新扫（from 已前移）
        }
        const opened = await expand(hit);
        if (!opened) return { ok: false, reason: `展开「${want}」失败` };
        break;
      }
      // 本轮没找到：滚一段再试
      const box = holder();
      if (!box) break;
      const before = box.scrollTop;
      box.scrollTop = Math.min(before + box.clientHeight * 0.8, box.scrollHeight);
      await sleep(120);
      if (box.scrollTop === before) break;
      from = 0;
      prevRow = null;
    }

    if (!prevRow) {
      return { ok: false, reason: `没找到「${want}」` };
    }
  }

  return { ok: false, reason: '路径没有走完' };
}

async function main(): Promise<void> {
  const payload = parsePayload();
  if (!payload) return;

  const label = payload.names[payload.names.length - 1];
  toast(`正在定位菜单：${label} …`, 'run');

  const deadline = setTimeout(() => toast(`定位超时：${label}`, 'bad'), OVERALL_TIMEOUT_MS);
  try {
    const result = await locate(payload);
    clearTimeout(deadline);
    if (result.ok) {
      void recordUsage('menuLocate');
      toast(`已定位并选中：${payload.names.join(' › ')}`, 'ok');
      hideToast(2600);
    } else {
      const code = payload.code ? `\nCode 已随地址带过来：${payload.code}` : '';
      toast(`没定位到「${label}」（${result.reason ?? '未知原因'}）。${code}\n可在此页 Ctrl+F 搜索菜单名，或先展开父级目录。`, 'bad');
      hideToast(12_000);
    }
  } catch (e) {
    clearTimeout(deadline);
    const msg = e instanceof Error ? e.message : String(e);
    toast(`定位失败：${msg}`, 'bad');
    hideToast(12_000);
  }
}

// SPA 站点可能在 hashchange 后再次需要定位；监听一次即可
window.addEventListener('hashchange', () => {
  void main();
});

void main();

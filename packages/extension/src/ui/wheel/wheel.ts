// 账号轮盘页逻辑
import { LOCAL_KEYS } from '../../shared/constants';
import { getForwardingLogger } from '../../shared/log';
import { installLogForwarding } from '../../shared/forward-log';
import {
  DEFAULT_BOX,
  applyPreferredPage,
  fetchPreferredBox,
  groupPagesByBox,
  type WheelAccount,
} from './wheel-core';
import { buildAccountGrid } from './grid-core';
import { hostPermissionPattern } from '../../shared/site-origin';

// 小窗 logger
const log = getForwardingLogger('wheel');
installLogForwarding();

const wheelEl = document.getElementById('wheel') as HTMLDivElement;
const PARALLEL_PAGE = chrome.runtime.getURL('ui/parallel/parallel.html');
// 小窗带过来的当前页 host
const bootHost = new URLSearchParams(location.search).get('host') ?? '';

/* 启动宽限后再武装失焦关闭（创建瞬间可能误触发 blur） */
let blurArmed = false;
window.setTimeout(() => {
  blurArmed = true;
}, 400);
window.addEventListener('blur', () => {
  if (blurArmed) {
    window.close();
  }
});
void window.focus();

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

async function fetchPages(): Promise<{
  pages: { label: string; accounts: WheelAccount[] }[];
  defaultBox: string;
}> {
  const cfg = await readBoxConfig();
  const [accounts] = await Promise.all([fetchAccounts()]);
  const remembered = cfg.boxList;
  const defaultBoxStore = cfg.defaultBox || DEFAULT_BOX;
  const disabledStore = cfg.disabledBoxes;
  const disabled = new Set(disabledStore);
  // 轮盘分页（滤掉禁用盒）
  const pages = groupPagesByBox(accounts, defaultBoxStore).filter((p) => !disabled.has(p.label));
  const seen = new Set(pages.map((p) => p.label));
  for (const name of remembered) {
    if (!seen.has(name) && name !== defaultBoxStore && !disabled.has(name)) {
      pages.push({ label: name, accounts: [] });
    }
  }
  return { pages, defaultBox: defaultBoxStore };
}

async function pick(accountId: string): Promise<void> {
  try {
    const account = pages.flatMap((p) => p.accounts).find((a) => a.id === accountId);
    const siteHost = account?.siteHost?.trim() ?? '';
    // ★ source:'wheel' 让 SW 只在真的成功打开/切换后记一次（失败/离线不计）
    await chrome.runtime.sendMessage({
      kind: 'par.open',
      id: accountId,
      source: 'wheel',
      ...(siteHost ? { permissionOrigin: hostPermissionPattern(siteHost) } : {}),
    });
  } finally {
    window.close();
  }
}

let pages: { label: string; accounts: WheelAccount[] }[] = [];
let pageIndex = 0;
function render(): void {
  buildAccountGrid(wheelEl, {
    pages,
    pageIndex,
    onPage: (delta) => {
      if (!pages.length) {
        return;
      }
      pageIndex = (pageIndex + delta + pages.length) % pages.length;
      render();
      requestAnimationFrame(() => requestAnimationFrame(() => wheelEl.classList.add('in')));
    },
    onPick: (id) => void pick(id),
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

function onKey(e: KeyboardEvent): void {
  // 弹窗里只有 Esc 一个快捷键；数字键快选已移除，避免误触
  if (e.key !== 'Escape') {
    return;
  }
  e.preventDefault();
  window.close();
}

// 3s 轮询指纹
let lastFingerprint = '';
// 起始盒子只应用一次
let preferredApplied = false;
function fingerprint(grouped: { label: string; accounts: WheelAccount[] }[]): string {
  return JSON.stringify(grouped.map((p) => [p.label, p.accounts.map((a) => a.id)]));
}
async function refresh(): Promise<void> {
  const { pages: grouped, defaultBox: def } = await fetchPages();
  const fp = fingerprint(grouped);
  if (fp === lastFingerprint && (preferredApplied || !grouped.length)) {
    return;
  }
  lastFingerprint = fp;
  pages = grouped;
  if (pageIndex >= pages.length) {
    pageIndex = Math.max(0, pages.length - 1);
  }
  render();
  requestAnimationFrame(() => requestAnimationFrame(() => wheelEl.classList.add('in')));

  if (!preferredApplied && pages.length) {
    preferredApplied = true;
    void (async () => {
      try {
        const preferred = (await fetchPreferredBox(bootHost)) || def;
        const idx = applyPreferredPage(pages, preferred, def);
        if (idx > 0) {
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

void refresh().then(() => {
  document.addEventListener('keydown', onKey);
});
window.setInterval(() => void refresh(), 3000);

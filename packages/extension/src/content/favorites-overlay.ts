// 常用页面轮盘浮层
import type { FavoriteItem } from '../shared/messages';
import { buildFavoritesWheel } from '../ui/wheel/favorites-core';
import { ACCT_GRID_CSS, OVERLAY_CHROME_CSS } from '../ui/wheel/ring-wheel-style';

const WIN = window as typeof window & {
  __QL_FAV_ACTIVE__?: boolean;
  __QL_FAV_CLEANUP__?: () => void;
};
const HOST_ID = 'ql-favorites-overlay-host';
/** 打开后让 toast 可见的宽限 */
const CLOSE_GRACE_MS = 700;

if (WIN.__QL_FAV_ACTIVE__) {
  closeExisting();
} else {
  void mount().catch(() => {
    WIN.__QL_FAV_ACTIVE__ = false;
    WIN.__QL_FAV_CLEANUP__ = undefined;
    document.getElementById(HOST_ID)?.remove();
  });
}

function closeExisting(): void {
  try {
    WIN.__QL_FAV_CLEANUP__?.();
  } catch {
    // 旧实例清理失败不阻断新实例
  }
  WIN.__QL_FAV_CLEANUP__ = undefined;
  document.getElementById(HOST_ID)?.remove();
  document.documentElement.style.removeProperty('overflow');
  WIN.__QL_FAV_ACTIVE__ = false;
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
  WIN.__QL_FAV_ACTIVE__ = true;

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

  let items: FavoriteItem[] = [];
  let busy = false;
  let closed = false;

  function showToast(text: string, kind: 'info' | 'ok' | 'err'): void {
    toast.textContent = text;
    toast.className = `toast show ${kind}`;
  }

  function setHint(baseOrigin: string): void {
    hint.textContent = '';
    const seg = (html: string): void => {
      const span = document.createElement('span');
      span.innerHTML = html;
      hint.append(span);
    };
    if (baseOrigin) {
      hint.append(document.createElement('i'));
      const span = document.createElement('span');
      span.textContent = `基准：${baseOrigin}`;
      hint.append(span);
    }
    hint.append(document.createElement('i'));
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
    WIN.__QL_FAV_ACTIVE__ = false;
    WIN.__QL_FAV_CLEANUP__ = undefined;
    window.setTimeout(() => host.remove(), 220);
  }
  WIN.__QL_FAV_CLEANUP__ = close;

  // 页面隐藏时关闭常用页面浮层
  function onVisibilityChange(): void {
    if (document.visibilityState === 'hidden') {
      close();
    }
  }

  // 把路径补成新页签可开地址
  function absoluteTarget(path: string, baseOrigin: string): string | null {
    const raw = path.trim();
    if (!raw) {
      return null;
    }
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) {
      try {
        return new URL(raw).href;
      } catch {
        return null;
      }
    }
    return baseOrigin ? baseOrigin + (raw.startsWith('/') ? raw : `/${raw}`) : null;
  }

  // 找同路径且带 query 的菜单链接
  function findMenuHref(path: string): string {
    let want = '';
    try {
      want = new URL(path, location.origin).pathname.replace(/\/+$/, '');
    } catch {
      return '';
    }
    for (const a of Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href]'))) {
      try {
        const u = new URL(a.href, location.href);
        if (u.origin !== location.origin) {
          continue;
        }
        if (u.pathname.replace(/\/+$/, '') !== want) {
          continue;
        }
        if (u.search && /[?&]bid=/i.test(u.search)) {
          return u.href;
        }
      } catch {
        // 忽略坏链接
      }
    }
    return '';
  }

  // 平台入口 bundle 文本（缓存）
  let bundleTextPromise: Promise<string> | null = null;

  function platformEntryUrl(): string {
    const scripts = Array.from(document.scripts)
      .map((s) => s.src)
      .filter((s): s is string => Boolean(s));
    const fromScripts = scripts.find((s) => /\/assets\/[^/]*entry[^/]*\.js/i.test(s))
      ?? scripts.find((s) => /entry[^/]*\.js/i.test(s));
    if (fromScripts) {
      return fromScripts;
    }
    try {
      const fromPerf = performance
        .getEntriesByType('resource')
        .map((e) => e.name)
        .filter((n) => /\/assets\/[^/]*entry[^/]*\.js/i.test(n));
      return fromPerf[0] ?? '';
    } catch {
      return '';
    }
  }

  async function resolveFromBundle(path: string): Promise<string> {
    const entry = platformEntryUrl();
    if (!entry) {
      return '';
    }
    let pathname = '';
    try {
      pathname = new URL(path, location.origin).pathname.replace(/\/+$/, '');
    } catch {
      return '';
    }
    if (!pathname) {
      return '';
    }
    try {
      bundleTextPromise ||= fetch(entry, { credentials: 'same-origin', cache: 'force-cache' })
        .then((r) => (r.ok ? r.text() : ''))
        .catch(() => '');
      const text = await bundleTextPromise;
      if (!text) {
        return '';
      }
      const escaped = pathname.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(
        `${escaped}\\?bid=([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})`,
        'i',
      );
      const m = re.exec(text);
      return m ? `${location.origin}${pathname}?bid=${m[1]}` : '';
    } catch {
      return '';
    }
  }

  async function open(item: FavoriteItem): Promise<void> {
    if (busy || closed) {
      return;
    }
    busy = true;
    showToast(`正在打开「${item.name}」…`, 'info');
    const baseOrigin = /^https?:$/.test(location.protocol) ? location.origin : '';
    const target = absoluteTarget(item.path, baseOrigin);
    if (!target) {
      showToast('打开失败：书签路径无效', 'err');
      busy = false;
      return;
    }
    let targetUrl: URL;
    try {
      targetUrl = new URL(target);
    } catch {
      showToast('打开失败：书签路径无效', 'err');
      busy = false;
      return;
    }

    // 弹窗被拦时交给后台开页签
    const fallback = async (): Promise<void> => {
      const r = await ask<{ url: string }>({ kind: 'favorites.open', path: item.path, baseOrigin });
      if (closed) {
        return;
      }
      if (r.ok) {
        showToast(`已在新标签页打开「${item.name}」`, 'ok');
        window.setTimeout(() => close(), CLOSE_GRACE_MS);
        return;
      }
      showToast(`打开失败：${r.error ?? '未知错误'}`, 'err');
      busy = false;
    };

    // ① 跨站书签：普通新页签（不把账号上下文套到别的站点）
    // ② 书签本身带 query：已经是完整地址，直接开
    const direct = targetUrl.origin !== location.origin
      ? target
      : targetUrl.search
        ? target
        : findMenuHref(item.path);
    if (direct) {
      if (window.open(direct, '_blank')) {
        close();
        return;
      }
      await fallback();
      return;
    }

    // 先同步开空白页签保住手势
    const popup = window.open('about:blank', '_blank');
    if (!popup) {
      await fallback();
      return;
    }
    showToast(`正在新标签页打开「${item.name}」…`, 'info');
    let resolved = target;
    try {
      // 从 bundle 解析不到再问后台
      const fromBundle = await resolveFromBundle(item.path);
      if (fromBundle) {
        resolved = fromBundle;
      } else {
        const r = await ask<{ url: string }>({ kind: 'favorites.resolve', path: item.path });
        if (r.ok && r.data?.url) {
          resolved = r.data.url;
        }
      }
    } catch {
      // 解析失败：用书签原地址
    }
    try {
      popup.location.replace(resolved);
    } catch {
      await fallback();
      return;
    }
    close();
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
  const baseOrigin = /^https?:$/.test(location.protocol) ? location.origin : '';
  setHint(baseOrigin);

  const res = await ask<FavoriteItem[]>({ kind: 'favorites.list' });
  if (closed) {
    return;
  }
  if (!res.ok || !res.data) {
    items = [];
    buildFavoritesWheel(wheelRoot, {
      favorites: [],
      baseOrigin,
      disabledReason: res.error ?? '读取书签失败',
      onPick: () => undefined,
    });
    return;
  }
  items = res.data;
  buildFavoritesWheel(wheelRoot, {
    favorites: items,
    baseOrigin,
    ...(items.some((f) => !/^[a-z][a-z0-9+.-]*:\/\//i.test(f.path)) && !baseOrigin
      ? { disabledReason: '相对路径书签需要一个基准域名，请先打开一个平台页面' }
      : {}),
    onPick: (item) => void open(item),
  });
}

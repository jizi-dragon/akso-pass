// 维持页签标题（SPA）+ 页签彩色标记（2026-12-14）

import { CONTENT_MESSAGE } from '../shared/constants';

let alias = '';
let siteKind = '';

function apply(): void {
  if (alias && document.title !== alias) {
    document.title = alias;
  }
}

// 站点标记 → 页签图标颜色。★ 只认这五种；空串 = 用户清掉了标记
const MARK_COLORS: Record<string, string> = {
  cloud: '#1E6FFF',
  config: '#F59E0B',
  verify: '#22C55E',
  prod: '#DC2626',
  other: '#94A3B8',
};
const MARK_ATTR = 'data-akso-tab-mark';

function svgIcon(color: string): string {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">`
    + `<rect width="32" height="32" rx="7" fill="${color}"/>`
    + `<rect x="6" y="6" width="20" height="20" rx="4" fill="none" stroke="#fff" stroke-width="3" opacity=".92"/>`
    + `</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function applyMark(): void {
  // 子 frame 不碰图标（一个页签只有一个图标）
  if (window.top !== window) {
    return;
  }
  const head = document.head;
  if (!head) {
    return;
  }
  const color = MARK_COLORS[siteKind];
  if (!color) {
    // 标记被清掉 ⇒ 还原页面自己的图标
    head.querySelector(`link[${MARK_ATTR}="own"]`)?.remove();
    for (const old of Array.from(head.querySelectorAll<HTMLLinkElement>(`link[${MARK_ATTR}="replaced"]`))) {
      old.removeAttribute(MARK_ATTR);
      head.appendChild(old);
    }
    return;
  }
  // 页面自带的图标先摘掉（Chrome 在多个候选里可能挑到旧的），记下来便于还原
  for (const link of Array.from(head.querySelectorAll<HTMLLinkElement>('link[rel~="icon"]'))) {
    if (!link.hasAttribute(MARK_ATTR)) {
      link.setAttribute(MARK_ATTR, 'replaced');
      link.remove();
    }
  }
  let mine = head.querySelector<HTMLLinkElement>(`link[${MARK_ATTR}="own"]`);
  if (!mine) {
    mine = document.createElement('link');
    mine.rel = 'icon';
    mine.type = 'image/svg+xml';
    mine.setAttribute(MARK_ATTR, 'own');
    head.appendChild(mine);
  }
  mine.href = svgIcon(color);
}

function startTitleHook(): void {
  const observer = new MutationObserver(() => {
    apply();
    // 页面可能在运行时替换 <head> 里的图标，标记要守住
    if (MARK_COLORS[siteKind]) {
      applyMark();
    }
  });
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    characterData: true,
  });
  apply();
}

chrome.runtime.onMessage.addListener((msg: unknown) => {
  if (
    msg &&
    typeof msg === 'object' &&
    (msg as { type?: string }).type === CONTENT_MESSAGE.setTitle
  ) {
    const m = msg as { alias?: string; siteKind?: string };
    alias = m.alias ?? '';
    apply();
    if (m.siteKind !== undefined) {
      siteKind = m.siteKind;
      applyMark();
    }
  }
});

startTitleHook();

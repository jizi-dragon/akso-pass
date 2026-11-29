// 浏览器家族识别

export type BrowserFamily = 'edge' | 'chrome' | 'chromium' | 'other';

const EDGE_TOKEN = /Edg(?:A|iOS)?\/([\d.]+)/;
/** Chrome / Chromium 的 UA 令牌。 */
const CHROME_TOKEN = /Chrome\/([\d.]+)/;
const CHROMIUM_TOKEN = /Chromium\/([\d.]+)/;

export function browserFamily(ua: string = navigator.userAgent): BrowserFamily {
  if (EDGE_TOKEN.test(ua)) {
    return 'edge';
  }
  if (CHROME_TOKEN.test(ua) || /HeadlessChrome\//.test(ua)) {
    return 'chrome';
  }
  if (CHROMIUM_TOKEN.test(ua)) {
    return 'chromium';
  }
  return 'other';
}

export function browserVersion(ua: string = navigator.userAgent): string {
  const family = browserFamily(ua);
  const token =
    family === 'edge' ? EDGE_TOKEN : family === 'chromium' ? CHROMIUM_TOKEN : CHROME_TOKEN;
  return ua.match(token)?.[1] ?? '';
}

/** 给人看的家族名（出现在提示文案与诊断包里）。 */
export function browserLabel(ua: string = navigator.userAgent): string {
  const family = browserFamily(ua);
  if (family === 'edge') {
    return 'Edge';
  }
  if (family === 'chrome') {
    return 'Chrome';
  }
  if (family === 'chromium') {
    return 'Chromium';
  }
  return '浏览器';
}

export function browserTag(ua: string = navigator.userAgent): string {
  const version = browserVersion(ua);
  return version ? `${browserFamily(ua)}/${version}` : browserFamily(ua);
}

export function extensionsPageText(ua: string = navigator.userAgent): string {
  return browserFamily(ua) === 'edge' ? 'edge://extensions' : 'chrome://extensions';
}

export function shortcutsPageUrl(ua: string = navigator.userAgent): string {
  return browserFamily(ua) === 'edge'
    ? 'edge://extensions/shortcuts'
    : 'chrome://extensions/shortcuts';
}

/** 改快捷键页的文案形态（页面里显示给用户的那一行）。 */
export function shortcutsPageText(ua: string = navigator.userAgent): string {
  return browserFamily(ua) === 'edge'
    ? 'edge://extensions/shortcuts'
    : 'chrome://extensions/shortcuts';
}

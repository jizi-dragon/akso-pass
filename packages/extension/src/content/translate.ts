// 页面内翻译快捷键与图标
import { TRANSLATE_MESSAGE, TRANSLATE_UI_ID } from '../shared/constants';
import { getForwardingLogger } from '../shared/log';
import { installLogForwarding } from '../shared/forward-log';

// 本模块转发 logger
const log = getForwardingLogger('translate');
installLogForwarding();

/** 幂等守卫（Symbol 键：站点看不到、也删不掉） */
const GUARD = '__ql_translate_installed__';

interface TranslateReply {
  success: boolean;
  /** 已按设置做过 snake_case 转换的最终结果 */
  text?: string;
  /** 实际生效的引擎（自动模式下最后成功的那一路） */
  engine?: string;
  error?: string;
  /** 自动模式因会话里的 Key 已清除而回落免费引擎时的提醒 */
  notice?: string;
}

interface CachedSettings {
  translate_enabled: boolean;
  floating_icon_enabled: boolean;
  /** 点图标时是否回填输入框；false 时只复制 */
  icon_fill_enabled: boolean;
  target_language: string;
  ts: number;
}

const SETTINGS_TTL_MS = 3000;
let settingsCache: CachedSettings | null = null;

// 当前焦点可翻译元素
let targetEl: HTMLElement | null = null;
let hideTimer: number | undefined;

// 不参与翻译的 input 类型
const EXCLUDED_INPUT_TYPES = new Set([
  'checkbox', 'radio', 'file', 'submit', 'button', 'reset', 'image', 'range', 'color', 'hidden', 'number',
]);

function isTranslatable(el: EventTarget | null): el is HTMLElement {
  //   （各写一次 = 各错一次的机会）。
  if (!el || !(el instanceof HTMLElement)) {
    return false;
  }
  const tag = el.tagName.toLowerCase();
  if (tag === 'input') {
    const type = ((el as HTMLInputElement).type || 'text').toLowerCase();
    return !EXCLUDED_INPUT_TYPES.has(type);
  }
  if (tag === 'textarea') {
    return true;
  }
  return el.isContentEditable;
}

function isEditableHost(el: HTMLElement): boolean {
  return el.isContentEditable;
}

// 取真正持有焦点的元素
function deepActiveElement(): Element | null {
  let el: Element | null = document.activeElement;
  while (el && el.shadowRoot && el.shadowRoot.activeElement) {
    el = el.shadowRoot.activeElement;
  }
  return el;
}

// 取焦点事件真实目标
function focusEventTarget(e: Event): EventTarget | null {
  const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
  return path.length > 0 ? path[0] : e.target;
}

function readText(el: HTMLElement): string {
  if (isEditableHost(el)) {
    return el.innerText || el.textContent || '';
  }
  return (el as HTMLInputElement | HTMLTextAreaElement).value || '';
}

// 回填文本（受控组件兼容）
function writeText(el: HTMLElement, text: string): void {
  if (isEditableHost(el)) {
    el.focus();
    const sel = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(el);
    sel?.removeAllRanges();
    sel?.addRange(range);
    // 用 execCommand 插入文本
    const ok = document.execCommand('insertText', false, text);
    if (!ok || !el.innerText.includes(text.substring(0, 10))) {
      el.innerText = text;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
    return;
  }
  el.focus();
  const proto = el.tagName.toLowerCase() === 'textarea'
    ? window.HTMLTextAreaElement.prototype
    : window.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (setter) {
    setter.call(el, text);
  } else {
    (el as HTMLInputElement).value = text;
  }
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

// 写剪贴板（两级降级）
async function writeClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (e) {
    log.debug('navigator.clipboard 失败，回落 execCommand: %s', e instanceof Error ? e.message : String(e));
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-1000px';
    ta.style.opacity = '0';
    document.documentElement.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch (e) {
    log.debug('execCommand(copy) 也失败: %s', e instanceof Error ? e.message : String(e));
    return false;
  }
}

// 底部 Toast 反馈
function showToast(
  message: string,
  type: 'success' | 'error' | 'warning' | 'info' = 'info',
  durationMs = 2600,
): void {
  let toast = document.getElementById(TRANSLATE_UI_ID.toast);
  if (!toast) {
    toast = document.createElement('div');
    toast.id = TRANSLATE_UI_ID.toast;
    document.documentElement.appendChild(toast);
  }
  toast.textContent = message;
  toast.className = `ql_toast ql_toast_${type} ql_toast_show`;
  const anyToast = toast as HTMLElement & { _qlHideTimer?: number };
  if (anyToast._qlHideTimer !== undefined) {
    window.clearTimeout(anyToast._qlHideTimer);
  }
  anyToast._qlHideTimer = window.setTimeout(() => {
    toast?.classList.remove('ql_toast_show');
  }, durationMs);
}

async function getSettings(): Promise<CachedSettings> {
  const now = Date.now();
  if (settingsCache && now - settingsCache.ts < SETTINGS_TTL_MS) {
    return settingsCache;
  }
  // 翻译设置默认值：未开启时不在页面显示任何翻译 UI。
  let out: CachedSettings = {
    translate_enabled: false,
    floating_icon_enabled: false,
    icon_fill_enabled: false,
    target_language: 'en',
    ts: now,
  };
  try {
    const stored = await chrome.storage.sync.get({
      translate_enabled: false,
      floating_icon_enabled: false,
      icon_fill_enabled: false,
      target_language: 'en',
    });
    out = {
      translate_enabled: stored.translate_enabled === true,
      floating_icon_enabled: stored.floating_icon_enabled === true,
      icon_fill_enabled: stored.icon_fill_enabled === true,
      target_language: typeof stored.target_language === 'string' ? stored.target_language : 'en',
      ts: now,
    };
  } catch (e) {
    log.warn('读翻译设置失败 ⇒ 本次按默认值渲染（用户会以为设置丢了）: %s', e instanceof Error ? e.message : String(e));
  }
  settingsCache = out;
  return out;
}

try {
  chrome.storage.onChanged.addListener(() => {
    settingsCache = null;
  });
} catch {
  // 隐私模式下可能不可用，忽略（下次读取会用默认值）
}

const ICON_SIZE = 20;
const ICON_OFFSET = 4;

function getOrCreateIcon(): HTMLElement {
  const existed = document.getElementById(TRANSLATE_UI_ID.icon);
  if (existed) {
    return existed;
  }
  const icon = document.createElement('div');
  icon.id = TRANSLATE_UI_ID.icon;
  icon.title = '翻译此输入框（Akso Pass）';
  icon.setAttribute('role', 'button');
  icon.setAttribute('aria-label', '翻译此输入框');
  icon.innerHTML =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="13" height="13" fill="white" aria-hidden="true">'
    + '<path d="M12.87 15.07l-2.54-2.51.03-.03A17.52 17.52 0 0 0 14.07 6H17V4h-7V2H8v2H1v2h11.17C11.5 7.92 10.44 9.75 9 11.35 8.07 10.32 7.3 9.19 6.69 8h-2c.73 1.63 1.73 3.17 2.98 4.56l-5.09 5.02L4 19l5-5 3.11 3.11.76-2.04zM18.5 10h-2L12 22h2l1.12-3h4.75L21 22h2l-4.5-12zm-2.62 7l1.62-4.33L19.12 17h-3.24z"/></svg>'
    + '<span class="ql_spinner"></span>';
  icon.addEventListener('mousedown', onIconClick);
  document.documentElement.appendChild(icon);
  return icon;
}

function positionIcon(el: HTMLElement): void {
  const icon = getOrCreateIcon();
  const rect = el.getBoundingClientRect();
  const sx = window.pageXOffset || document.documentElement.scrollLeft;
  const sy = window.pageYOffset || document.documentElement.scrollTop;
  const top = rect.bottom + sy - ICON_SIZE - ICON_OFFSET;
  const left = rect.right + sx - ICON_SIZE - ICON_OFFSET;
  icon.style.top = `${Math.max(sy, top)}px`;
  icon.style.left = `${Math.max(0, left)}px`;
  icon.style.display = 'flex';
  icon.classList.remove('ql_icon_loading');
}

function hideIcon(): void {
  const icon = document.getElementById(TRANSLATE_UI_ID.icon);
  if (icon) {
    icon.style.display = 'none';
    icon.classList.remove('ql_icon_loading');
  }
}

// 发翻译请求（含冷启动重试）
async function requestTranslation(text: string, maxRetries = 3): Promise<TranslateReply> {
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      const reply = (await chrome.runtime.sendMessage({
        type: TRANSLATE_MESSAGE.request,
        text,
      })) as TranslateReply | undefined;
      return reply ?? { success: false, error: '后台没有返回结果' };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      const swNotReady = msg.includes('Receiving end does not exist')
        || msg.includes('Could not establish connection');
      if (swNotReady && attempt < maxRetries - 1) {
        await new Promise((r) => setTimeout(r, 250));
        continue;
      }
      if (msg.includes('Extension context invalidated')) {
        return { success: false, error: '插件已更新，请刷新页面后重试' };
      }
      return { success: false, error: msg };
    }
  }
  return { success: false, error: '翻译服务未响应' };
}

// 点图标：回填或复制译文
async function onIconClick(e: MouseEvent): Promise<void> {
  e.preventDefault();
  e.stopPropagation();
  const el = targetEl;
  if (!el) {
    return;
  }
  const settings = await getSettings();
  if (!settings.translate_enabled) {
    return; // 总开关刚关掉、图标还没隐藏的瞬间：不产生任何副作用
  }
  const source = readText(el).trim();
  if (!source) {
    showToast('⚠️ 输入框为空', 'warning');
    return;
  }

  const icon = document.getElementById(TRANSLATE_UI_ID.icon);
  icon?.classList.add('ql_icon_loading');
  try {
    const reply = await requestTranslation(source);
    if (!reply.success) {
      showToast(`❌ ${firstLine(reply.error ?? '翻译失败')}`, 'error');
      return;
    }
    if (settings.icon_fill_enabled) {
      writeText(el, reply.text ?? '');
      if (reply.notice) {
        showToast(`⚠️ ${reply.notice}`, 'warning', 7000);
      } else {
        showToast('✅ 翻译完成（已转换为命名规范格式）', 'success');
      }
      return;
    }

    // 复制译文到剪贴板
    const copied = await writeClipboard(reply.text ?? '');
    if (reply.notice) {
      showToast(`⚠️ ${reply.notice}${copied ? '（译文已复制）' : ''}`, 'warning', 7000);
    } else if (copied) {
      showToast('✅ 已翻译并复制到剪贴板（原输入未改动）', 'success');
    } else {
      showToast('⚠️ 翻译完成但复制失败，请检查浏览器剪贴板权限', 'warning');
    }
  } finally {
    icon?.classList.remove('ql_icon_loading');
  }
}

// 翻译并只写剪贴板
async function translateToClipboard(shortcutLabel = ''): Promise<void> {
  const settings = await getSettings();
  if (!settings.translate_enabled) {
    return; // 总开关关掉时**静默**不做 —— 不是错误，用户自己关的
  }
  const el = targetEl;
  if (!el) {
    //   给的是**可执行的下一步**，不是"操作失败"。
    showToast(`⚠️ 请先把光标放进输入框（网页上的文本框/多行框/富文本都可以），${shortcutLabel ? `再按 ${shortcutLabel}` : '再按一次翻译快捷键'}`, 'warning');
    return;
  }
  const source = readText(el).trim();
  if (!source) {
    showToast('⚠️ 输入框为空', 'warning');
    return;
  }

  const icon = document.getElementById(TRANSLATE_UI_ID.icon);
  icon?.classList.add('ql_icon_loading');
  try {
    const reply = await requestTranslation(source);
    if (!reply.success) {
      showToast(`❌ ${firstLine(reply.error ?? '翻译失败')}`, 'error');
      return;
    }
    const text = reply.text ?? '';
    const copied = await writeClipboard(text);
    if (reply.notice) {
      showToast(`⚠️ ${reply.notice}${copied ? '（译文已复制）' : ''}`, 'warning', 7000);
    } else if (copied) {
      showToast('✅ 已翻译并复制到剪贴板（原输入未改动）', 'success');
    } else {
      showToast('⚠️ 翻译完成但复制失败，请检查浏览器剪贴板权限', 'warning');
    }
  } finally {
    icon?.classList.remove('ql_icon_loading');
  }
}

function firstLine(s: string): string {
  return s.split('\n')[0].trim().slice(0, 80);
}

function onFocusIn(e: Event): void {
  // 取焦点事件元素
  const el = focusEventTarget(e);
  if (!isTranslatable(el)) {
    return;
  }
  if (hideTimer !== undefined) {
    window.clearTimeout(hideTimer);
    hideTimer = undefined;
  }
  // ★ 只记在闭包变量里，**不往页面元素上写任何标记**。
  //   ② 需要一个没人读的属性（死状态）。
  targetEl = el;
  void refreshIconVisibility();
}

function onFocusOut(e: Event): void {
  if (focusEventTarget(e) !== targetEl) {
    return;
  }
  hideTimer = window.setTimeout(() => {
    const icon = document.getElementById(TRANSLATE_UI_ID.icon);
    // 鼠标停在图标上时不隐藏（否则用户永远点不到它）
    if (icon && icon.matches(':hover')) {
      return;
    }
    hideIcon();
    targetEl = null;
  }, 200);
}

// 按设置刷新图标显隐
async function refreshIconVisibility(): Promise<void> {
  const settings = await getSettings();
  if (!settings.translate_enabled || !settings.floating_icon_enabled) {
    hideIcon();
    return;
  }
  if (targetEl) {
    positionIcon(targetEl);
  }
}

function onKeyDown(e: KeyboardEvent): void {
  if (!(e.ctrlKey && !e.altKey && !e.metaKey && e.code === 'KeyX')) {
    return;
  }
  // 只在用户已开启翻译时接管快捷键；默认关闭时绝不拦截系统/站点原生 Ctrl+X。
  if (settingsCache?.translate_enabled !== true) {
    return;
  }
  // 取当前真正焦点元素
  const live = deepActiveElement();
  //   而用户心里的对象是刚点的那个地方。清空后走下面的静默返回。
  targetEl = isTranslatable(live) ? live : null;
  if (!targetEl) {
    return;
  }
  e.preventDefault();
  e.stopPropagation();
  void translateToClipboard();
}

function init(): void {
  if ((window as unknown as Record<string, unknown>)[GUARD]) {
    return; // 幂等：重复注入必须立刻退出
  }
  (window as unknown as Record<string, unknown>)[GUARD] = true;

  document.addEventListener('focusin', onFocusIn, true);
  document.addEventListener('focusout', onFocusOut, true);
  document.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('scroll', () => {
    void refreshIconVisibility();
  }, { passive: true });
  window.addEventListener('resize', () => {
    void refreshIconVisibility();
  }, { passive: true });

  // 设置变了（面板里改开关）→ 图标立刻跟着变，不用刷新页面
  try {
    chrome.storage.onChanged.addListener(() => {
      settingsCache = null;
      void refreshIconVisibility();
    });
  } catch {
    /* 隐私模式忽略 */
  }

  chrome.runtime.onMessage.addListener((msg: unknown) => {
    if (!msg || typeof msg !== 'object') {
      return undefined;
    }
    const m = msg as { type?: string; shortcut?: string };
    if (m.type === TRANSLATE_MESSAGE.hotkey) {
      // 空串时 Toast 退回"再按一次翻译快捷键"，不猜键位。
      void translateToClipboard(m.shortcut ?? '');
    }
    return undefined;
  });

  log.debug('translate content script installed');

  // ★ 注入时**已经**有焦点的输入框：立刻认下来。
  const initial = deepActiveElement();
  if (isTranslatable(initial)) {
    targetEl = initial;
    void refreshIconVisibility();
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init, { once: true });
} else {
  init();
}

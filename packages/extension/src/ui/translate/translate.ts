// 翻译面板页面逻辑
import {
  EXT_VERSION,
  TRANSLATE_COMMAND,
  TRANSLATION_HISTORY_KEY,
  TRANSLATE_MESSAGE,
} from '../../shared/constants';
import { getForwardingLogger } from '../../shared/log';
import { installLogForwarding } from '../../shared/forward-log';

// 翻译页 logger
const log = getForwardingLogger('translate');
installLogForwarding();
import {
  loadTranslationSettings,
  saveTranslationSettings,
  TARGET_LANGUAGES,
  type TranslationSettings,
} from '../../shared/translate-settings';
import { readStats, dateKeys } from '../../shared/translate-stats';
import { shortcutsPageText, shortcutsPageUrl } from '../../shared/browser-env';
import { hasCurrentPrivacyConsent } from '../../shared/privacy-consent';
import { ENGINE_LABEL, type EngineId } from '../../shared/engines';
import {
  clearTranslationHistory,
  loadTranslationHistory,
  type TranslationHistoryEntry,
} from '../../shared/translate-history';
import {
  DEEPSEEK_MODELS,
  LLM_KEY_MEMORY_KEY,
  LLM_SETTINGS_KEY,
  forgetLlmKeyMemory,
  loadLlmKeyMemory,
  loadLlmSettings,
  maskKey,
  saveLlmSettings,
  type DeepSeekModel,
  type LlmKeyMemory,
  type LlmSettings,
} from '../../shared/llm-settings';

/* ── DOM ── */
const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) {
    //   直接报出是哪个 id，比"页面点了没反应"好定位。
    throw new Error(`翻译面板缺少 DOM 元素 #${id}（HTML 与 TS 的 id 约定漂了？）`);
  }
  return el as T;
};

const el = {
  enabled: $<HTMLInputElement>('translate_enabled'),
  enabledLabel: $<HTMLElement>('enabled_label'),
  enabledSub: $<HTMLElement>('enabled_sub'),
  disabledBanner: $<HTMLDivElement>('disabled-banner'),
  consentBanner: $<HTMLDivElement>('consent-banner'),
  llmLost: $<HTMLDivElement>('llm-lost-banner'),
  llmLostDetail: $<HTMLElement>('llm-lost-detail'),
  llmRefill: $<HTMLButtonElement>('llm-refill'),
  llmDismiss: $<HTMLButtonElement>('llm-dismiss'),
  floatingIcon: $<HTMLInputElement>('floating_icon_enabled'),
  iconFill: $<HTMLInputElement>('icon_fill_enabled'),
  iconFillLabel: $<HTMLElement>('icon-fill-label'),
  iconPathTitle: $<HTMLElement>('icon-path-title'),
  iconActionDesc: $<HTMLElement>('icon-action-desc'),
  targetLang: $<HTMLSelectElement>('target_language'),
  engineList: $<HTMLDivElement>('engine-list'),
  llmPanel: $<HTMLDivElement>('llm-panel'),
  llmState: $<HTMLElement>('llm-state'),
  llmKey: $<HTMLInputElement>('deepseek_key'),
  llmModel: $<HTMLSelectElement>('deepseek_model'),
  llmSave: $<HTMLButtonElement>('deepseek-save'),
  llmTest: $<HTMLButtonElement>('deepseek-test'),
  llmClear: $<HTMLButtonElement>('deepseek-clear'),
  llmFeedback: $<HTMLElement>('deepseek-feedback'),
  adv: $<HTMLDetailsElement>('adv'),
  advCurrent: $<HTMLElement>('adv-current'),
  statToday: $<HTMLElement>('stat-today'),
  statMonth: $<HTMLElement>('stat-month'),
  statTotal: $<HTMLElement>('stat-total'),
  historyList: $<HTMLDivElement>('history-list'),
  historyEmpty: $<HTMLDivElement>('history-empty'),
  historyClear: $<HTMLButtonElement>('history-clear'),
  hotkeyDisplay: $<HTMLElement>('hotkey-display'),
  shortcutLink: $<HTMLAnchorElement>('shortcut-link'),
  testBtn: $<HTMLButtonElement>('test-btn'),
  verChip: $<HTMLElement>('ver-chip'),
  saveBtn: $<HTMLButtonElement>('btn-save'),
  saveFeedback: $<HTMLElement>('save-feedback'),
};

/* ── 引擎元数据（文案与能力边界一处集中，便于改） ── */
interface EngineMeta {
  id: EngineId;
  name: string;
  desc: string;
  tag?: string;
}

const ENGINES: EngineMeta[] = [
  {
    id: 'auto',
    name: '自动模式',
    tag: '推荐',
    desc: '配置 DeepSeek Key 时先试大模型，失败再回落免费链路；未配置时先用有道查词（短词 20–50ms），查不到再用 MyMemory 翻整句（1–2s）。',
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    tag: '自带 Key',
    desc: '使用你自己的 DeepSeek API Key，翻译质量更高；Key 只存本机，不随账号同步。未配置 Key 时选择它会直接报错，不会悄悄换成免费引擎。',
  },
  {
    id: 'youdao',
    name: '网易有道词典',
    tag: '国内·查词',
    desc: '词典式「网络释义」，短词/术语质量高（字段名场景好）。★ 只服务中↔英方向，选其它目标语言会失败并由 MyMemory 接管。',
  },
  {
    id: 'mymemory',
    name: 'MyMemory',
    tag: '海外·整句',
    desc: '国际公共接口，翻整句；每天约 1000 次免费额度，实测 0.4–2.1s。',
  },
];

const engineName = (id: EngineId): string => ENGINES.find((e) => e.id === id)?.name ?? id;
const langName = (code: string): string => TARGET_LANGUAGES.find((l) => l.code === code)?.label ?? code;

/* ── 渲染：目标语言 ── */
function renderLangOptions(): void {
  el.targetLang.innerHTML = '';
  for (const l of TARGET_LANGUAGES) {
    const opt = document.createElement('option');
    opt.value = l.code;
    opt.textContent = l.label;
    el.targetLang.appendChild(opt);
  }
}

/* ── 渲染：引擎卡 ── */
function renderEngines(current: EngineId): void {
  el.engineList.innerHTML = '';
  for (const meta of ENGINES) {
    const label = document.createElement('label');
    label.className = `t-engine${meta.id === current ? ' is-active' : ''}`;
    label.dataset.engine = meta.id;
    label.innerHTML =
      `<input type="radio" name="engine" value="${meta.id}"${meta.id === current ? ' checked' : ''} />`
      + '<span class="t-engine-body">'
      + `<span class="t-engine-name">${meta.name}`
      + (meta.tag ? `<span class="t-tag${meta.id === 'auto' ? '' : ' t-tag-plain'}">${meta.tag}</span>` : '')
      + '</span>'
      + `<span class="t-engine-desc">${meta.desc}</span>`
      + '</span>';
    el.engineList.appendChild(label);
  }
  renderAdvCurrent();
}

function selectedEngine(): EngineId {
  const checked = el.engineList.querySelector<HTMLInputElement>('input[name="engine"]:checked');
  return (checked?.value as EngineId | undefined) ?? 'auto';
}

/* ── DeepSeek（BYOK） ── */

let llmSettings: LlmSettings = { api_key: '', model: 'deepseek-flash' };
let llmKeyMemory: LlmKeyMemory | null = null;
let privacyConsented = false;

function renderPrivacyState(): void {
  el.consentBanner.classList.toggle('hidden', privacyConsented);
}

function renderLlmModels(selected: DeepSeekModel): void {
  el.llmModel.innerHTML = '';
  for (const model of DEEPSEEK_MODELS) {
    const opt = document.createElement('option');
    opt.value = model.id;
    opt.textContent = model.label;
    opt.title = model.desc;
    el.llmModel.appendChild(opt);
  }
  el.llmModel.value = selected;
}

function renderLlmSaveState(): void {
  el.llmSave.disabled = el.llmKey.value.trim().length === 0;
}

function formatLlmMemoryTime(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function renderLlmState(): void {
  const on = llmSettings.api_key.length > 0;
  // 只有“曾经配置过、但本次会话里没有 Key”才算丢失；用户主动清除会连标记一起删掉。
  const lost = !on && !!llmKeyMemory && privacyConsented;
  el.llmState.textContent = on
    ? `已配置 · ${maskKey(llmSettings.api_key)}`
    : (lost ? '已丢失 · 本次会话未配置' : '未配置');
  el.llmState.classList.toggle('is-on', on);
  el.llmState.classList.toggle('is-lost', lost);
  el.llmPanel.classList.toggle('is-lost', lost);
  el.llmKey.placeholder = on
    ? '已配置，输入新 Key 可替换（留空不会删除）'
    : (lost ? '上次的 Key 已随会话清除，请粘贴新的 Key 后保存' : 'sk-…（仅本次浏览器会话内存，不落盘）');
  el.llmClear.disabled = !on;
  el.llmLost.classList.toggle('hidden', !lost);
  if (lost && llmKeyMemory) {
    const provider = selectedEngine();
    const effect = provider === 'deepseek'
      ? '当前选用的 DeepSeek 引擎在重新填写前无法翻译。'
      : provider === 'auto'
        ? '当前自动模式会改用免费引擎，不再调用 DeepSeek。'
        : `当前使用${engineName(provider)}；如需 DeepSeek，可重新填写。`;
    el.llmLostDetail.textContent =
      `曾在 ${formatLlmMemoryTime(llmKeyMemory.configuredAt)} 配置过 DeepSeek。`
      + 'Key 只保存在会话内存，扩展更新、重新加载或关闭浏览器后会清除。'
      + effect;
  }
  renderLlmSaveState();
}

async function loadLlmOrDefault(): Promise<LlmSettings> {
  try {
    return await loadLlmSettings();
  } catch (e) {
    log.warn('读 DeepSeek 设置失败 ⇒ 本次按未配置处理：%s',
      e instanceof Error ? e.message : String(e));
    return { api_key: '', model: 'deepseek-flash' };
  }
}

async function loadLlmMemoryOrDefault(): Promise<LlmKeyMemory | null> {
  try {
    return await loadLlmKeyMemory();
  } catch (e) {
    log.warn('读 DeepSeek Key 配置提醒失败 ⇒ 本次不显示“已丢失”提醒：%s',
      e instanceof Error ? e.message : String(e));
    return null;
  }
}

async function reloadLlmState(): Promise<void> {
  llmSettings = await loadLlmOrDefault();
  llmKeyMemory = await loadLlmMemoryOrDefault();
  renderLlmModels(llmSettings.model);
  renderLlmState();
}

// 把表单 Key/模型写回 session（仅会话内存），并刷新是否“曾配置过”的本地提醒标记
async function persistLlm(): Promise<void> {
  const typed = el.llmKey.value.trim();
  const model = (el.llmModel.value as DeepSeekModel) || 'deepseek-flash';
  await saveLlmSettings(typed ? { api_key: typed, model } : { model });
  el.llmKey.value = '';
  await reloadLlmState();
}

async function onSaveDeepseek(): Promise<void> {
  if (!el.llmKey.value.trim()) {
    el.llmFeedback.textContent = '请先输入 API Key';
    return;
  }
  try {
    await persistLlm();
    el.llmFeedback.textContent = '已保存到本次会话内存；更新或关闭浏览器后需要重新填写';
  } catch (e) {
    el.llmFeedback.textContent = `保存失败：${e instanceof Error ? e.message : String(e)}`;
  }
}

async function onDeepseekTest(): Promise<void> {
  if (!privacyConsented) {
    el.llmFeedback.textContent = '请先同意隐私政策，再使用 DeepSeek 翻译';
    return;
  }
  el.llmTest.disabled = true;
  el.llmFeedback.textContent = '正在测试…';
  try {
    if (el.llmKey.value.trim() || el.llmModel.value !== llmSettings.model) {
      await persistLlm();
    }
    if (!llmSettings.api_key) {
      el.llmFeedback.textContent = '请先填写 API Key 并保存';
      return;
    }
    const resp = await chrome.runtime.sendMessage({
      type: TRANSLATE_MESSAGE.testDeepseek,
    }) as { success?: boolean; text?: string; error?: string; model?: string } | undefined;
    if (resp?.success) {
      el.llmFeedback.textContent = `✅ 连接成功（${resp.model ?? llmSettings.model}）：${resp.text ?? ''}`;
    } else {
      el.llmFeedback.textContent = `❌ ${resp?.error ?? '测试失败'}`;
    }
  } catch (e) {
    el.llmFeedback.textContent = `❌ ${e instanceof Error ? e.message : String(e)}`;
  } finally {
    el.llmTest.disabled = false;
  }
}

async function onClearDeepseek(): Promise<void> {
  const usingDeepSeek = selectedEngine() === 'deepseek';
  try {
    await saveLlmSettings({ api_key: '' });
    el.llmKey.value = '';
    await reloadLlmState();
    el.llmFeedback.textContent = usingDeepSeek
      ? '已清除 DeepSeek Key；当前仍选用 DeepSeek 引擎，重新填写前无法翻译'
      : '已清除本机保存的 DeepSeek Key';
  } catch (e) {
    el.llmFeedback.textContent = `清除失败：${e instanceof Error ? e.message : String(e)}`;
  }
}

function onRefillDeepseek(): void {
  el.adv.open = true;
  el.llmPanel.scrollIntoView({
    behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    block: 'center',
  });
  el.llmKey.focus({ preventScroll: true });
}

async function onDismissLlmLost(): Promise<void> {
  try {
    await forgetLlmKeyMemory();
    llmKeyMemory = null;
    renderLlmState();
    el.llmFeedback.textContent = '已关闭提醒，当前使用免费翻译；需要时可在这里重新填写 Key';
  } catch (e) {
    el.llmFeedback.textContent = `关闭提醒失败：${e instanceof Error ? e.message : String(e)}`;
  }
}

// 折叠面板回显当前配置
function renderAdvCurrent(): void {
  el.advCurrent.textContent = `${langName(el.targetLang.value)} · ${engineName(selectedEngine())}`;
}

// manifest 里的默认键位
function manifestDefaultHotkey(): string {
  try {
    const cmd = chrome.runtime.getManifest().commands?.[TRANSLATE_COMMAND];
    return cmd?.suggested_key?.default ?? '';
  } catch {
    return '';
  }
}

// 当前生效键位
let hotkeyShortcut = manifestDefaultHotkey();

/** 展示文案：没有键位时说清原因，而不是显示空白。 */
let hotkeyLabel = hotkeyShortcut || '未设置（可能被别的扩展占用）';

// 刷新页面里的键位文案
function applyHotkeyText(): void {
  for (const node of Array.from(document.querySelectorAll<HTMLElement>('[data-hotkey]'))) {
    node.textContent = hotkeyLabel;
  }
  renderEnabledState(el.enabled.checked);
}

function renderEnabledState(enabled: boolean): void {
  el.enabledLabel.textContent = enabled ? '翻译功能已开启' : '翻译功能已关闭';
  el.enabledSub.textContent = enabled
    ? `页面会出现翻译图标，${hotkeyLabel} 可用`
    : `图标不会出现，${hotkeyLabel} 也不响应`;
  el.disabledBanner.classList.toggle('hidden', enabled);
}

// 按开关刷新落地方式文案
function renderIconFillState(fill: boolean): void {
  el.iconPathTitle.textContent = fill ? '点图标回填原文' : '点图标复制译文';
  el.iconActionDesc.textContent = fill
    ? '翻译并覆盖原框（会改掉你写的中文）。'
    : '翻译并复制到剪贴板（原输入一字不动），到别处直接粘贴。';
  el.iconFillLabel.textContent = fill ? '点图标时填充输入框' : '点图标时复制到剪贴板';
}

/* ── 渲染：翻译历史 ── */

const HISTORY_DISPLAY_MAX = 20;

function historyTime(at: number): string {
  try {
    return new Date(at).toLocaleString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function historyText(text: string, className: string): HTMLDivElement {
  const div = document.createElement('div');
  div.className = className;
  div.textContent = text;
  return div;
}

async function copyHistoryTranslation(text: string, button: HTMLButtonElement): Promise<void> {
  button.disabled = true;
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = '已复制';
  } catch {
    button.textContent = '复制失败';
  } finally {
    window.setTimeout(() => {
      button.textContent = '复制译文';
      button.disabled = false;
    }, 1200);
  }
}

function renderHistoryEntry(entry: TranslationHistoryEntry): HTMLElement {
  const item = document.createElement('article');
  item.className = 't-history-item';
  item.setAttribute('role', 'listitem');

  const meta = document.createElement('div');
  meta.className = 't-history-meta';
  const time = document.createElement('span');
  time.className = 't-history-time';
  time.textContent = historyTime(entry.at);
  const engine = document.createElement('span');
  engine.className = 't-history-engine';
  engine.textContent = ENGINE_LABEL[entry.engine as Exclude<EngineId, 'auto'>] ?? entry.engine;
  const target = document.createElement('span');
  target.className = 't-history-target';
  target.textContent = `→ ${langName(entry.target)}`;
  meta.append(time, engine, target);
  if (entry.naming) {
    const naming = document.createElement('span');
    naming.className = 't-history-naming';
    naming.textContent = 'snake_case';
    meta.append(naming);
  }

  const pair = document.createElement('div');
  pair.className = 't-history-pair';
  const original = document.createElement('div');
  original.className = 't-history-side';
  const originalLabel = document.createElement('span');
  originalLabel.className = 't-history-label';
  originalLabel.textContent = '原文';
  original.append(originalLabel, historyText(entry.original, 't-history-text'));

  const translated = document.createElement('div');
  translated.className = 't-history-side';
  const translatedLabel = document.createElement('span');
  translatedLabel.className = 't-history-label';
  translatedLabel.textContent = '译文';
  translated.append(translatedLabel, historyText(entry.translated, 't-history-text is-result'));
  pair.append(original, translated);

  const actions = document.createElement('div');
  actions.className = 't-history-actions';
  const copy = document.createElement('button');
  copy.type = 'button';
  copy.className = 'btn-ghost btn-sm';
  copy.textContent = '复制译文';
  copy.addEventListener('click', () => void copyHistoryTranslation(entry.translated, copy));
  actions.append(copy);

  item.append(meta, pair, actions);
  return item;
}

async function renderHistory(): Promise<void> {
  const entries = (await loadTranslationHistory()).slice(0, HISTORY_DISPLAY_MAX);
  el.historyList.replaceChildren();
  el.historyEmpty.classList.toggle('hidden', entries.length > 0);
  el.historyClear.disabled = entries.length === 0;
  for (const entry of entries) {
    el.historyList.append(renderHistoryEntry(entry));
  }
}

async function onClearHistory(): Promise<void> {
  if (!window.confirm('清空本机保存的全部翻译历史？此操作不可恢复。')) return;
  el.historyClear.disabled = true;
  try {
    await clearTranslationHistory();
    await renderHistory();
  } catch (e) {
    log.warn('清空翻译历史失败：%s', e instanceof Error ? e.message : String(e));
    el.historyClear.disabled = false;
  }
}

/* ── 渲染：统计 ── */
async function renderStats(): Promise<void> {
  const stats = await readStats();
  const { day, month } = dateKeys();
  el.statToday.textContent = String(stats.days[day] ?? 0);
  el.statMonth.textContent = String(stats.months[month] ?? 0);
  el.statTotal.textContent = String(stats.total ?? 0);
}

/* ── 保存 ── */
async function collect(): Promise<TranslationSettings> {
  return {
    translate_enabled: el.enabled.checked,
    floating_icon_enabled: el.floatingIcon.checked,
    icon_fill_enabled: el.iconFill.checked,
    target_language: el.targetLang.value,
    source_language: 'auto',
    translation_provider: selectedEngine(),
  };
}

let feedbackTimer: number | undefined;

function showFeedback(msg: string, ok = true): void {
  el.saveFeedback.textContent = msg;
  el.saveFeedback.style.color = ok ? '' : 'var(--sb-danger)';
  if (feedbackTimer !== undefined) {
    window.clearTimeout(feedbackTimer);
  }
  feedbackTimer = window.setTimeout(() => {
    el.saveFeedback.textContent = '';
  }, 2600);
}

async function onSave(): Promise<void> {
  try {
    const settings = await collect();
    if (settings.translate_enabled && !privacyConsented) {
      el.enabled.checked = false;
      renderEnabledState(false);
      showFeedback('请先打开隐私告知并同意，再开启翻译', false);
      return;
    }
    await saveTranslationSettings(settings);
    await persistLlm();
    renderEnabledState(settings.translate_enabled);
    showFeedback('✓ 设置已保存');
  } catch (e) {
    showFeedback(`保存失败：${e instanceof Error ? e.message : String(e)}`, false);
  }
}

// 读真实快捷键键位
async function renderHotkey(): Promise<void> {
  try {
    const commands = await chrome.commands.getAll();
    const hit = commands.find((c) => c.name === TRANSLATE_COMMAND);
    const key = hit?.shortcut ?? '';
    hotkeyShortcut = key;
    //   而**用户只会看到"按了没反应"**。必须在这里说清楚。
    hotkeyLabel = key || '未设置（可能被别的扩展占用）';
  } catch {
  }
  applyHotkeyText();
}

// 在当前页试一次翻译
async function onTest(): Promise<void> {
  if (!privacyConsented) {
    showFeedback('请先同意隐私政策，再试翻译', false);
    return;
  }
  try {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (!tab?.id) {
      showFeedback('拿不到当前标签页', false);
      return;
    }
    const url = tab.url ?? '';
    const isInternal = /^(chrome|edge|about|devtools|view-source):/i.test(url)
      || /^https?:\/\/(chromewebstore\.google\.com|chrome\.google\.com\/webstore)/i.test(url);
    if (isInternal) {
      showFeedback('当前是浏览器内部页/应用商店 —— 浏览器不允许任何扩展在这里注入，换个普通网页试', false);
      return;
    }
    if (!/^(https?|file):/i.test(url)) {
      showFeedback('当前页签类型不支持翻译，请在普通网页上使用', false);
      return;
    }
    try {
      // 要告诉用户"再按 <键位>"——写死就会在用户改键之后说谎。
      await chrome.tabs.sendMessage(tab.id, {
        type: TRANSLATE_MESSAGE.hotkey,
        shortcut: hotkeyShortcut,
      });
      showFeedback('已发出（若失败，请看页面底部的提示）');
    } catch {
      showFeedback('当前页面没有翻译脚本 —— 刷新该页面后重试；若是本地文件请在扩展详情里开启「允许访问文件网址」', false);
    }
  } catch (e) {
    showFeedback(`试一次失败：${e instanceof Error ? e.message : String(e)}`, false);
  }
}

/* ── 装配 ── */
async function init(): Promise<void> {
  el.verChip.textContent = `v${EXT_VERSION}`;
  privacyConsented = await hasCurrentPrivacyConsent();
  renderPrivacyState();

  el.shortcutLink.textContent = shortcutsPageText();
  el.shortcutLink.addEventListener('click', (e) => {
    e.preventDefault();
    void chrome.tabs.create({ url: shortcutsPageUrl() });
  });

  renderLangOptions();
  renderLlmModels('deepseek-flash');
  llmSettings = await loadLlmOrDefault();
  llmKeyMemory = await loadLlmMemoryOrDefault();
  renderLlmModels(llmSettings.model);
  renderEngines('auto');
  renderLlmState();

  let settings: TranslationSettings;
  try {
    settings = await loadTranslationSettings();
  } catch (e) {
    log.warn('读翻译设置失败 ⇒ 本次渲染用默认值（用户之前改的设置这一次看不到）：%s',
      e instanceof Error ? e.message : String(e));
    settings = {
      translate_enabled: false,
      floating_icon_enabled: false,
      icon_fill_enabled: false,
      target_language: 'en',
      source_language: 'auto',
      translation_provider: 'auto',
    };
  }

  el.enabled.checked = settings.translate_enabled;
  el.floatingIcon.checked = settings.floating_icon_enabled;
  el.iconFill.checked = settings.icon_fill_enabled;
  el.targetLang.value = settings.target_language;
  renderEngines(settings.translation_provider);
  renderLlmState();
  renderEnabledState(settings.translate_enabled);
  renderIconFillState(settings.icon_fill_enabled);

  el.adv.open = true;

  el.enabled.addEventListener('change', () => {
    renderEnabledState(el.enabled.checked);
    void onSave();
  });
  el.floatingIcon.addEventListener('change', () => void onSave());
  el.iconFill.addEventListener('change', () => {
    renderIconFillState(el.iconFill.checked);
    void onSave();
  });

  el.saveBtn.addEventListener('click', () => void onSave());
  el.testBtn.addEventListener('click', () => void onTest());
  el.llmSave.addEventListener('click', () => void onSaveDeepseek());
  el.llmTest.addEventListener('click', () => void onDeepseekTest());
  el.llmClear.addEventListener('click', () => void onClearDeepseek());
  el.llmRefill.addEventListener('click', onRefillDeepseek);
  el.llmDismiss.addEventListener('click', () => void onDismissLlmLost());
  el.llmKey.addEventListener('input', renderLlmSaveState);
  el.historyClear.addEventListener('click', () => void onClearHistory());

  // 引擎卡高亮跟随选择（只改视觉，不改行为）
  el.engineList.addEventListener('change', () => {
    const cur = selectedEngine();
    for (const card of Array.from(el.engineList.querySelectorAll<HTMLElement>('.t-engine'))) {
      card.classList.toggle('is-active', card.dataset.engine === cur);
    }
    renderAdvCurrent();
    renderLlmState();
  });

  el.targetLang.addEventListener('change', renderAdvCurrent);

  await Promise.all([renderStats(), renderHotkey(), renderHistory()]);

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync') {
      void loadTranslationSettings().then((next) => {
        el.enabled.checked = next.translate_enabled;
        el.floatingIcon.checked = next.floating_icon_enabled;
        el.iconFill.checked = next.icon_fill_enabled;
        el.targetLang.value = next.target_language;
        renderEngines(next.translation_provider);
        renderLlmState();
        renderEnabledState(next.translate_enabled);
        renderIconFillState(next.icon_fill_enabled);
      });
    } else if (area === 'session' || area === 'local') {
      // 翻译发生在别的页面 → 统计变了就刷新（不需要轮询）
      void renderStats();
      if (changes[TRANSLATION_HISTORY_KEY]) {
        void renderHistory();
      }
      if (changes[LLM_SETTINGS_KEY] || changes[LLM_KEY_MEMORY_KEY]) {
        void reloadLlmState();
      }
    }
    if (area === 'local' && changes['ql:privacyConsent']) {
      void hasCurrentPrivacyConsent().then((next) => {
        privacyConsented = next;
        renderPrivacyState();
        renderLlmState();
      });
    }
  });
}

void init();

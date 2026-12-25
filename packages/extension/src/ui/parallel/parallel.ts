// 账号中心页面逻辑

import type {
  CloudProjectSummary,
  CloudSiteSummary,
  ParallelAccount,
  ParallelAccountStatus,
  ParBox,
  SiteKind,
} from '../../shared/types';
import type {
  CloudDevicePoll,
  DataBackup,
  RuntimeRequest,
  RuntimeResponse,
  UiStatePayload,
} from '../../shared/messages';
import { DEFAULT_FAVORITES, EXT_VERSION, FAVORITES_MAX, LOCAL_KEYS } from '../../shared/constants';
import { isNewerMinorVersion, shouldPrompt, type UpdateState } from '../../shared/update-logic';
import { getForwardingLogger } from '../../shared/log';
import { stampLocal } from '../../shared/time';
import { fillHotkeyHints } from '../../shared/shortcuts';
import { installLogForwarding } from '../../shared/forward-log';
import { send } from '../send';
import { reconcileBoxes } from '../../shared/box-reconcile';
import { extensionsPageText } from '../../shared/browser-env';
import {
  buildExcelTemplate,
  EXCEL_TEMPLATE_FILENAME,
  parseExcelFile,
  validateExcelRows,
  type ParsedExcel,
  type ValidatedExcelRow,
} from './excel-import';

// 本文件日志通道
const log = getForwardingLogger('parallel');
installLogForwarding();

type BrowserAccount = ParallelAccount & ParallelAccountStatus & { password: boolean };

const verChip = document.getElementById('ver-chip') as HTMLSpanElement;
verChip.textContent = `v${EXT_VERSION}`;
// 更新提醒横幅
const updateBannerEl = document.getElementById('update-banner') as HTMLDivElement;
const updateTextEl = document.getElementById('update-text') as HTMLSpanElement;
const updateOpenBtn = document.getElementById('update-open') as HTMLButtonElement;
const updateLaterBtn = document.getElementById('update-later') as HTMLButtonElement;
const updateDismissBtn = document.getElementById('update-dismiss') as HTMLButtonElement;
// 手动检查更新按钮
const updateCheckBtn = document.getElementById('update-check') as HTMLButtonElement;

// 手动检查结果弹窗
const updateModalEl = document.getElementById('update-modal') as HTMLDivElement;
const updateModalTitleEl = document.getElementById('update-modal-title') as HTMLHeadingElement;
const updateModalStatusEl = document.getElementById('update-modal-status') as HTMLParagraphElement;
const updateModalVersionsEl = document.getElementById('update-modal-versions') as HTMLParagraphElement;
const updateModalDetailEl = document.getElementById('update-modal-detail') as HTMLParagraphElement;
const updateModalOpenBtn = document.getElementById('update-modal-open') as HTMLButtonElement;
const updateModalCloseBtn = document.getElementById('update-modal-close') as HTMLButtonElement;

let updateState: UpdateState | null = null;
let updateSnoozed = false;

function updateChipTitle(): void {
  if (updateState === null) return;
  const checked = updateState.checkedAt === null
    ? '尚未检查更新'
    : `上次检查：${new Date(updateState.checkedAt).toLocaleString('zh-CN')}`;
  verChip.title = updateState.error === null ? checked : `${checked}；检查失败：${updateState.error}`;
}

function renderUpdateBanner(): void {
  if (updateState === null) return;
  const pending = shouldPrompt(updateState) && !updateSnoozed;
  updateBannerEl.classList.toggle('hidden', !pending);
  if (pending) {
    updateTextEl.textContent =
      `发现新版本 v${updateState.latestVersion}（当前 v${updateState.currentVersion}）。`
      + 'Akso Pass 不会自动更新，请点「下载更新包」到云端 COS 下载最新版（需登录云端账号）。';
  }
  updateChipTitle();
}

// 同步横幅文案
function syncBannerText(): void {
  if (updateState === null || updateState.latestVersion === null) return;
  if (updateBannerEl.classList.contains('hidden')) return;
  updateTextEl.textContent =
    `发现新版本 v${updateState.latestVersion}（当前 v${updateState.currentVersion}）。`
    + 'Akso Pass 不会自动更新，请点「下载更新包」到云端 COS 下载最新版（需登录云端账号）。';
}

type UpdateDialogKind = 'newer' | 'latest' | 'error';

/** 把后台/网络层的原始错误翻译成用户能据以行动的一句话。 */
function explainUpdateError(raw: string): string {
  if (/Failed to fetch|NetworkError|Load failed/i.test(raw)) {
    return '无法访问更新服务器 www.dragonrain.top（网络或代理拦截）。';
  }
  if (/HTTP 403/i.test(raw)) {
    return '更新服务器拒绝访问（HTTP 403）。';
  }
  if (/HTTP 404/i.test(raw)) {
    return '更新信息不存在（latest.json 返回 404）。';
  }
  if (/HTTP 5\d\d/i.test(raw)) {
    return `更新服务器暂时不可用（${raw}）。`;
  }
  return raw;
}

function showUpdateDialog(kind: UpdateDialogKind, options: { message?: string } = {}): void {
  const current = updateState?.currentVersion ?? EXT_VERSION;
  const latest = updateState?.latestVersion ?? null;
  updateModalEl.classList.remove('hidden');
  updateModalTitleEl.textContent = kind === 'error' ? '检查更新失败' : '检查更新';
  updateModalOpenBtn.classList.toggle('hidden', kind !== 'newer');
  if (kind === 'newer') {
    updateModalStatusEl.textContent = `发现新版本 v${latest ?? ''}`;
    updateModalVersionsEl.textContent = `当前 v${current} · 最新 v${latest ?? ''}`;
    updateModalDetailEl.textContent = 'Akso Pass 不会自动更新；点「下载更新包」会用云端会话直接下载 COS 里的最新版。';
    updateModalDetailEl.classList.remove('hidden');
  } else if (kind === 'latest') {
    updateModalStatusEl.textContent = '已是最新版本';
    updateModalVersionsEl.textContent = `当前 v${current} · 最新 v${latest ?? current}`;
    updateModalDetailEl.classList.add('hidden');
  } else {
    const raw = options.message ?? '未知原因';
    updateModalStatusEl.textContent = explainUpdateError(raw);
    updateModalVersionsEl.textContent = `当前 v${current}`;
    updateModalDetailEl.textContent = raw === explainUpdateError(raw) ? '' : raw;
    updateModalDetailEl.classList.toggle('hidden', updateModalDetailEl.textContent === '');
  }
  updateModalCloseBtn.focus();
}

function closeUpdateDialog(): void {
  updateModalEl.classList.add('hidden');
}

updateModalCloseBtn.addEventListener('click', closeUpdateDialog);
updateModalEl.addEventListener('click', (e) => {
  // 点遮罩关闭；点卡片内部不关。
  if (e.target === updateModalEl) closeUpdateDialog();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !updateModalEl.classList.contains('hidden')) closeUpdateDialog();
});

async function refreshUpdateState(): Promise<void> {
  const res = await sendSafe({ kind: 'update.state' });
  if (res !== null && res.kind === 'update.state' && res.result.ok) {
    updateState = res.result.data;
    renderUpdateBanner();
  }
}

updateOpenBtn.addEventListener('click', () => {
  void sendSafe({ kind: 'update.download' });
});
updateLaterBtn.addEventListener('click', () => {
  updateSnoozed = true;
  renderUpdateBanner();
});
updateDismissBtn.addEventListener('click', async () => {
  const res = await sendSafe({ kind: 'update.dismiss' });
  if (res !== null && res.kind === 'update.dismiss' && res.result.ok) {
    updateState = res.result.data;
    updateSnoozed = false;
    renderUpdateBanner();
  }
});
// 手动检查更新
async function runUpdateCheck(from: 'chip' | 'button'): Promise<void> {
  if (from === 'chip' && updateState !== null && shouldPrompt(updateState)) {
    void sendSafe({ kind: 'update.download' });
    return;
  }
  const idleText = '检查更新';
  updateCheckBtn.disabled = true;
  updateCheckBtn.textContent = '检查中…';
  try {
    const res = await sendSafe({ kind: 'update.check' });
    if (res === null || res.kind !== 'update.check') {
      showUpdateDialog('error', { message: '后台没有响应：请重新加载扩展后再试。' });
      return;
    }
    if (!res.result.ok) {
      showUpdateDialog('error', { message: res.result.error });
      return;
    }
    const data = res.result.data;
    updateState = data;
    updateSnoozed = false;
    updateChipTitle();
    syncBannerText();
    if (data.error !== null) {
      showUpdateDialog('error', { message: data.error });
      return;
    }
    const newer = data.latestVersion !== null && isNewerMinorVersion(data.latestVersion, data.currentVersion);
    showUpdateDialog(newer ? 'newer' : 'latest');
  } finally {
    updateCheckBtn.disabled = false;
    updateCheckBtn.textContent = idleText;
  }
}

updateCheckBtn.addEventListener('click', () => {
  void runUpdateCheck('button');
});
verChip.addEventListener('click', () => {
  void runUpdateCheck('chip');
});
void refreshUpdateState();

const browserListEl = document.getElementById('browser-list') as HTMLUListElement;
const parForm = document.getElementById('par-form') as HTMLFormElement;
const pHostSelect = document.getElementById('p-host') as HTMLSelectElement;
const pBoxSelect = document.getElementById('p-box') as HTMLSelectElement;
const pTabName = document.getElementById('p-tabname') as HTMLInputElement;
const pUsername = document.getElementById('p-username') as HTMLInputElement;
const pPassword = document.getElementById('p-password') as HTMLInputElement;

const boxChipsEl = document.getElementById('box-chips') as HTMLDivElement;
const projectChipsEl = document.getElementById('project-chips') as HTMLDivElement;
// 盒子管理面板引用
const boxForm = document.getElementById('box-form') as HTMLFormElement;
const bNameInput = document.getElementById('b-name') as HTMLInputElement;
const bProjectSelect = document.getElementById('b-project') as HTMLSelectElement;
const bSiteSelect = document.getElementById('b-site') as HTMLSelectElement;
const newBoxBtn = document.getElementById('new-box-btn') as HTMLButtonElement;
const newBoxModal = document.getElementById('new-box-modal') as HTMLDivElement;
const newBoxClose = document.getElementById('new-box-close') as HTMLButtonElement;
const newBoxCancel = document.getElementById('new-box-cancel') as HTMLButtonElement;
const boxListEl = document.getElementById('box-list') as HTMLUListElement;
const batchToggle = document.getElementById('batch-toggle') as HTMLButtonElement;
const batchBar = document.getElementById('batch-bar') as HTMLDivElement;
const selCount = document.getElementById('sel-count') as HTMLElement;
const selClear = document.getElementById('sel-clear') as HTMLButtonElement;
const selMove = document.getElementById('sel-move') as HTMLButtonElement;
const selDelete = document.getElementById('sel-delete') as HTMLButtonElement;

// 项目管理（2026-12-14：项目 → 站点 → 账号 的层级树）
const siteTreeEl = document.getElementById('site-tree') as HTMLDivElement;
const newSiteBtn = document.getElementById('site-new') as HTMLButtonElement;
const newProjectBtn = document.getElementById('site-new-project') as HTMLButtonElement;

const importToggle = document.getElementById('import-toggle') as HTMLButtonElement;
const importPanel = document.getElementById('import-panel') as HTMLDivElement;
const importText = document.getElementById('import-text') as HTMLTextAreaElement;
const importRun = document.getElementById('import-run') as HTMLButtonElement;
const importCancel = document.getElementById('import-cancel') as HTMLButtonElement;

// Excel 导入入口
const excelToggle = document.getElementById('excel-import-toggle') as HTMLButtonElement;
const excelPanel = document.getElementById('excel-panel') as HTMLDivElement;
const excelFile = document.getElementById('excel-import-file') as HTMLInputElement;
const excelPick = document.getElementById('excel-pick') as HTMLButtonElement;
const excelTemplate = document.getElementById('excel-template') as HTMLButtonElement;
const excelRun = document.getElementById('excel-run') as HTMLButtonElement;
const excelCancel = document.getElementById('excel-cancel') as HTMLButtonElement;
const excelSummary = document.getElementById('excel-summary') as HTMLDivElement;
const excelRowsEl = document.getElementById('excel-rows') as HTMLTableSectionElement;

const dataExportBtn = document.getElementById('data-export') as HTMLButtonElement;
const dataImportBtn = document.getElementById('data-import') as HTMLButtonElement;
const dataImportFile = document.getElementById('data-import-file') as HTMLInputElement;
const exportDiagBtn = document.getElementById('export-diag') as HTMLButtonElement;
const addAccountModal = document.getElementById('add-account-modal') as HTMLDivElement;
const addAccountBtn = document.getElementById('add-account-btn') as HTMLButtonElement;
const addAccountClose = document.getElementById('add-account-close') as HTMLButtonElement;
const favRows = document.getElementById('fav-rows') as HTMLDivElement;
const favEmpty = document.getElementById('fav-empty') as HTMLParagraphElement;
const favAdd = document.getElementById('fav-add') as HTMLButtonElement;
const favSave = document.getElementById('fav-save') as HTMLButtonElement;
const favReset = document.getElementById('fav-reset') as HTMLButtonElement;
const favTip = document.getElementById('fav-tip') as HTMLSpanElement;
const favCount = document.getElementById('fav-count') as HTMLSpanElement;
const favDirty = document.getElementById('fav-dirty') as HTMLSpanElement;

const boxModal = document.getElementById('box-modal') as HTMLDivElement;
const boxModalList = document.getElementById('box-modal-list') as HTMLDivElement;
const boxModalNew = document.getElementById('box-modal-new') as HTMLInputElement;
const boxModalOk = document.getElementById('box-modal-ok') as HTMLButtonElement;
const boxModalCancel = document.getElementById('box-modal-cancel') as HTMLButtonElement;

const siteModal = document.getElementById('site-modal') as HTMLDivElement;
const siteModalTitle = document.getElementById('site-modal-title') as HTMLHeadingElement;
const siteModalDesc = document.getElementById('site-modal-desc') as HTMLParagraphElement;
const siteModalList = document.getElementById('site-modal-list') as HTMLDivElement;
const siteModalCancel = document.getElementById('site-modal-cancel') as HTMLButtonElement;

// 动态弹窗挂载点
const accountModalRoot = document.body;
const cloudBannerEl = document.getElementById('cloud-banner') as HTMLDivElement;
const parHintEl = document.getElementById('par-hint') as HTMLParagraphElement;

// 数据源帮助气泡
const sourceHelpBtn = document.getElementById('cloud-help') as HTMLButtonElement;
const sourceHelpPop = document.getElementById('cloud-help-pop') as HTMLDivElement;
const cloudAccountEl = document.getElementById('cloud-account') as HTMLSpanElement;
const cloudMenuEl = document.getElementById('cloud-account-menu') as HTMLDivElement;
const cloudMenuSync = document.getElementById('cloud-menu-sync') as HTMLButtonElement;
const cloudMenuOpen = document.getElementById('cloud-menu-open') as HTMLButtonElement;
const cloudMenuLogout = document.getElementById('cloud-menu-logout') as HTMLButtonElement;
const authBarEl = document.getElementById('auth-bar') as HTMLDivElement;
const authReloginBtn = document.getElementById('auth-relogin') as HTMLButtonElement;
// 云端登录按钮
const cloudLoginBtn = document.getElementById('cloud-login') as HTMLButtonElement;
const loginMaskEl = document.getElementById('login-mask') as HTMLDivElement;
const loginMaskBtn = document.getElementById('login-mask-btn') as HTMLButtonElement;
const tabbedEl = document.getElementById('tabbed') as HTMLDivElement;
const logoutDialog = document.getElementById('logout-dialog') as HTMLDivElement;
const logoutDialogClose = document.getElementById('logout-close') as HTMLButtonElement;
const logoutDialogCancel = document.getElementById('logout-cancel') as HTMLButtonElement;
const logoutDialogConfirm = document.getElementById('logout-confirm') as HTMLButtonElement;
const logoutDialogError = document.getElementById('logout-dialog-error') as HTMLParagraphElement;
let logoutDialogBusy = false;

/* ---- 设备授权等待面板（RFC 8628） ---- */
const deviceModal = document.getElementById('device-modal') as HTMLDivElement;
const deviceSpinner = document.getElementById('device-spinner') as HTMLSpanElement;
const deviceStatusEl = document.getElementById('device-status') as HTMLParagraphElement;
const deviceUrlEl = document.getElementById('device-url') as HTMLAnchorElement;
const deviceManual = document.getElementById('device-manual') as HTMLDetailsElement;
const deviceUserCodeInput = document.getElementById('device-user-code-input') as HTMLInputElement;
const deviceUserCodeOpen = document.getElementById('device-user-code-open') as HTMLButtonElement;
const deviceManualMsg = document.getElementById('device-manual-msg') as HTMLParagraphElement;
const deviceCancelBtn = document.getElementById('device-cancel') as HTMLButtonElement;
const deviceRetryBtn = document.getElementById('device-retry') as HTMLButtonElement;

/** 有历史记录或站点清单有它时优先预选的默认站点 */
const PREFERRED_HOST = 'tonbridge-config.aksoegmp.com';
const LAST_HOST_KEY = 'ql:lastParHost';
const LAST_BOX_KEY = 'ql:lastParBox';
/** 默认盒子回退名（存储中可自定义，见 loadBoxes） */
const DEFAULT_BOX_FALLBACK = '默认盒子';
/** 默认盒子当前显示名（未归盒账号的归宿；可被用户重命名） */
let defaultBox = DEFAULT_BOX_FALLBACK;

let browserAccounts: BrowserAccount[] = [];
/** 盒子清单（默认盒子恒在+storage记忆+账号实际归属） */
let boxes: string[] = [DEFAULT_BOX_FALLBACK];
// 删除盒子时连带删账号
const deleteBoxAccounts = new Set<string>();
/** 当前盒子：永远落在当前项目的盒子列表中；进入页面后落到第一个项目的第一个盒子 */
let currentBox: string = '';
/** 当前项目：项目 id 或 '未归属'；不再有“全部项目” */
let currentProject: string = '';
/** 批量模式与选中集 */
let batchMode = false;
const selectedIds = new Set<string>();

/* ---- 数据源（本地 ↔ 云端，v3.14） ---- */
/** 是否已持有云端会话（没令牌时点「云端」先走授权码） */
let cloudAuthorized = false;
let cloudEmail = '';
// 云端展示名
let cloudDisplayName = '';
let cloudAvatar = '';
let cloudBaseUrl = '';
/** 最近一次par.list的失败原因（云端模式下→顶部提示条） */
let cloudListError = '';
// 列表是否为只读副本
let offlineStatus: { offline: boolean; savedAt?: number; ageMs?: number; revision?: number } =
  { offline: false };
/** 一次性提示（合并结果等），到点自动消失 */
let bannerFlash: { text: string; kind: 'ok' | 'err' | 'warn'; until: number } | null = null;
const BANNER_FLASH_MS = 15_000;

/* 防闪烁：数据未变化的轮询不做 DOM 重建 */
let lastListKey = '';
let lastSitesKey = '';
let lastChipsKey = '';
let lastProjectChipsKey = '';
let lastHostOptions = '';
let lastBoxOptions = '';
// 盒子台账指纹
let lastLedgerKey = '';
let lastBoxSiteKey = '';
/** 盒子管理里展开的项目（key 为项目 id 或 '未归属'）；默认全部折叠，仅当前页面会话。 */
const expandedBoxProjects = new Set<string>();
// 盒子详情缓存指纹
let lastBoxDetailsJson = '';

function setStat(id: string, value: string | number): void {
  const el = document.getElementById(id);
  if (el) {
    el.textContent = String(value);
  }
}

function boxOf(a: ParallelAccount): string {
  return a.box?.trim() || defaultBox;
}

function projectIdOfBox(name: string): string {
  return boxDetail.get(name)?.projectId ?? '';
}

function projectKeyOfBox(name: string): string {
  return projectIdOfBox(name) || '未归属';
}

function projectLabelOfBox(name: string): string {
  const d = boxDetail.get(name);
  const id = d?.projectId ?? '';
  return (id && projects.find((p) => p.id === id)?.name) || d?.projectName || '未归属';
}

function projectKeyOfAccount(a: ParallelAccount): string {
  return projectKeyOfBox(boxOf(a));
}

function boxesOfProject(key: string): string[] {
  if (key === '全部') {
    return boxes.slice();
  }
  return boxes.filter((name) => projectKeyOfBox(name) === key);
}

function accountCountOfProject(key: string): number {
  if (key === '全部') {
    return browserAccounts.length;
  }
  return browserAccounts.filter((a) => projectKeyOfAccount(a) === key).length;
}

function orderedProjectKeys(): string[] {
  const keys = projects.map((p) => p.id);
  if (projects.length === 0 || accountCountOfProject('未归属') > 0) {
    keys.push('未归属');
  }
  return keys;
}

function normalizeScopeSelection(): void {
  const keys = orderedProjectKeys();
  if (!keys.includes(currentProject)) {
    currentProject = keys[0] ?? '';
  }
  const scopedBoxes = boxesOfProject(currentProject);
  if (!scopedBoxes.includes(currentBox)) {
    currentBox = scopedBoxes[0] ?? '';
  }
}

function sortGrip(label: string): HTMLButtonElement {
  const grip = document.createElement('button');
  grip.type = 'button';
  grip.className = 'sort-grip';
  grip.textContent = '⋮⋮';
  grip.title = label;
  grip.setAttribute('aria-label', label);
  return grip;
}

function sortArrows(
  onMove: (dir: -1 | 1) => void,
  canUp: boolean,
  canDown: boolean,
  upLabel: string = '上移',
  downLabel: string = '下移',
): HTMLSpanElement {
  const arrows = document.createElement('span');
  arrows.className = 'sort-arrows';
  for (const [dir, text, label] of [[-1, '↑', upLabel], [1, '↓', downLabel]] as const) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'sort-arrow';
    btn.textContent = text;
    btn.title = label;
    btn.setAttribute('aria-label', label);
    btn.disabled = dir === -1 ? !canUp : !canDown;
    btn.addEventListener('click', () => onMove(dir));
    arrows.append(btn);
  }
  return arrows;
}

function sortControls(
  grip: HTMLButtonElement,
  onMove: (dir: -1 | 1) => void,
  canUp: boolean,
  canDown: boolean,
): HTMLSpanElement {
  const wrap = document.createElement('span');
  wrap.className = 'sort-controls';
  wrap.append(grip, sortArrows(onMove, canUp, canDown));
  return wrap;
}

function projectSortControls(
  grip: HTMLButtonElement,
  onMove: (dir: -1 | 1) => void,
  canUp: boolean,
  canDown: boolean,
): HTMLSpanElement {
  const wrap = document.createElement('span');
  wrap.className = 'project-sort';
  const label = document.createElement('span');
  label.className = 'project-sort-label';
  const text = document.createElement('span');
  text.className = 'project-sort-text';
  text.textContent = '项目排序';
  label.append(grip, text);
  wrap.append(label, sortArrows(onMove, canUp, canDown, '上移项目', '下移项目'));
  return wrap;
}

function moveByKey(ids: string[], key: string, dir: -1 | 1): string[] | null {
  const i = ids.indexOf(key);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= ids.length) {
    return null;
  }
  const out = ids.slice();
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

function focusedOrderAfterRefresh(selector: string, attr: string, value: string): void {
  requestAnimationFrame(() => {
    for (const el of Array.from(document.querySelectorAll<HTMLElement>(selector))) {
      if (el.getAttribute(attr) === value) {
        el.querySelector<HTMLButtonElement>('.sort-grip')?.focus();
        return;
      }
    }
  });
}

async function commitProjectOrder(ids: string[], focusKey: string = ids[0] ?? ''): Promise<void> {
  projects = projects.slice().sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
  lastSitesKey = '';
  renderSiteTree(buildSiteRows());
  const res = await send({ kind: 'par.reorderProjects', ids });
  if (!(res.kind === 'par.reorderProjects' && res.result.ok)) {
    alert(`保存排序失败：${res.kind === 'par.reorderProjects' && !res.result.ok ? res.result.error : '无响应'}`);
  }
  await refreshAll();
  focusedOrderAfterRefresh('#box-list .box-group-head[data-project-key]', 'data-project-key', focusKey);
}

async function commitBoxOrder(projectKey: string, ids: string[], focusKey: string = ids[0] ?? ''): Promise<void> {
  const wanted = new Set(ids);
  let cursor = 0;
  boxes = boxes.map((name) => (wanted.has(name) ? ids[cursor++] : name));
  lastChipsKey = '';
  lastLedgerKey = '';
  renderBoxLedger();
  const res = await send({ kind: 'par.reorderBoxes', projectId: projectKey === '未归属' ? '' : projectKey, ids });
  if (!(res.kind === 'par.reorderBoxes' && res.result.ok)) {
    alert(`保存排序失败：${res.kind === 'par.reorderBoxes' && !res.result.ok ? res.result.error : '无响应'}`);
  }
  await refreshAll();
  focusedOrderAfterRefresh('#box-list li.site-card[data-box]', 'data-box', focusKey);
}

async function commitAccountOrder(box: string, ids: string[], focusKey: string = ids[0] ?? ''): Promise<void> {
  const res = await send({ kind: 'par.reorderAccounts', box, ids });
  if (!(res.kind === 'par.reorderAccounts' && res.result.ok)) {
    alert(`保存排序失败：${res.kind === 'par.reorderAccounts' && !res.result.ok ? res.result.error : '无响应'}`);
  }
  await refreshAll();
  focusedOrderAfterRefresh('#browser-list li.account-card[data-sort-group]', 'data-id', focusKey);
}

async function loadBrowserAccounts(): Promise<void> {
  const res = await send({ kind: 'par.list' });
  const failed = res.kind === 'par.list' && !res.result.ok ? res.result.error : '';
  browserAccounts =
    res.kind === 'par.list' && res.result.ok
      ? (res.result.data as BrowserAccount[])
      : [];
  cloudListError = failed;

  // ★★ v3.19：问一次"我刚刚看到的是不是只读副本"。
  //     先问列表再问状态，读到的才是与那份列表**同一次**的事实。
  //     （反过来会读到上一次的记账，界面就会错一拍。）
  //     而这里是"有，但是副本"—— 两种情况的界面文案完全不同。
  try {
    const off = await send({ kind: 'par.offline' });
    offlineStatus =
      off.kind === 'par.offline' && off.result.ok ? off.result.data : { offline: false };
  } catch (e) {
    //
    //   于是"改了没反应"被理解成"扩展坏了"。
    //
    log.warn('par.offline 取不到 ⇒ 按"在线"处理、**不显示只读副本提示**（'
      + '若列表其实是副本，界面会误导）：%s', e instanceof Error ? e.message : String(e));
    offlineStatus = { offline: false };
  }

  // 清掉已删除账号的选中态
  for (const id of Array.from(selectedIds)) {
    if (!browserAccounts.some((a) => a.id === id)) {
      selectedIds.delete(id);
    }
  }

  const key = JSON.stringify([defaultBox, browserAccounts.map((a) => [
      a.id,
      a.tabName,
      a.username,
      a.siteHost,
      a.color,
      a.password,
      a.tabIds,
      a.hasToken,
      a.enforcementOff ?? false,
      a.box ?? '',
      a.sortOrder ?? 0,
    ])]);
  if (key !== lastListKey) {
    lastListKey = key;
    renderBrowserAccounts();
  } else if (batchMode) {
    syncBatchBar();
  }
  setStat('stat-accounts', browserAccounts.length);
  const onlineCount = browserAccounts.filter((a) => a.tabIds.length > 0).length;
  setStat('stat-online', onlineCount);
  setStat('nav-online', onlineCount);
}

// 一次原子读取三份数据
async function loadAtomicState(): Promise<boolean> {
  let res: RuntimeResponse;
  try {
    res = await send({ kind: 'par.state' });
  } catch {
    return false;
  }
  if (res.kind !== 'par.state' || !res.result.ok) {
    return false;
  }
  const state = res.result.data as UiStatePayload;
  if (!state || !Array.isArray(state.accounts) || !Array.isArray(state.sites)
      || !Array.isArray(state.boxes)) {
    return false;
  }

  browserAccounts = state.accounts;
  for (const id of Array.from(selectedIds)) {
    if (!browserAccounts.some((a) => a.id === id)) {
      selectedIds.delete(id);
    }
  }
  defaultBox = state.defaultBox || DEFAULT_BOX_FALLBACK;
  boxes = [...new Set(state.boxes.map((b) => b.name))];
  if (!boxes.includes(defaultBox)) {
    boxes.push(defaultBox);
  }
  boxDetail = new Map(state.boxes.map((b) => [b.name, b]));
  disabledBoxes = state.boxes.filter((b) => b.disabled).map((b) => b.name).sort();
  cloudSites = state.sites.filter((s) => !isCloudHost(s.host));
  projects = Array.isArray(state.projects) ? [...state.projects].sort((a, b) => a.sortOrder - b.sortOrder) : [];
  normalizeScopeSelection();
  siteNames = Object.fromEntries(
    cloudSites.map((s) => [s.host, { name: s.name, displayName: s.displayName }]),
  );
  cloudListError = '';
  offlineStatus = { offline: false };

  try {
    const used = new Set(browserAccounts.map((a) => boxOf(a)));
    await chrome.storage.local.set({
      [LOCAL_KEYS.defaultBox]: defaultBox,
      [LOCAL_KEYS.disabledBoxes]: disabledBoxes,
      [LOCAL_KEYS.boxList]: boxes.filter((b) => b !== defaultBox && !used.has(b)),
      [LOCAL_KEYS.boxDetails]: state.boxes,
    });
  } catch (e) {
    // 副本写失败不影响本次在线渲染；下一轮还会再写
    log.warn('原子状态的只读副本写盘失败（本次仍按在线数据渲染）：%s',
      e instanceof Error ? e.message : String(e));
  }

  lastListKey = '';
  lastSitesKey = '';
  lastChipsKey = '';
  lastProjectChipsKey = '';
  lastLedgerKey = '';
  return true;
}

function badgeOf(a: BrowserAccount): { cls: string; text: string } {
  if (a.enforcementOff) {
    return { cls: 'login_failed', text: '需要重新打开' };
  }
  if (a.hasToken && a.tabIds.length > 0) {
    return { cls: 'online', text: `在线 ×${a.tabIds.length}` };
  }
  if (a.tabIds.length > 0) {
    return { cls: 'starting', text: '待登录' };
  }
  return { cls: 'offline', text: '离线' };
}

function renderBrowserAccounts(): void {
  browserListEl.innerHTML = '';
  browserListEl.classList.toggle('batch-on', batchMode);

  const filtered = browserAccounts.filter((a) =>
    projectKeyOfAccount(a) === currentProject && boxOf(a) === currentBox);

  if (!filtered.length) {
    const li = document.createElement('li');
    li.className = 'empty';
    const ico = document.createElement('div');
    ico.className = 'empty-ico';
    ico.textContent = '🗂️';
    const tip = document.createElement('div');
    tip.textContent = browserAccounts.length
      ? '这个盒子里还没有账号。'
      : cloudAuthorized
        ? '云端账号库还是空的，点右上角「＋ 添加账号」。'
        : '云端登录已失效：请点上方「重新登录」恢复后再添加账号。';
    li.append(ico, tip);
    browserListEl.appendChild(li);
    return;
  }

  const canSort = currentBox !== '' && !batchMode;
  for (const a of filtered) {
    const li = document.createElement('li');
    li.className = 'account-card' + (selectedIds.has(a.id) ? ' selected' : '');
    li.style.setProperty('--accent', a.color);
    li.dataset.id = a.id;
    if (canSort) {
      li.draggable = false;
      li.dataset.sortGroup = boxOf(a);
    }

    if (batchMode) {
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.className = 'ac-check';
      check.checked = selectedIds.has(a.id);
      check.title = '选择该账号';
      check.addEventListener('change', () => {
        if (check.checked) {
          selectedIds.add(a.id);
        } else {
          selectedIds.delete(a.id);
        }
        li.classList.toggle('selected', check.checked);
        syncBatchBar();
      });
      li.append(check);
    }

    const head = document.createElement('div');
    head.className = 'ac-head';

    const avatar = document.createElement('span');
    avatar.className = 'ac-avatar';
    avatar.style.setProperty('--ring', a.color);
    avatar.textContent = (a.tabName || a.username).trim().charAt(0).toUpperCase() || '?';
    const online = a.tabIds.length > 0;
    const dot = document.createElement('i');
    dot.className = online ? 'dot on' : 'dot';
    avatar.append(dot);

    const meta = document.createElement('div');
    meta.className = 'meta';
    const alias = document.createElement('div');
    alias.className = 'alias';
    alias.textContent = a.tabName || a.username;
    const sub = document.createElement('div');
    sub.className = 'sub';
    const boxTag = document.createElement('span');
    boxTag.className = 'box-tag';
    boxTag.textContent = boxOf(a);
    sub.append(boxTag, `${a.username} · ${a.siteHost}${a.password ? ' · 已存密码' : ''}`);
    meta.append(alias, sub);

    const badge = document.createElement('span');
    const b = badgeOf(a);
    badge.className = `badge ${b.cls}`;
    badge.textContent = b.text;

    head.append(avatar, meta, badge);
    if (canSort) {
      const grip = sortGrip('拖动排序；聚焦后按 ↑ / ↓ 移动');
      grip.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') {
          return;
        }
        const ids = browserAccounts.filter((x) => boxOf(x) === currentBox).map((x) => x.id);
        const next = moveByKey(ids, a.id, e.key === 'ArrowUp' ? -1 : 1);
        if (next) {
          e.preventDefault();
          void commitAccountOrder(currentBox, next, a.id);
        }
      });
      head.append(grip);
    }

    const actions = document.createElement('div');
    actions.className = 'ac-actions';

    const openBtn = document.createElement('button');
    openBtn.className = 'btn-ghost';
    openBtn.textContent = a.tabIds.length ? '聚焦标签页' : '打开';
    openBtn.addEventListener('click', () => void openAccount(a.id, false));

    const editBtn = document.createElement('button');
    editBtn.className = 'btn-ghost';
    editBtn.textContent = '编辑';
    editBtn.addEventListener('click', () => openAccountEditor(a));

    const moveBtn = document.createElement('button');
    moveBtn.className = 'btn-ghost';
    moveBtn.textContent = '移入盒子';
    moveBtn.addEventListener('click', () => openBoxChooser([a.id]));

    const del = document.createElement('button');
    del.className = 'btn-danger';
    del.textContent = '删除';
    del.addEventListener('click', () => {
      if (confirm(`删除账号「${a.tabName || a.username}」？将同时关闭其所有并行标签页。`)) {
        void (async () => {
          await send({ kind: 'par.delete', id: a.id });
          await refreshAll();
        })();
      }
    });

    actions.append(openBtn, editBtn, moveBtn, del);
    li.append(head, actions);
    browserListEl.appendChild(li);
  }
}

// 打开中的账号编辑弹窗
const accountEditorClosers = new Set<() => void>();

function openAccountEditor(a: BrowserAccount): void {
  const card = document.createElement('div');
  card.className = 'modal-card';
  const h = document.createElement('h3');
  h.textContent = '编辑账号';

  const form = document.createElement('form');
  form.className = 'form';

  // 标签+控件+说明的一行
  const field = (label: string, control: HTMLElement, hint?: string): HTMLLabelElement => {
    const wrap = document.createElement('label');
    wrap.className = 'field';
    const span = document.createElement('span');
    span.textContent = label;
    wrap.append(span, control);
    if (hint) {
      const small = document.createElement('small');
      small.textContent = hint;
      wrap.append(small);
    }
    return wrap;
  };

  const uInput = document.createElement('input');
  uInput.type = 'text';
  uInput.value = a.username;
  uInput.maxLength = 200;
  uInput.required = true;

  const tInput = document.createElement('input');
  tInput.type = 'text';
  tInput.value = a.tabName;
  tInput.maxLength = 120;
  tInput.placeholder = '空则用账号名';

  // 所属站点下拉
  const sSelect = document.createElement('select');
  for (const s of cloudSites) {
    const opt = document.createElement('option');
    opt.value = s.id;
    opt.textContent = s.displayName === s.host ? s.host : `${s.displayName}（${s.host}）`;
    if (a.siteId && s.id === a.siteId) {
      opt.selected = true;
    }
    sSelect.append(opt);
  }
  //   而他什么都没改 —— 一个静默的数据迁移。
  if (a.siteId && !cloudSites.some((s) => s.id === a.siteId)) {
    const opt = document.createElement('option');
    opt.value = a.siteId;
    opt.textContent = `${a.siteHost || '未知站点'}（当前）`;
    opt.selected = true;
    sSelect.prepend(opt);
  }

  const bSelect = document.createElement('select');
  for (const name of boxes) {
    const opt = document.createElement('option');
    opt.value = name;
    opt.textContent = name;
    if (name === boxOf(a)) {
      opt.selected = true;
    }
    bSelect.append(opt);
  }

  const pInput = document.createElement('input');
  pInput.type = 'password';
  pInput.maxLength = 500;
  pInput.placeholder = '留空 = 不修改';
  pInput.autocomplete = 'new-password';

  const nInput = document.createElement('input');
  nInput.type = 'text';
  nInput.value = a.note ?? '';
  nInput.maxLength = 1000;

  form.append(
    field('账号名', uInput),
    field('页签名', tInput, '该账号所有标签页的标题'),
    field('所属站点', sSelect, '换站点后，同一站点下不能有同名账号'),
    field('盒子', bSelect),
    field('密码', pInput, '留空表示不改密码（不是清空）'),
    field('备注', nInput),
  );

  const actions = document.createElement('div');
  actions.className = 'modal-actions';
  const cancel = document.createElement('button');
  cancel.className = 'btn-ghost';
  cancel.type = 'button';
  cancel.textContent = '取消';
  const save = document.createElement('button');
  save.className = 'btn-primary';
  save.type = 'submit';
  save.textContent = '保存';
  actions.append(cancel, save);
  form.append(actions);

  card.append(h, form);
  const overlay = document.createElement('div');
  overlay.className = 'modal';
  overlay.append(card);
  accountModalRoot.append(overlay);

  const close = (): void => {
    if (!overlay.isConnected) {
      return;
    }
    overlay.remove();
    document.removeEventListener('keydown', onKey);
    accountEditorClosers.delete(close);
  };
  accountEditorClosers.add(close);
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      close();
    }
  };
  document.addEventListener('keydown', onKey);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) {
      close();
    }
  });
  cancel.addEventListener('click', close);
  uInput.focus();
  uInput.select();

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    void (async () => {
      const patch: {
        username?: string;
        tabName?: string;
        siteId?: string;
        box?: string;
        password?: string;
        note?: string;
      } = {};
      const nextUser = uInput.value.trim();
      const nextTab = tInput.value.trim();
      const nextNote = nInput.value;
      if (nextUser !== a.username) {
        patch.username = nextUser;
      }
      if (nextTab !== a.tabName) {
        patch.tabName = nextTab;
      }
      // ★ 取舍 1：只在**真的换了站点**时才带（见函数头注释）
      if (sSelect.value && sSelect.value !== a.siteId) {
        patch.siteId = sSelect.value;
      }
      if (bSelect.value !== boxOf(a)) {
        patch.box = bSelect.value;
      }
      // ★ 取舍 2：留空 = 不改
      if (pInput.value) {
        patch.password = pInput.value;
      }
      if (nextNote !== (a.note ?? '')) {
        patch.note = nextNote;
      }
      // ★ 取舍 3：什么都没改就不发请求
      if (!Object.keys(patch).length) {
        close();
        return;
      }
      save.disabled = true;
      cancel.disabled = true;
      save.textContent = '保存中…';
      const res = await send({ kind: 'par.update', id: a.id, patch });
      if (!res.result.ok) {
        save.disabled = false;
        cancel.disabled = false;
        save.textContent = '保存';
        alert(`保存失败：${res.result.error}`);
        return;
      }
      close();
      lastListKey = ''; // 强制重渲染（页签名/站点/盒子都可能变了）
      await refreshAll();
    })();
  });
}

// 本地缓存禁用盒名单
let disabledBoxes: string[] = [];

// 云端盒子详情（名字→ParBox）
let boxDetail = new Map<string, ParBox>();

// 还原盒子详情只读副本
function restoreBoxDetailCache(raw: unknown): void {
  if (boxDetail.size || !Array.isArray(raw)) {
    return;
  }
  const rows = raw
    .filter((r): r is ParBox => {
      const o = (r ?? {}) as Record<string, unknown>;
      return typeof o.name === 'string' && o.name.length > 0;
    })
    .map((r) => ({
      name: r.name,
      isDefault: r.isDefault === true,
      disabled: r.disabled === true,
      autoDisabled: r.autoDisabled === true,
      count: Number.isFinite(r.count) ? r.count : 0,
      renameable: r.renameable !== false,
      deletable: r.deletable !== false,
      bindable: r.bindable !== false,
      siteId: typeof r.siteId === 'string' ? r.siteId : '',
      siteName: typeof r.siteName === 'string' ? r.siteName : '',
      projectId: typeof r.projectId === 'string' ? r.projectId : '',
      projectName: typeof r.projectName === 'string' ? r.projectName : '',
      sortOrder: Number.isFinite(r.sortOrder) ? r.sortOrder : 0,
    }));
  if (rows.length) {
    boxDetail = new Map(rows.map((b) => [b.name, b]));
    lastBoxDetailsJson = JSON.stringify(rows);
  }
}

async function loadBoxes(): Promise<void> {
  const stored = await chrome.storage.local.get([
    LOCAL_KEYS.boxList,
    LOCAL_KEYS.defaultBox,
    LOCAL_KEYS.disabledBoxes,
    LOCAL_KEYS.boxDetails,
  ]);
  restoreBoxDetailCache(stored[LOCAL_KEYS.boxDetails]);
  const remembered = (stored[LOCAL_KEYS.boxList] as string[] | undefined) ?? [];
  defaultBox = ((stored[LOCAL_KEYS.defaultBox] as string | undefined) ?? '').trim() || DEFAULT_BOX_FALLBACK;
  disabledBoxes = (stored[LOCAL_KEYS.disabledBoxes] as string[] | undefined) ?? [];
  const fromAccounts = browserAccounts.map((a) => boxOf(a));
  boxes = [...new Set([defaultBox, ...remembered.filter((b) => b !== defaultBox), ...fromAccounts])];
  setStat('stat-boxes', boxes.length);
  await reconcileBoxesWithCloud();
}

// 用云端名单校正本地盒子
async function reconcileBoxesWithCloud(): Promise<void> {
  // 拉云端盒子名单
  const res = await send({ kind: 'par.boxes' }).catch(() => null);
  const truth = res && res.kind === 'par.boxes' && res.result.ok ? res.result.data : null;

  // 校验盒子载荷版本与形状
  const cloudBoxes = Array.isArray(truth?.boxes) ? truth.boxes : null;
  if (truth && !cloudBoxes) {
    log.warn('par.boxes 的载荷里没有 boxes 数组 —— 多半是「页面已更新、扩展没重新加载」'
      + '造成的版本错配。本轮按"没拿到"处理（盒子保持本地那份）；'
      + `请在 ${extensionsPageText()} 点「重新加载」把两半对齐。`);
  }

  //   永远验不到（本脚本的第一版正是因此只能 SKIP）。
  const cloudNames = cloudBoxes?.map((b) => b.name) ?? [];
  const out = reconcileBoxes({
    remembered: boxes.filter((b) => b !== defaultBox),
    fromAccounts: browserAccounts.map((a) => boxOf(a)),
    cloudNames,
    defaultBox,
  });

  const patch: Record<string, unknown> = {};

  if (cloudBoxes) {
    boxDetail = new Map(cloudBoxes.map((b) => [b.name, b]));
    // 盒子详情只读副本指纹
    const detailJson = JSON.stringify(cloudBoxes);
    if (detailJson !== lastBoxDetailsJson) {
      lastBoxDetailsJson = detailJson;
      patch[LOCAL_KEYS.boxDetails] = cloudBoxes;
    }

    // 读云端默认盒名
    const cloudDefault = String(truth?.default ?? '').trim();
    if (cloudDefault && cloudDefault !== defaultBox) {
      defaultBox = cloudDefault;
      patch[LOCAL_KEYS.defaultBox] = cloudDefault;
    }

    //    否则会出现"服务端说启用、扩展判禁用"这第三套口径。
    const cloudDisabled = cloudBoxes.filter((b) => b.disabled).map((b) => b.name).sort();
    const localDisabled = [...disabledBoxes].sort();
    if (cloudDisabled.join('\u0000') !== localDisabled.join('\u0000')) {
      disabledBoxes = cloudDisabled;
      patch[LOCAL_KEYS.disabledBoxes] = cloudDisabled;
    }
  }

  if (out.changed) {
    boxes = out.boxes;
    setStat('stat-boxes', boxes.length);
    //   账号在用的名字由账号数据自己表达 —— 别让它们互相污染。
    const used = new Set(browserAccounts.map((a) => boxOf(a)));
    patch[LOCAL_KEYS.boxList] = boxes.filter((b) => b !== defaultBox && !used.has(b));
  }

  if (cloudBoxes) {
    const cloudOrder = [...new Set(cloudBoxes.map((b) => b.name))];
    const known = new Set(cloudOrder);
    boxes = [...cloudOrder, ...boxes.filter((b) => !known.has(b))];
    if (!boxes.includes(defaultBox)) {
      boxes.push(defaultBox);
    }
    setStat('stat-boxes', boxes.length);
    const used = new Set(browserAccounts.map((a) => boxOf(a)));
    patch[LOCAL_KEYS.boxList] = boxes.filter((b) => b !== defaultBox && !used.has(b));
  }

  if (Object.keys(patch).length) {
    await chrome.storage.local.set(patch);
  }
}

async function saveBoxes(): Promise<void> {
  await chrome.storage.local.set({ [LOCAL_KEYS.boxList]: boxes.filter((b) => b !== defaultBox) });
}

async function saveDisabled(): Promise<void> {
  await chrome.storage.local.set({ [LOCAL_KEYS.disabledBoxes]: disabledBoxes });
}

// 判断盒子是否被云端禁用
function isBoxDisabled(name: string): boolean {
  return disabledBoxes.includes(name);
}

function selectProjectFilter(key: string): void {
  if (currentProject === key) {
    return;
  }
  currentProject = key;
  currentBox = boxesOfProject(key)[0] ?? '';
  lastListKey = '';
  lastChipsKey = '';
  lastProjectChipsKey = '';
  lastHostOptions = '';
  lastBoxOptions = '';
  renderProjectChips();
  renderBoxChips();
  renderBrowserAccounts();
  void fillBoxOptions();
  void fillSiteOptions();
}

function renderProjectChips(): void {
  const keys = orderedProjectKeys();
  const entries = projects.map((p) => [p.id, p.name, accountCountOfProject(p.id)] as const);
  const un = accountCountOfProject('未归属');
  const key = JSON.stringify([currentProject, keys, entries, un, browserAccounts.length, boxes.length]);
  if (key === lastProjectChipsKey) {
    return;
  }
  lastProjectChipsKey = key;
  projectChipsEl.innerHTML = '';
  const label = document.createElement('span');
  label.className = 'chips-label';
  label.textContent = '项目';
  projectChipsEl.append(label);

  const addChip = (id: string, text: string, count: number): void => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'chip' + (currentProject === id ? ' active' : '');
    const name = document.createElement('span');
    name.textContent = text;
    const n = document.createElement('span');
    n.className = 'chip-n';
    n.textContent = String(count);
    chip.append(name, n);
    chip.addEventListener('click', () => selectProjectFilter(id));
    projectChipsEl.append(chip);
  };
  for (const [id, name, count] of entries) {
    addChip(id, name, count);
  }
  if (keys.includes('未归属')) {
    addChip('未归属', '未归属', un);
  }
}

function renderBoxChips(): void {
  setStat('stat-boxes', boxes.length);
  const visible = boxesOfProject(currentProject);
  if (!visible.includes(currentBox)) {
    currentBox = visible[0] ?? '';
  }
  const key = JSON.stringify([
    currentProject,
    visible,
    currentBox,
    browserAccounts.map((a) => [boxOf(a), projectKeyOfAccount(a)]),
    boxes.map((name) => [name, boxDetail.get(name)?.count ?? null, boxDetail.get(name)?.projectId ?? '']),
    batchMode,
  ]);
  if (key === lastChipsKey) {
    return;
  }
  lastChipsKey = key;
  boxChipsEl.innerHTML = '';
  const label = document.createElement('span');
  label.className = 'chips-label';
  label.textContent = '盒子';
  boxChipsEl.append(label);

  const countOf = (name: string) => {
    const d = boxDetail.get(name);
    return d && Number.isFinite(d.count)
      ? d.count
      : browserAccounts.filter((a) => boxOf(a) === name).length;
  };

  for (const name of visible) {
    const off = isBoxDisabled(name);
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'chip' + (currentBox === name ? ' active' : '') + (off ? ' chip-off' : '');
    const nameEl = document.createElement('span');
    nameEl.textContent = name;
    const n = document.createElement('span');
    n.className = 'chip-n';
    n.textContent = String(countOf(name));
    chip.append(nameEl, n);
    const d = boxDetail.get(name);
    chip.title = d
      ? [name, projectLabelOfBox(name), d.isDefault ? '默认盒子' : '', off ? '已禁用（轮盘跳过）' : '',
          d.siteName ? `关联站点：${d.siteName}` : ''].filter(Boolean).join(' · ')
      : name;
    chip.addEventListener('click', () => {
      currentBox = name;
      lastListKey = '';
      renderBoxChips();
      renderBrowserAccounts();
      void fillBoxOptions();
    });
    boxChipsEl.append(chip);
  }
}

// 新建盒子并写云端
async function createBoxFromForm(): Promise<void> {
  const name = bNameInput.value.trim();
  if (!name) {
    alert('请填盒子名称。');
    bNameInput.focus();
    return;
  }
  const projectId = bProjectSelect.value;
  if (!projectId) {
    alert('请先选择归属项目；还没有项目时，请先到「项目管理」新建项目。');
    return;
  }
  const res = await send({ kind: 'par.createBox', name, projectId });
  if (!(res.kind === 'par.createBox' && res.result.ok)) {
    alert(`新建失败：${res.kind === 'par.createBox' && !res.result.ok ? res.result.error : '无响应'}`);
    return;
  }
  const created = res.result.data.name;
  bNameInput.value = '';
  closeNewBoxModal();
  const siteId = bSiteSelect.value;
  if (siteId) {
    const bind = await send({ kind: 'par.bindBoxSite', name: created, siteId });
    if (!(bind.kind === 'par.bindBoxSite' && bind.result.ok)) {
      const why = bind.kind === 'par.bindBoxSite' && !bind.result.ok ? bind.result.error : '无响应';
      alert(`盒子「${created}」已创建，但关联站点失败：${why}`);
    }
  }
  lastChipsKey = '';
  lastProjectChipsKey = '';
  lastBoxOptions = '';
  lastLedgerKey = '';
  expandedBoxProjects.add(projectId);
  currentProject = projectId;
  currentBox = created;
  await refreshAll();
}

// 渲染盒子管理台账
function renderBoxLedger(): void {
  const key = JSON.stringify([
    boxes,
    projects.map((p) => [p.id, p.name, p.sortOrder]),
    [...boxDetail.entries()].map(([k, v]) => [
      k, v.disabled, v.siteId, v.siteName, v.count, v.isDefault, v.projectId, v.projectName, v.sortOrder,
    ]),
    disabledBoxes,
  ]);
  if (key === lastLedgerKey) {
    return;
  }
  lastLedgerKey = key;
  boxListEl.innerHTML = '';

  if (!boxes.length) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = '还没有盒子。';
    boxListEl.append(li);
    return;
  }

  const ordered = projects.slice().sort((a, b) => a.sortOrder - b.sortOrder);
  const groups: Array<{ key: string; name: string; index: number }> = ordered.map((p, i) => ({
    key: p.id, name: p.name, index: i + 1,
  }));
  if (boxesOfProject('未归属').length) {
    groups.push({ key: '未归属', name: '未归属', index: 0 });
  }
  const visibleProjectIds = groups
    .filter((g) => g.key !== '未归属' && boxesOfProject(g.key).length > 0)
    .map((g) => g.key);
  for (const group of groups) {
    const names = boxesOfProject(group.key);
    const projectIds = projects.slice().sort((a, b) => a.sortOrder - b.sortOrder).map((p) => p.id);
    const shiftProject = (dir: -1 | 1): string[] | null => {
      const visibleNext = moveByKey(visibleProjectIds, group.key, dir);
      if (!visibleNext) {
        return null;
      }
      let cursor = 0;
      return projectIds.map((id) => (visibleProjectIds.includes(id) ? visibleNext[cursor++] : id));
    };
    if (!names.length) {
      continue;
    }
    const isProject = group.key !== '未归属';
    const expanded = expandedBoxProjects.has(group.key);
    const groupEl = document.createElement('li');
    groupEl.className = 'box-group' + (expanded ? ' is-open' : '') + (isProject ? '' : ' is-unassigned');
    groupEl.dataset.projectGroup = group.key;
    const header = document.createElement('div');
    header.className = 'box-group-head';
    header.dataset.projectKey = group.key;
    const listId = isProject ? `box-group-${group.key}` : 'box-group-unassigned';
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'box-group-toggle';
    toggle.title = expanded ? '收起盒子' : '展开盒子';
    toggle.setAttribute('aria-label', `${expanded ? '收起' : '展开'}${group.name}`);
    toggle.setAttribute('aria-expanded', String(expanded));
    toggle.setAttribute('aria-controls', listId);
    toggle.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5"/></svg>';
    header.append(toggle);
    let projectSort: HTMLSpanElement | null = null;
    if (isProject) {
      const grip = sortGrip('拖动项目排序；聚焦后按 ↑ / ↓ 移动');
      grip.dataset.sortRole = 'project';
      grip.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') {
          return;
        }
        const next = shiftProject(e.key === 'ArrowUp' ? -1 : 1);
        if (next) {
          e.preventDefault();
          void commitProjectOrder(next, group.key);
        }
      });
      const moveProject = (dir: -1 | 1): void => {
        const next = shiftProject(dir);
        if (next) {
          void commitProjectOrder(next, group.key);
        }
      };
      const visibleIndex = visibleProjectIds.indexOf(group.key);
      projectSort = projectSortControls(
        grip, moveProject, visibleIndex > 0, visibleIndex < visibleProjectIds.length - 1,
      );
      const badge = document.createElement('span');
      badge.className = 'box-group-index';
      badge.textContent = `项目 ${String(group.index).padStart(2, '0')}`;
      header.append(badge);
    } else {
      const badge = document.createElement('span');
      badge.className = 'box-group-index';
      badge.textContent = '未归属';
      header.append(badge);
    }
    const title = document.createElement('span');
    title.className = 'box-group-name';
    title.textContent = group.name;
    const meta = document.createElement('span');
    meta.className = 'box-group-meta';
    meta.textContent = `${names.length} 个盒子 · ${accountCountOfProject(group.key)} 个账号`;
    header.append(...(isProject ? [title, meta] : [meta]));
    if (projectSort) {
      header.append(projectSort);
    } else {
      const fixed = document.createElement('span');
      fixed.className = 'box-group-fixed';
      fixed.textContent = '固定末尾';
      header.append(fixed);
    }
    const setExpanded = (open: boolean): void => {
      if (open) {
        expandedBoxProjects.add(group.key);
      } else {
        expandedBoxProjects.delete(group.key);
      }
      groupEl.classList.toggle('is-open', open);
      groupBody.hidden = !open;
      toggle.title = open ? '收起盒子' : '展开盒子';
      toggle.setAttribute('aria-label', `${open ? '收起' : '展开'}${group.name}`);
      toggle.setAttribute('aria-expanded', String(open));
    };
    toggle.addEventListener('click', () => setExpanded(!expandedBoxProjects.has(group.key)));
    header.addEventListener('click', (e) => {
      const target = e.target;
      if (target instanceof Element && target.closest('button, a, input, select, textarea, label, .project-sort')) {
        return;
      }
      setExpanded(!expandedBoxProjects.has(group.key));
    });
    const groupBody = document.createElement('div');
    groupBody.className = 'box-group-body';
    groupBody.hidden = !expanded;
    const listHead = document.createElement('div');
    listHead.className = 'box-group-list-head';
    const listTitle = document.createElement('span');
    listTitle.className = 'box-group-list-title';
    listTitle.textContent = isProject ? '本项目盒子' : '未归属盒子';
    const listCount = document.createElement('span');
    listCount.className = 'box-group-list-count';
    listCount.textContent = String(names.length);
    const listHint = document.createElement('span');
    listHint.className = 'box-group-list-hint';
    listHint.textContent = isProject ? '拖动左侧手柄调整盒内顺序' : '';
    listHead.append(listTitle, listCount, listHint);
    const groupList = document.createElement('ul');
    groupList.className = 'box-group-list plain';
    groupList.id = listId;

    for (const [index, name] of names.entries()) {
      const d = boxDetail.get(name);
      const off = isBoxDisabled(name);
      const li = document.createElement('li');
      li.className = 'site-card';
      li.dataset.box = name;
      li.dataset.projectKey = group.key;
      li.draggable = false;

      const head = document.createElement('div');
      head.className = 'site-card-head';
      const grip = sortGrip('拖动排序；聚焦后按 ↑ / ↓ 移动');
      grip.dataset.sortRole = 'box';
      grip.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') {
          return;
        }
        const next = moveByKey(names, name, e.key === 'ArrowUp' ? -1 : 1);
        if (next) {
          e.preventDefault();
          void commitBoxOrder(group.key, next, name);
        }
      });
      const moveBox = (dir: -1 | 1): void => {
        const next = moveByKey(names, name, dir);
        if (next) {
          void commitBoxOrder(group.key, next, name);
        }
      };
      head.append(sortControls(grip, moveBox, index > 0, index < names.length - 1));
      const order = document.createElement('span');
      order.className = 'box-order';
      order.textContent = String(index + 1).padStart(2, '0');
      head.append(order);
      const alias = document.createElement('div');
      alias.className = 'site-card-name';
      alias.textContent = name;
      head.append(alias);
      if (d?.isDefault) {
        const tag = document.createElement('span');
        tag.className = 'site-card-off';
        tag.textContent = '默认';
        tag.title = '默认盒子：未归盒账号的归宿。';
        head.append(tag);
      }
      if (off) {
        const tag = document.createElement('span');
        tag.className = 'site-card-off';
        tag.textContent = d?.autoDisabled ? '自动禁用' : '已禁用';
        tag.title = d?.autoDisabled ? '默认盒为空时自动跳过' : '轮盘跳过这个盒子';
        head.append(tag);
      }

      const domain = document.createElement('div');
      domain.className = 'site-card-domain';
      if (d) {
        domain.textContent = d.siteId
          ? `关联站点：${d.siteName || d.siteId}`
          : (d.bindable ? '未关联站点' : '不参与站点关联');
      } else {
        domain.hidden = true;
      }

      const count = document.createElement('div');
      count.className = 'site-card-count';
      const accountCount = d ? d.count : browserAccounts.filter((a) => boxOf(a) === name).length;
      const n = document.createElement('b');
      n.textContent = String(accountCount);
      const unit = document.createElement('span');
      unit.textContent = '个账号';
      count.append(n, unit);

      const actions = document.createElement('div');
      actions.className = 'site-actions';
      if (!d) {
        // 没有云端详情时只展示，不提供会失败的按钮。
      } else if (d.isDefault) {
        const fixed = document.createElement('span');
        fixed.className = 'muted';
        fixed.textContent = '固定';
        fixed.title = '默认盒不能改名 / 删除 / 禁用，也不参与站点关联';
        actions.append(fixed);
      } else {
        if (d.renameable) {
          const btn = document.createElement('button');
          btn.className = 'btn-ghost btn-sm';
          btn.type = 'button';
          btn.textContent = '改名';
          btn.addEventListener('click', () => void renameBoxFlow(name));
          actions.append(btn);
        }
        {
          const btn = document.createElement('button');
          btn.className = 'btn-ghost btn-sm';
          btn.type = 'button';
          btn.textContent = off ? '启用' : '禁用';
          btn.title = off ? '恢复轮盘切换' : '轮盘跳过这个盒子';
          btn.addEventListener('click', () => void toggleBoxFlow(name));
          actions.append(btn);
        }
        if (d.bindable) {
          const btn = document.createElement('button');
          btn.className = 'btn-ghost btn-sm';
          btn.type = 'button';
          btn.textContent = d.siteId ? '改绑' : '关联站点';
          btn.title = '把这个盒子关联到一个站点（一个盒子只绑一个）';
          btn.addEventListener('click', () => void bindSitePicker(name));
          actions.append(btn);
          if (d.siteId) {
            const un = document.createElement('button');
            un.className = 'btn-ghost btn-sm';
            un.type = 'button';
            un.textContent = '解除关联';
            un.addEventListener('click', () => void bindBoxSiteFlow(name, ''));
            actions.append(un);
          }
        }
        if (d.deletable) {
          const btn = document.createElement('button');
          btn.className = 'btn-ghost btn-sm box-delete-trigger';
          btn.type = 'button';
          btn.textContent = '删除';
          btn.title = '删除盒子…';
          btn.setAttribute('aria-expanded', 'false');
          actions.append(btn);
        }
      }

      li.append(head, domain, count, actions);

      if (d?.deletable) {
        const danger = document.createElement('div');
        danger.className = 'site-card-danger hidden';
        if (accountCount > 0) {
          const label = document.createElement('label');
          label.className = 'check-row site-card-delete-check';
          const cb = document.createElement('input');
          cb.type = 'checkbox';
          cb.checked = deleteBoxAccounts.has(name);
          cb.addEventListener('change', () => {
            if (cb.checked) {
              deleteBoxAccounts.add(name);
            } else {
              deleteBoxAccounts.delete(name);
            }
          });
          const text = document.createElement('span');
          text.textContent = `同时删除盒内 ${accountCount} 个账号`;
          label.append(cb, text);
          danger.append(label);
        }
        const del = document.createElement('button');
        del.className = 'btn-danger btn-sm';
        del.type = 'button';
        del.textContent = '删除盒子';
        del.addEventListener('click', () => void removeBoxFlow(name));
        danger.append(del);
        li.append(danger);
        const trigger = actions.querySelector<HTMLButtonElement>('.box-delete-trigger');
        trigger?.addEventListener('click', () => {
          danger.classList.toggle('hidden');
          const open = !danger.classList.contains('hidden');
          trigger.setAttribute('aria-expanded', String(open));
          trigger.textContent = open ? '收起' : '删除';
        });
      }

      groupList.append(li);
    }
    groupBody.append(listHead, groupList);
    groupEl.append(header, groupBody);
    boxListEl.append(groupEl);
  }
}

// 选择要关联的站点
function bindSitePicker(name: string): void {
  const usable = cloudSites;
  if (!usable.length) {
    alert('还没有可关联的站点 —— 先在「项目管理」里添加一个站点。');
    return;
  }
  const cur = boxDetail.get(name)?.siteId ?? '';
  siteModalTitle.textContent = `关联站点 · ${name}`;
  siteModalDesc.textContent = cur
    ? `当前关联：${boxDetail.get(name)?.siteName || cur}。选择另一个站点即可改绑。`
    : '选择一个站点。一个盒子只能关联一个站点。';
  siteModalList.innerHTML = '';
  for (const site of usable) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'box-option' + (site.id === cur ? ' active' : '');
    row.dataset.siteId = site.id;
    const label = document.createElement('span');
    label.textContent = `${site.displayName}（${site.host}）`;
    row.append(label);
    row.addEventListener('click', () => {
      hideSiteModal();
      void bindBoxSiteFlow(name, site.id);
    });
    siteModalList.append(row);
  }
  siteModal.classList.remove('hidden');
}

function hideSiteModal(): void {
  siteModal.classList.add('hidden');
}

siteModalCancel.addEventListener('click', hideSiteModal);
siteModal.addEventListener('click', (e) => {
  if (e.target === siteModal) {
    hideSiteModal();
  }
});

// 填新建盒子表单的站点下拉
function fillBoxSiteOptions(): void {
  const projectId = bProjectSelect.value;
  const usable = cloudSites.filter((s) => s.projectId === projectId);
  const key = `${projectId}|${usable.map((s) => `${s.id}:${s.displayName}`).join('|')}`;
  if (key === lastBoxSiteKey) {
    return;
  }
  lastBoxSiteKey = key;
  const keep = bSiteSelect.value;
  bSiteSelect.innerHTML = '';
  const none = document.createElement('option');
  none.value = '';
  none.textContent = '不关联站点';
  bSiteSelect.append(none);
  for (const s of usable) {
    const op = document.createElement('option');
    op.value = s.id;
    op.textContent = s.displayName;
    bSiteSelect.append(op);
  }
  if (keep && usable.some((s) => s.id === keep)) {
    bSiteSelect.value = keep;
  }
}

function openNewBoxModal(): void {
  lastBoxSiteKey = '';
  fillBoxProjectOptions();
  if (currentProject !== '未归属' && projects.some((p) => p.id === currentProject)) {
    bProjectSelect.value = currentProject;
  }
  fillBoxSiteOptions();
  newBoxModal.classList.remove('hidden');
  requestAnimationFrame(() => bNameInput.focus());
}

function closeNewBoxModal(): void {
  newBoxModal.classList.add('hidden');
}

newBoxBtn.addEventListener('click', openNewBoxModal);
newBoxClose.addEventListener('click', closeNewBoxModal);
newBoxCancel.addEventListener('click', closeNewBoxModal);
newBoxModal.addEventListener('click', (e) => {
  if (e.target === newBoxModal) {
    closeNewBoxModal();
  }
});

// 禁用/启用盒子（写云端）
async function toggleBoxFlow(name: string): Promise<void> {
  const res = await send({ kind: 'par.toggleBox', name });
  if (!(res.kind === 'par.toggleBox' && res.result.ok)) {
    alert(`切换失败：${res.kind === 'par.toggleBox' && !res.result.ok ? res.result.error : '无响应'}`);
    return;
  }
  lastChipsKey = '';
  lastBoxOptions = '';
  lastListKey = '';
  await refreshAll();
}

// 关联/解除关联站点
async function bindBoxSiteFlow(name: string, siteId: string): Promise<void> {
  const res = await send({ kind: 'par.bindBoxSite', name, siteId });
  if (!(res.kind === 'par.bindBoxSite' && res.result.ok)) {
    alert(`关联失败：${res.kind === 'par.bindBoxSite' && !res.result.ok ? res.result.error : '无响应'}`);
    return;
  }
  await refreshAll();
}

async function renameBoxFlow(from: string): Promise<void> {
  if (from === defaultBox || boxDetail.get(from)?.isDefault) {
    alert('默认盒子不能改名 —— 它是固定的默认盒（只能往里面放账号）。');
    return;
  }
  const input = prompt(`重命名盒子「${from}」（盒内账号随迁）`, from);
  const to = input?.trim();
  if (!to || to === from) {
    return;
  }
  if (boxes.includes(to) && !confirm(`盒子「${to}」已存在，将把「${from}」中的账号并入其中。继续？`)) {
    return;
  }
  const res = await send({ kind: 'par.renameBox', from, to });
  if (!(res.kind === 'par.renameBox' && res.result.ok)) {
    alert(`重命名失败：${res.kind === 'par.renameBox' && !res.result.ok ? res.result.error : '无响应'}`);
    return;
  }
  if (currentBox === from) {
    currentBox = to;
  }
  lastChipsKey = '';
  lastBoxOptions = '';
  lastListKey = '';
  await refreshAll();
}

// 删除盒子（可连带删账号）
async function removeBoxFlow(name: string): Promise<void> {
  if (name === defaultBox) {
    return;
  }
  const victims = browserAccounts.filter((a) => boxOf(a) === name);
  const deleteAccounts = victims.length > 0 && deleteBoxAccounts.has(name);
  const consequence =
    victims.length === 0
      ? '盒内没有账号。'
      : deleteAccounts
        ? `将同时删除盒内 ${victims.length} 个账号（关闭其页签）。`
        : `盒内 ${victims.length} 个账号将移入「${defaultBox}」。`;
  if (!confirm(`删除盒子「${name}」？\n\n${consequence}\n\n此操作不可撤销。`)) {
    return;
  }
  if (deleteAccounts) {
    let failed = 0;
    for (const a of victims) {
      const res = await send({ kind: 'par.delete', id: a.id });
      if (!(res.kind === 'par.delete' && res.result.ok)) {
        failed++;
      }
    }
    if (failed) {
      alert(`有 ${failed} 个账号删除失败，盒子已保留，请重试。`);
      return;
    }
  }
  const res = await send({ kind: 'par.deleteBox', name });
  if (!(res.kind === 'par.deleteBox' && res.result.ok)) {
    alert(`删除盒子失败：${res.kind === 'par.deleteBox' && !res.result.ok ? res.result.error : '无响应'}`);
    await refreshAll();
    return;
  }
  deleteBoxAccounts.delete(name);
  boxes = boxes.filter((b) => b !== name);
  disabledBoxes = disabledBoxes.filter((b) => b !== name);
  await saveBoxes();
  await saveDisabled();
  if (currentBox === name) {
    currentBox = defaultBox;
  }
  lastChipsKey = '';
  lastBoxOptions = '';
  lastListKey = '';
  await refreshAll();
}

dataExportBtn.addEventListener('click', () => {
  void (async () => {
    // 导出备份
    const res = await send({ kind: 'data.export' });
    if (!(res.kind === 'data.export' && res.result.ok)) {
      alert(`导出失败：${res.kind === 'data.export' && !res.result.ok ? res.result.error : '无响应'}`);
      return;
    }
    const blob = new Blob([JSON.stringify(res.result.data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `akso-pass-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 5000);
  })();
});

dataImportBtn.addEventListener('click', () => dataImportFile.click());

dataImportFile.addEventListener('change', () => {
  void (async () => {
    const file = dataImportFile.files?.[0];
    dataImportFile.value = ''; // 允许重复选择同一文件
    if (!file) {
      return;
    }
    let backup: DataBackup;
    try {
      backup = JSON.parse(await file.text()) as DataBackup;
    } catch {
      alert('文件不是有效的 JSON。');
      return;
    }
    if (backup?.format !== 'quicklogin-backup' || backup.version !== 1) {
      alert('不是 Akso Pass 备份文件（格式版本不符）。');
      return;
    }
    const total = backup.accounts?.length ?? 0;
    if (!confirm(`导入备份：${total} 个账号、${backup.sites?.length ?? 0} 个授权站点。\n同站同名的账号将跳过，盒子配置以备份为准。继续？`)) {
      return;
    }
    // 先要 host 授权再导入
    const hosts = (backup.sites ?? []).map((h) => String(h).trim().toLowerCase()).filter(Boolean);
    let granted = hosts.length === 0;
    if (hosts.length) {
      try {
        granted = await chrome.permissions.request({ origins: hosts.map((h) => `*://${h}/*`) });
      } catch {
        granted = false;
      }
      if (granted) {
        try {
          const stored = await chrome.storage.local.get(LOCAL_KEYS.siteGrants);
          const grants = (stored[LOCAL_KEYS.siteGrants] as Array<{ host: string; grantedAt: number }> | undefined) ?? [];
          const known = new Set(grants.map((g) => g.host.toLowerCase()));
          const now = Date.now();
          for (const h of hosts) {
            if (!known.has(h)) {
              grants.push({ host: h, grantedAt: now });
            }
          }
          await chrome.storage.local.set({ [LOCAL_KEYS.siteGrants]: grants });
        } catch {
          // 清单写入失败不影响已获得的浏览器权限
        }
      }
    }
    const res = await send({ kind: 'data.import', data: backup });
    if (!(res.kind === 'data.import' && res.result.ok)) {
      alert(`导入失败：${res.kind === 'data.import' && !res.result.ok ? res.result.error : '无响应'}`);
      return;
    }
    await send({ kind: 'par.grantChanged' });
    const { created, skipped } = res.result.data;
    alert(
      `导入完成：新建 ${created} 个账号，跳过 ${skipped} 个。` +
        (hosts.length && !granted
          ? '\n注意：有站点的浏览器权限还没就位，那些账号会显示「需要重新打开」——'
            + '打开一次账号即可（届时会自动补齐）。'
          : ''),
    );
    lastChipsKey = '';
    lastBoxOptions = '';
    lastListKey = '';
    await refreshAll();
  })();
});

function syncBatchBar(): void {
  selCount.textContent = String(selectedIds.size);
  batchBar.classList.toggle('hidden', !batchMode);
}

batchToggle.addEventListener('click', () => {
  batchMode = !batchMode;
  batchToggle.textContent = batchMode ? '退出批量' : '批量管理';
  if (!batchMode) {
    selectedIds.clear();
  }
  // 强制重绘：卡片上的勾选框随批量模式增删（进入/退出都要）
  lastListKey = '';
  renderBrowserAccounts();
  syncBatchBar();
  lastChipsKey = '';
  renderBoxChips();
});

selClear.addEventListener('click', () => {
  selectedIds.clear();
  lastListKey = '';
  renderBrowserAccounts();
  syncBatchBar();
});

selMove.addEventListener('click', () => {
  if (!selectedIds.size) {
    return;
  }
  openBoxChooser([...selectedIds]);
});

selDelete.addEventListener('click', () => {
  if (!selectedIds.size) {
    return;
  }
  const names = browserAccounts
    .filter((a) => selectedIds.has(a.id))
    .map((a) => a.tabName || a.username);
  const shown = names.slice(0, 8).join('、') + (names.length > 8 ? ` …等共 ${names.length} 个` : '');
  //   用户没有机会在按下之前发现自己多勾了一个。
  if (!confirm(`删除选中的 ${selectedIds.size} 个账号？\n\n${shown}\n\n`
    + '将同时关闭它们的所有并行标签页，且**无法恢复**。')) {
    return;
  }
  void (async () => {
    // 批量删除账号
    const res = await send({ kind: 'par.batchDelete', ids: [...selectedIds] });
    if (res.kind !== 'par.batchDelete' || !res.result.ok || !res.result.data) {
      const err = res.kind === 'par.batchDelete' && !res.result.ok ? res.result.error : '后台未返回结果';
      alert(`批量删除失败：${err}`);
      return;
    }
    if (res.result.data.deleted !== selectedIds.size) {
      // 数量对不上就**如实报**（静默的话用户会以为全删干净了）
      log.warn('批量删除：请求 %d 个，服务端回报删掉 %d 个', selectedIds.size, res.result.data.deleted);
    }
    selectedIds.clear();
    batchMode = false;
    batchToggle.textContent = '批量管理';
    lastListKey = '';
    await refreshAll();
  })();
});

let pendingMoveIds: string[] = [];
let modalPick = DEFAULT_BOX_FALLBACK;

function openBoxChooser(ids: string[]): void {
  if (!ids.length) {
    return;
  }
  pendingMoveIds = ids;
  const first = browserAccounts.find((a) => a.id === ids[0]);
  modalPick = currentBox || (first ? boxOf(first) : DEFAULT_BOX_FALLBACK);
  boxModalNew.value = '';
  renderBoxModalList();
  boxModal.classList.remove('hidden');
}

function renderBoxModalList(): void {
  boxModalList.innerHTML = '';
  const typing = boxModalNew.value.trim();
  for (const name of boxes) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'box-option' + (!typing && modalPick === name ? ' active' : '');
    const label = document.createElement('span');
    label.textContent = name;
    const count = document.createElement('span');
    count.className = 'chip-n';
    count.textContent = String(browserAccounts.filter((a) => boxOf(a) === name).length);
    row.append(label, count);
    row.addEventListener('click', () => {
      modalPick = name;
      boxModalNew.value = '';
      renderBoxModalList();
    });
    boxModalList.append(row);
  }
}

boxModalNew.addEventListener('input', () => {
  const typed = boxModalNew.value.trim();
  if (typed) {
    modalPick = typed; // 输入新盒子名 = 以新名参与选择（确定时自动创建）
    renderBoxModalList();
  } else {
    const first = browserAccounts.find((a) => a.id === pendingMoveIds[0]);
    modalPick = currentBox || (first ? boxOf(first) : DEFAULT_BOX_FALLBACK);
    renderBoxModalList();
  }
});

function hideBoxModal(): void {
  boxModal.classList.add('hidden');
  pendingMoveIds = [];
}

boxModalOk.addEventListener('click', () => {
  void (async () => {
    const target = (boxModalNew.value.trim() || modalPick).trim() || defaultBox;
    const ids = [...pendingMoveIds];
    hideBoxModal();
    if (!ids.length) {
      return;
    }
    for (const id of ids) {
      await send({ kind: 'par.moveBox', id, box: target === defaultBox ? '' : target });
    }
    if (target !== defaultBox && !boxes.includes(target)) {
      boxes.push(target);
      await saveBoxes();
      lastBoxOptions = '';
    }
    if (currentBox !== target) {
      currentBox = target;
      currentProject = projectKeyOfBox(target);
    }
    selectedIds.clear();
    lastChipsKey = '';
    lastListKey = '';
    await refreshAll();
  })();
});

boxModalCancel.addEventListener('click', hideBoxModal);
boxModal.addEventListener('click', (e) => {
  if (e.target === boxModal) {
    hideBoxModal();
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') {
    return;
  }
  if (!addAccountModal.classList.contains('hidden')) {
    closeAddAccountModal();
    return;
  }
  if (!newBoxModal.classList.contains('hidden')) {
    closeNewBoxModal();
    return;
  }
  if (!siteModal.classList.contains('hidden')) {
    hideSiteModal();
    return;
  }
  if (!boxModal.classList.contains('hidden')) {
    hideBoxModal();
    return;
  }
  if (!sourceHelpPop.classList.contains('hidden')) {
    setHelpOpen(false);
  }
});

type AddAccountMode = 'form' | 'import' | 'excel';

function openAddAccountModal(mode: AddAccountMode = 'form'): void {
  addAccountModal.classList.remove('hidden');
  importPanel.classList.toggle('hidden', mode !== 'import');
  excelPanel.classList.toggle('hidden', mode !== 'excel');
  void fillSiteOptions();
  void fillBoxOptions();
  if (mode === 'form') {
    window.setTimeout(() => pUsername.focus(), 0);
  }
}

function closeAddAccountModal(): void {
  addAccountModal.classList.add('hidden');
  importPanel.classList.add('hidden');
  excelPanel.classList.add('hidden');
}

addAccountBtn.addEventListener('click', () => openAddAccountModal('form'));
addAccountClose.addEventListener('click', closeAddAccountModal);
addAccountModal.addEventListener('click', (e) => {
  if (e.target === addAccountModal) {
    closeAddAccountModal();
  }
});

importToggle.addEventListener('click', () => {
  openAddAccountModal('import');
});

importCancel.addEventListener('click', () => {
  closeAddAccountModal();
});

interface ImportRow {
  tabName: string;
  username: string;
  password: string;
}

function parseImportText(text: string): ImportRow[] {
  const trimmed = text.trim();
  if (!trimmed) {
    return [];
  }
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (Array.isArray(parsed)) {
      return parsed
        .map((row) => {
          const r = row as Record<string, unknown>;
          return {
            tabName: String(r.tabName ?? r['页签名'] ?? '').trim(),
            username: String(r.username ?? r['账号名'] ?? '').trim(),
            password: String(r.password ?? r['密码'] ?? '').trim(),
          };
        })
        .filter((r) => r.username && r.password);
    }
  } catch {
    // 非 JSON：按 CSV/TSV 行解析
  }
  return trimmed
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const parts = line.split(/[,，\t]/).map((s) => s.trim());
      return { tabName: parts[0] ?? '', username: parts[1] ?? '', password: parts[2] ?? '' };
    })
    .filter((r) => r.username && r.password);
}

importRun.addEventListener('click', () => {
  void (async () => {
    const siteHost = pHostSelect.value;
    if (!siteHost) {
      alert('请先在「项目管理」添加站点。');
      return;
    }
    const box = pBoxSelect.value;
    const rows = parseImportText(importText.value);
    if (!rows.length) {
      alert('没有可导入的行。请检查格式：每行「页签名,账号名,密码」，或 JSON 数组。');
      return;
    }
    let okCount = 0;
    let failCount = 0;
    const scheme = await resolveSchemeForHost(siteHost);
    for (const row of rows) {
      try {
        const res = await send({
          kind: 'par.create',
          siteHost,
          tabName: row.tabName,
          username: row.username,
          password: row.password,
          open: false,
          box,
          scheme,
        });
        if (res.result.ok) {
          okCount += 1;
        } else {
          failCount += 1;
        }
      } catch {
        failCount += 1;
      }
    }
    if (okCount) {
      await chrome.storage.local.set({ [LAST_HOST_KEY]: siteHost });
    }
    importText.value = '';
    importPanel.classList.add('hidden');
    await refreshAll();
    alert(`批量导入完成：成功 ${okCount} 个${failCount ? `，失败 ${failCount} 条（缺账号名或密码）` : ''}。账号已保存到盒子「${box}」，可从列表逐个打开。`);
  })();
});

let excelRows: ValidatedExcelRow[] = [];
let excelImporting = false;
let excelParsed: ParsedExcel | null = null;
const excelStatus = new Map<number, { kind: 'ok' | 'bad'; text: string }>();

function excelSummaryText(): string {
  if (!excelRows.length) {
    return '';
  }
  const bad = excelRows.filter((r) => r.errors.length > 0).length;
  const good = excelRows.length - bad;
  return `共 ${excelRows.length} 行：可导入 ${good} 行，需修正 ${bad} 行。`;
}

function renderExcelPreview(): void {
  excelRowsEl.innerHTML = '';
  for (const row of excelRows) {
    const status = excelStatus.get(row.rowNumber);
    const tr = document.createElement('tr');
    tr.className = row.errors.length ? 'is-bad' : status?.kind === 'ok' ? 'is-ok'
      : status?.kind === 'bad' ? 'is-bad' : '';
    const values = [
      String(row.rowNumber),
      row.normalized.siteName || row.siteName || '—',
      row.siteAddress || row.host || '—',
      row.normalized.username || '—',
      row.normalized.tabName || '—',
      row.boxName || '—',
    ];
    for (const value of values) {
      const td = document.createElement('td');
      td.textContent = value;
      tr.appendChild(td);
    }
    const reason = document.createElement('td');
    reason.className = 'excel-reason';
    if (status) {
      reason.textContent = status.text;
      reason.classList.add(status.kind === 'ok' ? 'excel-ok-text' : 'excel-bad-text');
    } else if (row.errors.length) {
      reason.textContent = row.errors.join('；');
      reason.classList.add('excel-bad-text');
    } else {
      reason.textContent = row.siteKnown ? '可导入（站点已存在）' : '可导入（将新建站点和同名盒子）';
    }
    tr.appendChild(reason);
    excelRowsEl.appendChild(tr);
  }
  const base = excelSummaryText();
  if (base) {
    excelSummary.textContent = base;
    if (excelParsed?.ignoredHeaders.length) {
      excelSummary.textContent += ` 未识别列（已忽略）：${excelParsed.ignoredHeaders.join('、')}。`;
    }
  }
  const hasValid = excelRows.some((r) => !r.errors.length && !excelStatus.has(r.rowNumber));
  excelRun.disabled = excelImporting || !hasValid;
}

function excelErrorText(e: unknown): string {
  return (e instanceof Error ? e.message : String(e)).split('\n')[0].slice(0, 160);
}

async function loadExcelFile(file: File): Promise<void> {
  excelPanel.classList.remove('hidden');
  excelRows = [];
  excelParsed = null;
  excelStatus.clear();
  excelSummary.textContent = '正在解析…';
  excelRun.disabled = true;
  try {
    const parsed = await parseExcelFile(file);
    excelParsed = parsed;
    excelRows = validateExcelRows(parsed.rows, {
      sites: cloudSites,
      accounts: browserAccounts,
    });
    renderExcelPreview();
  } catch (e) {
    excelRows = [];
    excelRowsEl.innerHTML = '';
    excelSummary.textContent = `❌ ${excelErrorText(e)}`;
    excelSummary.classList.add('excel-bad-text');
    excelRun.disabled = true;
    return;
  }
  excelSummary.classList.remove('excel-bad-text');
  renderExcelPreview();
}

async function finishExcelImport(created: number, failed: number): Promise<void> {
  excelImporting = false;
  renderExcelPreview();
  const invalid = excelRows.filter((r) => r.errors.length > 0).length;
  excelSummary.textContent = `导入完成：成功 ${created} 行，失败 ${failed} 行`
    + `${invalid ? `；另有 ${invalid} 行数据有问题，未导入（已标红）` : ''}。`;
  excelSummary.classList.toggle('excel-bad-text', failed > 0);
  await refreshAll();
}

async function runExcelImport(): Promise<void> {
  if (excelImporting) {
    return;
  }
  const candidates = excelRows.filter((r) => !r.errors.length && !excelStatus.has(r.rowNumber));
  if (!candidates.length) {
    return;
  }
  excelImporting = true;
  excelRun.disabled = true;
  renderExcelPreview();

  const markBad = (rows: ValidatedExcelRow[], text: string): void => {
    for (const row of rows) {
      excelStatus.set(row.rowNumber, { kind: 'bad', text: `✗ ${text}` });
    }
  };

  /* ① 先把缺失站点建出来。同一个 host 只建一次。 */
  const knownSites = new Set(cloudSites.map((s) => s.host.toLowerCase()));
  const siteErrors = new Map<string, string>();
  const toCreate = new Map<string, ValidatedExcelRow>();
  for (const row of candidates) {
    if (!row.siteKnown && row.host && !knownSites.has(row.host.toLowerCase()) && !toCreate.has(row.host)) {
      toCreate.set(row.host, row);
    }
  }
  for (const [host, row] of toCreate) {
    const scheme = row.normalized.scheme === 'http' || row.normalized.scheme === 'https'
      ? row.normalized.scheme
      : undefined;
    const res = await send({
      kind: 'par.upsertSite',
      host,
      name: row.normalized.siteName || host,
      createBox: false,
      ...(scheme ? { scheme } : {}),
    }).catch((e: unknown) => ({ kind: 'par.upsertSite' as const, result: { ok: false as const, error: excelErrorText(e) } }));
    if (!(res.kind === 'par.upsertSite' && res.result.ok)) {
      siteErrors.set(host, res.kind === 'par.upsertSite' && !res.result.ok ? res.result.error : '站点创建失败');
    } else {
      knownSites.add(host.toLowerCase());
    }
  }

  // 重拉站点与盒子
  const siteRes = await send({ kind: 'par.sites' }).catch(() => null);
  if (!(siteRes && siteRes.kind === 'par.sites' && siteRes.result.ok && siteRes.result.data)) {
    markBad(candidates, '读取云端站点失败，未创建任何账号');
    await finishExcelImport(0, candidates.length);
    return;
  }
  const siteByHost = new Map(siteRes.result.data.map((s) => [s.host.toLowerCase(), s] as const));
  for (const row of candidates) {
    if (siteErrors.has(row.host)) {
      continue;
    }
    const site = siteByHost.get(row.host.toLowerCase());
    if (!site) {
      siteErrors.set(row.host, '站点创建后仍找不到这条记录');
    }
  }

  const boxRes = await send({ kind: 'par.boxes' }).catch(() => null);
  if (!(boxRes && boxRes.kind === 'par.boxes' && boxRes.result.ok && boxRes.result.data)) {
    markBad(candidates.filter((r) => !siteErrors.has(r.host)), '读取云端盒子失败，未创建任何账号');
    for (const [host, reason] of siteErrors) {
      markBad(candidates.filter((r) => r.host === host), `站点创建失败：${reason}`);
    }
    await finishExcelImport(0, candidates.length);
    return;
  }
  const boxes = boxRes.result.data.boxes;
  const defaultBoxName = boxRes.result.data.default;
  const boxSite = new Map(boxes.map((b) => [b.name, b.siteId] as const));
  const boxErrors = new Map<string, string>();

  /* ③ 每个站点一个同名盒子，并确保盒子关联到该站点。 */
  const hosts = new Set(candidates.map((r) => r.host));
  for (const host of hosts) {
    if (siteErrors.has(host)) {
      continue;
    }
    const site = siteByHost.get(host.toLowerCase());
    if (!site) {
      boxErrors.set(host, '站点记录不存在');
      continue;
    }
    const boxName = site.name.trim() || site.host;
    if (!boxName || boxName.length > 60) {
      boxErrors.set(host, `站点名称「${boxName || '空'}」无法作为盒子名（上限 60）`);
      continue;
    }
    if (boxName === defaultBoxName) {
      boxErrors.set(host, '站点名称不能使用默认盒子名');
      continue;
    }

    const currentSite = boxSite.get(boxName);
    if (currentSite && currentSite !== site.id) {
      boxErrors.set(host, `同名盒子「${boxName}」已关联其他站点`);
      continue;
    }

    if (!boxSite.has(boxName)) {
      const created = await send({ kind: 'par.createBox', name: boxName }).catch(() => null);
      if (!(created && created.kind === 'par.createBox' && created.result.ok)) {
        const why = created && created.kind === 'par.createBox' && !created.result.ok
          ? created.result.error
          : '无响应';
        boxErrors.set(host, `盒子「${boxName}」创建失败：${excelErrorText(why)}`);
        continue;
      }
      boxSite.set(boxName, '');
    }

    if (boxSite.get(boxName) !== site.id) {
      const bound = await send({ kind: 'par.bindBoxSite', name: boxName, siteId: site.id }).catch(() => null);
      if (!(bound && bound.kind === 'par.bindBoxSite' && bound.result.ok)) {
        const why = bound && bound.kind === 'par.bindBoxSite' && !bound.result.ok
          ? bound.result.error
          : '无响应';
        boxErrors.set(host, `盒子「${boxName}」关联站点失败：${excelErrorText(why)}`);
        continue;
      }
      boxSite.set(boxName, site.id);
    }

    for (const row of candidates) {
      if (row.host === host) {
        row.boxName = boxName;
      }
    }
  }

  /* ④站点/盒子都就绪后才建账号；失败逐行记账，不中断其它行。 */
  let created = 0;
  let failed = 0;
  for (const row of candidates) {
    const siteError = siteErrors.get(row.host);
    if (siteError) {
      failed += 1;
      excelStatus.set(row.rowNumber, { kind: 'bad', text: `✗ 站点创建失败：${excelErrorText(siteError)}` });
      continue;
    }
    const boxError = boxErrors.get(row.host);
    if (boxError) {
      failed += 1;
      excelStatus.set(row.rowNumber, { kind: 'bad', text: `✗ ${excelErrorText(boxError)}` });
      continue;
    }
    const scheme = row.normalized.scheme === 'http' || row.normalized.scheme === 'https'
      ? row.normalized.scheme
      : undefined;
    try {
      const res = await send({
        kind: 'par.create',
        siteHost: row.host,
        tabName: row.normalized.tabName,
        username: row.normalized.username,
        password: row.normalized.password,
        open: false,
        box: row.boxName,
        ...(scheme ? { scheme } : {}),
      });
      if (res.kind === 'par.create' && res.result.ok) {
        created += 1;
        excelStatus.set(row.rowNumber, { kind: 'ok', text: '✓ 已创建' });
      } else {
        failed += 1;
        const why = res.kind === 'par.create' && !res.result.ok ? res.result.error : '无响应';
        excelStatus.set(row.rowNumber, { kind: 'bad', text: `✗ 创建失败：${excelErrorText(why)}` });
      }
    } catch (e) {
      failed += 1;
      excelStatus.set(row.rowNumber, { kind: 'bad', text: `✗ 创建失败：${excelErrorText(e)}` });
    }
  }

  if (created) {
    let last: ValidatedExcelRow | undefined;
    for (const r of candidates) {
      if (excelStatus.get(r.rowNumber)?.kind === 'ok') {
        last = r;
      }
    }
    if (last) {
      await chrome.storage.local.set({ [LAST_HOST_KEY]: last.host });
    }
  }
  await finishExcelImport(created, failed);
}

function openExcelPanel(): void {
  openAddAccountModal('excel');
}

excelToggle.addEventListener('click', () => openExcelPanel());
excelPick.addEventListener('click', () => excelFile.click());
excelCancel.addEventListener('click', () => closeAddAccountModal());
excelTemplate.addEventListener('click', () => {
  const url = URL.createObjectURL(buildExcelTemplate());
  const a = document.createElement('a');
  a.href = url;
  a.download = EXCEL_TEMPLATE_FILENAME;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
});
excelFile.addEventListener('change', () => {
  const file = excelFile.files?.[0];
  excelFile.value = ''; // 允许重复选同一个文件
  if (file) {
    void loadExcelFile(file);
  }
});
excelRun.addEventListener('click', () => void runExcelImport());

// 补齐 host 授权的唯一处置点
async function ensureHostPermission(host: string, interactive = true): Promise<boolean> {
  if (!host) {
    return false;
  }
  const pat = patternOfHost(host);
  // 只认用户为该站点关联的精确 origin；不再用全网通配授权兜底。
  const covered = await chrome.permissions.contains({ origins: [pat] }).catch(() => false);
  if (covered) {
    return true;
  }
  if (!interactive) {
    return false;
  }
  return chrome.permissions.request({ origins: [pat] }).catch(() => false);
}

type Scheme = 'http' | 'https';

/**
 * host 的形状：字母数字与 `.-`，可选端口。
 * ★ 与云端 `akso-cloud/src/domain/sites-write.ts` 的 `HOST_RE` **逐字一致** —— 客户端先拦一道，
 *   用户就不用等一次 HTTP 往返才看到「不是有效的域名」。
 * ★ 2026-12-11（用户现场）：中文站点名被填进了地址框。`parseSiteInput` 只剥 `http(s)://` 与
 *   `/path`，中文名会**原样**当 host 返回，于是旧代码 `if (!host)` 那道判据放行，一路走到云端才
 *   400 —— 报错里那句「不是有效的域名：联邦制药本地配置环境」就是这么来的。
 *   ⇒ 判据从这里往下：`send({kind:'par.upsertSite'})` 之前 host 必须过 `SITE_HOST_RE`。
 */
const SITE_HOST_RE = /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:\d{1,5})?$/i;

// 添加站点与编辑站点共用这句提示（改一处就要改另一处）
const SITE_HOST_HINT =
  '地址只填 host：IP 或域名，可带端口、可带 http:// 或 https://；'
  + '不要带中文、空格或路径。\n例如：192.168.59.20、http://192.168.59.20/login';

/** 地址栏内容的校验：null = 通过，否则是给人看的那句话 */
function siteHostError(rawHost: string): string | null {
  const parsed = parseSiteInput(rawHost);
  if (!parsed.host) {
    return '请填写站点地址。';
  }
  if (!SITE_HOST_RE.test(parsed.host)) {
    return `站点地址「${parsed.host}」不是有效的域名或 IP。\n\n${SITE_HOST_HINT}`;
  }
  return null;
}

// 从用户输入解析 host 与 scheme
function parseSiteInput(raw: string): { host: string; scheme?: Scheme } {
  const trimmed = raw.trim();
  const m = trimmed.match(/^(https?):\/\/([^/]+)(\/.*)?$/i);
  if (m) {
    return { host: m[2].toLowerCase(), scheme: m[1].toLowerCase() as Scheme };
  }
  return { host: trimmed.replace(/\/.*$/, '').toLowerCase() };
}

async function readSchemeHint(host: string): Promise<Scheme | undefined> {
  const stored = await chrome.storage.local.get(LOCAL_KEYS.siteSchemes);
  const map = (stored[LOCAL_KEYS.siteSchemes] as Record<string, Scheme> | undefined) ?? {};
  return map[host.toLowerCase()];
}

async function writeSchemeHint(host: string, scheme: Scheme): Promise<void> {
  const stored = await chrome.storage.local.get(LOCAL_KEYS.siteSchemes);
  const map = (stored[LOCAL_KEYS.siteSchemes] as Record<string, Scheme> | undefined) ?? {};
  map[host.toLowerCase()] = scheme;
  await chrome.storage.local.set({ [LOCAL_KEYS.siteSchemes]: map });
}

// 确定站点协议
async function resolveSchemeForHost(host: string): Promise<Scheme | undefined> {
  const hint = await readSchemeHint(host);
  if (hint) {
    return hint;
  }
  const res = await send({ kind: 'par.probeScheme', host }).catch(() => null);
  if (res && res.result.ok && (res.result.data === 'http' || res.result.data === 'https')) {
    return res.result.data;
  }
  return undefined;
}

async function openAccount(id: string, forceNewTab: boolean): Promise<void> {
  const account = browserAccounts.find((x) => x.id === id);
  if (!account) {
    return;
  }
  // 静默补齐 host 授权
  const granted = await ensureHostPermission(account.siteHost);
  if (!granted) {
    log.warn('站点 %s 未取得宿主权限：该页签的隔离与自动填表都不会生效', account.siteHost);
    if (
      !confirm(
        `浏览器没有允许 Akso Pass 访问 ${account.siteHost}。\n\n`
          + '这种情况下**仍然可以打开**这个账号，但：\n'
          + '· 不会隔离它的登录态（可能与其它账号串号）\n'
          + '· 不会自动填充账密\n\n'
          + '要现在打开吗？（也可以在 ' + extensionsPageText()
          + ' 的「网站访问权限」里改成「在所有网站上」）',
      )
    ) {
      return;
    }
  }
  const res = await send({ kind: 'par.open', id, forceNewTab });
  if (!res.result.ok) {
    alert(`打开失败：${res.result.error}`);
    return;
  }
  await refreshAll();
}

async function createAccount(open: boolean): Promise<void> {
  const siteHost = pHostSelect.value;
  if (!siteHost) {
    alert('请先在「项目管理」添加站点，站点下拉才会有可选项。');
    return;
  }
  void ensureHostPermission(siteHost);
  const tabName = pTabName.value.trim();
  const username = pUsername.value.trim();
  const password = pPassword.value;
  if (!username || !password) {
    return;
  }
  const scheme = await resolveSchemeForHost(siteHost);
  const res = await send({
    kind: 'par.create',
    siteHost,
    tabName,
    username,
    password,
    open,
    box: pBoxSelect.value,
    scheme,
  });
  if (!res.result.ok) {
    alert(`添加失败：${res.result.error}`);
    return;
  }
  // 记住本次选择的站点与盒子，下次打开默认选中
  await chrome.storage.local.set({ [LAST_HOST_KEY]: siteHost, [LAST_BOX_KEY]: pBoxSelect.value });
  pTabName.value = '';
  pUsername.value = '';
  pPassword.value = '';
  closeAddAccountModal();
  await refreshAll();
}

parForm.addEventListener('submit', (e) => {
  e.preventDefault();
  void createAccount(true);
});

document.getElementById('add-only')!.addEventListener('click', () => {
  void createAccount(false);
});

function originToHost(origin: string): string | null {
  // 解析通配 origin 模式
  const m = /^(?:\*|https?):\/\/([^/]+)(?:\/.*)?$/.exec(origin);
  if (!m) {
    return null;
  }
  return m[1] === '*' ? null : m[1];
}

function patternOfHost(host: string): string {
  // Chrome 的 match pattern / permissions origin 不接受端口；带端口的站点需按 host 申请，
  // 授权覆盖该 host 的所有端口（与 Chrome 扩展权限模型一致）。
  return `*://${hostNoPort(host)}/*`;
}

// 剥掉 host 里的端口
function hostNoPort(host: string): string {
  const i = host.indexOf(':');
  return (i >= 0 ? host.slice(0, i) : host).trim().toLowerCase();
}

// 判断是否云端域名（剥端口比）
function isCloudHost(host: string): boolean {
  if (!cloudBaseUrl) {
    return false; // 还没拿到云端地址（未登录/离线）⇒ 什么都不排除
  }
  try {
    return hostNoPort(new URL(cloudBaseUrl).host) === hostNoPort(host);
  } catch {
    return false;
  }
}

// 某 host 下的账号（含通配子域）
function accountsOfSite(displayHost: string): BrowserAccount[] {
  const bare = displayHost.replace(/^\*\./, '');
  return browserAccounts.filter((a) => a.siteHost === displayHost || a.siteHost.endsWith(`.${bare}`));
}

// 数某 host 下的账号
function countAccountsFor(displayHost: string): number {
  return accountsOfSite(displayHost).length;
}

// 拉云端站点并渲染
async function loadSites(): Promise<void> {
  await refreshSiteNames();
  await refreshProjects();
  normalizeScopeSelection();

  // 构造站点行
  const rows = buildSiteRows();
  //   （v4.2.2 实测到的"改名后下拉不更新"就是这个形态）。
  const sitesKey = JSON.stringify([
    rows.map((r) => [r.host, r.siteId, r.title, r.count, r.baseUrl, r.note, r.kind, r.projectId, r.projectName]),
    browserAccounts.map((a) => [a.id, a.tabName, a.box ?? '', a.siteHost]),
    projects.map((p) => [p.id, p.name, p.siteCount, p.accountCount]),
  ]);
  if (sitesKey !== lastSitesKey) {
    lastSitesKey = sitesKey;
    renderSiteTree(rows);
    lastHostOptions = ''; // 同一批数据喂着"添加账号"的站点下拉，一起失效
  }

  await purgeLegacyHostLists();
}

// 清理旧版本地名单
async function purgeLegacyHostLists(): Promise<void> {
  const keys = [LOCAL_KEYS.blockedHosts, LOCAL_KEYS.hiddenHosts];
  const stored = await chrome.storage.local.get(keys);
  const stale = keys.filter((k) => {
    const v = stored[k];
    return Array.isArray(v) ? v.length > 0 : v !== undefined;
  });
  if (!stale.length) {
    return;
  }
  await chrome.storage.local.remove(stale);
  log.info('已清理旧版本的本地站点名单（授权不再参与站点管理）：%s', stale.join(', '));
}

// 站点名映射（host→名称）
let siteNames: Record<string, { name: string; displayName: string }> | null = null;

// 云端站点全量（含 id）
let cloudSites: CloudSiteSummary[] = [];

// 项目管理里展开了账号列表的站点（host）
const expandedSiteHosts = new Set<string>();

// 项目管理里折叠起来的项目组（项目 id 或 'ungrouped'）
const collapsedGroupKeys = new Set<string>();

// 云端项目全量（2026-12-14；旧服务端为空数组）
let projects: CloudProjectSummary[] = [];

async function refreshSiteNames(): Promise<boolean> {
  try {
    const res = await send({ kind: 'par.sites' });
    if (res.kind === 'par.sites' && res.result.ok) {
      const rows = res.result.data;
      if (rows === null) {
        return false;
      }
      // 过滤云端站点行
      const usable = (rows ?? []).filter((r) => !isCloudHost(r.host));
      cloudSites = usable;
      siteNames = Object.fromEntries(
        usable.map((r) => [r.host, { name: r.name, displayName: r.displayName }]),
      );
      return true;
    }
  } catch (e) {
    log.warn('拉取站点清单失败（保持上一次的列表，不显示“未同步”）：%s',
      e instanceof Error ? e.message : String(e));
  }
  return false;
}

// 拉项目清单（优先用原子状态里的；没有就单独问一次，旧服务端会返回 null）
async function refreshProjects(): Promise<void> {
  try {
    const res = await send({ kind: 'par.projects' });
    if (res.kind === 'par.projects' && res.result.ok && Array.isArray(res.result.data)) {
      projects = [...res.result.data].sort((a, b) => a.sortOrder - b.sortOrder);
    }
  } catch (e) {
    log.warn('拉取项目清单失败（按未分组渲染）：%s', e instanceof Error ? e.message : String(e));
  }
}

// 站点管理的一行数据
interface SiteRow {
  host: string;
  /** 云端站点 id；空串 = 云端没有这条记录（兜底那一支） */
  siteId: string;
  /** 显示名（主标题）：用户设过名就用名，否则从地址推导 */
  title: string;
  /** 账号数量 */
  count: number;
  baseUrl: string;
  /** 用户备注 */
  note: string;
  /** 站点标记（'' = 未标记） */
  kind: SiteKind | '';
  /** 归属项目 id（'' = 未分组） */
  projectId: string;
  /** 归属项目名（'' = 未分组） */
  projectName: string;
}

// 站点行的唯一构造点
function buildSiteRows(): SiteRow[] {
  const rows: SiteRow[] = [];
  const seen = new Set<string>();
  for (const s of cloudSites) {
    if (!s.host || seen.has(s.host)) {
      continue;
    }
    seen.add(s.host);
    const title = s.displayName?.trim() || s.host;
    rows.push({
      host: s.host,
      siteId: s.id,
      title,
      count: s.accountCount ?? countAccountsFor(s.host),
      baseUrl: s.baseUrl || `https://${s.host}`,
      note: s.note ?? '',
      kind: s.kind ?? '',
      projectId: s.projectId ?? '',
      projectName: s.projectName ?? '',
    });
  }
  for (const a of browserAccounts) {
    const host = a.siteHost;
    if (!host || seen.has(host)) {
      continue;
    }
    seen.add(host);
    rows.push({
      host,
      siteId: '',
      title: siteTitleOf(host).title,
      count: countAccountsFor(host),
      baseUrl: `${a.scheme ?? 'https'}://${host}`,
      note: '',
      kind: '',
      projectId: '',
      projectName: '',
    });
  }
  // 项目用服务端顺序，同项目内按站点名；未分组排最后。
  const projectOrder = new Map(projects.map((p, i) => [p.id, i]));
  const rank = (row: SiteRow): number =>
    (row.projectId ? projectOrder.get(row.projectId) : undefined) ?? projects.length;
  return rows.sort((x, y) =>
    rank(x) - rank(y) || x.title.localeCompare(y.title, 'zh-Hans-CN'));
}

/** 站点在某一行上显示的主标题与副标题 */
function siteTitleOf(host: string): { title: string; sub: string | null } {
  const hit = siteNames?.[host];
  const title = hit?.displayName?.trim() || host;
  return { title, sub: title === host ? null : host };
}

const SITE_KIND_LABELS: Record<SiteKind, string> = {
  cloud: '云端',
  config: '配置',
  verify: '验证',
  prod: '生产',
  other: '其他',
};

// 项目管理里的项目分组
interface ProjectGroup {
  project: CloudProjectSummary | null;
  rows: SiteRow[];
}

// 渲染项目管理：项目卡片组 → 组内站点 → 站点展开的账号
function renderSiteTree(rows: SiteRow[]): void {
  siteTreeEl.innerHTML = '';

  const knownIds = new Set(projects.map((p) => p.id));
  const groups: ProjectGroup[] = projects.map((project) => ({
    project,
    rows: rows.filter((row) => row.projectId === project.id),
  }));
  groups.push({
    project: null,
    rows: rows.filter((row) => !row.projectId || !knownIds.has(row.projectId)),
  });

  for (const group of groups) {
    siteTreeEl.appendChild(renderProjectGroup(group));
  }
}

function renderProjectGroup(group: ProjectGroup): HTMLElement {
  const { project, rows } = group;
  const groupKey = project ? `p:${project.id}` : 'ungrouped';
  const collapsed = collapsedGroupKeys.has(groupKey);
  const section = document.createElement('section');
  section.className = project ? 'project-group' : 'project-group ungrouped-group';
  if (collapsed) {
    section.classList.add('is-collapsed');
  }
  if (project) {
    section.dataset.projectId = project.id;
  }

  const head = document.createElement('div');
  head.className = 'project-head';

  const main = document.createElement('div');
  main.className = 'project-head-main';

  const titleRow = document.createElement('div');
  titleRow.className = 'project-title-row';
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'project-toggle';
  toggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
  toggle.title = collapsed ? '展开项目' : '折叠项目';
  const caret = document.createElement('span');
  caret.className = 'project-caret';
  caret.textContent = collapsed ? '▸' : '▾';
  const nameEl = document.createElement('span');
  nameEl.className = 'project-name';
  nameEl.textContent = project ? project.name : '未分组站点';
  if (project) {
    nameEl.title = project.name;
  }
  const accountCount = rows.reduce((sum, row) => sum + row.count, 0);
  const badge = document.createElement('span');
  badge.className = 'project-badge';
  badge.textContent = `${rows.length} 个站点 · ${accountCount} 个账号`;
  toggle.append(caret, nameEl, badge);
  toggle.addEventListener('click', () => {
    if (collapsedGroupKeys.has(groupKey)) {
      collapsedGroupKeys.delete(groupKey);
    } else {
      collapsedGroupKeys.add(groupKey);
    }
    renderSiteTree(buildSiteRows());
  });
  titleRow.append(toggle);
  main.appendChild(titleRow);
  if (project && project.note) {
    const note = document.createElement('p');
    note.className = 'project-note';
    note.textContent = project.note;
    main.appendChild(note);
  }
  head.appendChild(main);

  const actions = document.createElement('div');
  actions.className = 'project-actions';
  if (project) {
    const editBtn = document.createElement('button');
    editBtn.className = 'btn-ghost btn-sm';
    editBtn.type = 'button';
    editBtn.textContent = '编辑';
    editBtn.title = '修改项目名称与备注';
    editBtn.addEventListener('click', () => openProjectEditor(project));
    const del = document.createElement('button');
    del.className = 'btn-danger btn-sm';
    del.type = 'button';
    del.textContent = '删除';
    del.title = '删除项目会连同它下面的站点、盒子和账号一起删除（需要再输一次 akso-cloud 登录密码）';
    del.addEventListener('click', () => void deleteProjectFlow(project));
    actions.append(editBtn, del);
    head.appendChild(actions);
  }
  section.appendChild(head);

  const list = document.createElement('ul');
  list.className = 'plain site-list project-sites';
  if (!rows.length) {
    const empty = document.createElement('li');
    empty.className = 'project-empty';
    empty.textContent = project ? '还没有站点' : '没有未分组站点';
    list.appendChild(empty);
  } else {
    for (const row of rows) {
      list.appendChild(renderSiteCard(row));
    }
  }
  section.appendChild(list);
  return section;
}

// 渲染站点卡片（沿用 4.8 的卡片 DOM 结构；点账号数就地展开账号）
function renderSiteCard(row: SiteRow): HTMLLIElement {
  const { host, title, count: n } = row;

  const li = document.createElement('li');
  li.className = 'site-card';
  li.dataset.host = host;

  const head = document.createElement('div');
  head.className = 'site-card-head';
  const alias = document.createElement('div');
  alias.className = 'site-card-name';
  alias.textContent = title;
  alias.title = host;
  head.appendChild(alias);

  const domain = document.createElement('div');
  domain.className = 'site-card-domain';
  const urlSpan = document.createElement('span');
  urlSpan.className = 'site-card-url';
  urlSpan.textContent = host;
  domain.appendChild(urlSpan);
  if (row.kind) {
    const kindTag = document.createElement('span');
    kindTag.className = `site-kind kind-${row.kind}`;
    kindTag.textContent = SITE_KIND_LABELS[row.kind];
    domain.appendChild(kindTag);
  }

  const expanded = expandedSiteHosts.has(host);
  const count = document.createElement('button');
  count.className = 'site-card-count site-card-count-btn';
  count.type = 'button';
  count.title = expanded ? '收起这个站点下的账号列表' : '展开这个站点下的账号列表';
  count.setAttribute('aria-expanded', expanded ? 'true' : 'false');
  const num = document.createElement('b');
  num.textContent = String(n);
  const unit = document.createElement('span');
  unit.textContent = '个账号';
  const caret = document.createElement('span');
  caret.className = 'site-card-caret';
  caret.textContent = expanded ? '▾' : '▸';
  count.append(num, unit, caret);
  count.addEventListener('click', () => {
    if (expanded) {
      expandedSiteHosts.delete(host);
    } else {
      expandedSiteHosts.add(host);
    }
    renderSiteTree(buildSiteRows());
  });

  const actions = document.createElement('div');
  actions.className = 'site-actions';

  const editBtn = document.createElement('button');
  editBtn.className = 'btn-ghost btn-sm';
  editBtn.type = 'button';
  editBtn.textContent = '编辑';
  editBtn.title = '修改站点名称、地址、备注、项目与标记（不影响账号绑定的站点记录）';
  editBtn.addEventListener('click', () => openSiteEditor(row));
  actions.appendChild(editBtn);

  const del = document.createElement('button');
  del.className = 'btn-danger btn-sm';
  del.type = 'button';
  del.textContent = '删除';
  del.title = '从站点管理与云端账号库里删掉这个站点（账号绑定在站点上，删站点会一并删掉它的账号）';
  del.addEventListener('click', () => void deleteSiteRow(row));
  actions.appendChild(del);

  li.append(head, domain, count, actions);

  if (expanded) {
    const accountsEl = document.createElement('div');
    accountsEl.className = 'site-accounts';
    const siteAccounts = accountsOfSite(host);
    if (!siteAccounts.length) {
      const empty = document.createElement('div');
      empty.className = 'site-account-empty';
      empty.textContent = '这个站点下还没有账号。';
      accountsEl.appendChild(empty);
    } else {
      for (const a of siteAccounts) {
        const rowEl = document.createElement('div');
        rowEl.className = 'site-account-row';
        const main = document.createElement('div');
        main.className = 'site-account-main';
        const nameEl = document.createElement('div');
        nameEl.className = 'site-account-name';
        nameEl.textContent = a.tabName?.trim() || a.username || '（未命名账号）';
        const subEl = document.createElement('div');
        subEl.className = 'site-account-sub';
        subEl.textContent = `${a.username || '（未知账号）'} · ${boxOf(a)}`;
        main.append(nameEl, subEl);
        const badge = badgeOf(a);
        const badgeEl = document.createElement('span');
        badgeEl.className = `badge ${badge.cls}`;
        badgeEl.textContent = badge.text;
        const openBtn = document.createElement('button');
        openBtn.className = 'btn-ghost btn-sm';
        openBtn.type = 'button';
        openBtn.textContent = a.tabIds.length > 0 ? '聚焦' : '打开';
        openBtn.title = '打开或聚焦这个账号的页签';
        openBtn.addEventListener('click', () => void openAccount(a.id, false));
        rowEl.append(main, badgeEl, openBtn);
        accountsEl.appendChild(rowEl);
      }
    }
    li.appendChild(accountsEl);
  }

  return li;
}

// 新建项目（顶层右上角入口）
function openProjectCreator(): void {
  const card = document.createElement('div');
  card.className = 'modal-card';
  const h = document.createElement('h3');
  h.textContent = '新建项目';
  const form = document.createElement('form');
  form.className = 'form';
  const field = (label: string, input: HTMLElement, hint?: string): HTMLLabelElement => {
    const wrap = document.createElement('label');
    wrap.className = 'field';
    const span = document.createElement('span');
    span.textContent = label;
    wrap.append(span, input);
    if (hint) {
      const small = document.createElement('small');
      small.textContent = hint;
      wrap.appendChild(small);
    }
    return wrap;
  };
  const nameInput = document.createElement('input');
  nameInput.type = 'text';
  nameInput.maxLength = 60;
  nameInput.placeholder = '例如「重庆基地」';
  const noteInput = document.createElement('input');
  noteInput.type = 'text';
  noteInput.maxLength = 500;
  noteInput.placeholder = '备注（可选）';
  form.append(
    field('项目名称', nameInput),
    field('备注', noteInput),
  );
  const actions = document.createElement('div');
  actions.className = 'modal-actions';
  const cancel = document.createElement('button');
  cancel.className = 'btn-ghost';
  cancel.type = 'button';
  cancel.textContent = '取消';
  const save = document.createElement('button');
  save.className = 'btn-primary';
  save.type = 'submit';
  save.textContent = '新建项目';
  actions.append(cancel, save);
  form.append(actions);
  card.append(h, form);
  const overlay = document.createElement('div');
  overlay.className = 'modal';
  overlay.append(card);
  accountModalRoot.append(overlay);
  const close = (): void => {
    overlay.remove();
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      close();
    }
  };
  document.addEventListener('keydown', onKey);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) {
      close();
    }
  });
  cancel.addEventListener('click', close);
  nameInput.focus();
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    void (async () => {
      const name = nameInput.value.trim();
      if (!name) {
        alert('项目名称不能为空。');
        nameInput.focus();
        return;
      }
      save.disabled = true;
      cancel.disabled = true;
      save.textContent = '保存中…';
      const res = await send({ kind: 'par.createProject', name, note: noteInput.value.trim() });
      if (!res.result.ok) {
        save.disabled = false;
        cancel.disabled = false;
        save.textContent = '新建项目';
        alert(`项目没能保存到云端：${res.result.error}`);
        return;
      }
      close();
      projects = [];
      lastSitesKey = '';
      await refreshAll();
      flashBanner(`已新建项目「${name}」。`, 'ok');
    })();
  });
}

newProjectBtn.addEventListener('click', () => openProjectCreator());
newSiteBtn.addEventListener('click', () => openSiteCreator(''));

// 编辑项目
function openProjectEditor(project: CloudProjectSummary): void {
  const originalName = project.name;
  const originalNote = project.note;
  const card = document.createElement('div');
  card.className = 'modal-card';
  const h = document.createElement('h3');
  h.textContent = '编辑项目';
  const form = document.createElement('form');
  form.className = 'form';
  const field = (label: string, input: HTMLElement, hint?: string): HTMLDivElement => {
    const wrap = document.createElement('div');
    wrap.className = 'field';
    const span = document.createElement('span');
    span.textContent = label;
    wrap.append(span, input);
    if (hint) {
      const p = document.createElement('p');
      p.className = 'hint';
      p.textContent = hint;
      wrap.appendChild(p);
    }
    return wrap;
  };
  const nameInput = document.createElement('input');
  nameInput.value = project.name;
  nameInput.maxLength = 60;
  const noteInput = document.createElement('input');
  noteInput.value = project.note;
  noteInput.maxLength = 500;
  form.append(field('项目名称', nameInput), field('备注', noteInput));
  const actions = document.createElement('div');
  actions.className = 'modal-actions';
  const cancel = document.createElement('button');
  cancel.className = 'btn-ghost';
  cancel.type = 'button';
  cancel.textContent = '取消';
  const save = document.createElement('button');
  save.className = 'btn-primary';
  save.type = 'submit';
  save.textContent = '保存';
  actions.append(cancel, save);
  form.append(actions);
  card.append(h, form);
  const overlay = document.createElement('div');
  overlay.className = 'modal';
  overlay.append(card);
  accountModalRoot.append(overlay);
  const close = (): void => {
    overlay.remove();
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      close();
    }
  };
  document.addEventListener('keydown', onKey);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) {
      close();
    }
  });
  cancel.addEventListener('click', close);
  nameInput.focus();
  nameInput.select();
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    void (async () => {
      const name = nameInput.value.trim();
      const note = noteInput.value.trim();
      if (!name) {
        alert('项目名称不能为空。');
        nameInput.focus();
        return;
      }
      if (name === originalName && note === originalNote) {
        close();
        return;
      }
      const patch: { name?: string; note?: string } = {};
      if (name !== originalName) {
        patch.name = name;
      }
      if (note !== originalNote) {
        patch.note = note;
      }
      save.disabled = true;
      cancel.disabled = true;
      save.textContent = '保存中…';
      const res = await send({ kind: 'par.updateProject', projectId: project.id, ...patch });
      if (!res.result.ok) {
        save.disabled = false;
        cancel.disabled = false;
        save.textContent = '保存';
        alert(`项目没能保存：${res.result.error}`);
        return;
      }
      close();
      projects = [];
      lastSitesKey = '';
      await refreshAll();
    })();
  });
}

// 删除项目：级联删站点/盒子/账号，必须再输一次 akso-cloud 登录密码
async function deleteProjectFlow(project: CloudProjectSummary): Promise<void> {
  const ok = confirm(
    `删除项目「${project.name}」？\n\n`
      + `它下面的 ${project.siteCount} 个站点、这些站点下的 ${project.accountCount} 个账号`
      + '以及关联的盒子都会被一起删除，且不能恢复。\n\n'
      + '确定继续后需要输入一次 akso-cloud 登录密码。',
  );
  if (!ok) {
    return;
  }
  const password = prompt(`请输入你的 akso-cloud 登录密码，确认删除项目「${project.name}」：`);
  if (password === null) {
    return;
  }
  if (!password.trim()) {
    alert('密码不能为空。');
    return;
  }
  const res = await send({ kind: 'par.deleteProject', projectId: project.id, password });
  if (res.kind !== 'par.deleteProject') {
    alert('删除项目失败：没有收到后台响应。');
    return;
  }
  if (!res.result.ok) {
    alert(`删除项目失败：${res.result.error}`);
    return;
  }
  const r = res.result.data;
  if (r.kind === 'deleted') {
    alert(
      `已删除项目「${project.name}」：${r.deletedSites} 个站点、`
        + `${r.deletedAccounts} 个账号、${r.deletedBoxes} 个盒子。`,
    );
  } else if (r.kind === 'bad-password') {
    alert(r.message);
    return;
  } else if (r.kind === 'locked') {
    alert(r.message);
    return;
  } else if (r.kind === 'missing') {
    alert('这个项目已经不存在了（可能被别处删掉了），列表会刷新。');
  } else {
    alert(`没能连上云端：${r.reason}`);
    return;
  }
  projects = [];
  lastSitesKey = '';
  await refreshAll();
}

// 删除站点（两段式确认）
async function deleteSiteRow(row: SiteRow): Promise<void> {
  const { host, siteId, title } = row;
  if (!siteId) {
    alert(
      `「${title}」在云端账号库里没有站点记录，所以没有可删除的云端数据。\n\n`
        + '它出现在这里是因为有账号在引用它。删掉那些账号之后这一行会自动消失。',
    );
    return;
  }
  const res = await send({ kind: 'par.deleteSite', host }).catch(() => null);
  const r = res && res.kind === 'par.deleteSite' && res.result.ok ? res.result.data : null;
  if (!r) {
    const err = res && res.kind === 'par.deleteSite' && !res.result.ok ? res.result.error : '未知错误';
    alert(`删除站点失败：${err}`);
    return;
  }
  if (r.kind === 'offline') {
    alert(`「${title}」没能删掉：当前连不上云端。\n\n联网后再删一次即可（这次没有任何改动）。`);
    return;
  }
  if (r.kind === 'missing') {
    await refreshAll();
    return;
  }
  if (r.kind === 'blocked') {
    // 把占用账号名单列出来
    const names = r.usernames ?? [];
    const shown = names.slice(0, 12).join('、') + (names.length > 12 ? ` …等共 ${names.length} 个` : '');
    if (
      !confirm(
        `删除站点「${title}」？\n\n`
          + `该站点下的 ${r.accountCount} 个账号会被一并删除，且无法恢复：\n`
          + `${shown}\n\n`
          + '确定要连这些账号一起删除吗？（浏览器里已打开页签的登录态不受影响）',
      )
    ) {
      return;
    }
    const res2 = await send({ kind: 'par.deleteSite', host, force: true }).catch(() => null);
    const r2 = res2 && res2.kind === 'par.deleteSite' && res2.result.ok ? res2.result.data : null;
    if (!r2 || r2.kind === 'offline') {
      alert('删除失败：云端没有答复。请稍后重试。');
      return;
    }
    if (r2.kind === 'deleted' && (r2.accountsDeleted ?? 0) > 0) {
      flashBanner(`已删除站点「${title}」与其中 ${r2.accountsDeleted} 个账号。`, 'ok');
    } else {
      flashBanner(`已删除站点「${title}」。`, 'ok');
    }
  } else if (r.kind === 'deleted') {
    if ((r.accountsDeleted ?? 0) > 0) {
      flashBanner(`已删除站点「${title}」与其中 ${r.accountsDeleted} 个账号。`, 'ok');
    } else {
      flashBanner(`已删除站点「${title}」。`, 'ok');
    }
  }
  lastSitesKey = '';
  void revokeHostPermissions(host);
  await refreshAll();
}

// 打开站点编辑弹窗
function openSiteEditor(row: SiteRow): void {
  const card = document.createElement('div');
  card.className = 'modal-card';
  const h = document.createElement('h3');
  h.textContent = '编辑站点';

  const form = document.createElement('form');
  form.className = 'form';

  /** 一个「标签+控件+可选说明」的行（与账号编辑弹窗同一形状） */
  const field = (label: string, control: HTMLElement, hint?: string): HTMLLabelElement => {
    const wrap = document.createElement('label');
    wrap.className = 'field';
    const span = document.createElement('span');
    span.textContent = label;
    wrap.append(span, control);
    if (hint) {
      const small = document.createElement('small');
      small.textContent = hint;
      wrap.append(small);
    }
    return wrap;
  };

  // 预填它等于把推导结果写死成"用户起过的名"。
  const originalName = siteNames?.[row.host]?.name ?? row.title;
  const nameInput = document.createElement('input');
  nameInput.type = 'text';
  nameInput.value = originalName;
  nameInput.maxLength = 120; // 与云端 `SitePatch.name` 的上限一致
  nameInput.placeholder = '例如 通桥医疗（留空 = 用地址推导）';

  const urlInput = document.createElement('input');
  urlInput.type = 'text';
  urlInput.value = row.baseUrl;
  urlInput.maxLength = 300;
  urlInput.placeholder = 'https://example.com 或 10.100.0.105:8080';

  const noteInput = document.createElement('input');
  noteInput.type = 'text';
  noteInput.value = row.note;
  noteInput.maxLength = 500;

  // 2026-12-14：标记与项目（'' = 未标记 / 未分组）
  const kindSelect = document.createElement('select');
  const kindNone = document.createElement('option');
  kindNone.value = '';
  kindNone.textContent = '未标记';
  kindSelect.appendChild(kindNone);
  for (const kind of Object.keys(SITE_KIND_LABELS) as SiteKind[]) {
    const opt = document.createElement('option');
    opt.value = kind;
    opt.textContent = SITE_KIND_LABELS[kind];
    kindSelect.appendChild(opt);
  }
  kindSelect.value = row.kind;

  const projectSelect = document.createElement('select');
  const projNone = document.createElement('option');
  projNone.value = '';
  projNone.textContent = '未分组（不归属项目）';
  projectSelect.appendChild(projNone);
  for (const p of projects) {
    const opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = p.name;
    projectSelect.appendChild(opt);
  }
  projectSelect.value = row.projectId;

  form.append(
    field('站点名称', nameInput),
    field('站点地址', urlInput, row.count > 0 ? `该站点下有 ${row.count} 个账号，改地址会一起影响` : undefined),
    field('备注', noteInput),
    field('站点标记', kindSelect),
    field('归属项目', projectSelect),
  );

  const actions = document.createElement('div');
  actions.className = 'modal-actions';
  const cancel = document.createElement('button');
  cancel.className = 'btn-ghost';
  cancel.type = 'button';
  cancel.textContent = '取消';
  const save = document.createElement('button');
  save.className = 'btn-primary';
  save.type = 'submit';
  save.textContent = '保存';
  actions.append(cancel, save);
  form.append(actions);

  card.append(h, form);
  const overlay = document.createElement('div');
  overlay.className = 'modal';
  overlay.append(card);
  accountModalRoot.append(overlay);

  const close = (): void => {
    overlay.remove();
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      close();
    }
  };
  document.addEventListener('keydown', onKey);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) {
      close();
    }
  });
  cancel.addEventListener('click', close);
  nameInput.focus();
  nameInput.select();

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    void (async () => {
      const name = nameInput.value.trim();
      const baseUrl = urlInput.value.trim();
      const note = noteInput.value;
      if (!baseUrl) {
        alert('站点地址不能为空。');
        urlInput.focus();
        return;
      }
      const parsedUrl = parseSiteInput(baseUrl);
      const invalid = siteHostError(baseUrl);
      if (invalid) {
        alert(invalid);
        urlInput.focus();
        urlInput.select();
        return;
      }
      if (parsedUrl.host !== row.host) {
        if (!confirm(
          `把站点地址从 ${row.host} 改成 ${parsedUrl.host}？\n\n`
            + `该站点下的 ${row.count} 个账号仍属于这条站点记录，但它们下一次打开时会去新地址。\n`
            + '已经打开的页签不受影响。',
        )) {
          return;
        }
      }

      // ★ 与账号编辑弹窗同一条口径：**什么都没改就不发请求**
      if (
        row.siteId
        && name === originalName
        && baseUrl === row.baseUrl
        && note === row.note
        && kindSelect.value === row.kind
        && projectSelect.value === row.projectId
      ) {
        close();
        return;
      }

      // 只提交真的改了的字段
      const sitePatch: {
        name?: string;
        baseUrl?: string;
        note?: string;
        projectId?: string;
        siteKind?: SiteKind | '';
      } = {};
      if (name !== originalName) {
        sitePatch.name = name;
      }
      if (baseUrl !== row.baseUrl) {
        sitePatch.baseUrl = baseUrl;
      }
      if (note !== row.note) {
        sitePatch.note = note;
      }
      if (kindSelect.value !== row.kind) {
        sitePatch.siteKind = kindSelect.value as SiteKind | '';
      }
      if (projectSelect.value !== row.projectId) {
        sitePatch.projectId = projectSelect.value;
      }

      save.disabled = true;
      cancel.disabled = true;
      save.textContent = '保存中…';

      const res = row.siteId
        ? await send({ kind: 'par.updateSite', siteId: row.siteId, ...sitePatch })
        : await send({
            kind: 'par.upsertSite',
            host: parsedUrl.host,
            name: name || parsedUrl.host,
            createBox: false,
            projectId: projectSelect.value,
            siteKind: kindSelect.value as SiteKind | '',
          });
      if (!res.result.ok) {
        save.disabled = false;
        cancel.disabled = false;
        save.textContent = '保存';
        alert(`保存失败：${res.result.error}`);
        return;
      }
      close();
      lastSitesKey = '';
      // 地址可能变了 ⇒ 站点下拉也要重建
      lastHostOptions = '';
      await refreshAll();
    })();
  });
}

// 撤销 host 授权（尽力而为）
async function revokeHostPermissions(host: string): Promise<void> {
  try {
    const all = await chrome.permissions.getAll();
    const raws = (all.origins ?? []).filter((o) => originToHost(o) === host);
    for (const raw of raws) {
      const okc = await chrome.permissions.remove({ origins: [raw] }).catch(() => false);
      if (!okc) {
        log.info('浏览器未回收 %s 的授权（多半已被更宽的授权覆盖）：授权仍然可用', raw);
      }
    }
    await send({ kind: 'par.grantChanged' });
  } catch (e) {
    log.warn('回收 %s 的浏览器授权失败（不影响删除结果）：%s', host, e instanceof Error ? e.message : String(e));
  }
}

async function fillSiteOptions(): Promise<void> {
  // 重建站点行数据
  const allRows = buildSiteRows();
  const known = new Set(projects.map((p) => p.id));
  const rows = allRows.filter((r) => currentProject === '未归属'
    ? !r.projectId || !known.has(r.projectId)
    : r.projectId === currentProject);
  const key = JSON.stringify([currentProject, rows.map((r) => [r.host, r.title])]);
  if (key === lastHostOptions && pHostSelect.options.length) {
    return;
  }
  lastHostOptions = key;
  // 记下当前选中站点
  const prevHost = pHostSelect.value;
  pHostSelect.innerHTML = '';

  if (!rows.length) {
    const empty = document.createElement('option');
    empty.value = '';
    empty.disabled = true;
    empty.selected = true;
    empty.textContent = '（这个项目下还没有站点）';
    pHostSelect.append(empty);
    return;
  }

  // 2026-12-14：有项目时按项目分组（optgroup），未分组的兜底放最后
  const groups = new Map<string, HTMLOptGroupElement>();
  const groupOf = (label: string): HTMLOptGroupElement => {
    const hit = groups.get(label);
    if (hit) {
      return hit;
    }
    const g = document.createElement('optgroup');
    g.label = label;
    groups.set(label, g);
    return g;
  };
  for (const r of rows) {
    const opt = document.createElement('option');
    opt.value = r.host;
    //   名字为空时退化成只显示域名（此时两者相同，不必重复）。
    opt.textContent = r.title === r.host ? r.host : `${r.title}（${r.host}）`;
    opt.title = r.host;
    if (projects.length) {
      groupOf(r.projectName || '未分组').appendChild(opt);
    } else {
      pHostSelect.append(opt);
    }
  }
  for (const g of groups.values()) {
    pHostSelect.appendChild(g);
  }

  const stored = await chrome.storage.local.get(LAST_HOST_KEY);
  const last = stored[LAST_HOST_KEY] as string | undefined;
  const hosts = rows.map((r) => r.host);
  const preferred =
    prevHost && hosts.includes(prevHost)
      ? prevHost
      : last && hosts.includes(last)
        ? last
        : hosts.includes(PREFERRED_HOST)
          ? PREFERRED_HOST
          : hosts[0];
  pHostSelect.value = preferred;
}

async function fillBoxOptions(): Promise<void> {
  const visible = boxesOfProject(currentProject);
  const key = JSON.stringify([
    currentProject,
    visible.map((name) => [name, boxDetail.get(name)?.sortOrder ?? '', boxDetail.get(name)?.projectId ?? '']),
  ]);
  if (key === lastBoxOptions && pBoxSelect.options.length) {
    return;
  }
  lastBoxOptions = key;
  // 记下当前选中盒子
  const prevBox = pBoxSelect.value;
  pBoxSelect.innerHTML = '';
  if (!visible.length) {
    const empty = document.createElement('option');
    empty.value = '';
    empty.disabled = true;
    empty.selected = true;
    empty.textContent = '（这个项目还没有盒子）';
    pBoxSelect.append(empty);
    return;
  }
  for (const name of visible) {
    const opt = document.createElement('option');
    opt.value = name;
    opt.textContent = name;
    pBoxSelect.append(opt);
  }
  const stored = await chrome.storage.local.get(LAST_BOX_KEY);
  const last = stored[LAST_BOX_KEY] as string | undefined;
  pBoxSelect.value =
    prevBox && visible.includes(prevBox)
      ? prevBox
      : currentBox && visible.includes(currentBox)
        ? currentBox
        : last && visible.includes(last)
          ? last
          : visible.includes(defaultBox)
            ? defaultBox
            : visible[0]!;
}

function fillBoxProjectOptions(): void {
  const prev = bProjectSelect.value;
  bProjectSelect.innerHTML = '';
  if (!projects.length) {
    const empty = document.createElement('option');
    empty.value = '';
    empty.disabled = true;
    empty.selected = true;
    empty.textContent = '请先新建项目';
    bProjectSelect.append(empty);
    return;
  }
  for (const p of projects) {
    const opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = p.name;
    bProjectSelect.append(opt);
  }
  const preferred = prev && projects.some((p) => p.id === prev)
    ? prev
    : currentProject !== '未归属' && projects.some((p) => p.id === currentProject)
      ? currentProject
      : projects[0]!.id;
  bProjectSelect.value = preferred;
}

boxForm.addEventListener('submit', (e) => {
  e.preventDefault();
  void createBoxFromForm();
});
bProjectSelect.addEventListener('change', () => {
  lastBoxSiteKey = '';
  fillBoxSiteOptions();
});

// 添加站点（由顶部「＋ 添加站点」发起，弹窗里选择归属项目）
function openSiteCreator(defaultProjectId: string): void {
  const selectedProject = projects.some((p) => p.id === defaultProjectId) ? defaultProjectId : '';
  const card = document.createElement('div');
  card.className = 'modal-card';
  const h = document.createElement('h3');
  h.textContent = '添加站点';

  const form = document.createElement('form');
  form.className = 'form';
  const field = (label: string, control: HTMLElement, hint?: string): HTMLLabelElement => {
    const wrap = document.createElement('label');
    wrap.className = 'field';
    const span = document.createElement('span');
    span.textContent = label;
    wrap.append(span, control);
    if (hint) {
      const small = document.createElement('small');
      small.textContent = hint;
      wrap.append(small);
    }
    return wrap;
  };

  const hostInput = document.createElement('input');
  hostInput.type = 'text';
  hostInput.maxLength = 300;
  hostInput.placeholder = '192.168.59.20 或 http://192.168.59.20/login';
  hostInput.autocomplete = 'off';

  const nameInput = document.createElement('input');
  nameInput.type = 'text';
  nameInput.maxLength = 120;
  nameInput.placeholder = '只影响显示，留空则用地址';
  nameInput.autocomplete = 'off';

  const projectSelect = document.createElement('select');
  const noneOpt = document.createElement('option');
  noneOpt.value = '';
  noneOpt.textContent = '未分组（不归属项目）';
  projectSelect.appendChild(noneOpt);
  for (const p of projects) {
    const opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = p.name;
    projectSelect.appendChild(opt);
  }
  projectSelect.value = selectedProject;

  const kindSelect = document.createElement('select');
  const kindNone = document.createElement('option');
  kindNone.value = '';
  kindNone.textContent = '未标记';
  kindSelect.appendChild(kindNone);
  for (const kind of Object.keys(SITE_KIND_LABELS) as SiteKind[]) {
    const opt = document.createElement('option');
    opt.value = kind;
    opt.textContent = SITE_KIND_LABELS[kind];
    kindSelect.appendChild(opt);
  }

  const createBoxLabel = document.createElement('label');
  createBoxLabel.className = 'check-row';
  const createBoxInput = document.createElement('input');
  createBoxInput.type = 'checkbox';
  const createBoxText = document.createElement('span');
  createBoxText.textContent = '同时创建同名盒子并关联此站点';
  createBoxLabel.append(createBoxInput, createBoxText);

  form.append(
    field('站点地址', hostInput),
    field('站点名称', nameInput),
    field('归属项目', projectSelect),
    field('站点标记', kindSelect),
    createBoxLabel,
  );

  const actions = document.createElement('div');
  actions.className = 'modal-actions';
  const cancel = document.createElement('button');
  cancel.className = 'btn-ghost';
  cancel.type = 'button';
  cancel.textContent = '取消';
  const save = document.createElement('button');
  save.className = 'btn-primary';
  save.type = 'submit';
  save.textContent = '添加站点';
  actions.append(cancel, save);
  form.append(actions);

  card.append(h, form);
  const overlay = document.createElement('div');
  overlay.className = 'modal';
  overlay.append(card);
  accountModalRoot.append(overlay);

  const close = (): void => {
    overlay.remove();
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      close();
    }
  };
  document.addEventListener('keydown', onKey);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) {
      close();
    }
  });
  cancel.addEventListener('click', close);
  hostInput.focus();

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    void (async () => {
      // 按内容判：地址栏解析不出 host、名称栏解析得出 ⇒ 对调并写回（与旧表单一致）
      let rawHost = hostInput.value;
      let rawName = nameInput.value;
      const hostLike = (raw: string): boolean => SITE_HOST_RE.test(parseSiteInput(raw).host);
      if (!hostLike(rawHost) && hostLike(rawName)) {
        [rawHost, rawName] = [rawName, rawHost];
        hostInput.value = rawHost;
        nameInput.value = rawName;
        log.info('站点地址与站点名称填反了，已按内容对调');
      }
      const invalid = siteHostError(rawHost);
      if (invalid) {
        alert(invalid);
        hostInput.focus();
        hostInput.select();
        return;
      }
      const parsed = parseSiteInput(rawHost);
      const host = parsed.host;
      const name = rawName.trim() || host;

      // 用户手势内（首个 await 之前）申请站点授权
      void ensureHostPermission(host);

      save.disabled = true;
      cancel.disabled = true;
      save.textContent = '保存中…';
      const res = await send({
        kind: 'par.upsertSite',
        host,
        name,
        createBox: createBoxInput.checked,
        // ★ 协议要一起给云端，否则 http 站点在云端被记成 https（`upsertSiteOnCloud` 默认 https）。
        //   没写协议时用本地记过的 hint（同一个 host 上次用的那个）。
        scheme: parsed.scheme ?? (await readSchemeHint(host)),
        // ★ 空值不发：重复添加已有站点时不能把原来的项目/标记清掉（要清走编辑弹窗）。
        ...(projectSelect.value ? { projectId: projectSelect.value } : {}),
        ...(kindSelect.value ? { siteKind: kindSelect.value as SiteKind } : {}),
      });
      if (res.kind === 'par.upsertSite' && !res.result.ok) {
        save.disabled = false;
        cancel.disabled = false;
        save.textContent = '添加站点';
        log.warn('站点未保存到云端：%s', res.result.error);
        alert(`站点「${name}」没能保存到云端：${res.result.error}`);
        return;
      }
      if (parsed.scheme) {
        await writeSchemeHint(host, parsed.scheme);
      }
      close();
      lastSitesKey = '';
      lastHostOptions = '';
      await refreshAll();
      flashBanner(`已添加站点「${name}」。`, 'ok');
    })();
  });
}

// 二级导航栏标签名
const TAB_NAMES = ['accounts', 'sites', 'boxes', 'favorites'] as const;
type TabName = (typeof TAB_NAMES)[number];

// 面板元素引用
const PANE_ELS: Record<TabName, HTMLElement | null> = {
  accounts: document.getElementById('pane-accounts'),
  sites: document.getElementById('pane-sites'),
  boxes: document.getElementById('pane-boxes'),
  favorites: document.getElementById('pane-favorites'),
};

function showTab(name: string, persist = true): void {
  const target: TabName = (TAB_NAMES as readonly string[]).includes(name)
    ? (name as TabName)
    : 'accounts';
  for (const t of Array.from(document.querySelectorAll<HTMLButtonElement>('.tabs .tab'))) {
    const on = t.dataset.tab === target;
    t.classList.toggle('is-active', on);
    t.setAttribute('aria-selected', on ? 'true' : 'false');
  }
  for (const n of TAB_NAMES) {
    const pane = PANE_ELS[n];
    const on = n === target;
    pane?.classList.toggle('is-active', on);
    if (pane) {
      pane.hidden = !on;
    }
  }
  if (persist) {
    void chrome.storage.local.set({ [LOCAL_KEYS.parallelTab]: target });
  }
}

// 恢复上次选中的面板
async function restoreTab(): Promise<void> {
  try {
    const stored = await chrome.storage.local.get(LOCAL_KEYS.parallelTab);
    const name = stored[LOCAL_KEYS.parallelTab] as string | undefined;
    if (name && (TAB_NAMES as readonly string[]).includes(name)) {
      showTab(name, false);
    }
  } catch {
    // 读不到就用 HTML 里的默认（第一块）—— 不值得为它报错
  }
}

for (const t of Array.from(document.querySelectorAll<HTMLButtonElement>('.tabs .tab'))) {
  t.addEventListener('click', () => showTab(t.dataset.tab ?? 'accounts'));
}

void restoreTab();

// 账号中心三个登录入口统一打开已有的个人中心登录表单；旧设备流入口保留在个人中心登录卡底部。
for (const btn of [cloudLoginBtn, loginMaskBtn, authReloginBtn]) {
  btn.addEventListener('click', () => {
    window.location.href = '../profile/profile.html';
  });
}

function closeCloudMenu(): void {
  cloudMenuEl.classList.add('hidden');
  cloudAccountEl.setAttribute('aria-expanded', 'false');
}

cloudAccountEl.addEventListener('click', (e) => {
  e.stopPropagation();
  const nowHidden = cloudMenuEl.classList.toggle('hidden');
  cloudAccountEl.setAttribute('aria-expanded', nowHidden ? 'false' : 'true');
});
// 点外部 / Esc 关闭（与帮助气泡同一套习惯）
document.addEventListener('click', () => closeCloudMenu());
cloudMenuEl.addEventListener('click', (e) => e.stopPropagation());
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeCloudMenu();
  }
});

cloudMenuOpen.addEventListener('click', () => {
  closeCloudMenu();
  if (!cloudBaseUrl) {
    alert('还没拿到云端地址：请先登录云端账号库，或稍等片刻再试。');
    return;
  }
  void chrome.tabs.create({ url: cloudBaseUrl });
});

cloudMenuSync.addEventListener('click', () => {
  closeCloudMenu();
  void (async () => {
    const label = cloudMenuSync.querySelector('b');
    const original = label?.textContent ?? '同步数据';
    cloudMenuSync.disabled = true;
    if (label) {
      label.textContent = '同步中…';
    }
    try {
      const res = await send({ kind: 'cloud.sync' });
      if (res.kind === 'cloud.sync' && res.result.ok) {
        if (label) {
          label.textContent = `已同步（${res.result.data.accounts} 个账号）`;
        }
        lastSitesKey = '';
        await loadSites();
        await refreshAll();
      } else {
        // 同步失败要提示用户
        const msg = res.kind === 'cloud.sync' && !res.result.ok ? res.result.error : '未知原因';
        if (label) {
          label.textContent = `同步失败：${String(msg).split('\n')[0].slice(0, 14)}`;
        }
      }
    } finally {
      cloudMenuSync.disabled = false;
      window.setTimeout(() => {
        if (label) {
          label.textContent = original;
        }
      }, 2600);
    }
  })();
});

function openLogoutDialog(): void {
  if (logoutDialogBusy) return;
  logoutDialogError.hidden = true;
  logoutDialogError.textContent = '';
  logoutDialog.hidden = false;
  document.body.classList.add('logout-dialog-open');
  logoutDialogCancel.focus();
}

function closeLogoutDialog(restoreFocus = true): void {
  if (logoutDialogBusy) return;
  logoutDialog.hidden = true;
  document.body.classList.remove('logout-dialog-open');
  if (restoreFocus) cloudAccountEl.focus();
}

async function confirmLogoutFromDialog(): Promise<void> {
  if (logoutDialogBusy) return;
  logoutDialogBusy = true;
  logoutDialogClose.disabled = true;
  logoutDialogCancel.disabled = true;
  logoutDialogConfirm.disabled = true;
  logoutDialogConfirm.textContent = '退出中…';
  logoutDialogError.hidden = true;
  logoutDialogError.textContent = '';
  try {
    const res = await send({ kind: 'cloud.account.logout' });
    if (res.kind !== 'cloud.account.logout' || !res.result.ok) {
      const message = res && res.kind === 'cloud.account.logout' && !res.result.ok
        ? res.result.error
        : '后台没有响应，请稍后重试。';
      throw new Error(message);
    }
    const outcome = res.result.data;
    logoutDialogBusy = false;
    logoutDialog.hidden = true;
    document.body.classList.remove('logout-dialog-open');
    browserAccounts = [];
    lastSitesKey = '';
    siteNames = null;
    await refreshAll();
    if (!outcome.revoked) {
      flashBanner(
        `本机登录状态已清除，但云端会话吊销未确认：${outcome.warning || '云端没有应答'}`,
        'err',
      );
    }
  } catch (error) {
    logoutDialogError.textContent = `退出失败：${error instanceof Error ? error.message : String(error)}`;
    logoutDialogError.hidden = false;
  } finally {
    logoutDialogBusy = false;
    logoutDialogClose.disabled = false;
    logoutDialogCancel.disabled = false;
    logoutDialogConfirm.disabled = false;
    logoutDialogConfirm.textContent = '退出登录';
  }
}

cloudMenuLogout.addEventListener('click', () => {
  closeCloudMenu();
  openLogoutDialog();
});
logoutDialogClose.addEventListener('click', () => closeLogoutDialog());
logoutDialogCancel.addEventListener('click', () => closeLogoutDialog());
logoutDialogConfirm.addEventListener('click', () => void confirmLogoutFromDialog());
logoutDialog.addEventListener('click', (event) => {
  if (event.target === logoutDialog) closeLogoutDialog();
});
document.addEventListener('keydown', (event) => {
  if (logoutDialog.hidden) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    closeLogoutDialog();
    return;
  }
  if (event.key !== 'Tab') return;
  const focusable = [logoutDialogClose, logoutDialogCancel, logoutDialogConfirm].filter(
    (btn) => !btn.disabled,
  );
  if (!focusable.length) return;
  const first = focusable[0]!;
  const last = focusable[focusable.length - 1]!;
  const active = document.activeElement;
  if (event.shiftKey && (active === first || !logoutDialog.contains(active))) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && (active === last || !logoutDialog.contains(active))) {
    event.preventDefault();
    first.focus();
  }
});

// 云端 origin 授权模式
const CLOUD_ORIGIN_PATTERN = 'https://www.dragonrain.top/*';
// 设备自报名字
const DEVICE_CLIENT_NAME = 'Chrome 扩展 · Akso Pass';
// 轮询间隔兜底（秒）
const DEVICE_POLL_FALLBACK_S = 3;

// 检查云端授权是否已覆盖。
// ★ 不能在这里再调 permissions.request：同一次点击的 capture 监听已经发起了
//   全网通配授权请求；Edge 在第一个权限弹窗未结束时，会直接拒绝第二个
//   permissions.request ⇒ 登录在 openDevicePanel 之前静默失败（2026-12-16 现场）。
//   云端 API 所需的 host 权限由 manifest.host_permissions 提供；确实没有授权时，
//   由调用方显示可见错误，而不是让用户以为按钮没反应。
async function ensureCloudOriginPermission(): Promise<boolean> {
  try {
    return await chrome.permissions.contains({ origins: [CLOUD_ORIGIN_PATTERN] });
  } catch {
    return false;
  }
}

function setDeviceBusy(busy: boolean): void {
  deviceBusy = busy;
  renderAuthBar();
}

// 认证条唯一渲染点
function renderAuthBar(): void {
  // ① 未登录 / 登录过期：显示提示条与「重新登录」
  authBarEl.classList.toggle('hidden', cloudAuthorized);
  authReloginBtn.disabled = deviceBusy;

  // ② 已登录：显示"是谁"（头像或首字母色块 + 名字）
  cloudAccountEl.classList.toggle('hidden', !cloudAuthorized);
  cloudAccountEl.textContent = '';
  cloudAccountEl.title = cloudBaseUrl ? `云端账号库：${cloudBaseUrl}（点此管理）` : '云端账号库（点此管理）';
  if (cloudAuthorized) {
    const label = cloudDisplayName || cloudEmail || '已登录云端';
    const av = document.createElement('span');
    av.className = 'cloud-av';
    if (cloudAvatar) {
      const img = document.createElement('img');
      img.src = cloudAvatar;
      img.alt = '';
      av.append(img);
    } else {
      av.textContent = label.slice(0, 1).toUpperCase();
    }
    const name = document.createElement('span');
    name.textContent = label;
    // 可点提示符号
    const caret = document.createElement('span');
    caret.className = 'cloud-caret';
    caret.textContent = '▾';
    cloudAccountEl.append(av, name, caret);
  }

  cloudLoginBtn.classList.toggle('hidden', cloudAuthorized);
  tabbedEl.classList.toggle('is-locked', !cloudAuthorized);
  loginMaskEl.classList.toggle('hidden', cloudAuthorized);

  // ④ 说明文案：**只有云端一种形态**，不再分叉
  parHintEl.textContent = '页签名用于标签页标题；密码加密保存在云端账号库。';
}

// 提示条唯一渲染点
function renderCloudBanner(): void {
  // 两条同时出现会让用户以为是两个毛病。
  if (cloudListError && cloudAuthorized) {
    cloudBannerEl.textContent =
      `云端不可用（${cloudListError}），当前无法读取账号。数据仍在云端，网络恢复后自动可用。`;
    cloudBannerEl.className = 'notice err';
    return;
  }
  //   用户在这里必须同时知道**三件事**，少一件都会让他误判：
  //     ① 这是副本（不是实时数据）
  //     ② 它有多旧（"多久前"比"可能是旧的"有用得多）
  if (offlineStatus.offline) {
    cloudBannerEl.textContent =
      `离线：当前显示的是${describeSnapshotAge(offlineStatus.ageMs)}的只读副本。`
      + '可以查看、可以打开页签；但**不能新增/编辑，自动填表也不生效**。'
      + '网络恢复后会自动切回实时数据（云端数据没有丢）。';
    cloudBannerEl.className = 'notice warn';
    return;
  }
  if (bannerFlash && bannerFlash.until > Date.now()) {
    cloudBannerEl.textContent = bannerFlash.text;
    cloudBannerEl.className = `notice ${bannerFlash.kind}`;
    return;
  }
  bannerFlash = null;
  if (lastRefreshFailures.length) {
    cloudBannerEl.textContent =
      `有 ${lastRefreshFailures.length} 项没能刷新（${lastRefreshFailures.join('、')}），其余部分照常。`
      + `若反复出现，请在 ${extensionsPageText()} 重新加载扩展（改了扩展代码后必须重载，`
      + '否则页面与后台可能跑着两个版本）。';
    cloudBannerEl.className = 'notice warn';
    return;
  }
  cloudBannerEl.textContent = '';
  cloudBannerEl.className = 'notice hidden';
}

// 把副本年龄说成人话
function describeSnapshotAge(ageMs?: number): string {
  if (ageMs === undefined || !Number.isFinite(ageMs) || ageMs < 0) {
    return '上次同步';
  }
  const min = Math.floor(ageMs / 60_000);
  if (min < 1) return '刚才同步';
  if (min < 60) return `${min} 分钟前同步`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} 小时前同步`;
  return `${Math.floor(hr / 24)} 天前同步`;
}

function flashBanner(text: string, kind: 'ok' | 'err' | 'warn' = 'ok'): void {
  bannerFlash = { text, kind, until: Date.now() + BANNER_FLASH_MS };
  renderCloudBanner();
}

// 取云端会话现状
async function loadCloudState(): Promise<void> {
  try {
    const res = await send({ kind: 'cloud.state' });
    if (!res || res.kind !== 'cloud.state' || !res.result.ok) {
      return; // 取不到就维持现状：会话标记只影响文案，不该拖垮整页刷新
    }
    cloudAuthorized = res.result.data.authorized;
    cloudEmail = res.result.data.email;
    cloudDisplayName = res.result.data.displayName ?? '';
    cloudAvatar = res.result.data.avatar ?? '';
    cloudBaseUrl = res.result.data.baseUrl;
  } catch {
    // 同上：维持现状
  }
}

// 设备流世代号
let deviceFlowGen = 0;
// 唤醒等待中的一拍
let deviceWake: (() => void) | null = null;
/** 设备授权进行中（禁掉数据源按钮，杜绝两圈轮询同时跑） */
let deviceBusy = false;
// 本次会话 8 位码
let deviceUserCode = '';
/** 服务端给的批准页 URL：原样打开，不自己拼 */
let deviceApprovalUrl = '';

async function openApprovalTab(): Promise<void> {
  if (!deviceApprovalUrl) {
    setDeviceManualMsg('还没拿到批准页地址：请稍等片刻，或取消后重新发起登录。', true);
    return;
  }
  try {
    await chrome.tabs.create({ url: deviceApprovalUrl });
    setDeviceManualMsg('已打开批准页，请在那边完成批准。', false);
  } catch {
    setDeviceManualMsg('浏览器拒绝打开新标签页：请手动复制上面的批准页链接访问。', true);
  }
}

deviceCancelBtn.addEventListener('click', () => {
  deviceFlowGen += 1; // 在跑的那一圈作废（醒来后也不会再发请求）
  deviceWake?.(); // 立刻叫醒它，不必等满 interval
  void sendSafe({ kind: 'cloud.device.cancel' }); // 让 SW 把 deviceCode 从内存里丢掉
  closeDevicePanel();
});

deviceRetryBtn.addEventListener('click', () => void retryDeviceLogin());

deviceUserCodeOpen.addEventListener('click', () => {
  // 用户输入的验证码
  const typed = deviceUserCodeInput.value.replace(/\D/g, '');
  if (typed.length !== 8) {
    setDeviceManualMsg('请输入完整的 8 位数字授权码。', true);
    return;
  }
  if (typed !== deviceUserCode) {
    setDeviceManualMsg(
      '这 8 位码与本次授权会话不一致（可能是上一次尝试留下的码）。请点上面的批准页链接，或取消后重新发起登录。',
      true,
    );
    return;
  }
  setDeviceManualMsg('码与本次会话一致，正在打开批准页…', false);
  void openApprovalTab();
});

window.addEventListener('pagehide', () => {
  void sendSafe({ kind: 'cloud.device.cancel' });
});

// 本次授权过期时刻
let deviceExpiresAt = 0;

// sendMessage 安全包装
async function sendSafe(req: RuntimeRequest): Promise<RuntimeResponse | null> {
  try {
    return ((await send(req)) as RuntimeResponse | undefined) ?? null;
  } catch (e) {
    //
    //   但**静默**是错的：三种后果全都是"看起来正常"——
    //     ① 设备流轮询**无声停住**（用户以为还在等批准）
    //
    log.debug('sendSafe(%s) 失败 ⇒ 折成 null（后台重启/无接收端？）：%s',
      req.kind, e instanceof Error ? e.message : String(e));
    return null;
  }
}

// 归一服务端下发的间隔
function normalizeInterval(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 1 ? Math.floor(v) : DEVICE_POLL_FALLBACK_S;
}

// 可被打断的一拍等待
function deviceSleep(ms: number): Promise<'slept' | 'woken'> {
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => {
      deviceWake = null;
      resolve('slept');
    }, ms);
    deviceWake = () => {
      window.clearTimeout(timer);
      deviceWake = null;
      resolve('woken');
    };
  });
}

function openDevicePanel(): void {
  deviceModal.classList.remove('hidden');
  deviceRetryBtn.classList.add('hidden');
  deviceManual.open = false;
  deviceUserCodeInput.value = '';
  setDeviceManualMsg('', false);
  deviceUrlEl.textContent = '（等待服务端返回）';
  deviceUrlEl.removeAttribute('href');
  setDeviceWaiting('正在向云端申请授权…');
}

function closeDevicePanel(): void {
  deviceModal.classList.add('hidden');
  deviceUserCode = '';
  deviceApprovalUrl = '';
  deviceExpiresAt = 0;
}

// 设置批准页链接
function setDeviceLink(url: string): void {
  deviceApprovalUrl = url;
  deviceUrlEl.textContent = url;
  deviceUrlEl.href = url;
}

function setDeviceWaiting(text = '已打开浏览器，请在那边登录，完成后这里会自动继续。'): void {
  deviceSpinner.classList.remove('hidden');
  deviceStatusEl.className = 'device-status-text';
  deviceStatusEl.textContent = text;
  deviceRetryBtn.classList.add('hidden');
}

function showDeviceError(text: string): void {
  deviceSpinner.classList.add('hidden');
  deviceStatusEl.className = 'device-status-text err';
  deviceStatusEl.textContent = text;
  deviceRetryBtn.classList.remove('hidden');
}

function setDeviceManualMsg(text: string, err: boolean): void {
  deviceManualMsg.textContent = text;
  deviceManualMsg.className = err ? 'device-manual-msg err' : 'device-manual-msg';
}

// 终态各自的说法
function deviceTerminalText(status: 'denied' | 'expired' | 'consumed' | 'unknown'): string {
  switch (status) {
    case 'denied':
      return '授权被拒绝：这次登录没有完成。云端账号与本地数据都没有改动，可以稍后重试。';
    case 'expired':
      return '授权码已过期，请重试。';
    case 'consumed':
      return '这次授权已经被取走过（例如扩展后台重启后重复查询），请重新发起登录。';
    case 'unknown':
      return '服务端不认识这次授权会话（可能已过期或被清理），请重新发起登录。';
  }
}

type DeviceAttempt = 'approved' | 'cancelled' | 'terminal' | 'error';

// 设备授权轮询循环
async function pollDeviceUntilDone(gen: number, intervalS: number): Promise<DeviceAttempt> {
  let delayS = normalizeInterval(intervalS);
  while (gen === deviceFlowGen) {
    const remainMs = deviceExpiresAt - Date.now();
    if (remainMs <= 0) {
      await sendSafe({ kind: 'cloud.device.cancel' }); // 超时也把 SW 里的 deviceCode 丢掉
      closeDevicePanel();
      flashBanner('授权码已过期，请重试。', 'err');
      return 'terminal';
    }

    const slept = await deviceSleep(Math.min(delayS * 1000, remainMs));
    if (slept !== 'slept' || gen !== deviceFlowGen) {
      return 'cancelled';
    }

    const res = await sendSafe({ kind: 'cloud.device.poll' });
    if (gen !== deviceFlowGen) {
      return 'cancelled'; // 请求在飞的时候被取消：回来什么都不做（更不落令牌）
    }
    if (!res || res.kind !== 'cloud.device.poll' || !res.result.ok) {
      const err = res && res.kind === 'cloud.device.poll' && !res.result.ok ? res.result.error : '后台无响应';
      showDeviceError(`查询授权状态失败：${err}`);
      return 'error';
    }

    const st: CloudDevicePoll = res.result.data;
    if (st.status === 'pending') {
      delayS = normalizeInterval(st.interval);
      setDeviceWaiting();
      continue;
    }
    if (st.status === 'approved') {
      return 'approved';
    }
    if (st.status === 'stopped') {
      return 'cancelled'; // 本地已取消/已被新会话替换：不是错误，不用提示
    }
    closeDevicePanel();
    flashBanner(deviceTerminalText(st.status), 'err');
    return 'terminal';
  }
  return 'cancelled';
}

// 一次完整设备授权尝试
async function runDeviceAttempt(): Promise<DeviceAttempt> {
  const gen = ++deviceFlowGen;
  openDevicePanel();

  const started = await sendSafe({ kind: 'cloud.device.start', clientName: DEVICE_CLIENT_NAME });
  if (gen !== deviceFlowGen) {
    return 'cancelled';
  }
  if (!started || started.kind !== 'cloud.device.start' || !started.result.ok) {
    const err =
      started && started.kind === 'cloud.device.start' && !started.result.ok ? started.result.error : '后台无响应';
    showDeviceError(`发起授权失败：${err}`);
    return 'error';
  }

  const info = started.result.data;
  deviceUserCode = info.userCode; // 只在内存里，用来核对用户手输的码
  setDeviceLink(info.verificationUrl); // ★ 直接用服务端拼好的 URL
  deviceExpiresAt = Date.now() + normalizeInterval(info.expiresIn) * 1000;

  // 记录批准页是否打开
  let opened = true;
  try {
    await chrome.tabs.create({ url: info.verificationUrl });
  } catch {
    opened = false;
  }
  if (gen !== deviceFlowGen) {
    return 'cancelled';
  }
  if (opened) {
    setDeviceWaiting();
  } else {
    deviceManual.open = true; // 自动打开失败 ⇒ 兜底入口直接摊开，别让用户去找
    setDeviceWaiting('自动打开浏览器失败：请手动打开下面的批准页链接（或在下面手动输入 8 位码）。');
  }

  return pollDeviceUntilDone(gen, info.interval);
}

// 云端登录（设备流）
async function loginCloud(): Promise<boolean> {
  if (deviceBusy) {
    return false;
  }
  setDeviceBusy(true);
  try {
    const outcome = await runDeviceAttempt();
    if (outcome === 'approved') {
      closeDevicePanel();
      await loadCloudState(); // 立刻把「☁ 邮箱」画出来，不等下一轮 3 秒刷新
      return true;
    }
    if (outcome === 'cancelled') {
      closeDevicePanel();
      return false;
    }
    if (outcome === 'terminal') {
      return false; // 各自的终态提示已经给过
    }
    return false; // 'error'：面板留着，里面有「重试」
  } finally {
    setDeviceBusy(false);
  }
}

// 重新发起设备授权
async function retryDeviceLogin(): Promise<void> {
  if (!(await ensureCloudOriginPermission())) {
    openDevicePanel();
    showDeviceError('未获得云端服务的访问授权：请关闭本面板，回到个人中心重新点「使用浏览器授权登录」，并在浏览器授权提示里选择允许。');
    return;
  }
  if (!(await loginCloud())) {
    return;
  }
  flashBanner('云端账号库已登录。', 'ok');
  await refreshAll();
}

function setHelpOpen(open: boolean): void {
  sourceHelpPop.classList.toggle('hidden', !open);
  sourceHelpBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
}

sourceHelpBtn.addEventListener('click', (e) => {
  e.stopPropagation(); // 别让"点外部关闭"当场把它关掉
  const willOpen = sourceHelpPop.classList.contains('hidden');
  setHelpOpen(willOpen);
  if (willOpen) {
  }
});

document.addEventListener('click', (e) => {
  if (sourceHelpPop.classList.contains('hidden')) {
    return;
  }
  const target = e.target as Node | null;
  if (target && (sourceHelpPop.contains(target) || sourceHelpBtn.contains(target))) {
    return;
  }
  setHelpOpen(false);
});

// 上一轮刷新失败的步骤
let lastRefreshFailures: string[] = [];

// 刷新整页（每步隔离）
async function refreshAll(): Promise<void> {
  const failures: string[] = [];
  const step = async (name: string, fn: () => unknown): Promise<boolean> => {
    try {
      await fn();
      return true;
    } catch (e) {
      failures.push(name);
      log.warn('refreshAll：%s 这一步失败，其余步骤继续 → %s', name, (e as Error)?.message ?? String(e));
      return false;
    }
  };

  // 数据源在最前：下面各层的文案/错误提示都要按它分叉
  await step('cloud.state', loadCloudState);
  await step('authBar', renderAuthBar);

  // 优先一次原子读取
  const atomic = await loadAtomicState();
  if (!atomic) {
    await step('盒子', loadBoxes);
    await step('账号', loadBrowserAccounts);   // ★ 这一步必须**无论如何**都跑到
    await step('盒子对账', reconcileBoxesWithCloud);
    await step('站点', loadSites);
    normalizeScopeSelection();
    renderBrowserAccounts();
  } else {
    setStat('stat-accounts', browserAccounts.length);
    const onlineCount = browserAccounts.filter((a) => a.tabIds.length > 0).length;
    setStat('stat-online', onlineCount);
    setStat('nav-online', onlineCount);
    await step('账号渲染', renderBrowserAccounts);
    await step('站点渲染', () => renderSiteTree(buildSiteRows()));
  }

  await step('项目芯片', renderProjectChips);
  await step('盒子芯片', renderBoxChips);
  await step('盒子台账', renderBoxLedger);
  await step('盒子项目下拉', fillBoxProjectOptions);
  await step('盒子站点下拉', fillBoxSiteOptions);
  await step('站点下拉', fillSiteOptions);
  await step('盒子下拉', fillBoxOptions);
  await step('批量条', syncBatchBar);
  lastRefreshFailures = failures;
  await step('横幅', renderCloudBanner);
}

type SortDragKind = 'project' | 'box' | 'account';
interface SortDragInfo {
  kind: SortDragKind;
  key: string;
  group: string;
}

let sortDrag: SortDragInfo | null = null;

function sortableElementOf(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) {
    return null;
  }
  return target.closest<HTMLElement>(
    '#browser-list li.account-card[data-sort-group], #box-list li.site-card[data-box], '
    + '#box-list .box-group-head[data-project-key]',
  );
}

function sortDragInfoOf(el: HTMLElement): SortDragInfo | null {
  if (el.matches('#browser-list li.account-card[data-sort-group]')) {
    return { kind: 'account', key: el.dataset.id ?? '', group: el.dataset.sortGroup ?? '' };
  }
  if (el.matches('#box-list li.site-card[data-box]')) {
    return { kind: 'box', key: el.dataset.box ?? '', group: el.dataset.projectKey ?? '' };
  }
  if (el.matches('#box-list .box-group-head[data-project-key]') && el.dataset.projectKey !== '未归属') {
    return { kind: 'project', key: el.dataset.projectKey ?? '', group: 'projects' };
  }
  return null;
}

function clearSortMark(selector: string, className: string): void {
  document.querySelectorAll(`${selector}.${className}`).forEach((el) => el.classList.remove(className));
}

function clearSortDragMarks(): void {
  clearSortMark('#browser-list li.account-card', 'dragging');
  clearSortMark('#browser-list li.account-card', 'drop-target');
  clearSortMark('#box-list li.site-card', 'dragging');
  clearSortMark('#box-list li.site-card', 'drop-target');
  clearSortMark('#box-list .box-group-head', 'dragging');
  clearSortMark('#box-list .box-group-head', 'drop-target');
  clearSortMark('#box-list .box-group', 'dragging');
}

function disarmSortDrag(): void {
  document.querySelectorAll<HTMLElement>('[data-sort-armed]').forEach((el) => {
    el.draggable = false;
    delete el.dataset.sortArmed;
  });
}

document.addEventListener('pointerdown', (e) => {
  if (!(e.target instanceof Element) || !e.target.closest('.sort-grip')) {
    return;
  }
  const el = sortableElementOf(e.target);
  if (el) {
    el.draggable = true;
    el.dataset.sortArmed = '1';
  }
});

document.addEventListener('pointerup', disarmSortDrag);

function moveKeyToIndex(ids: string[], key: string, targetKey: string): string[] | null {
  const from = ids.indexOf(key);
  const to = ids.indexOf(targetKey);
  if (from < 0 || to < 0 || from === to) {
    return null;
  }
  const next = ids.slice();
  next.splice(from, 1);
  next.splice(to, 0, key);
  return next.join('\u0000') === ids.join('\u0000') ? null : next;
}

document.addEventListener('dragstart', (e) => {
  const el = sortableElementOf(e.target);
  if (!el) {
    return;
  }
  const info = sortDragInfoOf(el);
  if (!info) {
    return;
  }
  sortDrag = info;
  el.classList.add('dragging');
  if (info.kind === 'project') {
    el.closest<HTMLElement>('.box-group')?.classList.add('dragging');
  }
  if (e.dataTransfer) {
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', info.key);
  }
});

document.addEventListener('dragover', (e) => {
  if (!sortDrag) {
    return;
  }
  const el = sortableElementOf(e.target);
  clearSortMark('#browser-list li.account-card', 'drop-target');
  clearSortMark('#box-list li.site-card', 'drop-target');
  clearSortMark('#box-list .box-group-head', 'drop-target');
  if (!el) {
    return;
  }
  const info = sortDragInfoOf(el);
  if (!info || info.kind !== sortDrag.kind || info.group !== sortDrag.group || info.key === sortDrag.key) {
    return;
  }
  e.preventDefault();
  if (e.dataTransfer) {
    e.dataTransfer.dropEffect = 'move';
  }
  el.classList.add('drop-target');
});

document.addEventListener('drop', (e) => {
  if (!sortDrag) {
    return;
  }
  const el = sortableElementOf(e.target);
  if (!el) {
    return;
  }
  const info = sortDragInfoOf(el);
  if (!info || info.kind !== sortDrag.kind || info.group !== sortDrag.group || info.key === sortDrag.key) {
    return;
  }
  e.preventDefault();
  const from = sortDrag;
  sortDrag = null;
  clearSortDragMarks();
  disarmSortDrag();
  const ids = from.kind === 'project'
    ? projects.map((p) => p.id)
    : from.kind === 'box'
      ? boxesOfProject(from.group)
      : browserAccounts.filter((a) => boxOf(a) === from.group).map((a) => a.id);
  const next = moveKeyToIndex(ids, from.key, info.key);
  if (!next) {
    return;
  }
  if (from.kind === 'project') {
    void commitProjectOrder(next, from.key);
  } else if (from.kind === 'box') {
    void commitBoxOrder(from.group, next, from.key);
  } else {
    void commitAccountOrder(from.group, next, from.key);
  }
});

document.addEventListener('dragend', () => {
  if (!sortDrag) {
    return;
  }
  sortDrag = null;
  clearSortDragMarks();
  disarmSortDrag();
});

exportDiagBtn.addEventListener('click', () => {
  void (async () => {
    const [diagRes, forensicsData] = await Promise.all([
      chrome.runtime.sendMessage({ kind: 'ql.diag' }).catch(() => null),
      chrome.storage.local.get(LOCAL_KEYS.forensics).then((s) => s[LOCAL_KEYS.forensics] ?? []).catch(() => []),
    ]);
    const bundle = {
      exportedAt: stampLocal(),
      version: EXT_VERSION,
      // 账号信息脱敏：不含密码/用户名原文，只含结构与状态
      accounts: browserAccounts.map((a) => ({
        id: a.id,
        tabName: a.tabName,
        siteHost: a.siteHost,
        box: boxOf(a),
        hasPassword: a.password,
        tabIds: a.tabIds,
        hasToken: a.hasToken,
        enforcementOff: a.enforcementOff ?? false,
      })),
      boxes,
      rulesState: (diagRes as { result?: { data?: { tabRules?: unknown; parallel?: unknown } } } | null)?.result?.data ?? null,
      diagLog: (await chrome.storage.local.get('ql:diag').then((s) => s['ql:diag'] ?? []).catch(() => [])) as string[],
      forensics: forensicsData,
      //   `drain()` 取出来带回来的）。
      //
      //   三者的分工是**刻意**的，不要合并：
      //     | 字段 | 是什么 | 回答的问题 |
      //     |---|---|---|
      //
      //      所以**导出前请先复现一次问题**，否则拿到的是空数组。
      //      这也是它必须进诊断包的原因：晚一步就永远看不到了。
      appLogs: (diagRes as { result?: { data?: { logs?: unknown[]; logLevel?: string } } } | null)
        ?.result?.data?.logs ?? [],
      logLevel: (diagRes as { result?: { data?: { logLevel?: string } } } | null)?.result?.data?.logLevel ?? null,
    };
    const text = JSON.stringify(bundle, null, 2);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // 剪贴板不可用（无焦点等）：仍会下载文件
    }
    const blob = new Blob([text], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `akso-pass-diag-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    exportDiagBtn.textContent = '已导出 ✓';
    setTimeout(() => {
      exportDiagBtn.textContent = '导出诊断';
    }, 2000);
  })();
});

interface FavDraft {
  name: string;
  path: string;
}

let favDraft: FavDraft[] = [];
/** 已保存内容的快照（JSON）：只用来判断「有未保存的修改」 */
let favSnapshot = '[]';
let favDragFrom = -1;
/** 保存请求期间锁住按钮，避免重复提交；输入仍可继续编辑。 */
let favSaving = false;

const FAILED_FAV_LOAD = DEFAULT_FAVORITES.map((d) => ({ ...d }));

function favDraftKey(items: FavDraft[]): string {
  return JSON.stringify(items.map((x) => ({ name: x.name, path: x.path })));
}

function favIsDirty(): boolean {
  return favDraftKey(favDraft) !== favSnapshot;
}

/** 行内校验：只挡「明显打不开」的路径；补前导`/`由后台统一做 */
function favPathLooksValid(raw: string): boolean {
  const p = raw.trim();
  if (!p) {
    return false;
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(p)) {
    try {
      const u = new URL(p);
      return u.protocol === 'http:' || u.protocol === 'https:';
    } catch {
      return false;
    }
  }
  return !p.startsWith('//') && !p.includes('\\');
}

function favUpdateMeta(): void {
  const dirty = favIsDirty();
  favDirty.hidden = !dirty;
  favSave.disabled = favSaving || !dirty;
  favSave.textContent = favSaving ? '保存中…' : dirty ? '保存修改' : '已保存';
  favSave.title = dirty ? '保存当前修改' : '当前没有未保存的修改';
  const over = favDraft.length > FAVORITES_MAX ? `（上限 ${FAVORITES_MAX}，多出的保存时会被截掉）` : '';
  favCount.textContent = `共 ${favDraft.length} 条${over}`;
}

function favMakeIcon(label: string, cls: string, title: string): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `fav-icon ${cls}`;
  b.textContent = label;
  b.title = title;
  b.setAttribute('aria-label', title);
  return b;
}

function favRender(): void {
  favRows.replaceChildren();
  favDraft.forEach((item, index) => {
    const row = document.createElement('div');
    row.className = 'fav-row';

    const grip = document.createElement('span');
    grip.className = 'fav-grip';
    grip.textContent = '⋮⋮';
    grip.title = '拖动排序';
    grip.draggable = true;
    grip.addEventListener('dragstart', (e) => {
      favDragFrom = index;
      e.dataTransfer?.setData('text/plain', String(index));
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move';
      }
      row.classList.add('dragging');
    });
    grip.addEventListener('dragend', () => {
      favDragFrom = -1;
      row.classList.remove('dragging');
      favRows.querySelectorAll('.drop-target').forEach((el) => el.classList.remove('drop-target'));
    });

    const name = document.createElement('input');
    name.className = 'fav-input fav-name';
    name.type = 'text';
    name.maxLength = 60;
    name.placeholder = '例如：用户管理';
    name.value = item.name;
    name.setAttribute('aria-label', `第 ${index + 1} 条的页面名称`);
    name.addEventListener('input', () => {
      item.name = name.value;
      favUpdateMeta();
    });
    name.addEventListener('blur', () => {
      const bad = !name.value.trim();
      row.classList.toggle('has-error', bad);
      name.title = bad ? '页面名称不能为空' : '';
    });

    const path = document.createElement('input');
    path.className = 'fav-input fav-path';
    path.type = 'text';
    path.maxLength = 2048;
    path.placeholder = '/admin/user-mgmt/users/list';
    path.spellcheck = false;
    path.value = item.path;
    path.setAttribute('aria-label', `第 ${index + 1} 条的页面路径`);
    path.addEventListener('input', () => {
      item.path = path.value;
      favUpdateMeta();
    });
    path.addEventListener('blur', () => {
      const bad = !favPathLooksValid(path.value);
      row.classList.toggle('has-error', bad);
      path.title = bad ? '路径需以 / 开头，或完整的 http(s) 网址' : '';
    });

    const btns = document.createElement('span');
    btns.className = 'fav-row-btns';
    const up = favMakeIcon('↑', 'fav-up', '上移');
    up.disabled = index === 0;
    up.addEventListener('click', () => favMove(index, index - 1));
    const down = favMakeIcon('↓', 'fav-down', '下移');
    down.disabled = index === favDraft.length - 1;
    down.addEventListener('click', () => favMove(index, index + 1));
    const del = favMakeIcon('✕', 'fav-del', '删除这一条');
    del.addEventListener('click', () => favRemove(index));
    btns.append(up, down, del);

    row.addEventListener('dragover', (e) => {
      if (favDragFrom < 0) {
        return;
      }
      e.preventDefault();
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect = 'move';
      }
      row.classList.add('drop-target');
    });
    row.addEventListener('dragleave', () => row.classList.remove('drop-target'));
    row.addEventListener('drop', (e) => {
      e.preventDefault();
      row.classList.remove('drop-target');
      if (favDragFrom >= 0) {
        favMove(favDragFrom, index);
      }
    });

    row.append(grip, name, path, btns);
    favRows.append(row);
  });

  favEmpty.hidden = favDraft.length > 0;
  favUpdateMeta();
}

function favMove(from: number, to: number): void {
  if (from === to || from < 0 || to < 0 || from >= favDraft.length || to >= favDraft.length) {
    return;
  }
  const [item] = favDraft.splice(from, 1);
  favDraft.splice(to, 0, item);
  favDragFrom = -1;
  favRender();
}

function favRemove(index: number): void {
  favDraft.splice(index, 1);
  favRender();
}

async function loadFavoritesEditor(): Promise<void> {
  const res = await sendSafe({ kind: 'favorites.list' });
  const items = res?.kind === 'favorites.list' && res.result.ok ? res.result.data : null;
  favDraft = (items ?? FAILED_FAV_LOAD).map((f) => ({ name: f.name, path: f.path }));
  favSnapshot = favDraftKey(favDraft);
  favRender();
}

function flashFavTip(text: string, bad = false): void {
  favTip.classList.toggle('fav-tip-err', bad);
  favTip.textContent = text;
  setTimeout(() => {
    favTip.textContent = '';
    favTip.classList.remove('fav-tip-err');
  }, bad ? 4000 : 1800);
}

favAdd.addEventListener('click', () => {
  favDraft.push({ name: '', path: '' });
  favRender();
  const last = favRows.lastElementChild?.querySelector<HTMLInputElement>('.fav-name');
  last?.focus();
});

favSave.addEventListener('click', () => {
  void (async () => {
    if (favSaving) {
      return;
    }
    if (!favIsDirty()) {
      flashFavTip('没有需要保存的修改');
      return;
    }
    favSaving = true;
    favUpdateMeta();
    const res = await sendSafe({
      kind: 'favorites.save',
      items: favDraft.map((x) => ({ name: x.name, path: x.path })),
    });
    if (!res || res.kind !== 'favorites.save') {
      favSaving = false;
      favUpdateMeta();
      flashFavTip('保存失败：后台没有响应', true);
      return;
    }
    if (!res.result.ok) {
      favSaving = false;
      favUpdateMeta();
      flashFavTip(`保存失败：${res.result.error}`, true);
      return;
    }
    const r = res.result.data;
    favDraft = r.items.map((x) => ({ name: x.name, path: x.path }));
    favSnapshot = favDraftKey(favDraft);
    favSaving = false;
    favRender();
    const parts = [`已保存 ${r.items.length} 条`];
    if (r.skipped) {
      parts.push(`忽略 ${r.skipped} 条（名称为空或路径不合法）`);
    }
    if (r.duplicates) {
      parts.push(`合并重复 ${r.duplicates} 条`);
    }
    if (r.truncated) {
      parts.push(`截断 ${r.truncated} 条`);
    }
    flashFavTip(`${parts.join('，')} ✓`);
  })();
});

favReset.addEventListener('click', () => {
  void (async () => {
    if (favIsDirty() && !confirm('恢复内置默认会丢弃当前未保存的修改，继续？')) {
      return;
    }
    const res = await sendSafe({ kind: 'favorites.reset' });
    if (!res || res.kind !== 'favorites.reset') {
      flashFavTip('恢复默认失败：后台没有响应', true);
      return;
    }
    if (!res.result.ok) {
      flashFavTip(`恢复默认失败：${res.result.error}`, true);
      return;
    }
    favDraft = res.result.data.map((x) => ({ name: x.name, path: x.path }));
    favSnapshot = favDraftKey(favDraft);
    favRender();
    flashFavTip('已恢复默认 ✓');
  })();
});

window.addEventListener('beforeunload', (e) => {
  if (!favIsDirty()) {
    return;
  }
  e.preventDefault();
  e.returnValue = '';
});

// 顺序：账号（含统计/卡片）→ 站点 → 盒子 → 下拉填充
void refreshAll();
void fillHotkeyHints();
void loadFavoritesEditor();

// 个人中心登录卡底部的「使用浏览器授权登录」沿用既有设备流；批准成功后回到个人中心。
if (new URLSearchParams(window.location.search).get('device') === '1') {
  const cleanUrl = new URL(window.location.href);
  cleanUrl.searchParams.delete('device');
  window.history.replaceState(null, '', `${cleanUrl.pathname}${cleanUrl.search}${cleanUrl.hash}`);
  void (async () => {
    await refreshAll();
    if (!cloudAuthorized) await retryDeviceLogin();
    if (cloudAuthorized) window.location.replace('../profile/profile.html');
  })();
}

setInterval(() => void refreshAll(), 3000);

// 关闭瞬时弹层
function dismissTransientSurfaces(): void {
  closeUpdateDialog();
  hideBoxModal();
  hideSiteModal();
  closeCloudMenu();
  setHelpOpen(false);
  for (const close of [...accountEditorClosers]) {
    close();
  }
}

function refreshOnForeground(): void {
  if (document.visibilityState !== 'visible') {
    dismissTransientSurfaces();
    return;
  }
  lastListKey = '';
  lastSitesKey = '';
  lastChipsKey = '';
  lastBoxOptions = '';
  lastLedgerKey = '';
  void refreshAll();
}
document.addEventListener('visibilitychange', refreshOnForeground);
window.addEventListener('focus', refreshOnForeground);

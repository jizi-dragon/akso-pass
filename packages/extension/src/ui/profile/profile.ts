// 个人中心：云端身份 + 账号规模 + 四个快捷键功能的累计次数 + 本机日志
//
// 数据来源，全都不落第二份：
//   ① `cloud.state`（云端登录态 / 邮箱 / 昵称 / 头像 / 云端地址）
//   ② `par.list` / `par.sites` / `par.boxes`（与账号中心同一份数据）
//   ③ `shared/usage-stats.ts`（本机 chrome.storage.local，只有次数）
//   ④ `ql.logs`（SW 证据环的**只读**快照：200 条，已打码；不 drain，看日志不会把现场证据吃掉）
import { EXT_VERSION, LOCAL_KEYS } from '../../shared/constants';
import { extensionsPageText } from '../../shared/browser-env';
import type { LogLevel, LogRecord } from '../../shared/log';
import { currentShortcuts } from '../../shared/shortcuts';
import { clearUsage, readUsage, USAGE_FEATURES, type UsageStats } from '../../shared/usage-stats';
import { send } from '../send';

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`缺少元素 #${id}`);
  return node as T;
}

const verChip = el('ver-chip');
const avatarEl = el<HTMLImageElement>('pf-avatar');
const nameEl = el('pf-name');
const emailEl = el('pf-email');
const cloudEl = el('pf-cloud');
const statusEl = el('pf-status');
const accountsEl = el('pf-accounts');
const sitesEl = el('pf-sites');
const boxesEl = el('pf-boxes');
const onlineEl = el('pf-online');
const usageEl = el<HTMLUListElement>('pf-usage');
const totalEl = el('pf-total');
const refreshEl = el<HTMLButtonElement>('pf-refresh');
const clearEl = el<HTMLButtonElement>('pf-clear');
const logEl = el<HTMLDivElement>('pf-log');
const logEmptyEl = el('pf-log-empty');
const logLevelEl = el('pf-log-level');
const logRefreshEl = el<HTMLButtonElement>('pf-log-refresh');
const logExportEl = el<HTMLButtonElement>('pf-log-export');

verChip.textContent = `v${EXT_VERSION}`;

let stats: UsageStats = { total: 0, features: {} };
let logs: LogRecord[] = [];
let logLevel: LogLevel | 'unknown' = 'unknown';
/** 用户现绑的键位（chrome://extensions/shortcuts 里可能改过） */
let shortcutLabels: Record<string, string> = {};

/** 云端身份 */
async function loadIdentity(): Promise<void> {
  try {
    const res = await send({ kind: 'cloud.state' });
    if (!res || res.kind !== 'cloud.state' || !res.result.ok) {
      throw new Error('取不到云端状态');
    }
    const data = res.result.data;
    if (data.authorized) {
      const display = data.displayName?.trim() || data.email;
      nameEl.textContent = display;
      emailEl.textContent = data.email;
      statusEl.textContent = '已登录';
      statusEl.className = 'pf-chip is-ok';
      if (data.avatar) {
        avatarEl.src = data.avatar;
        avatarEl.hidden = false;
      } else {
        avatarEl.hidden = true;
      }
    } else {
      nameEl.textContent = '未登录云端';
      emailEl.textContent = '登录云端后才能同步账号与站点';
      statusEl.textContent = '未登录';
      statusEl.className = 'pf-chip is-bad';
      avatarEl.hidden = true;
    }
    cloudEl.textContent = `云端地址：${data.baseUrl || '—'}`;
  } catch {
    nameEl.textContent = '未登录云端';
    emailEl.textContent = '取不到云端状态（后端未应答或未登录）';
    statusEl.textContent = '未知';
    statusEl.className = 'pf-chip';
  }
}

/** 账号规模 */
async function loadScale(): Promise<void> {
  try {
    const [listRes, siteRes, boxRes] = await Promise.all([
      send({ kind: 'par.list' }),
      send({ kind: 'par.sites' }),
      send({ kind: 'par.boxes' }),
    ]);
    if (listRes?.kind === 'par.list' && listRes.result.ok) {
      const accounts = listRes.result.data ?? [];
      accountsEl.textContent = String(accounts.length);
      const hosts = new Set(accounts.map((a) => a.siteHost).filter(Boolean));
      if (!(siteRes?.kind === 'par.sites' && siteRes.result.ok)) {
        sitesEl.textContent = String(hosts.size);
      }
      const online = accounts.reduce((sum, a) => sum + (a.tabIds?.length ?? 0), 0);
      onlineEl.textContent = String(online);
    } else {
      accountsEl.textContent = '—';
      onlineEl.textContent = '—';
    }
    if (siteRes?.kind === 'par.sites' && siteRes.result.ok) {
      sitesEl.textContent = String(siteRes.result.data?.length ?? 0);
    }
    if (boxRes?.kind === 'par.boxes' && boxRes.result.ok) {
      boxesEl.textContent = String(boxRes.result.data?.boxes.length ?? 0);
    }
  } catch {
    accountsEl.textContent = '—';
  }
}

/** 统计：只列四个功能的累计次数（用户口径：不要图表） */
function renderStats(): void {
  usageEl.textContent = '';
  for (const feature of USAGE_FEATURES) {
    const li = document.createElement('li');
    li.className = 'pf-usage-row';

    const name = document.createElement('span');
    name.className = 'pf-usage-name';
    name.textContent = feature.name;
    const shortcut = document.createElement('kbd');
    shortcut.className = 'pf-kbd';
    const liveKey = shortcutLabels[feature.command];
    if (feature.id === 'quickJump') {
      // Alt+2 是页面热键（固定）；quick-debug 命令若另绑了键，两个键都能用
      shortcut.textContent = liveKey ? `${feature.shortcut} / ${liveKey}` : feature.shortcut;
    } else {
      shortcut.textContent = liveKey === undefined ? feature.shortcut : (liveKey || '未绑定');
    }
    name.append(shortcut);

    const count = document.createElement('span');
    count.className = 'pf-usage-count';
    count.textContent = String(stats.features[feature.id] ?? 0);

    li.append(name, count);
    li.title = feature.hint;
    usageEl.append(li);
  }
  totalEl.textContent = String(stats.total);
}

async function refreshStats(): Promise<void> {
  stats = await readUsage();
  renderStats();
}

function pad(value: number, width = 2): string {
  return String(value).padStart(width, '0');
}

/** `2026-12-11 17:21:01.123`（日志抬头与导出行都用这一个格式） */
function fmtTime(t: number): string {
  const d = new Date(t);
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ` +
    `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`
  );
}

/** 日志行：`时间 [级别] 命名空间 消息` */
function fmtLogLine(record: LogRecord): string {
  return `${fmtTime(record.t)} [${record.level.padEnd(5)}] ${record.ns} ${record.msg}`;
}

function renderLogs(): void {
  logLevelEl.textContent = `级别 ${logLevel}`;
  if (!logs.length) {
    logEl.hidden = true;
    logEl.textContent = '';
    logEmptyEl.hidden = false;
    return;
  }
  logEmptyEl.hidden = true;
  logEl.hidden = false;
  // 按时间顺序，最新在最下面；渲染完滚到底（和看终端一个习惯）
  logEl.textContent = '';
  for (const record of logs) {
    const row = document.createElement('div');
    row.className = `pf-log-row is-${record.level}`;

    const time = document.createElement('span');
    time.className = 'pf-log-time';
    time.textContent = fmtTime(record.t);

    const level = document.createElement('span');
    level.className = 'pf-log-lv';
    level.textContent = record.level;

    const ns = document.createElement('span');
    ns.className = 'pf-log-ns';
    ns.textContent = record.ns;

    const msg = document.createElement('span');
    msg.className = 'pf-log-msg';
    msg.textContent = record.msg;

    row.append(time, level, ns, msg);
    logEl.append(row);
  }
  logEl.scrollTop = logEl.scrollHeight;
}

/** 取 SW 证据环的只读快照（`ql.logs`，不 drain） */
async function refreshLogs(): Promise<void> {
  try {
    const res = await send({ kind: 'ql.logs' });
    if (!res || res.kind !== 'ql.logs' || !res.result.ok) {
      const detail = res && res.kind === 'ql.logs' && !res.result.ok ? res.result.error : '';
      throw new Error(detail || '取不到日志');
    }
    logs = res.result.data.records ?? [];
    logLevel = res.result.data.level ?? 'unknown';
  } catch (e) {
    logs = [];
    logLevel = 'unknown';
    logEmptyEl.textContent =
      `取不到日志：${e instanceof Error ? e.message : String(e)}。`
      + `后台可能还是旧版本，请到 ${extensionsPageText()} 点「重新加载」后再打开本页。`;
  }
  renderLogs();
}

let exportBusy = false;

function exportLogs(): void {
  if (exportBusy) return;
  exportBusy = true;
  void (async () => {
    await refreshLogs();
    const header = [
      '# Akso Pass 日志导出',
      `版本: ${EXT_VERSION}`,
      `导出时间: ${fmtTime(Date.now())}`,
      `日志级别: ${logLevel}`,
      `记录条数: ${logs.length}`,
      '# 说明：日志在写入时已打码（不含口令与令牌）；只有最近 200 条。',
      '',
    ].join('\n');
    const text = header + logs.map(fmtLogLine).join('\n') + (logs.length ? '\n' : '');
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // 剪贴板不可用（无焦点等）：仍会下载文件
    }
    const stamp = fmtTime(Date.now()).replace(/[-: ]/g, '').slice(0, 14);
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `akso-pass-log-${stamp}.log`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);

    const label = logExportEl.textContent;
    logExportEl.textContent = '已导出 ✓';
    setTimeout(() => {
      logExportEl.textContent = label;
      exportBusy = false;
    }, 2000);
  })();
}

refreshEl.addEventListener('click', () => {
  refreshEl.disabled = true;
  void (async () => {
    await Promise.all([loadIdentity(), loadScale(), refreshStats(), refreshLogs()]);
    refreshEl.disabled = false;
  })();
});

clearEl.addEventListener('click', () => {
  const ok = window.confirm('清空后这些次数无法恢复，确定清空吗？');
  if (!ok) return;
  void (async () => {
    await clearUsage();
    await refreshStats();
  })();
});

logRefreshEl.addEventListener('click', () => {
  void refreshLogs();
});

logExportEl.addEventListener('click', () => {
  exportLogs();
});

// 别的标签页在用功能时，这里立即跟着变（同一个 storage.local）
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local' || !changes[LOCAL_KEYS.usageStats]) return;
  void refreshStats();
});

async function loadShortcuts(): Promise<void> {
  shortcutLabels = await currentShortcuts();
  renderStats();
}

void loadIdentity();
void loadShortcuts();
void loadScale();
void refreshStats();
void refreshLogs();

// 个人中心：云端身份 + 账号规模 + 功能使用统计
//
// 数据来源只有三处，全都不落第二份：
//   ① `cloud.state`（云端登录态 / 邮箱 / 昵称 / 头像 / 云端地址）
//   ② `par.list`（账号、站点、盒子、在线页签）—— 与账号中心同一份数据
//   ③ `shared/usage-stats.ts`（本机 chrome.storage.local）
import { EXT_VERSION, LOCAL_KEYS } from '../../shared/constants';
import {
  clearUsage,
  readUsage,
  recentDays,
  USAGE_FEATURES,
  type UsageStats,
} from '../../shared/usage-stats';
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
const totalEl = el('pf-total');
const todayEl = el('pf-today');
const weekEl = el('pf-week');
const trendEl = el('pf-trend');
const featuresEl = el<HTMLUListElement>('pf-features');
const emptyEl = el('pf-empty');
const refreshEl = el<HTMLButtonElement>('pf-refresh');
const clearEl = el<HTMLButtonElement>('pf-clear');

verChip.textContent = `v${EXT_VERSION}`;

let stats: UsageStats = { total: 0, days: {}, features: {} };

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

function dayKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** 统计：总数 / 今天 / 近 7 天 / 30 天趋势 / 按功能 */
function renderStats(): void {
  const now = new Date();
  totalEl.textContent = String(stats.total);
  todayEl.textContent = String(stats.days[dayKey(now)] ?? 0);
  let week = 0;
  for (let i = 0; i < 7; i += 1) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    week += stats.days[dayKey(d)] ?? 0;
  }
  weekEl.textContent = String(week);

  // 30 天条形
  const series = recentDays(stats, 30, now);
  const max = Math.max(1, ...series.map((p) => p.count));
  trendEl.textContent = '';
  for (const point of series) {
    const bar = document.createElement('span');
    bar.className = point.count > 0 ? 'pf-trend-bar is-on' : 'pf-trend-bar';
    const height = point.count === 0 ? 2 : Math.max(4, Math.round((point.count / max) * 52));
    bar.style.height = `${height}px`;
    bar.title = `${point.day}：${point.count} 次`;
    trendEl.append(bar);
  }

  // 按功能（只列真正用过的；全没用过时给一句引导）
  featuresEl.textContent = '';
  const rows = USAGE_FEATURES.map((f) => ({
    def: f,
    stat: stats.features[f.id] ?? { total: 0, last: 0 },
  }))
    // ★ 用过的排前面，没用过的也列出来（0 次）—— 页面要能回答「都统计了什么」
    .sort((a, b) => b.stat.total - a.stat.total);
  const top = Math.max(1, ...rows.map((r) => r.stat.total));

  for (const row of rows) {
    const li = document.createElement('li');
    li.className = 'pf-feature';

    const name = document.createElement('span');
    name.className = 'pf-feature-name';
    name.textContent = row.def.name;
    const group = document.createElement('span');
    group.className = 'pf-feature-group';
    group.textContent = row.def.group;
    name.append(group);

    const track = document.createElement('span');
    track.className = 'pf-feature-bar';
    const fill = document.createElement('i');
    const ratio = row.stat.total === 0 ? 0 : Math.max(3, Math.round((row.stat.total / top) * 100));
    fill.style.width = `${ratio}%`;
    track.append(fill);

    const count = document.createElement('span');
    count.className = 'pf-feature-count';
    count.textContent = String(row.stat.total);
    if (row.stat.last > 0) {
      const last = document.createElement('small');
      last.textContent = lastUsedText(row.stat.last);
      count.append(last);
    }

    li.append(name, track, count);
    li.title = row.def.hint;
    featuresEl.append(li);
  }
  emptyEl.hidden = stats.total > 0;
}

/** 「刚刚 / N 分钟前 / N 小时前 / N 天前」 */
function lastUsedText(at: number): string {
  const diff = Date.now() - at;
  if (diff < 60_000) return '刚刚';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
  return `${Math.floor(diff / 86_400_000)} 天前`;
}

async function refreshStats(): Promise<void> {
  stats = await readUsage();
  renderStats();
}

refreshEl.addEventListener('click', () => {
  refreshEl.disabled = true;
  void (async () => {
    await Promise.all([loadIdentity(), loadScale(), refreshStats()]);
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

// 别的标签页在用功能时，这里立即跟着变（同一个 storage.local）
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local' || !changes[LOCAL_KEYS.usageStats]) return;
  void refreshStats();
});

void loadIdentity();
void loadScale();
void refreshStats();

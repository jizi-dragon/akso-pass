// 项目 / 盒子 / 账号排序的浏览器级回归（v4.9.16）：真起 Chromium 打开并行账号页，
// 用本地云端桩核对：默认只显示第一个项目的第一个盒子且无「全部」入口、筛选联动、
// 上下箭头与拖放（盒内账号 / 项目内盒子 / 全局项目）保存的 id 顺序、新建盒子弹窗；
// 盒子管理默认折叠项目、可展开收起，项目排序胶囊与盒内排序控件分层。
import { chromium } from 'playwright-core';
import { createHash } from 'node:crypto';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIST = path.join(ROOT, 'dist');
const TMP = path.join(ROOT, 'tmp');
const TESTDIST = path.join(TMP, 'ui-order-sort-dist');
fs.rmSync(TESTDIST, { recursive: true, force: true });
fs.cpSync(DIST, TESTDIST, { recursive: true });
const mf = JSON.parse(fs.readFileSync(path.join(TESTDIST, 'manifest.json'), 'utf8'));
mf.host_permissions = ['*://*/*'];
fs.writeFileSync(path.join(TESTDIST, 'manifest.json'), JSON.stringify(mf, null, 2));
const extId = [...createHash('sha256').update(Buffer.from(mf.key, 'base64')).digest('hex').slice(0, 32)]
  .map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');

function findPwChromium() {
  const mp = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright');
  const dirs = fs.readdirSync(mp).filter((d) => /^chromium/i.test(d)).sort().reverse();
  for (const d of dirs) for (const sub of ['chrome-win64', 'chrome-win']) {
    const p = path.join(mp, d, sub, 'chrome.exe');
    if (fs.existsSync(p)) return p;
  }
  return null;
}
const results = [];
function check(name, ok, detail) {
  results.push(ok);
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}

const projects = [
  { id: 'p1', name: '项目甲', note: '', siteCount: 1, accountCount: 3, sortOrder: 0 },
  { id: 'p2', name: '项目乙', note: '', siteCount: 1, accountCount: 1, sortOrder: 1 },
  { id: 'p3', name: '项目丙', note: '', siteCount: 1, accountCount: 2, sortOrder: 2 },
];
const sites = [
  { id: 's1', host: 'a.example.com', name: '站点甲', displayName: '站点甲', baseUrl: 'https://a.example.com', note: '', kind: '', projectId: 'p1', projectName: '项目甲', accountCount: 3 },
  { id: 's2', host: 'b.example.com', name: '站点乙', displayName: '站点乙', baseUrl: 'https://b.example.com', note: '', kind: '', projectId: 'p2', projectName: '项目乙', accountCount: 1 },
  { id: 's3', host: 'c.example.com', name: '站点丙', displayName: '站点丙', baseUrl: 'https://c.example.com', note: '', kind: '', projectId: 'p3', projectName: '项目丙', accountCount: 2 },
];
let boxes = [
  { name: '甲一', isDefault: false, disabled: false, autoDisabled: false, count: 2, renameable: true, deletable: true, bindable: true, siteId: '', siteName: '', projectId: 'p1', projectName: '项目甲', sortOrder: 0 },
  { name: '甲二', isDefault: false, disabled: false, autoDisabled: false, count: 1, renameable: true, deletable: true, bindable: true, siteId: '', siteName: '', projectId: 'p1', projectName: '项目甲', sortOrder: 1 },
  { name: '乙一', isDefault: false, disabled: false, autoDisabled: false, count: 1, renameable: true, deletable: true, bindable: true, siteId: '', siteName: '', projectId: 'p2', projectName: '项目乙', sortOrder: 0 },
  { name: '丙一', isDefault: false, disabled: false, autoDisabled: false, count: 2, renameable: true, deletable: true, bindable: true, siteId: '', siteName: '', projectId: 'p3', projectName: '项目丙', sortOrder: 0 },
  { name: '默认盒子', isDefault: true, disabled: true, autoDisabled: true, count: 0, renameable: false, deletable: false, bindable: false, siteId: '', siteName: '', projectId: '', projectName: '', sortOrder: 0 },
];
let accounts = [
  { id: 'a1', username: 'a1u', tabName: '甲一账号1', siteId: 's1', siteHost: 'a.example.com', box: '甲一', sortOrder: 0, hasPassword: true, createdAt: 1, updatedAt: 1 },
  { id: 'a2', username: 'a2u', tabName: '甲一账号2', siteId: 's1', siteHost: 'a.example.com', box: '甲一', sortOrder: 1, hasPassword: true, createdAt: 1, updatedAt: 1 },
  { id: 'a3', username: 'a3u', tabName: '甲二账号1', siteId: 's1', siteHost: 'a.example.com', box: '甲二', sortOrder: 0, hasPassword: true, createdAt: 1, updatedAt: 1 },
  { id: 'b1', username: 'b1u', tabName: '乙一账号1', siteId: 's2', siteHost: 'b.example.com', box: '乙一', sortOrder: 0, hasPassword: true, createdAt: 1, updatedAt: 1 },
  { id: 'c1', username: 'c1u', tabName: '丙一账号1', siteId: 's3', siteHost: 'c.example.com', box: '丙一', sortOrder: 0, hasPassword: true, createdAt: 1, updatedAt: 1 },
  { id: 'c2', username: 'c2u', tabName: '丙一账号2', siteId: 's3', siteHost: 'c.example.com', box: '丙一', sortOrder: 1, hasPassword: true, createdAt: 1, updatedAt: 1 },
];
const sortedBoxes = () => {
  const rank = new Map(projects.map((p, i) => [p.id, i]));
  return [...boxes].sort((a, b) => {
    const ra = rank.get(a.projectId) ?? projects.length;
    const rb = rank.get(b.projectId) ?? projects.length;
    return ra - rb || a.sortOrder - b.sortOrder;
  });
};
const state = () => ({
  format: 'akso-cloud-ui-state', revision: 1, defaultBox: '默认盒子', projects,
  sites, boxes: sortedBoxes(),
  accounts: accounts.map((a) => ({
    ...a, box: a.box === '默认盒子' ? '' : a.box,
  })).sort((a, b) => {
    const ai = sortedBoxes().findIndex((box) => box.name === (a.box || '默认盒子'));
    const bi = sortedBoxes().findIndex((box) => box.name === (b.box || '默认盒子'));
    return ai - bi || a.sortOrder - b.sortOrder;
  }),
});
const hits = [];
const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const u = new URL(req.url, 'http://x');
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : null;
    hits.push([req.method, u.pathname, body]);
    const json = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
    if (u.pathname === '/api/ui/state') return json(200, state());
    if (u.pathname === '/api/projects/sort' && req.method === 'POST') {
      const order = body.ids;
      projects.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)).forEach((p, i) => { p.sortOrder = i; });
      return json(200, { ok: true });
    }
    if (u.pathname === '/api/boxes/sort' && req.method === 'POST') {
      const { projectId, ids } = body;
      ids.forEach((name, i) => { const b = boxes.find((x) => x.name === name); if (b) b.sortOrder = i; });
      return json(200, { ok: true });
    }
    if (u.pathname === '/api/accounts/sort' && req.method === 'POST') {
      const { box, ids } = body;
      ids.forEach((id, i) => { const a = accounts.find((x) => x.id === id); if (a) a.sortOrder = i; });
      return json(200, { ok: true });
    }
    if (u.pathname === '/api/boxes') return json(200, { format: 'akso-cloud-boxes', default: '默认盒子', boxes: boxes.map((b) => ({ ...b, count: accounts.filter((a) => a.box === b.name).length })) });
    if (u.pathname === '/api/accounts') {
      const arr = accounts.map((a) => ({ ...a, box: a.box === '默认盒子' ? '' : a.box, siteName: sites.find((s) => s.id === a.siteId)?.name ?? '', siteHost: a.siteHost, color: '#1e6fff', hasPassword: true }));
      return json(200, { format: 'akso-cloud-accounts', accounts: arr, boxes: boxes.map((b) => b.name) });
    }
    if (u.pathname === '/api/sites') return json(200, { format: 'akso-cloud-sites', sites });
    if (u.pathname === '/api/projects') return json(200, { format: 'akso-cloud-projects', projects });
    if (u.pathname === '/api/auth/me' || u.pathname === '/api/auth/profile') return json(200, { email: 'probe@local', displayName: 'probe', avatar: '', dingtalk: { enabled: false, bound: false, unionId: '', activated: false } });
    return json(200, { ok: true, format: 'unknown', items: [] });
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}`;
const profile = path.join(TMP, 'ui-order-sort-profile');
fs.rmSync(profile, { recursive: true, force: true });
const exe = findPwChromium();
if (!exe) { console.error('no chromium'); process.exit(2); }
const ctx = await chromium.launchPersistentContext(profile, { executablePath: exe, headless: true, args: [`--disable-extensions-except=${TESTDIST}`, `--load-extension=${TESTDIST}`, '--no-first-run', '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-features=CalculateNativeWinOcclusion,IntensiveWakeUpThrottling', '--disable-gpu', '--disable-background-networking', '--disable-component-update', '--disable-sync', '--mute-audio', '--disable-default-apps'] });
const page = await ctx.newPage();
await page.setViewportSize({ width: 1440, height: 900 });
// 排序接口先做乐观渲染、再 refreshAll 回读：条件成立后保持一个短暂稳定窗，
// 防止读到"乐观态刚出现、旧回读还没落地"的中间画面。
const stable = async (fn, stableMs = 250, timeoutMs = 8000) => {
  const start = Date.now();
  let since = 0;
  for (;;) {
    let ok = false;
    try { ok = await page.evaluate(fn); } catch { ok = false; }
    if (ok) {
      if (!since) since = Date.now();
      if (Date.now() - since >= stableMs) return true;
    } else {
      since = 0;
    }
    if (Date.now() - start >= timeoutMs) throw new Error('等待排序后的 DOM 稳定超时');
    await page.waitForTimeout(30);
  }
};
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
const shotDir = process.env.ORDER_UI_SHOTS ? path.join(TMP, 'ui-order-shots') : '';
const shot = async (name) => {
  if (!shotDir) return;
  fs.mkdirSync(shotDir, { recursive: true });
  await page.screenshot({ path: path.join(shotDir, name) });
};
try {
  await page.goto(`chrome-extension://${extId}/ui/parallel/parallel.html`);
  await page.evaluate((base) => chrome.storage.local.set({
    'ql:cloudAuth': { baseUrl: base, token: 'verify-fake-token', email: 'probe@local', displayName: 'probe' },
  }), BASE);
  await page.reload();
  await page.waitForSelector('#browser-list .account-card', { timeout: 15000 });
  await page.waitForSelector('#box-list li.site-card', { state: 'attached', timeout: 15000 });
  const chips = await page.evaluate(() => [...document.querySelectorAll('#project-chips .chip')].map((e) => e.textContent.trim()));
  check('project chips show sorted projects + counts without 全部', JSON.stringify(chips) === JSON.stringify(['项目甲3', '项目乙1', '项目丙2']), JSON.stringify(chips));
  const defaultBoxes = await page.evaluate(() => [...document.querySelectorAll('#box-chips .chip')].map((e) => e.textContent.trim()));
  check('default opens first project first box only', JSON.stringify(defaultBoxes) === JSON.stringify(['甲一2', '甲二1']), JSON.stringify(defaultBoxes));
  const defaultOrder = await page.evaluate(() => [...document.querySelectorAll('#browser-list .account-card .alias')].map((e) => e.textContent));
  check('default account cards follow account sortOrder within first box', JSON.stringify(defaultOrder) === JSON.stringify(['甲一账号1', '甲一账号2']), JSON.stringify(defaultOrder));
  const allChipCount = await page.evaluate(() => [...document.querySelectorAll('#project-chips .chip, #box-chips .chip')].filter((e) => e.textContent.includes('全部')).length);
  check('no 全部 chip in project/box filters', allChipCount === 0, String(allChipCount));
  await shot('accounts.png');

  await page.click('#add-account-btn');
  const addModal = await page.evaluate(() => ({
    open: !document.getElementById('add-account-modal').classList.contains('hidden'),
    pairs: document.querySelectorAll('#par-form .field-pair').length,
    tabs: [...document.querySelectorAll('.tabs .tab')].map((e) => e.textContent.trim()),
  }));
  check('add account opens two-column modal, old tab gone', addModal.open && addModal.pairs === 2 && !addModal.tabs.includes('添加账号'), JSON.stringify(addModal));
  await shot('add-account-modal.png');
  await page.click('#add-account-close');

  await page.evaluate(() => [...document.querySelectorAll('#project-chips .chip')].find((e) => e.textContent.includes('项目乙')).click());
  await stable(() => [...document.querySelectorAll('#box-chips .chip')].map((e) => e.textContent.trim()).join('|') === '乙一1' && [...document.querySelectorAll('#browser-list .account-card .alias')].map((e) => e.textContent).join('|') === '乙一账号1');
  const p2boxes = await page.evaluate(() => [...document.querySelectorAll('#box-chips .chip')].map((e) => e.textContent.trim()));
  const p2accounts = await page.evaluate(() => [...document.querySelectorAll('#browser-list .account-card .alias')].map((e) => e.textContent));
  check('switching project shows only its boxes and accounts', JSON.stringify(p2boxes) === JSON.stringify(['乙一1']) && JSON.stringify(p2accounts) === JSON.stringify(['乙一账号1']), JSON.stringify([p2boxes, p2accounts]));
  await shot('accounts-project.png');
  await page.evaluate(() => [...document.querySelectorAll('#project-chips .chip')].find((e) => e.textContent.includes('项目甲')).click());
  await stable(() => [...document.querySelectorAll('#box-chips .chip')].map((e) => e.textContent.trim()).join('|') === '甲一2|甲二1');

  const p1boxes = await page.evaluate(() => [...document.querySelectorAll('#box-chips .chip')].map((e) => e.textContent.trim()));
  check('project filter limits box chips to project boxes', JSON.stringify(p1boxes) === JSON.stringify(['甲一2', '甲二1']), JSON.stringify(p1boxes));
  await page.click('.tabs .tab[data-tab="boxes"]');
  await stable(() => document.querySelectorAll('#box-list .box-group').length === 4);
  const groupInfo = await page.evaluate(() => [...document.querySelectorAll('#box-list .box-group')].map((g) => {
    const head = g.querySelector('.box-group-head');
    const ps = head.querySelector('.project-sort');
    const children = [...head.children];
    return {
      key: g.dataset.projectGroup,
      name: head.querySelector('.box-group-name')?.textContent ?? '',
      open: g.classList.contains('is-open'),
      bodyHidden: g.querySelector('.box-group-body').hidden,
      expanded: head.querySelector('.box-group-toggle').getAttribute('aria-expanded'),
      visibleRows: [...g.querySelectorAll('li.site-card')].filter((r) => r.offsetParent !== null).length,
      totalRows: g.querySelectorAll('li.site-card').length,
      hasProjectSort: !!ps,
      sortText: ps?.textContent.replace(/\s+/g, '') ?? '',
      sortLast: !!ps && children[children.length - 1] === ps,
      arrowLabels: [...head.querySelectorAll('.project-sort .sort-arrow')].map((b) => b.getAttribute('aria-label')),
      unassignedNameCount: head.querySelectorAll('.box-group-name').length,
      fixed: head.querySelector('.box-group-fixed')?.textContent.trim() ?? '',
    };
  }));
  check('box ledger shows project groups in server sort; unassigned has no duplicate name', JSON.stringify(groupInfo.map((g) => g.name)) === JSON.stringify(['项目甲', '项目乙', '项目丙', '']), JSON.stringify(groupInfo.map((g) => g.name)));
  check('projects default collapsed and only project sort is visible', groupInfo.every((g) => !g.open && g.bodyHidden && g.expanded === 'false' && g.visibleRows === 0) && groupInfo.reduce((n, g) => n + g.totalRows, 0) === 5, JSON.stringify(groupInfo.map((g) => ({ key: g.key, open: g.open, visibleRows: g.visibleRows }))));
  check('project sort is a separate right-aligned 「项目排序」 control', groupInfo.filter((g) => g.key !== '未归属').every((g) => g.hasProjectSort && g.sortLast && g.sortText.includes('项目排序') && JSON.stringify(g.arrowLabels) === JSON.stringify(['上移项目', '下移项目'])), JSON.stringify(groupInfo.map((g) => ({ sortText: g.sortText, labels: g.arrowLabels, last: g.sortLast }))));
  const unassignedGroup = groupInfo.find((g) => g.key === '未归属');
  check('unassigned group is fixed last without project sort controls', !!unassignedGroup && !unassignedGroup.hasProjectSort && unassignedGroup.fixed === '固定末尾' && unassignedGroup.unassignedNameCount === 0, JSON.stringify(unassignedGroup));
  await shot('box-manage-collapsed.png');
  await page.evaluate(() => document.querySelector('#box-list .box-group-head[data-project-key="p2"] .box-group-toggle').click());
  await stable(() => document.querySelector('#box-list .box-group[data-project-group="p2"]').classList.contains('is-open'));
  const p2Open = await page.evaluate(() => {
    const g = document.querySelector('#box-list .box-group[data-project-group="p2"]');
    return {
      open: g.classList.contains('is-open'),
      hidden: g.querySelector('.box-group-body').hidden,
      expanded: g.querySelector('.box-group-toggle').getAttribute('aria-expanded'),
      rows: [...g.querySelectorAll('li.site-card')].filter((r) => r.offsetParent !== null).map((r) => r.dataset.box),
      othersOpen: [...document.querySelectorAll('#box-list .box-group')].filter((x) => x !== g).filter((x) => x.classList.contains('is-open')).length,
    };
  });
  check('click project toggle expands only that project and reveals its boxes', p2Open.open && !p2Open.hidden && p2Open.expanded === 'true' && JSON.stringify(p2Open.rows) === JSON.stringify(['乙一']) && p2Open.othersOpen === 0, JSON.stringify(p2Open));
  await shot('box-manage-expanded.png');
  await page.evaluate(() => document.querySelector('#box-list .box-group-head[data-project-key="p2"] .box-group-toggle').click());
  await stable(() => !document.querySelector('#box-list .box-group[data-project-group="p2"]').classList.contains('is-open'));
  const p2Closed = await page.evaluate(() => {
    const g = document.querySelector('#box-list .box-group[data-project-group="p2"]');
    return { open: g.classList.contains('is-open'), hidden: g.querySelector('.box-group-body').hidden, expanded: g.querySelector('.box-group-toggle').getAttribute('aria-expanded') };
  });
  check('click project toggle again collapses it', !p2Closed.open && p2Closed.hidden && p2Closed.expanded === 'false', JSON.stringify(p2Closed));
  await page.evaluate(() => document.querySelector('#box-list .box-group-head[data-project-key="p2"] .box-group-toggle').click());
  await stable(() => document.querySelector('#box-list .box-group[data-project-group="p2"]').classList.contains('is-open'));
  const ledgerBoxes = await page.evaluate(() => [...document.querySelectorAll('#box-list li.site-card')].map((e) => e.dataset.box));
  check('box ledger order: 甲一 → 甲二 → 乙一 → 丙一 → 默认盒子', JSON.stringify(ledgerBoxes) === JSON.stringify(['甲一', '甲二', '乙一', '丙一', '默认盒子']), JSON.stringify(ledgerBoxes));
  const boxAcct = await page.evaluate(() => [...document.querySelectorAll('#browser-list .account-card .alias')].map((e) => e.textContent));
  check('selected box accounts sorted and filtered', JSON.stringify(boxAcct) === JSON.stringify(['甲一账号1', '甲一账号2']), JSON.stringify(boxAcct));
  const dragArmed = await page.evaluate(() => {
    const card = document.querySelector('#browser-list .account-card');
    const grip = card.querySelector('.sort-grip');
    grip.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    const armed = card.draggable && card.dataset.sortArmed === '1';
    grip.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    return { armed, disarmed: !card.draggable && !card.dataset.sortArmed };
  });
  check('sort grip arms only its own card, pointerup disarms', dragArmed.armed && dragArmed.disarmed, JSON.stringify(dragArmed));

  // drag account 甲一账号2 before 甲一账号1 via DOM drag events
  await page.evaluate(() => {
    const cards = [...document.querySelectorAll('#browser-list .account-card')];
    const src = cards[1], dst = cards[0];
    const dt = new DataTransfer();
    src.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }));
    dst.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
    dst.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
    src.dispatchEvent(new DragEvent('dragend', { bubbles: true, cancelable: true, dataTransfer: dt }));
  });
  await stable(() => [...document.querySelectorAll('#browser-list .account-card .alias')].map((e) => e.textContent).join('|') === '甲一账号2|甲一账号1');
  const afterDrag = await page.evaluate(() => [...document.querySelectorAll('#browser-list .account-card .alias')].map((e) => e.textContent));
  check('account drag reorders within box', JSON.stringify(afterDrag) === JSON.stringify(['甲一账号2', '甲一账号1']), JSON.stringify(afterDrag));
  // box arrow up on 甲二 then down to restore
  const upClicked = await page.evaluate(() => {
    const row = document.querySelector('#box-list li.site-card[data-box="甲二"]');
    const up = [...row.querySelectorAll('.sort-arrow')].find((b) => b.textContent === '↑');
    if (!up || up.disabled) return false;
    up.click();
    return true;
  });
  await stable(() => [...document.querySelectorAll('#box-list li.site-card')].map((e) => e.dataset.box).slice(0, 2).join('|') === '甲二|甲一');
  const arrowUp = await page.evaluate(() => [...document.querySelectorAll('#box-list li.site-card')].map((e) => e.dataset.box));
  check('box up arrow reorders within project', upClicked && JSON.stringify(arrowUp) === JSON.stringify(['甲二', '甲一', '乙一', '丙一', '默认盒子']), JSON.stringify(arrowUp));
  const p2StillOpen = await page.evaluate(() => {
    const g = document.querySelector('#box-list .box-group[data-project-group="p2"]');
    return g.classList.contains('is-open') && !g.querySelector('.box-group-body').hidden && g.querySelectorAll('li.site-card').length === 1;
  });
  check('expanded project stays open after box sorting rerender', p2StillOpen);
  await page.evaluate(() => {
    const row = document.querySelector('#box-list li.site-card[data-box="甲二"]');
    [...row.querySelectorAll('.sort-arrow')].find((b) => b.textContent === '↓').click();
  });
  await stable(() => [...document.querySelectorAll('#box-list li.site-card')].map((e) => e.dataset.box).slice(0, 2).join('|') === '甲一|甲二');
  const arrowDown = await page.evaluate(() => [...document.querySelectorAll('#box-list li.site-card')].map((e) => e.dataset.box));
  check('box down arrow restores order', JSON.stringify(arrowDown) === JSON.stringify(['甲一', '甲二', '乙一', '丙一', '默认盒子']), JSON.stringify(arrowDown));
  // drag box 甲二 before 甲一 (currently displayed order)
  await page.evaluate(() => {
    const heads = [...document.querySelectorAll('#box-list .box-group-head')];
    heads[0].dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: new DataTransfer() }));
    const boxes = [...document.querySelectorAll('#box-list li.site-card')];
    const src = boxes.find((e) => e.dataset.box === '甲二');
    const dst = boxes.find((e) => e.dataset.box === '甲一');
    src.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: new DataTransfer() }));
    dst.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: new DataTransfer() }));
    dst.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: new DataTransfer() }));
    src.dispatchEvent(new DragEvent('dragend', { bubbles: true, cancelable: true, dataTransfer: new DataTransfer() }));
  });
  await stable(() => [...document.querySelectorAll('#box-list li.site-card')].map((e) => e.dataset.box).slice(0, 2).join('|') === '甲二|甲一');
  const boxOrder2 = await page.evaluate(() => [...document.querySelectorAll('#box-list li.site-card')].map((e) => e.dataset.box));
  check('box drag reorders within project only', JSON.stringify(boxOrder2) === JSON.stringify(['甲二', '甲一', '乙一', '丙一', '默认盒子']), JSON.stringify(boxOrder2));
  // drag project header p2 before p1
  await page.evaluate(() => {
    const heads = [...document.querySelectorAll('#box-list .box-group-head')];
    const src = heads.find((e) => e.textContent.includes('项目乙'));
    const dst = heads.find((e) => e.textContent.includes('项目甲'));
    const dt = new DataTransfer();
    src.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }));
    dst.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
    dst.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
    src.dispatchEvent(new DragEvent('dragend', { bubbles: true, cancelable: true, dataTransfer: dt }));
  });
  await stable(() => [...document.querySelectorAll('#box-list li.site-card')].map((e) => e.dataset.box).join('|') === '乙一|甲二|甲一|丙一|默认盒子');
  const afterProj = await page.evaluate(() => [...document.querySelectorAll('#box-list li.site-card')].map((e) => e.dataset.box));
  check('project drag reorders groups and boxes', JSON.stringify(afterProj) === JSON.stringify(['乙一', '甲二', '甲一', '丙一', '默认盒子']), JSON.stringify(afterProj));
  const projDownClicked = await page.evaluate(() => {
    const head = document.querySelector('#box-list .box-group-head[data-project-key="p2"]');
    const down = [...head.querySelectorAll('.sort-arrow')].find((b) => b.textContent === '↓');
    if (!down || down.disabled) return false;
    down.click();
    return true;
  });
  await stable(() => [...document.querySelectorAll('#box-list li.site-card')].map((e) => e.dataset.box).join('|') === '甲二|甲一|乙一|丙一|默认盒子');
  const afterProjArrow = await page.evaluate(() => [...document.querySelectorAll('#box-list li.site-card')].map((e) => e.dataset.box));
  check('project down arrow moves its group back', projDownClicked && JSON.stringify(afterProjArrow) === JSON.stringify(['甲二', '甲一', '乙一', '丙一', '默认盒子']), JSON.stringify(afterProjArrow));

  await page.click('.tabs .tab[data-tab="boxes"]');
  await shot('box-manage.png');
  const dangerRows = await page.evaluate(() => [...document.querySelectorAll('#box-list li.site-card')].map((row) => ({
    name: row.dataset.box,
    trigger: row.querySelector('.site-actions .box-delete-trigger')?.textContent ?? '',
    hidden: row.querySelector('.site-card-danger')?.classList.contains('hidden') ?? false,
  })));
  check('box delete confirmation hidden until 删除 is clicked', dangerRows.filter((r) => r.name !== '默认盒子').every((r) => r.trigger === '删除' && r.hidden), JSON.stringify(dangerRows));
  await page.click('#new-box-btn');
  const newBoxInitial = await page.evaluate(() => ({
    open: !document.getElementById('new-box-modal').classList.contains('hidden'),
    project: document.getElementById('b-project').value,
    projects: [...document.getElementById('b-project').options].map((o) => o.textContent.trim()),
  }));
  check('new box opens modal with current project preselected', newBoxInitial.open && newBoxInitial.project === 'p1' && JSON.stringify(newBoxInitial.projects) === JSON.stringify(['项目甲', '项目乙', '项目丙']), JSON.stringify(newBoxInitial));
  await shot('new-box-modal.png');
  const siteOpts = await page.evaluate(() => {
    const project = document.getElementById('b-project');
    project.value = 'p2';
    project.dispatchEvent(new Event('change', { bubbles: true }));
    return [...document.getElementById('b-site').options].map((o) => o.textContent.trim());
  });
  check('new-box site options follow the selected project', siteOpts.some((x) => x.includes('站点乙')) && !siteOpts.some((x) => x.includes('站点甲') || x.includes('站点丙')), JSON.stringify(siteOpts));
  await page.click('#new-box-cancel');
  const closed = await page.evaluate(() => document.getElementById('new-box-modal').classList.contains('hidden'));
  check('new box cancel closes the modal', closed);
  console.log('SERVER POSTS', JSON.stringify(hits.filter(([, , b]) => b && typeof b === 'object').slice(-6)));
  check('no page errors', errors.length === 0, JSON.stringify(errors));
} catch (err) {
  console.error('PROBE ERROR', err);
  results.push(false);
} finally {
  console.log(`RESULTS ${results.filter(Boolean).length}/${results.length}`);
  await ctx.close().catch(() => {});
  server.close();
  process.exit(results.every(Boolean) ? 0 : 1);
}

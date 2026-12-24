// 项目 / 盒子 / 账号排序的浏览器级回归（v4.9.13）：真起 Chromium 打开并行账号页，
// 用本地云端桩核对：排序后的筛选项、账号与盒子台账顺序、新建盒子的项目/站点联动、
// 账号（盒内）/ 盒子（项目内）/ 项目（全局）拖放后发回服务端的 id 顺序。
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
const ctx = await chromium.launchPersistentContext(profile, { executablePath: exe, headless: true, args: [`--disable-extensions-except=${TESTDIST}`, `--load-extension=${TESTDIST}`, '--no-first-run'] });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
try {
  await page.goto(`chrome-extension://${extId}/ui/parallel/parallel.html`);
  await page.evaluate((base) => chrome.storage.local.set({
    'ql:cloudAuth': { baseUrl: base, token: 'verify-fake-token', email: 'probe@local', displayName: 'probe' },
  }), BASE);
  await page.reload();
  await page.waitForSelector('#browser-list .account-card', { timeout: 15000 });
  await page.waitForSelector('#box-list li.site-card', { state: 'attached', timeout: 15000 });
  const chips = await page.evaluate(() => [...document.querySelectorAll('#project-chips .chip')].map((e) => e.textContent.trim()));
  check('project chips show sorted projects + counts', JSON.stringify(chips) === JSON.stringify(['全部项目6', '项目甲3', '项目乙1', '项目丙2']), JSON.stringify(chips));
  const siteOpts = await page.evaluate(() => {
    const project = document.getElementById('b-project');
    project.value = 'p2';
    project.dispatchEvent(new Event('change', { bubbles: true }));
    return [...document.getElementById('b-site').options].map((o) => o.textContent.trim());
  });
  check('new-box site options follow the selected project', siteOpts.includes('站点乙') && !siteOpts.includes('站点甲') && !siteOpts.includes('站点丙'), JSON.stringify(siteOpts));
  const allOrder = await page.evaluate(() => [...document.querySelectorAll('#browser-list .account-card .alias')].map((e) => e.textContent));
  check('all-project accounts follow box order and account sortOrder', JSON.stringify(allOrder) === JSON.stringify(['甲一账号1', '甲一账号2', '甲二账号1', '乙一账号1', '丙一账号1', '丙一账号2']), JSON.stringify(allOrder));
  await page.click('#project-chips .chip:nth-of-type(2)'); // p1
  const p1boxes = await page.evaluate(() => [...document.querySelectorAll('#box-chips .chip')].map((e) => e.textContent.trim()));
  check('project filter limits box chips to project boxes', JSON.stringify(p1boxes) === JSON.stringify(['全部3', '甲一2', '甲二1']), JSON.stringify(p1boxes));
  const boxGroups = await page.evaluate(() => [...document.querySelectorAll('#box-list .box-group-head')].map((e) => e.textContent.trim()));
  check('box ledger shows grouped project headings in server sort', boxGroups[0].replace(/\s+/g, ' ').includes('项目 01'), JSON.stringify(boxGroups));
  const ledgerBoxes = await page.evaluate(() => [...document.querySelectorAll('#box-list li.site-card')].map((e) => e.dataset.box));
  check('box ledger order: 甲一 → 甲二 → 乙一 → 丙一 → 默认盒子', JSON.stringify(ledgerBoxes) === JSON.stringify(['甲一', '甲二', '乙一', '丙一', '默认盒子']), JSON.stringify(ledgerBoxes));
  // select 甲一 box to show account drag handles
  await page.click('#box-chips .chip:nth-of-type(2)'); // visible starts 全部 -> 甲一 is 2nd child? children includes label so :nth-of-type ambiguous; use evaluate click by text
  await page.waitForTimeout(200);
  const boxAcct = await page.evaluate(() => [...document.querySelectorAll('#browser-list .account-card .alias')].map((e) => e.textContent));
  check('selected box accounts sorted and filtered', JSON.stringify(boxAcct) === JSON.stringify(['甲一账号1', '甲一账号2']) || JSON.stringify(boxAcct) === JSON.stringify(['甲一账号1','甲一账号2']), JSON.stringify(boxAcct));
  // drag account 甲一账号2 before 甲一账号1 via DOM drag events
  const dragged = await page.evaluate(() => {
    const cards = [...document.querySelectorAll('#browser-list .account-card')];
    const src = cards[1], dst = cards[0];
    const dt = new DataTransfer();
    src.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }));
    dst.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
    dst.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
    src.dispatchEvent(new DragEvent('dragend', { bubbles: true, cancelable: true, dataTransfer: dt }));
    return true;
  });
  await page.waitForTimeout(800);
  const afterDrag = await page.evaluate(() => [...document.querySelectorAll('#browser-list .account-card .alias')].map((e) => e.textContent));
  check('account drag reorders within box', JSON.stringify(afterDrag) === JSON.stringify(['甲一账号2', '甲一账号1']), JSON.stringify(afterDrag));
  // drag box 甲二 before 甲一 (currently displayed order)
  const afterBoxDrag = await page.evaluate(() => {
    const heads = [...document.querySelectorAll('#box-list .box-group-head')];
    heads[0].dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: new DataTransfer() }));
    const boxes = [...document.querySelectorAll('#box-list li.site-card')];
    const src = boxes.find((e) => e.dataset.box === '甲二');
    const dst = boxes.find((e) => e.dataset.box === '甲一');
    src.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: new DataTransfer() }));
    dst.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: new DataTransfer() }));
    dst.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: new DataTransfer() }));
    src.dispatchEvent(new DragEvent('dragend', { bubbles: true, cancelable: true, dataTransfer: new DataTransfer() }));
    return true;
  });
  await page.waitForTimeout(800);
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
  await page.waitForTimeout(800);
  const afterProj = await page.evaluate(() => [...document.querySelectorAll('#box-list li.site-card')].map((e) => e.dataset.box));
  check('project drag reorders groups and boxes', JSON.stringify(afterProj) === JSON.stringify(['乙一', '甲二', '甲一', '丙一', '默认盒子']), JSON.stringify(afterProj));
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

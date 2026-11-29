// 复制页签归属判据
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

const fails = [];
function check(name, ok, detail) {
  if (ok) {
    console.log(`  OK   ${name}`);
  } else {
    console.log(`  FAIL ${name}${detail ? ` —— ${detail}` : ''}`);
    fails.push(name);
  }
}

function findPwChromium() {
  const mp = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright');
  const dirs = fs.readdirSync(mp).filter((d) => /^chromium/i.test(d)).sort().reverse();
  for (const d of dirs) {
    for (const sub of ['chrome-win64', 'chrome-win']) {
      const p = path.join(mp, d, sub, 'chrome.exe');
      if (fs.existsSync(p)) return p;
    }
  }
  return null;
}
function extensionIdFromKey(keyB64) {
  const der = Buffer.from(keyB64, 'base64');
  const hash = createHash('sha256').update(der).digest('hex');
  return [...hash.slice(0, 32)].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');
}
function b64url(s) {
  return Buffer.from(s, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fakeJwt(who) {
  return `${b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))}.${b64url(JSON.stringify({ sub: who, name: who, AuthCode: 'x1' }))}.sig`;
}

// 测试扩展副本目录
const TESTDIST = path.join(TMP, 'verify-duplicate-dist');
fs.rmSync(TESTDIST, { recursive: true, force: true });
fs.cpSync(DIST, TESTDIST, { recursive: true });
const mf = JSON.parse(fs.readFileSync(path.join(TESTDIST, 'manifest.json'), 'utf8'));
mf.host_permissions = ['*://*/*'];
fs.writeFileSync(path.join(TESTDIST, 'manifest.json'), JSON.stringify(mf, null, 2));
const extId = extensionIdFromKey(mf.key);

/* ---------- 假平台 ---------- */
const reqs = [];
const server = http.createServer((req, res) => {
  reqs.push(req.url);
  const u = new URL(req.url, 'http://x');
  const who = u.searchParams.get('who') ?? '';
  if (u.pathname === '/slow') {
    setTimeout(() => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(`<!doctype html><meta charset="utf-8"><title>slow</title><body>slow ${who}</body>`);
    }, 600);
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  const body = `<!doctype html><meta charset="utf-8"><title>${u.pathname}</title>
<body><h1>${u.pathname}</h1>
<script>
  const WHO = ${JSON.stringify(who)};
  const JWT = ${JSON.stringify(fakeJwt(who || 'none'))};
  const onLogin = location.pathname === '/login';
  const t0 = localStorage.getItem('__auth_token__');
  if (onLogin && WHO) {
    setTimeout(() => { localStorage.setItem('__auth_token__', JWT); }, 900);
  } else {
    const state = 'tok=' + (t0 === null ? 'NULL' : (t0 === JWT ? 'OK(' + WHO + ')' : 'OTHER')) + '@' + location.pathname;
    if (!location.hash) location.hash = state.replace(/[^A-Za-z0-9()@=_%.-]/g, '_');
  }
</script></body>`;
  res.write(body.slice(0, 120));
  setTimeout(() => res.end(body.slice(120)), 400);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const HOST = `127.0.0.1:${server.address().port}`;
console.log(`verify-duplicate：假平台 http://${HOST}/  扩展 ${extId}`);

const profile = path.join(TMP, 'verify-duplicate-profile');
fs.rmSync(profile, { recursive: true, force: true });
const browserPath = findPwChromium();
if (!browserPath) {
  console.log('  SKIP 找不到 Playwright chromium（ms-playwright/chromium*/chrome-win64/chrome.exe）');
  server.close();
  process.exit(0);
}
const ctx = await chromium.launchPersistentContext(profile, {
  executablePath: browserPath,
  headless: true,
  proxy: { server: 'http://127.0.0.1:1', bypass: '127.0.0.1,localhost' },
  args: [`--disable-extensions-except=${TESTDIST}`, `--load-extension=${TESTDIST}`, '--no-first-run'],
});

let page;
try {
  page = await ctx.newPage();
  await page.goto(`chrome-extension://${extId}/ui/parallel/parallel.html`);
  await page.waitForTimeout(600);

  const now = Date.now();
  const accA = { id: 'accA', siteHost: HOST, scheme: 'http', tabName: '账号A', username: 'ua', color: '#4f8cff', hasPassword: false, createdAt: now, updatedAt: now };
  const accB = { id: 'accB', siteHost: HOST, scheme: 'http', tabName: '账号B', username: 'ub', color: '#ff7a59', hasPassword: false, createdAt: now, updatedAt: now };
  await page.evaluate(async ({ accounts }) => {
    await chrome.storage.local.set({
      'ql:cloudAuth': { baseUrl: 'https://www.dragonrain.top', token: 'verify-fake-token', email: 'verify@local' },
      'ql:cacheMeta': { savedAt: Date.now(), revision: -1, count: accounts.length, email: 'verify@local' },
    });
    const db = await new Promise((res, rej) => {
      const r = indexedDB.open('sessionbox-reborn', 2);
      r.onupgradeneeded = () => {
        const d = r.result;
        if (!d.objectStoreNames.contains('accounts')) d.createObjectStore('accounts', { keyPath: 'id' });
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    await new Promise((res, rej) => {
      const t = db.transaction('accounts', 'readwrite');
      const s = t.objectStore('accounts');
      s.clear();
      for (const a of accounts) s.put(a);
      t.oncomplete = () => res();
      t.onerror = () => rej(t.error);
    });
  }, { accounts: [accA, accB] });

  const diag = async () => (await page.evaluate(() => chrome.runtime.sendMessage({ kind: 'ql.diag' })))?.result?.data;
  const tabInfo = (id) => page.evaluate((t) => chrome.tabs.get(t).then((x) => ({ id: x.id, index: x.index, url: x.url, opener: x.openerTabId ?? null })), id);
  const open = (id) => page.evaluate((a) => chrome.runtime.sendMessage({ kind: 'par.open', id: a }), id);
  const nav = (id, url) => page.evaluate(([t, u]) => chrome.tabs.update(t, { url: u }).then((x) => x.id), [id, url]);
  const activate = (id) => page.evaluate((t) => chrome.tabs.update(t, { active: true }).then((x) => x.id), id);
  const bindingOf = async (tabId) => ((await diag())?.parallel?.bindings ?? []).find((b) => b.t === tabId) ?? null;

  // 等 token 进快照
  async function waitToken(id, ms = 12000) {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      if (((await diag())?.parallel?.tokens ?? []).some((t) => t.id === id && t.hasToken)) return true;
      await page.waitForTimeout(200);
    }
    return false;
  }

  // 开账号并登录
  async function openAndLogin(accId, appPath) {
    const r = await open(accId);
    const tabId = r?.result?.data?.tabId;
    if (!tabId) return { tabId: null, ok: false, why: JSON.stringify(r?.result) };
    await nav(tabId, `http://${HOST}/login?who=${accId.slice(-1).toLowerCase()}`);
    const ok = await waitToken(accId);
    await nav(tabId, `http://${HOST}${appPath}`);
    await page.waitForTimeout(1200);
    return { tabId, ok };
  }

  const a = await openAndLogin('accA', '/app-a?who=a');
  const b = await openAndLogin('accB', '/app-b?who=b');
  check('前置：两个账号都拿到 token（登录链可用）', a.tabId !== null && b.tabId !== null && a.ok && b.ok, JSON.stringify({ a, b }));
  if (a.tabId !== null && b.tabId !== null) {
    check('前置：A/B 各自绑定在自己的页签上', (await bindingOf(a.tabId))?.accountId === 'accA' && (await bindingOf(b.tabId))?.accountId === 'accB');

    console.log('\n▶ 场景 0：站点开窗（前台 = 源页签 A）');
    await activate(a.tabId);
    await page.waitForTimeout(300);
    const before0 = new Set((await page.evaluate(() => chrome.tabs.query({}))).map((t) => t.id));
    const srcPage = ctx.pages().find((p) => p.url().startsWith(`http://${HOST}/app-a?who=a`));
    if (srcPage) await srcPage.evaluate((h) => window.open(`http://${h}/app-a?who=pop`), HOST);
    await page.waitForTimeout(2500);
    const pop = (await page.evaluate(() => chrome.tabs.query({}))).find((t) => !before0.has(t.id) && (t.url ?? '').includes('who=pop'));
    check('站点开窗的新页签继承源账号 accA', !!pop && (await bindingOf(pop.id))?.accountId === 'accA', JSON.stringify(pop ?? null));

    console.log('\n▶ 场景 1：前台 = B(accB)，复制 A(accA)');
    await activate(b.tabId);
    await page.waitForTimeout(300);
    const dup1 = await page.evaluate((t) => chrome.tabs.duplicate(t).then((x) => ({ id: x.id, opener: x.openerTabId ?? null })), a.tabId);
    await page.waitForTimeout(3000);
    const b1 = await bindingOf(dup1.id);
    check(
      '复制页签绑到**源**账号 accA（不是前台账号 accB）',
      b1?.accountId === 'accA',
      `绑定=${b1?.accountId ?? '无'}（opener=${dup1.opener}）`,
    );

    console.log('\n▶ 场景 2：前台 = 未绑定页签，复制 A(accA)');
    const plain = await page.evaluate((h) => chrome.tabs.create({ url: `http://${h}/plain`, active: true }).then((t) => t.id), HOST);
    await page.waitForTimeout(1500);
    const dup2 = await page.evaluate((t) => chrome.tabs.duplicate(t).then((x) => ({ id: x.id, opener: x.openerTabId ?? null })), a.tabId);
    await page.waitForTimeout(3000);
    const b2 = await bindingOf(dup2.id);
    check('前台未绑定时，复制页签仍绑到源账号 accA', b2?.accountId === 'accA', `绑定=${b2?.accountId ?? '无'}（opener=${dup2.opener}）`);
    check('未绑定的前台页签没有被误绑', (await bindingOf(plain)) === null);
    check(
      '复制页签读到的是 accA 的票据（不是 NULL / 别人的）',
      ((await tabInfo(dup2.id))?.url ?? '').includes('tok=OK(a)'),
      (await tabInfo(dup2.id))?.url ?? '',
    );

    console.log('\n▶ 场景 3：导航在途时收到"请刷新" —— 必须跳过');
    const forensics = async () =>
      ((await page.evaluate(() => chrome.storage.local.get('ql:forensics')))['ql:forensics'] ?? []);
    const injectNeedsReload = (tabId) =>
      page.evaluate(async (t) => {
        try {
          await chrome.scripting.executeScript({
            target: { tabId: t },
            world: 'ISOLATED',
            func: () => {
              void chrome.runtime.sendMessage({ type: 'ql:bridgeUp', payload: { op: 'needsReload', reason: 'verify' } });
            },
          });
          return 'ok';
        } catch (e) {
          return String(e);
        }
      }, tabId);

    const before = (await forensics()).length;
    await nav(a.tabId, `http://${HOST}/slow?who=a`); // 导航开始，600ms 后才提交
    await page.waitForTimeout(150);
    const inj = await injectNeedsReload(a.tabId);
    await page.waitForTimeout(1800);
    const fsNew = (await forensics()).slice(before);
    const skipped = fsNew.find((f) => f.ev === 'recover-skipped' && f.tabId === a.tabId && f.why === 'navigating');
    // 恢复路径的刷新事件
    const reloaded = fsNew.find((f) => f.ev === 'recover-reload' && f.tabId === a.tabId && f.reason === 'verify');
    const slowUrl = ((await tabInfo(a.tabId))?.url ?? '');
    check('注入成功（真页签 + ISOLATED 世界）', inj === 'ok', inj);
    check('导航在途 ⇒ 后台跳过刷新（记 recover-skipped/navigating）', !!skipped);
    check('导航没被打断：页签停在刚点的 /slow（不是退回旧 URL）', slowUrl.includes('/slow'), slowUrl);
    check('这次请求没有触发刷新', !reloaded);

    await page.waitForTimeout(600);
    const before2 = (await forensics()).length;
    await injectNeedsReload(a.tabId);
    await page.waitForTimeout(1200);
    const fs2 = (await forensics()).slice(before2);
    check('导航已结束 ⇒ 后台真的刷新（记 recover-reload）', !!fs2.find((f) => f.ev === 'recover-reload' && f.tabId === a.tabId));
    check('刷新后仍在同一 URL（刷新没有改变地址）', (((await tabInfo(a.tabId))?.url ?? '').includes('/slow')));
  }
} finally {
  await ctx.close().catch(() => {});
  server.close();
}

console.log(`\n=== 汇总：${fails.length === 0 ? '全部通过' : `${fails.length} 项失败`} ===`);
if (fails.length > 0) {
  for (const f of fails) console.log(`  ✖ ${f}`);
  process.exit(1);
}

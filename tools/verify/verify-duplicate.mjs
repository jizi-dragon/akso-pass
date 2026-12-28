// 复制页签归属判据：真实登录夹具 + 假平台票据隔离验证。
import http from 'node:http';
import { prepareSignedInPass } from './_lib/browser-fixture.mjs';

const fails = [];
function check(name, ok, detail) {
  if (ok) {
    console.log(`  OK   ${name}`);
  } else {
    console.log(`  FAIL ${name}${detail ? ` —— ${detail}` : ''}`);
    fails.push(name);
  }
}

function b64url(s) {
  return Buffer.from(s, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fakeJwt(who) {
  return `${b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))}.${b64url(JSON.stringify({ sub: who, name: who, AuthCode: 'x1' }))}.sig`;
}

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
console.log(`verify-duplicate：假平台 http://${HOST}/`);

let page;
let ctx;
let cloud;
try {
  const fixture = await prepareSignedInPass({
    name: 'duplicate', profileName: 'verify-duplicate-profile',
    hostPermissions: ['*://127.0.0.1/*', 'https://www.dragonrain.top/*'],
  });
  ctx = fixture.context;
  page = fixture.page;
  cloud = fixture.cloud;
  const create = async (tabName, username) => {
    const r = await page.evaluate((input) => chrome.runtime.sendMessage({
      kind: 'par.create', siteHost: input.HOST, scheme: 'http', tabName: input.tabName, username: input.username, password: 'pw-test', open: false,
    }), { HOST, tabName, username });
    if (!r?.result?.ok) throw new Error(`建账号失败: ${JSON.stringify(r?.result)}`);
    return r.result.data.id;
  };
  const accA = await create('账号A', 'ua');
  const accB = await create('账号B', 'ub');

  const diag = async () => (await page.evaluate(() => chrome.runtime.sendMessage({ kind: 'ql.diag' })))?.result?.data;
  const tabInfo = (id) => page.evaluate((t) => chrome.tabs.get(t).then((x) => ({ id: x.id, index: x.index, url: x.url, status: x.status, opener: x.openerTabId ?? null })), id);
  const open = (id) => page.evaluate((a) => chrome.runtime.sendMessage({ kind: 'par.open', id: a }), id);
  const nav = (id, url) => page.evaluate(([t, u]) => chrome.tabs.update(t, { url: u }).then((x) => x.id), [id, url]);
  const activate = (id) => page.evaluate((t) => chrome.tabs.update(t, { active: true }).then((x) => x.id), id);
  const bindingOf = async (tabId) => ((await diag())?.parallel?.bindings ?? []).find((b) => b.t === tabId) ?? null;
  const waitFor = async (fn, timeoutMs = 6000, intervalMs = 80) => {
    const t0 = Date.now();
    for (;;) {
      let v;
      try { v = await fn(); } catch { v = null; }
      if (v) return v;
      if (Date.now() - t0 >= timeoutMs) return null;
      await page.waitForTimeout(intervalMs);
    }
  };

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
  async function openAndLogin(accId, who, appPath) {
    const r = await open(accId);
    const tabId = r?.result?.data?.tabId;
    if (!tabId) return { tabId: null, ok: false, why: JSON.stringify(r?.result) };
    await nav(tabId, `http://${HOST}/login?who=${who}`);
    const ok = await waitToken(accId);
    await nav(tabId, `http://${HOST}${appPath}`);
    await waitFor(async () => ((await tabInfo(tabId))?.url ?? '').includes('tok=OK('), 4000, 60);
    return { tabId, ok };
  }

  const a = await openAndLogin(accA, 'a', '/app-a?who=a');
  const b = await openAndLogin(accB, 'b', '/app-b?who=b');
  check('前置：两个账号都拿到 token（登录链可用）', a.tabId !== null && b.tabId !== null && a.ok && b.ok, JSON.stringify({ a, b }));
  if (a.tabId !== null && b.tabId !== null) {
    check('前置：A/B 各自绑定在自己的页签上', (await bindingOf(a.tabId))?.accountId === accA && (await bindingOf(b.tabId))?.accountId === accB);

    console.log('\n▶ 场景 0：站点开窗（前台 = 源页签 A）');
    await activate(a.tabId);
    await page.waitForTimeout(100);
    const before0 = new Set((await page.evaluate(() => chrome.tabs.query({}))).map((t) => t.id));
    const srcPage = ctx.pages().find((p) => p.url().startsWith(`http://${HOST}/app-a?who=a`));
    if (srcPage) await srcPage.evaluate((h) => window.open(`http://${h}/app-a?who=pop`), HOST);
    const pop = await waitFor(async () => {
      const hit = (await page.evaluate(() => chrome.tabs.query({}))).find((t) => !before0.has(t.id) && (t.url ?? '').includes('who=pop'));
      return hit && (await bindingOf(hit.id))?.accountId === accA ? hit : null;
    }, 5000, 80);
    check('站点开窗的新页签继承源账号 accA', !!pop && (await bindingOf(pop.id))?.accountId === accA, JSON.stringify(pop ?? null));

    console.log('\n▶ 场景 1：前台 = B(accB)，复制 A(accA)');
    await activate(b.tabId);
    await page.waitForTimeout(100);
    const dup1 = await page.evaluate((t) => chrome.tabs.duplicate(t).then((x) => ({ id: x.id, opener: x.openerTabId ?? null })), a.tabId);
    const b1 = await waitFor(async () => {
      const hit = await bindingOf(dup1.id);
      return hit?.accountId === accA ? hit : null;
    }, 6000, 80);
    check(
      '复制页签绑到**源**账号 accA（不是前台账号 accB）',
      b1?.accountId === accA,
      `绑定=${b1?.accountId ?? '无'}（opener=${dup1.opener}）`,
    );

    console.log('\n▶ 场景 2：前台 = 未绑定页签，复制 A(accA)');
    const plain = await page.evaluate((h) => chrome.tabs.create({ url: `http://${h}/plain`, active: true }).then((t) => t.id), HOST);
    // 等未绑定前台页签真正 load 完再复制：URL 先变、文档后到，若此时立刻复制，
    // 高并发负载下前台页签尚未完成首个文档，锚点时序会失真。
    await waitFor(async () => {
      const t = await tabInfo(plain);
      return t?.status === 'complete' && (t?.url ?? '').includes('/plain');
    }, 8000, 60);
    const dup2 = await page.evaluate((t) => chrome.tabs.duplicate(t).then((x) => ({ id: x.id, opener: x.openerTabId ?? null })), a.tabId);
    const b2 = await waitFor(async () => {
      const hit = await bindingOf(dup2.id);
      const url = (await tabInfo(dup2.id))?.url ?? '';
      return hit?.accountId === accA && url.includes('tok=OK(a)') ? hit : null;
    }, 6000, 80);
    check('前台未绑定时，复制页签仍绑到源账号 accA', b2?.accountId === accA, `绑定=${b2?.accountId ?? '无'}（opener=${dup2.opener}）`);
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
    const reqCount = reqs.length;
    await nav(a.tabId, `http://${HOST}/slow?who=a`); // 导航开始，600ms 后才提交
    await waitFor(() => reqs.slice(reqCount).some((u) => u.includes('/slow?who=a')), 3000, 40);
    await page.waitForTimeout(150);
    const inj = await injectNeedsReload(a.tabId);
    const injAt = Date.now();
    await waitFor(async () => (await forensics()).slice(before).some((f) => f.ev === 'recover-skipped' && f.tabId === a.tabId && f.why === 'navigating'), 3000, 60);
    const fsNew = (await forensics()).slice(before);
    const skipped = fsNew.find((f) => f.ev === 'recover-skipped' && f.tabId === a.tabId && f.why === 'navigating');
    // 恢复路径的刷新事件
    const reloaded = fsNew.find((f) => f.ev === 'recover-reload' && f.tabId === a.tabId && f.reason === 'verify');
    const slowUrl = await waitFor(async () => {
      const u = ((await tabInfo(a.tabId))?.url ?? '');
      return u.includes('/slow') ? u : null;
    }, 2500, 60) ?? ((await tabInfo(a.tabId))?.url ?? '');
    check('注入成功（真页签 + ISOLATED 世界）', inj === 'ok', inj);
    check('导航在途 ⇒ 后台跳过刷新（记 recover-skipped/navigating）', !!skipped);
    check('导航没被打断：页签停在刚点的 /slow（不是退回旧 URL）', slowUrl.includes('/slow'), slowUrl);
    check('这次请求没有触发刷新', !reloaded);

    // needsReload 自带 4s 令牌桶最小间隔；等过限流窗口再验证导航结束后的真实刷新。
    const waitLeft = 4100 - (Date.now() - injAt);
    if (waitLeft > 0) await page.waitForTimeout(waitLeft);
    const before2 = (await forensics()).length;
    await injectNeedsReload(a.tabId);
    await waitFor(async () => (await forensics()).slice(before2).some((f) => f.ev === 'recover-reload' && f.tabId === a.tabId), 4000, 60);
    await page.waitForTimeout(120);
    const fs2 = (await forensics()).slice(before2);
    check('导航已结束 ⇒ 后台真的刷新（记 recover-reload）', !!fs2.find((f) => f.ev === 'recover-reload' && f.tabId === a.tabId));
    check('刷新后仍在同一 URL（刷新没有改变地址）', (((await tabInfo(a.tabId))?.url ?? '').includes('/slow')));
  }
} finally {
  await ctx?.close().catch(() => {});
  await cloud?.close().catch(() => {});
  server.close();
}

console.log(`\n=== 汇总：${fails.length === 0 ? '全部通过' : `${fails.length} 项失败`} ===`);
if (fails.length > 0) {
  for (const f of fails) console.log(`  ✖ ${f}`);
  process.exit(1);
}

// 会话卫生判据（真实 HTTPS 响应写 Cookie；不直接操作 Cookie 数据库）
import { prepareSignedInPass } from './_lib/browser-fixture.mjs';
import { startTlsOrigin } from './_lib/tls-origin.mjs';

const HOSTNAME = '127.0.0.4';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const origin = await startTlsOrigin((req, res) => {
  const url = new URL(req.url ?? '/', `https://${HOSTNAME}`);
  if (url.pathname === '/raw-base') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'set-cookie': 'R_raw_session=v0-baseline; Path=/' });
    res.end('<html><body>raw base</body></html>');
    return;
  }
  if (url.pathname === '/raw-new') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'set-cookie': 'B_raw_newlogin=v2-userB; Path=/' });
    res.end('<html><body>raw new login</body></html>');
    return;
  }
  if (url.pathname === '/login') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><html><body><script>
      (function () {
        const probe = 'ql_jar_probe';
        const start = Date.now();
        localStorage.setItem(probe, '1');
        const tick = () => {
          const active = Object.keys(localStorage).some((k) => k !== probe && k.slice(-probe.length) === probe);
          if (!active && Date.now() - start < 8000) { setTimeout(tick, 25); return; }
          localStorage.removeItem(probe);
          fetch('/api/login', { method: 'POST' }).then(() => {
            localStorage.setItem('__auth_token__', 'eyJhbGciOiJIUzI1NiJ9.eyJ1aWQiOjF9.c2ln');
            localStorage.setItem('__auth_user__', JSON.stringify({ uid: 1, username: 'alice' }));
            document.title = 'LOGGED_IN';
          });
        };
        tick();
      })();
    </script>login</body></html>`);
    return;
  }
  if (url.pathname === '/api/login' || url.pathname === '/api/reenter') {
    res.writeHead(200, { 'content-type': 'application/json', 'set-cookie': 'S_login_session=v1-accountA; Path=/' });
    res.end('{"ok":true}');
    return;
  }
  res.writeHead(404);
  res.end('not found');
}, { host: HOSTNAME });

const results = [];
const check = (name, ok, extra = '') => { results.push(ok); console.log(`${name}: ${ok ? '✔' : '✖'}${extra ? ' ' + extra : ''}`); };
const waitFor = async (fn, timeoutMs = 5000, intervalMs = 80) => {
  const t0 = Date.now();
  for (;;) {
    let v;
    try { v = await fn(); } catch { v = null; }
    if (v) return v;
    if (Date.now() - t0 >= timeoutMs) return null;
    await sleep(intervalMs);
  }
};
let ctx;
let cloud;
let page;
try {
  ({ context: ctx, page, cloud } = await prepareSignedInPass({
    name: 'jarhygiene',
    hostPermissions: ['*://example.com/*', '*://127.0.0.1/*', `*://${HOSTNAME}/*`, 'https://www.dragonrain.top/*'],
    args: ['--ignore-certificate-errors'],
  }));
  const jar = () => page.evaluate((host) => chrome.cookies.getAll({ url: `https://${host}/` }), HOSTNAME);

  // 原始页签的真实响应写入宿主自己的 Cookie，作为登录前基线。
  const raw = await ctx.newPage();
  await raw.goto(`https://${HOSTNAME}/raw-base`);
  const acc = (await page.evaluate((host) => chrome.runtime.sendMessage({
    kind: 'par.create', siteHost: host, tabName: 'A1', username: 'a1', password: 'p', open: false,
  }), HOSTNAME)).result.data;
  await page.evaluate((id) => chrome.runtime.sendMessage({ kind: 'par.open', id }), acc.id);
  const aTab = await (async () => {
    for (let i = 0; i < 150; i++) {
      const t = ctx.pages().find((p) => p.url() === `https://${HOSTNAME}/login`);
      if (t) return t;
      await sleep(80);
    }
    throw new Error(`找不到 ${HOSTNAME} 登录页签`);
  })();
  for (let i = 0; i < 150; i++) {
    if ((await jar()).some((c) => c.name === 'R_raw_session')) break;
    await sleep(60);
  }

  // 平台登录响应下发会话 Cookie，绑定的页签随后写入登录 token。
  await aTab.waitForFunction(() => document.title === 'LOGGED_IN', null, { timeout: 10000 }).catch(() => undefined);
  await waitFor(async () => {
    const ns = (await jar()).map((c) => c.name);
    return !ns.includes('S_login_session') && ns.includes('R_raw_session');
  }, 5000, 80);
  const afterSweep = await jar();
  const names = afterSweep.map((c) => c.name).sort();
  console.log(`清扫后 jar: ${JSON.stringify(names)}`);
  check('J1 扩展登录 Cookie 已从真实 jar 清除', !names.includes('S_login_session'));
  check('J2 登录前已存在的原始 Cookie 保留', names.includes('R_raw_session'));

  // 能持续驱逐的是“已归属扩展登录”的 Cookie，不是任意同名写入。
  const rawResp = await aTab.evaluate(async () => (await fetch('/api/reenter')).status);
  await waitFor(async () => !(await jar()).some((c) => c.name === 'S_login_session'), 3000, 80);
  const afterEvict = (await jar()).map((c) => c.name).sort();
  check('J3 绑定页签再次收到扩展会话响应后仍被持续驱逐', !afterEvict.includes('S_login_session'), `reenter=${rawResp}`);

  await raw.goto(`https://${HOSTNAME}/raw-new`);
  await waitFor(async () => (await jar()).some((c) => c.name === 'B_raw_newlogin'), 3000, 80);
  await sleep(300);
  const afterB = (await jar()).map((c) => c.name).sort();
  check('J4 用户原始登录的新会话不受影响', afterB.includes('B_raw_newlogin'));

  const hasToken = await waitFor(async () => {
    const diag = (await page.evaluate(() => chrome.runtime.sendMessage({ kind: 'ql.diag' }))).result.data.parallel;
    return diag.tokens?.some((t) => t.id === acc.id && t.hasToken) === true;
  }, 5000, 100);
  check('J5 账号 token/快照正常捕获', hasToken);
} finally {
  await ctx?.close().catch(() => undefined);
  await cloud?.close().catch(() => undefined);
  origin.close();
}
console.log(`=== ${results.filter(Boolean).length}/${results.length} 通过 ===`);
process.exitCode = results.every(Boolean) ? 0 : 1;



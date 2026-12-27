// 会话卫生判据（真实 HTTPS 响应写 Cookie；不直接操作 Cookie 数据库）
import { prepareSignedInPass } from './_lib/browser-fixture.mjs';
import { startTlsOrigin } from './_lib/tls-origin.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const origin = await startTlsOrigin((req, res) => {
  const url = new URL(req.url ?? '/', 'https://127.0.0.1');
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
      fetch('/api/login', { method: 'POST' }).then(() => {
        localStorage.setItem('__auth_token__', 'eyJhbGciOiJIUzI1NiJ9.eyJ1aWQiOjF9.c2ln');
        localStorage.setItem('__auth_user__', JSON.stringify({ uid: 1, username: 'alice' }));
        document.title = 'LOGGED_IN';
      });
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
});

const results = [];
const check = (name, ok, extra = '') => { results.push(ok); console.log(`${name}: ${ok ? '✔' : '✖'}${extra ? ' ' + extra : ''}`); };
let ctx;
let cloud;
let page;
try {
  ({ context: ctx, page, cloud } = await prepareSignedInPass({ name: 'jarhygiene', args: ['--ignore-certificate-errors'] }));
  await page.waitForTimeout(800);
  const jar = () => page.evaluate(() => chrome.cookies.getAll({ url: 'https://127.0.0.1/' }));

  // 原始页签的真实响应写入宿主自己的 Cookie，作为登录前基线。
  const raw = await ctx.newPage();
  await raw.goto('https://127.0.0.1/raw-base');
  const acc = (await page.evaluate(() => chrome.runtime.sendMessage({
    kind: 'par.create', siteHost: '127.0.0.1', tabName: 'A1', username: 'a1', password: 'p', open: false,
  }))).result.data;
  await page.evaluate((id) => chrome.runtime.sendMessage({ kind: 'par.open', id }), acc.id);
  const aTab = await (async () => {
    for (let i = 0; i < 30; i++) {
      const t = ctx.pages().find((p) => p.url() === 'https://127.0.0.1/login');
      if (t) return t;
      await sleep(300);
    }
    throw new Error('找不到 127.0.0.1 登录页签');
  })();
  for (let i = 0; i < 30; i++) {
    if ((await jar()).some((c) => c.name === 'R_raw_session')) break;
    await sleep(200);
  }

  // 平台登录响应下发会话 Cookie，绑定的页签随后写入登录 token。
  await aTab.waitForFunction(() => document.title === 'LOGGED_IN', null, { timeout: 10000 }).catch(() => undefined);
  await sleep(2000);
  const afterSweep = await jar();
  const names = afterSweep.map((c) => c.name).sort();
  console.log(`清扫后 jar: ${JSON.stringify(names)}`);
  check('J1 扩展登录 Cookie 已从真实 jar 清除', !names.includes('S_login_session'));
  check('J2 登录前已存在的原始 Cookie 保留', names.includes('R_raw_session'));

  // 能持续驱逐的是“已归属扩展登录”的 Cookie，不是任意同名写入。
  const rawResp = await aTab.evaluate(async () => (await fetch('/api/reenter')).status);
  await sleep(1200);
  const afterEvict = (await jar()).map((c) => c.name).sort();
  check('J3 绑定页签再次收到扩展会话响应后仍被持续驱逐', !afterEvict.includes('S_login_session'), `reenter=${rawResp}`);

  await raw.goto('https://127.0.0.1/raw-new');
  await sleep(1200);
  const afterB = (await jar()).map((c) => c.name).sort();
  check('J4 用户原始登录的新会话不受影响', afterB.includes('B_raw_newlogin'));

  const diag = (await page.evaluate(() => chrome.runtime.sendMessage({ kind: 'ql.diag' }))).result.data.parallel;
  const hasToken = diag.tokens?.some((t) => t.id === acc.id && t.hasToken) === true;
  check('J5 账号 token/快照正常捕获', hasToken);
} finally {
  await ctx?.close().catch(() => undefined);
  await cloud?.close().catch(() => undefined);
  origin.close();
}
console.log(`=== ${results.filter(Boolean).length}/${results.length} 通过 ===`);
process.exitCode = results.every(Boolean) ? 0 : 1;

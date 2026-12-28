// 填表节奏门控判据
import https from 'node:https';
import { prepareSignedInPass } from './_lib/browser-fixture.mjs';
import { startTlsOrigin } from './_lib/tls-origin.mjs';

const HOSTNAME = '127.0.0.6';
const getJSON = (url) => new Promise((res, rej) => { const r = https.get(url, { rejectUnauthorized: false }, (rs) => { let d = ''; rs.on('data', (c) => (d += c)); rs.on('end', () => { try { res(JSON.parse(d)); } catch (e) { rej(e); } }); }); r.on('error', rej); });

// 登录 POST 记录
const loginLog = [];
const pwMounted = {};
const loginCount = {};
const origin = await startTlsOrigin((req, res) => {
  const url = new URL(req.url ?? '/', `https://${HOSTNAME}`);
  const js = (body, headers = {}) => { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', ...headers }); res.end(body); };
  const page = `
<!doctype html><html><body>
<form onsubmit="return false">
  <input placeholder="请输入用户名" type="text" />
  <iframe id="pwbox" srcdoc='<span>loading</span>'></iframe>
  <button type="button">登 录</button>
</form>
<script>
/* 场景由用户名区分（par.open 的 URL 无法带参数） */
const scene = () => document.querySelector('input[type=text]').value;
const iframe = document.getElementById('pwbox');
function mountPw() {
  iframe.srcdoc = '<input type="password" placeholder="密码" />';
  fetch('/api/pw-mounted?u=' + scene());
}
const sceneTimer = setInterval(() => {
  const u = scene();
  if (!u) return;
  clearInterval(sceneTimer);
  if (u === 'a-user') { setTimeout(mountPw, 2500); }
  else { mountPw(); }
  if (u === 'b-user') { setTimeout(() => { const f = iframe.contentDocument.querySelector('input'); if (f) f.value = ''; }, 4000); }
}, 40);
document.querySelector('button').addEventListener('click', () => {
  const u = document.querySelector('input[type=text]').value;
  const f = iframe.contentDocument.querySelector('input[type=password]');
  const p = f ? f.value : '';
  fetch('/api/login', { method: 'POST', body: JSON.stringify({ u, p }) }).then((r) => {
    if (r.ok) {
      document.querySelector('button').remove();
    } else {
      const d = document.createElement('div');
      d.className = 'ant-message-error';
      d.textContent = '账号或密码错误';
      document.body.appendChild(d);
    }
  });
});
</script>
login page</body></html>`;
  if (url.pathname === '/login') { js(page); return; }
  if (url.pathname === '/api/pw-mounted') { const u = url.searchParams.get('u') ?? '?'; pwMounted[u] = Date.now(); res.writeHead(200); res.end('{}'); return; }
  if (url.pathname === '/api/login' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      let u = '', p = '';
      try { ({ u, p } = JSON.parse(body || '{}')); } catch { /* */ }
      loginCount[u] = (loginCount[u] ?? 0) + 1;
      const idx = loginCount[u];
      const ok = u === 'd-user' ? idx > 2 : (u === 'b-user' && idx === 1 ? false : (u === 'c-user' && idx === 1 ? false : p === 'pw123'));
      loginLog.push({ u, p, t: Date.now(), ok });
      const headers = { 'content-type': 'application/json' };
      if (ok) headers['set-cookie'] = `sid=SID_${Date.now()}; Path=/`;
      res.writeHead(ok ? 200 : 401, headers);
      res.end(ok ? '{"ok":true}' : '{"ok":false}');
    });
    return;
  }
  if (url.pathname === '/__log') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ loginLog, pwMounted })); return; }
  res.writeHead(404); res.end('nf');
}, { host: HOSTNAME });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, extra = '') => { results.push(ok); console.log(`${name}: ${ok ? '✔' : '✖'}${extra ? ' ' + extra : ''}`); };

const { context: ctx, page, cloud } = await prepareSignedInPass({
  name: 'fillrhythm',
  args: ['--ignore-certificate-errors'],
    hostPermissions: [`*://${HOSTNAME}/*`, '*://127.0.0.1/*', 'https://www.dragonrain.top/*'],
});
await page.waitForTimeout(800);

const waitNewExamplePage = async (before) => {
  for (let i = 0; i < 150; i++) {
    const p = [...ctx.pages()].find((x) => !before.has(x) && x.url().startsWith(`https://${HOSTNAME}`));
    if (p) return p;
    await sleep(100);
  }
  throw new Error('页签未出现');
};
const createAndOpen = async (scene) => {
  const acc = (await page.evaluate(({ host, s }) => chrome.runtime.sendMessage({ kind: 'par.create', siteHost: host, tabName: s, username: `${s}-user`, password: 'pw123', open: false }), { host: HOSTNAME, s: scene })).result.data;
  const before = new Set(ctx.pages());
  await page.evaluate((id) => chrome.runtime.sendMessage({ kind: 'par.open', id }), acc.id);
  return waitNewExamplePage(before);
};
const logFor = (u) => getJSON(`https://${HOSTNAME}:443/__log`).then((l) => l.loginLog.filter((e) => e.u === u));
const waitFor = async (fn, timeoutMs, intervalMs = 100) => {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (await fn()) return true;
    if (Date.now() >= deadline) return false;
    await sleep(intervalMs);
  }
};

const tabs = {
  a: await createAndOpen('a'),
  b: await createAndOpen('b'),
  c: await createAndOpen('c'),
  d: await createAndOpen('d'),
};
await Promise.all([
  /* 场景 A：用户名填入后，密码 iframe 延迟 2.5s 才挂载 */
  (async () => {
    const tab = tabs.a;
    await waitFor(async () => (await logFor('a-user')).length >= 1, 18000);
    await sleep(1500);
    const log = await logFor('a-user');
    const mounted = pwMounted['a-user'];
    const first = log[0];
    check('A1 密码未就绪绝不提交（首 POST 晚于挂载）', Boolean(first && mounted && first.t > mounted), `首POST=${first?.t ?? '-'} 挂载=${mounted ?? '-'} 全表=${JSON.stringify(pwMounted)}`);
    check('A2 提交时密码完整', first?.p === 'pw123', `p=${JSON.stringify(first?.p)}`);
    check('A3 登录成功且无重复提交', log.length === 1 && log[0].ok === true, `POST数=${log.length}`);
    await tab.close();
  })(),
  /* 场景 B：中途清值后重填 */
  (async () => {
    const tab = tabs.b;
    await waitFor(async () => {
      const l = await logFor('b-user');
      return l.at(-1)?.ok === true;
    }, 16000);
    await sleep(1000);
    const log = await logFor('b-user');
    const last = log.at(-1);
    check('B1 中途清值后重填再提交成功', last?.ok === true && last?.p === 'pw123', `POST数=${log.length} 末p=${JSON.stringify(last?.p)}`);
    check('B2 重试克制（≤3 次）', log.length <= 3, `POST数=${log.length}`);
    await tab.close();
  })(),
  /* 场景 C：扩展首击被拒后用户接管 */
  (async () => {
    const tab = tabs.c;
    await waitFor(async () => (await logFor('c-user')).length >= 1, 14000);
    await sleep(400); // 错误提示已渲染
    await tab.click('button', { force: true, timeout: 5000 }).then(() => null, (e) => console.log('  [C] click 异常:', String(e).slice(0, 120)));
    await waitFor(async () => {
      const l = await logFor('c-user');
      return l.length >= 2 && l[1].ok === true;
    }, 8000);
    // 用户点击后仍需越过扩展的重试窗口（3.5s 观察 + 0.5s 点击）才能断言它确实让位
    await sleep(4400);
    const log = await logFor('c-user');
    check('C1 扩展首击被拒后用户点击成功（用户接管有效）', log.length === 2 && log[0].ok === false && log[1].ok === true, `POST数=${log.length} 结果=[${log.map((e) => e.ok).join(',')}]`);
    check('C2 用户点击后扩展让位（不再追加自动重试）', log.length === 2, `POST数=${log.length}`);
    await tab.close();
  })(),
  /* 场景 D：前两次被拒后重填，第 3 次成功；受控重试上限为 3 次（不进入无限重试） */
  (async () => {
    const tab = tabs.d;
    await waitFor(async () => (await logFor('d-user')).length >= 3, 18000);
    await sleep(600); // 等第三次响应状态落定后再断言成功
    const log = await logFor('d-user');
    check('D1 重试受限且第 3 次提交成功（POST = 3）', log.length === 3 && log[0].ok === false && log[1].ok === false && log[2].ok === true, `POST数=${log.length} 结果=[${log.map((e) => e.ok).join(',')}]`);
    await sleep(4000);
    const log2 = (await logFor('d-user')).length;
    check('D2 成功收口后不再重试', log2 === log.length, `前=${log.length} 后=${log2}`);
    await tab.close();
  })(),
]);

await ctx.close();
await cloud.close();
origin.close();
console.log(`=== ${results.filter(Boolean).length}/${results.length} 通过 ===`);
process.exitCode = results.every(Boolean) ? 0 : 1;


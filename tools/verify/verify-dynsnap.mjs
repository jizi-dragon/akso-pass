// Cookie 快照动态化判据
import https from 'node:https';
import { prepareSignedInPass } from './_lib/browser-fixture.mjs';
import { startTlsOrigin } from './_lib/tls-origin.mjs';

const HOSTNAME = '127.0.0.3';
const getJSON = (url) => new Promise((res, rej) => { const r = https.get(url, { rejectUnauthorized: false }, (rs) => { let d = ''; rs.on('data', (c) => (d += c)); rs.on('end', () => { try { res(JSON.parse(d)); } catch (e) { rej(e); } }); }); r.on('error', rej); });

/** 模拟平台服务端 */
const fileCookies = []; // 每次 /download/file 请求的 Cookie 头
let gateActive = false;
let gateWaiters = [];
const releaseGate = () => {
  gateActive = true;
  const ws = gateWaiters;
  gateWaiters = [];
  for (const w of ws) w();
};
const origin = await startTlsOrigin((req, res) => {
  const url = new URL(req.url ?? '/', `https://${HOSTNAME}`);
  const js = (body, headers = {}) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', ...headers });
    res.end(body);
  };
  if (url.pathname === '/hold.js') {
    const done = () => {
      res.writeHead(200, { 'content-type': 'application/javascript' });
      res.end('/* boot gate */');
    };
    if (gateActive) { done(); return; }
    let waiter;
    const timer = setTimeout(() => {
      gateWaiters = gateWaiters.filter((w) => w !== waiter);
      done();
    }, 8000);
    waiter = () => { clearTimeout(timer); done(); };
    gateWaiters.push(waiter);
    return;
  }
  if (url.pathname === '/active') {
    releaseGate();
    res.writeHead(200, { 'content-type': 'application/javascript' });
    res.end('/* active */');
    return;
  }
  if (url.pathname === '/login') {
    gateActive = false;
    gateWaiters = [];
    js(`<!doctype html><html><head><script>
      (function(){
        var probe='__ql_boot_probe__';
        var deadline=Date.now()+8000;
        var tick=0;
        var timer=setInterval(function(){
          if (tick++ % 4 === 0) window.postMessage({ src: 'QL_PAGE_TO_BRIDGE', payload: { op: 'hello', url: location.href } }, '*');
          localStorage.setItem(probe,'1');
          var keys=Object.keys(localStorage);
          var active=keys.some(function(k){return k!==probe && k.slice(-probe.length)===probe;});
          localStorage.removeItem(probe);
          if(active || Date.now()>deadline){ clearInterval(timer); fetch('/active').catch(function(){}); }
        },25);
      })();
    </script><script src="/hold.js"></script></head><body><script>
      fetch('/api/login', { method: 'POST' }).then(() => {
        localStorage.setItem('__auth_token__', 'h.${Buffer.from(JSON.stringify({ uid: 1, username: 'alice' })).toString('base64url')}.sA');
        localStorage.setItem('__auth_user__', JSON.stringify({ uid: 1, username: 'alice' }));
        document.title = 'LOGGED_IN';
      });
    </script>login page</body></html>`);
    return;
  }
  if (url.pathname === '/api/login' && req.method === 'POST') {
    res.writeHead(200, { 'content-type': 'application/json', 'set-cookie': `sid=SID_${Date.now()}; Path=/` });
    res.end('{"ok":true}');
    return;
  }
  if (url.pathname === '/api/download/apply') {
    res.writeHead(200, { 'content-type': 'application/json', 'set-cookie': 'dl_ticket=TKT1; Path=/' });
    res.end('{"ok":true}');
    return;
  }
  if (url.pathname === '/api/dl-rotate') {
    res.writeHead(200, { 'content-type': 'application/json', 'set-cookie': 'dl_ticket=TKT2; Path=/' });
    res.end('{"ok":true}');
    return;
  }
  if (url.pathname === '/api/dl-clear') {
    res.writeHead(200, { 'content-type': 'application/json', 'set-cookie': 'dl_ticket=; Max-Age=0; Path=/' });
    res.end('{"ok":true}');
    return;
  }
  if (url.pathname === '/download/file') {
    fileCookies.push(req.headers.cookie ?? '');
    const ok = (req.headers.cookie ?? '').includes('dl_ticket=');
    res.writeHead(ok ? 200 : 403, { 'content-type': 'text/plain' });
    res.end(ok ? 'FILEDATA' : 'DENIED');
    return;
  }
  if (url.pathname === '/__cookies') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(fileCookies));
    return;
  }
  res.writeHead(404); res.end('nf');
}, { host: HOSTNAME });
const port = 443;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, extra = '') => { results.push(ok); console.log(`${name}: ${ok ? '✔' : '✖'}${extra ? ' ' + extra : ''}`); };
const waitFor = async (fn, timeoutMs = 8000, intervalMs = 80) => {
  const t0 = Date.now();
  for (;;) {
    let v;
    try { v = await fn(); } catch { v = null; }
    if (v) return v;
    if (Date.now() - t0 >= timeoutMs) return null;
    await sleep(intervalMs);
  }
};

const { context: ctx, page, cloud } = await prepareSignedInPass({
  name: 'dynsnap',
  // 127.0.0.1 是本地云桩地址，必须保留；HOSTNAME 是被测站点的独立回环地址。
  hostPermissions: ['*://example.com/*', '*://127.0.0.1/*', `*://${HOSTNAME}/*`, 'https://www.dragonrain.top/*'],
  args: ['--ignore-certificate-errors'],
});
await page.waitForTimeout(800);

const acc = (await page.evaluate((host) => chrome.runtime.sendMessage({ kind: 'par.create', siteHost: host, tabName: 'A1', username: 'alice', password: 'pw', open: false }), HOSTNAME)).result.data;
console.log('  账号:', JSON.stringify(acc));
await page.evaluate((id) => chrome.runtime.sendMessage({ kind: 'par.open', id }), acc.id);
const tab = await waitFor(() => [...ctx.pages()].find((p) => p.url().startsWith(`https://${HOSTNAME}`)), 15000, 80);
console.log('  页面URL列表:', JSON.stringify(ctx.pages().map((p) => p.url())));
if (!tab) { console.log('✖ 页签未打开'); process.exit(1); }

/* 等待 token 捕获（快照首捕完成） */
let diag = null;
await waitFor(async () => {
  diag = (await page.evaluate(() => chrome.runtime.sendMessage({ kind: 'ql.diag' })))?.result?.data?.parallel;
  return diag?.tokens?.some((t) => t.hasToken);
}, 15000, 100);
check('S1 登录完成且 token 捕获（快照首捕前提）', Boolean(diag?.tokens?.some((t) => t.hasToken)), JSON.stringify(diag?.tokens ?? []));

const downloadUntil = async (pred, timeoutMs = 6000) => {
  let last = '';
  await waitFor(async () => {
    await tab.evaluate(() => fetch('/download/file').catch(() => null));
    last = (await getJSON(`https://${HOSTNAME}:${port}/__cookies`)).at(-1) ?? '';
    return pred(last);
  }, timeoutMs, 120);
  return last;
};

await tab.evaluate(() => fetch('/api/download/apply'));
const last1 = await downloadUntil((c) => c.includes('dl_ticket=TKT1'));
check('D1 登录后服务端票据实时进回放（下载不再被拒）', last1.includes('dl_ticket=TKT1'), `cookie="${last1.slice(0, 120)}"`);
check('D1b 登录时点 Cookie 仍在回放（sid）', last1.includes('sid=SID_'), '');

/* D2：票据轮换（值更新语义） */
await tab.evaluate(() => fetch('/api/dl-rotate'));
const last2 = await downloadUntil((c) => c.includes('dl_ticket=TKT2'));
check('D2 票据轮换实时生效（回放值 TKT2）', last2.includes('dl_ticket=TKT2'), `cookie="${last2.slice(0, 120)}"`);

/* D3：服务端作废指令（Max-Age=0）→ 从回放移除 */
await tab.evaluate(() => fetch('/api/dl-clear'));
const last3 = await downloadUntil((c) => !c.includes('dl_ticket='));
check('D3 服务端作废票据后回放同步移除', !last3.includes('dl_ticket='), `cookie="${last3.slice(0, 120)}"`);

await tab.evaluate(() => { document.cookie = 'jsck=JSVAL'; });
// 袋回流有 300ms 节流 + 合并；重复触达直到回放带上 jsck（最多 6s）。
const last4 = await downloadUntil((c) => c.includes('jsck=JSVAL'));
check('E1 页内写入的 Cookie 经袋回流进回放', last4.includes('jsck=JSVAL'), `cookie="${last4.slice(0, 120)}"`);
if (!last4.includes('jsck=JSVAL')) {
  const diagLog = await page.evaluate(async () => (await chrome.storage.local.get('ql:diag'))['ql:diag'] ?? []);
  console.log('  [诊断] 尾部:', JSON.stringify(diagLog.slice(-14), null, 1));
}

await ctx.close();
await cloud.close();
origin.close();
console.log(`=== ${results.filter(Boolean).length}/${results.length} 通过 ===`);
process.exitCode = results.every(Boolean) ? 0 : 1;

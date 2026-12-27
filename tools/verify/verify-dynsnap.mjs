// Cookie 快照动态化判据
import https from 'node:https';
import { prepareSignedInPass } from './_lib/browser-fixture.mjs';
import { startTlsOrigin } from './_lib/tls-origin.mjs';

const HOSTNAME = '127.0.0.1';
const getJSON = (url) => new Promise((res, rej) => { const r = https.get(url, { rejectUnauthorized: false }, (rs) => { let d = ''; rs.on('data', (c) => (d += c)); rs.on('end', () => { try { res(JSON.parse(d)); } catch (e) { rej(e); } }); }); r.on('error', rej); });

/** 模拟平台服务端 */
const fileCookies = []; // 每次 /download/file 请求的 Cookie 头
const origin = await startTlsOrigin((req, res) => {
  const url = new URL(req.url ?? '/', `https://${HOSTNAME}`);
  const js = (body, headers = {}) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', ...headers });
    res.end(body);
  };
  if (url.pathname === '/login') {
    js(`<!doctype html><html><body><script>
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
});
const port = 443;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, extra = '') => { results.push(ok); console.log(`${name}: ${ok ? '✔' : '✖'}${extra ? ' ' + extra : ''}`); };

const { context: ctx, page, cloud } = await prepareSignedInPass({ name: 'dynsnap', args: ['--ignore-certificate-errors'] });
await page.waitForTimeout(800);

const acc = (await page.evaluate(() => chrome.runtime.sendMessage({ kind: 'par.create', siteHost: '127.0.0.1', tabName: 'A1', username: 'alice', password: 'pw', open: false }))).result.data;
console.log('  账号:', JSON.stringify(acc));
await page.evaluate((id) => chrome.runtime.sendMessage({ kind: 'par.open', id }), acc.id);
await sleep(2500);
console.log('  页面URL列表:', JSON.stringify(ctx.pages().map((p) => p.url())));
const tab = [...ctx.pages()].find((p) => p.url().startsWith(`https://${HOSTNAME}`));
if (!tab) { console.log('✖ 页签未打开'); process.exit(1); }

/* 等待 token 捕获（快照首捕完成） */
let diag = null;
for (let i = 0; i < 30; i++) {
  diag = (await page.evaluate(() => chrome.runtime.sendMessage({ kind: 'ql.diag' })))?.result?.data?.parallel;
  if (diag?.tokens?.some((t) => t.hasToken)) break;
  await sleep(500);
}
check('S1 登录完成且 token 捕获（快照首捕前提）', Boolean(diag?.tokens?.some((t) => t.hasToken)), JSON.stringify(diag?.tokens ?? []));

await tab.evaluate(() => fetch('/api/download/apply'));
await sleep(1200);
await tab.evaluate(() => fetch('/download/file'));
await sleep(800);
let cookies = await getJSON(`https://127.0.0.1:${port}/__cookies`);
const last1 = cookies.at(-1) ?? '';
check('D1 登录后服务端票据实时进回放（下载不再被拒）', last1.includes('dl_ticket=TKT1'), `cookie="${last1.slice(0, 120)}"`);
check('D1b 登录时点 Cookie 仍在回放（sid）', last1.includes('sid=SID_'), '');

/* D2：票据轮换（值更新语义） */
await tab.evaluate(() => fetch('/api/dl-rotate'));
await sleep(1200);
await tab.evaluate(() => fetch('/download/file'));
await sleep(800);
const last2 = (await getJSON(`https://127.0.0.1:${port}/__cookies`)).at(-1) ?? '';
check('D2 票据轮换实时生效（回放值 TKT2）', last2.includes('dl_ticket=TKT2'), `cookie="${last2.slice(0, 120)}"`);

/* D3：服务端作废指令（Max-Age=0）→ 从回放移除 */
await tab.evaluate(() => fetch('/api/dl-clear'));
await sleep(1200);
await tab.evaluate(() => fetch('/download/file'));
await sleep(800);
const last3 = (await getJSON(`https://127.0.0.1:${port}/__cookies`)).at(-1) ?? '';
check('D3 服务端作废票据后回放同步移除', !last3.includes('dl_ticket='), `cookie="${last3.slice(0, 120)}"`);

await tab.evaluate(() => { document.cookie = 'jsck=JSVAL'; });
await sleep(1200); // 袋回流 300ms 节流 + 合并
await tab.evaluate(() => fetch('/download/file'));
await sleep(800);
const last4 = (await getJSON(`https://127.0.0.1:${port}/__cookies`)).at(-1) ?? '';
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

// scheme 自动化判据：本地 HTTP/HTTPS 平台 + 真实登录夹具，不修改 dist。
import http from 'node:http';
import https from 'node:https';
import 'reflect-metadata';
import * as x509 from '@peculiar/x509';
import { prepareSignedInPass } from './_lib/browser-fixture.mjs';

x509.cryptoProvider.set(globalThis.crypto);
const certAlg = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) };
const certKeys = await globalThis.crypto.subtle.generateKey(certAlg, true, ['sign', 'verify']);
const certObj = await x509.X509CertificateGenerator.createSelfSigned({
  serial: '01', name: 'CN=qllocal.test',
  notBefore: new Date(Date.now() - 864e5), notAfter: new Date(Date.now() + 365 * 864e5),
  keys: certKeys, alg: certAlg,
  extensions: [new x509.SubjectAlternativeNameExtension([{ type: 'dns', value: 'qllocal.test' }])],
});
const keyB64 = Buffer.from(await globalThis.crypto.subtle.exportKey('pkcs8', certKeys.privateKey)).toString('base64').replace(/(.{64})/g, '$1\n');
const KEY_PEM = `-----BEGIN PRIVATE KEY-----\n${keyB64}\n-----END PRIVATE KEY-----\n`;
const CERT_PEM = certObj.toString('pem');

// 模拟平台登录页：文档用 /hold.js 门闩保持 loading，直到隔离平面握手完成（页面能看到
// 命名空间化的 localStorage 探针）再放行；避免极短页面先 complete、后到 bind 触发重载竞态。
const loginPage = `
<!doctype html><html><head><script>
(function(){
  var probe='__ql_boot_probe__';
  var deadline=Date.now()+25000;
  var tick=0;
  var released=false;
  var timer=setInterval(function(){
    // 页面解析期若桥就绪稍晚，主动重发 hello，避免初始 6 次握手在负载下耗尽。
    if (tick++ % 4 === 0) window.postMessage({ src: 'QL_PAGE_TO_BRIDGE', payload: { op: 'hello', url: location.href } }, '*');
    localStorage.setItem(probe,'1');
    var keys=Object.keys(localStorage);
    var active=keys.some(function(k){return k!==probe && k.slice(-probe.length)===probe;});
    localStorage.removeItem(probe);
    if(active || Date.now()>deadline){
      if(released) return;
      released=true;
      clearInterval(timer);
      fetch('/active').catch(function(){});
    }
  },25);
})();
</script><script src="/hold.js"></script></head><body>
<form onsubmit="return false">
  <input placeholder="请输入用户名" type="text" />
  <iframe id="pwbox" srcdoc='<input type="password" placeholder="密码" />'></iframe>
  <label><input type="checkbox" /> 同意协议</label>
  <button type="button">登 录</button>
</form>
<script>
let busy = false;
document.querySelector('button').addEventListener('click', async () => {
  if (busy) return;
  busy = true;
  // 等隔离平面握手完成（激活后写入会落到账号命名空间）。未激活时保持表单
  // 提交等待，迟到的 bind 会触发页面重载，由自动登录在新文档中重试。
  const probe = '__ql_probe__';
  localStorage.setItem(probe, '1');
  for (let i = 0; i < 100; i += 1) {
    const keys = Object.keys(localStorage);
    if (keys.some((k) => k !== probe && k.slice(-probe.length) === probe)) break;
    await new Promise((r) => setTimeout(r, 50));
  }
  localStorage.removeItem(probe);
  const u = document.querySelector('input[type=text]').value;
  const f = document.getElementById('pwbox').contentDocument.querySelector('input[type=password]');
  fetch('/api/login', { method: 'POST', body: JSON.stringify({ u, p: f ? f.value : '' }) }).then((r) => r.json()).then((j) => {
    if (j.ok) { localStorage.setItem('__auth_token__', j.token); localStorage.setItem('__auth_user__', JSON.stringify({ name: u })); location.href = '/web'; }
    else { document.title = '登录失败'; busy = false; }
  });
});
</script>
login page</body></html>`;
const makeHandler = () => {
  let gateActive = false;
  let gateWaiters = [];
  const releaseGate = () => {
    gateActive = true;
    const ws = gateWaiters;
    gateWaiters = [];
    for (const w of ws) w();
  };
  return (req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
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
      }, 25000);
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
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(loginPage);
      return;
    }
  if (url.pathname === '/web') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><html><body>WEB-WORKBENCH</body></html>');
    return;
  }
  if (url.pathname === '/api/login' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      let u = '', p = '';
      try { ({ u, p } = JSON.parse(body || '{}')); } catch { /* */ }
      if (u === 'T01' && p === '88888888') {
        // 造 JWT 形态 token
        const b64u = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
        const token = `${b64u({ alg: 'HS256', typ: 'JWT' })}.${b64u({ uid: 1, name: u })}.sA`;
        res.writeHead(200, { 'content-type': 'application/json', 'set-cookie': `__auth_token__=${token}; Path=/` });
        res.end(JSON.stringify({ ok: true, token }));
      } else {
        res.writeHead(401, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ok: false }));
      }
    });
    return;
  }
    res.writeHead(404); res.end('nf');
  };
};
// 三个场景互不抢端口/门闩状态：A 用 127.0.0.1:80，B 用 127.0.0.7:80，C 用 127.0.0.2:443。
const A_HOST = '127.0.0.1';
const B_HOST = '127.0.0.7';
const C_HOST = '127.0.0.2';
const listen = (server, port, host) => new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(port, host, resolve);
});
const httpServerA = http.createServer(makeHandler());
const httpServerB = http.createServer(makeHandler());
const httpsServerC = https.createServer({ key: KEY_PEM, cert: CERT_PEM }, makeHandler());
await Promise.all([
  listen(httpServerA, 80, A_HOST),
  listen(httpServerB, 80, B_HOST),
  listen(httpsServerC, 443, C_HOST),
]);
console.log(`[S] 模拟平台就绪：http://${A_HOST}（80）、http://${B_HOST}（80）、https://${C_HOST}（443，自签证书）`);

/* ---- 扩展环境 ---- */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const STARTED = Date.now();
const mark = (label) => { if (process.env.VERIFY_PROFILE) console.log(`PROFILE ${((Date.now() - STARTED) / 1000).toFixed(2)}s ${label}`); };
const results = [];
const check = (name, ok, extra = '') => { results.push(ok); console.log(`${name}: ${ok ? '✔' : '✖'}${extra ? ' ' + extra : ''}`); };

// 轮询到条件成立
async function pollUntil(fn, { timeout = 20000, step = 250, label = '条件' } = {}) {
  const t0 = Date.now();
  let last;
  for (;;) {
    try { last = await fn(); } catch (e) { last = { __err: String(e) }; }
    if (last) return last;
    if (Date.now() - t0 >= timeout) return null;
    await sleep(step);
  }
}

// 等某 host 的账号记录
const waitAccount = (page, host, cond = (r) => r?.hasToken === true, timeout = 20000) =>
  pollUntil(async () => {
    const list = await page.evaluate(() => chrome.runtime.sendMessage({ kind: 'par.list' }));
    const rec = (list?.result?.data ?? []).find?.((a) => a.siteHost === host);
    return cond(rec) ? rec : null;
  }, { timeout });

// 等页签 URL 变成前缀
const waitUrl = (ctx, prefix, timeout = 20000) =>
  pollUntil(async () => {
    const u = siteTabOf(ctx)?.url() ?? '';
    return u.startsWith(prefix) ? u : null;
  }, { timeout });

// 云端未授权的提示前缀
const NEEDS_CLOUD = '云端未授权';
function skipRest(reason) {
  console.log(`\n⚠️ 环境前置不满足，**跳过后续需要云端快照的用例**：${reason}`);
  console.log('   这不是判据失败，而是"这台机器上跑不了这一组"——');
  console.log('   要真跑它：先在管理页点「重新登录」登录云端账号库，再重跑本脚本。');
}

async function launch(tag) {
  const fixture = await prepareSignedInPass({
    name: `httpscheme-${tag}`,
    profileName: `ui-scheme-${tag}`,
    hostPermissions: ['*://example.com/*', `*://${A_HOST}/*`, `*://${B_HOST}/*`, `*://${C_HOST}/*`, 'https://www.dragonrain.top/*'],
    args: ['--ignore-certificate-errors'],
  });
  return { ctx: fixture.context, page: fixture.page, cloud: fixture.cloud };
}
const siteTabOf = (ctx) => ctx.pages().find((p) => /10\.100|127\.0\.0\./.test(p.url()) && !p.url().includes('chrome-extension'));

const scoreboard = [];
const scenarioChecks = [];
const makeCheck = () => {
  const list = [];
  scenarioChecks.push(list);
  return (name, ok, extra = '') => list.push({ name, ok, extra });
};
const summary = () => {
  for (const list of scenarioChecks) {
    for (const c of list) {
      scoreboard.push(c.ok);
      console.log(`${c.name}: ${c.ok ? '✔' : '✖'}${c.extra ? ' ' + c.extra : ''}`);
    }
  }
};

async function scenarioA() {
  const check = makeCheck();
  const { ctx, page, cloud } = await launch('a');
  mark('launch a');
  const probe = await page.evaluate((host) => chrome.runtime.sendMessage({ kind: 'par.probeScheme', host }), A_HOST);
  check('A1 探测纯 http 站点返回 http', probe?.result?.ok === true && probe?.result?.data === 'http', JSON.stringify(probe?.result));
  await page.evaluate((host) => chrome.storage.local.set({ 'ql:siteSchemes': { [host]: 'http' } }), A_HOST);
  const cr = await page.evaluate((host) => chrome.runtime.sendMessage({ kind: 'par.create', siteHost: host, tabName: 'A-账号', username: 'T01', password: '88888888', open: false, scheme: 'http' }), A_HOST);
  const id = cr?.result?.data?.id;
  const op = await page.evaluate((i) => chrome.runtime.sendMessage({ kind: 'par.open', id: i }), id);
  // par.open 失败当场报出
  const aErr = String(op?.result?.error ?? '');
  let needsCloud = false;
  if (op?.result?.ok !== true) {
    check('A2a open 调用成功', false, `error=${aErr || JSON.stringify(op)?.slice(0, 200)}`);
    if (aErr.includes(NEEDS_CLOUD)) {
      skipRest(aErr);
      needsCloud = true;
    }
  } else {
    check('A2a open 调用成功', true);
  }
  if (!needsCloud) {
    // ★ 等"自动登录真的记账了"，而不是睡 16 秒
    const rec = await waitAccount(page, A_HOST);
    await waitUrl(ctx, `http://${A_HOST}/web`, 5000);
    const tab = siteTabOf(ctx);
    const url = tab?.url() ?? '';
    check('A2b 打开直达 http（无重试）', url.startsWith(`http://${A_HOST}/`), `URL=${url.slice(0, 60)}`);
    check('A2c 自动登录成功（hasToken）', rec?.hasToken === true, `hasToken=${rec?.hasToken}`);
  }
  await ctx.close();
  await cloud.close();
  mark('done a');
}

async function scenarioB() {
  const check = makeCheck();
  const { ctx, page, cloud } = await launch('b');
  mark('launch b');
  const cr = await page.evaluate((host) => chrome.runtime.sendMessage({ kind: 'par.create', siteHost: host, tabName: 'B-账号', username: 'T01', password: '88888888', open: false }), B_HOST);
  const id = cr?.result?.data?.id;
  await page.evaluate((i) => chrome.runtime.sendMessage({ kind: 'par.open', id: i }), id);
  // 等自学习翻转
  const rec = await waitAccount(page, B_HOST, (r) => r?.scheme === 'http' && r?.hasToken === true, 30000);
  mark('waitAccount b');
  if (!rec) {
    const dump = await page.evaluate(() => chrome.runtime.sendMessage({ kind: 'par.list' }));
    console.log('DEBUG par.list(B):', JSON.stringify(dump).slice(0, 1200));
    const tabB = siteTabOf(ctx);
    if (tabB) {
      console.log('DEBUG tab(B):', tabB.url(), JSON.stringify(await tabB.evaluate(() => ({ tok: localStorage.getItem('__auth_token__'), keys: Object.keys(localStorage), cookie: document.cookie, guard: sessionStorage.getItem('__ql_boot_guard'), seed: localStorage.getItem('__ql_cookies__')?.slice(0, 120) }))));
    }
    console.log('DEBUG keys:', JSON.stringify(await page.evaluate(() => chrome.storage.local.get(null).then((o) => Object.keys(o)))));
  }
  const url = (await waitUrl(ctx, `http://${B_HOST}/`)) ?? siteTabOf(ctx)?.url() ?? '';
  check('B1 打开失败后自学习翻转 http 成功', url.startsWith(`http://${B_HOST}/`), `URL=${url.slice(0, 60)}`);
  check('B2 scheme 已写回账号档案', rec?.scheme === 'http', `scheme=${rec?.scheme}`);
  check('B3 自愈后登录成功（hasToken）', rec?.hasToken === true, `hasToken=${rec?.hasToken}`);
  await ctx.close();
  await cloud.close();
  mark('done b');
}

async function scenarioC() {
  const check = makeCheck();
  const { ctx, page, cloud } = await launch('c');
  mark('launch c');
  const probe = await page.evaluate((host) => chrome.runtime.sendMessage({ kind: 'par.probeScheme', host }), C_HOST);
  check('C1 探测 https 站点返回 https', probe?.result?.data === 'https', JSON.stringify(probe?.result));
  const cr = await page.evaluate((host) => chrome.runtime.sendMessage({ kind: 'par.create', siteHost: host, tabName: 'C-账号', username: 'T01', password: '88888888', open: false, scheme: 'https' }), C_HOST);
  const id = cr?.result?.data?.id;
  await page.evaluate((i) => chrome.runtime.sendMessage({ kind: 'par.open', id: i }), id);
  const rec = await waitAccount(page, C_HOST);
  await waitUrl(ctx, `https://${C_HOST}/web`, 5000);
  const tab = siteTabOf(ctx);
  const url = tab?.url() ?? '';
  check('C2 https 站点打开直达（不误伤）', url.startsWith(`https://${C_HOST}/`), `URL=${url.slice(0, 60)}`);
  check('C3 https 自动登录成功（hasToken）', rec?.hasToken === true, `hasToken=${rec?.hasToken}`);
  if (rec?.hasToken !== true && tab) {
    console.log('DEBUG tab(C):', url, JSON.stringify(await tab.evaluate(() => ({
      tok: localStorage.getItem('__auth_token__'),
      keys: Object.keys(localStorage),
      guard: sessionStorage.getItem('__ql_boot_guard'),
      text: document.body?.innerText?.slice(0, 160),
    }))));
  }
  await ctx.close();
  await cloud.close();
  mark('done c');
}

await Promise.all([scenarioA(), scenarioB(), scenarioC()]);
httpServerA.close();
httpServerB.close();
httpsServerC.close();
summary();
console.log(`=== ${scoreboard.filter(Boolean).length}/${scoreboard.length} 通过 ===`);
if (scoreboard.some((ok) => !ok)) process.exitCode = 1;

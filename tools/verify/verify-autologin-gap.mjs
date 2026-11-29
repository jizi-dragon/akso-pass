// 填表值进 DOM 但状态空
import { chromium } from 'playwright-core';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SRC_DIST = process.env.PROBE_DIST ? path.resolve(ROOT, process.env.PROBE_DIST) : path.join(ROOT, 'dist');
// 密码监听器晚挂毫秒数
const PWD_DELAY = Number(process.env.PWD_DELAY || 1200);
const DIST = path.join(ROOT, 'tmp', 'autologin-gap-dist');
const USD = path.join(ROOT, 'tmp', 'autologin-gap-profile');

function findPwChromium() {
  const mp = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright');
  for (const d of fs.readdirSync(mp).filter((x) => /^chromium/i.test(x)).sort().reverse()) {
    for (const sub of ['chrome-win64', 'chrome-win']) {
      const p = path.join(mp, d, sub, 'chrome.exe');
      if (fs.existsSync(p)) return p;
    }
  }
  return null;
}
function extensionIdFromKey(keyB64) {
  const hash = createHash('sha256').update(Buffer.from(keyB64, 'base64')).digest('hex');
  return [...hash.slice(0, 32)].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');
}

fs.rmSync(DIST, { recursive: true, force: true });
fs.cpSync(SRC_DIST, DIST, { recursive: true });
const mf = JSON.parse(fs.readFileSync(path.join(DIST, 'manifest.json'), 'utf8'));
mf.host_permissions = ['*://127.0.0.1/*'];
fs.writeFileSync(path.join(DIST, 'manifest.json'), JSON.stringify(mf, null, 2));
const extId = extensionIdFromKey(mf.key);
console.log(`dist=${path.basename(SRC_DIST)} extId=${extId}`);

// 假登录页 HTML
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>登录</title>
<style>
 body{font-family:system-ui;margin:40px}
 .box{width:360px}
 .ant-input{border:1px solid #d9d9d9;border-radius:6px;width:100%;height:36px;padding:0 10px;margin:6px 0 14px}
 .ant-input.err{border-color:#ff4d4f}
 .ant-form-item-explain-error{color:#ff4d4f;font-size:12px;margin:-8px 0 8px}
 .ant-btn{width:100%;height:40px;background:#1677ff;color:#fff;border:0;border-radius:6px;font-size:15px}
</style></head><body>
<div class="box">
  <h3>Akso eGMP</h3>
  <input class="ant-input" id="u" placeholder="请输入用户名" type="text" autocomplete="off" />
  <div id="pw-host"></div>
  <div id="err"></div>
  <label><input type="checkbox" id="privacyChecked" /> 已阅读并同意</label>
  <button class="ant-btn" id="go">登 录</button>
</div>
<iframe id="pwf" style="width:0;height:0;border:0" srcdoc='<input class="ant-input" id="p" type="password" placeholder="密码" autocomplete="off" />'></iframe>
<script>
  // 平台表单状态（antd 的 field store）
  window.__model = { username: '', password: '' };
  window.__events = [];
  const u = document.getElementById('u');
  const go = document.getElementById('go');
  const errBox = document.getElementById('err');
  const f = document.getElementById('pwf');

  u.addEventListener('input', () => {
    window.__events.push('u-input:' + u.value);
    if (u.value !== window.__model.username) window.__model.username = u.value;
  });

  const attachPwd = () => {
    const doc = f.contentDocument;
    const p = doc && doc.getElementById('p');
    if (!p) return;
    if (p.__bound) return;
    p.__bound = true;
    p.addEventListener('input', () => {
      window.__events.push('p-input:' + p.value);
      if (p.value !== window.__model.password) window.__model.password = p.value;
    });
    window.__pwdBoundAt = Date.now();
  };
  setTimeout(attachPwd, ${PWD_DELAY});
  f.addEventListener('load', () => setTimeout(attachPwd, ${PWD_DELAY}));

  go.addEventListener('click', () => {
    window.__clicks = (window.__clicks || 0) + 1;
    const p = f.contentDocument && f.contentDocument.getElementById('p');
    const domP = p ? p.value : '(no-field)';
    window.__lastSubmit = { modelU: window.__model.username, modelP: window.__model.password, domP };
    errBox.innerHTML = '';
    const miss = [];
    if (!window.__model.username) miss.push('请输入用户名');
    if (!window.__model.password) miss.push('请输入密码');
    if (miss.length) {
      errBox.innerHTML = miss.map((m) => '<div class="ant-form-item-explain-error">' + m + '</div>').join('');
      if (!window.__model.password && p) p.classList.add('err');
      window.__errors = (window.__errors || 0) + 1;
    } else {
      document.title = 'LOGIN_OK';
      window.__loginOk = true;
    }

    try {
      sessionStorage.setItem('probe_state', JSON.stringify({
        clicks: window.__clicks || 0,
        errors: window.__errors || 0,
        events: window.__events,
        model: window.__model,
        lastSubmit: window.__lastSubmit,
        loginOk: !!window.__loginOk,
        pwdBoundAt: window.__pwdBoundAt || 0,
        errText: errBox.textContent || '',
        domPwd: domP,
      }));
    } catch {}
  });
</script></body></html>`;

const HOME = '<!doctype html><title>home</title><h1>工作台</h1>';

let origin = '';
const server = http.createServer((req, res) => {
  if (req.url?.startsWith('/login')) {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(PAGE);
    return;
  }
  if (req.url?.startsWith('/home')) {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(HOME);
    return;
  }
  if (req.url?.startsWith('/favicon')) { res.writeHead(204); res.end(); return; }
  res.writeHead(404); res.end('nf');
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
origin = `http://127.0.0.1:${port}`;
console.log(`fake login: ${origin}/login`);

fs.rmSync(USD, { recursive: true, force: true });
const ctx = await chromium.launchPersistentContext(USD, {
  executablePath: findPwChromium(),
  headless: true,
  args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`, '--no-first-run'],
});
const errors = [];
ctx.on('page', (p) => p.on('pageerror', (e) => errors.push(String(e).slice(0, 120))));

await new Promise((r) => setTimeout(r, 1500));
const ext = await ctx.newPage();
for (let i = 0; i < 4; i++) {
  try {
    await ext.goto(`chrome-extension://${extId}/ui/parallel/parallel.html`, { timeout: 8000 });
    break;
  } catch (e) {

    if (i === 3) throw e;
    await new Promise((r) => setTimeout(r, 800));
  }
}
await ext.waitForTimeout(600);

// 造页签并写绑定
const opened = await ext.evaluate(() => chrome.tabs.create({ url: 'about:blank', active: true }));
const host = `127.0.0.1:${port}`;
await ext.evaluate(async ([tabId, host]) => {
  await chrome.storage.session.set({
    'ql:parTabBindings': { [String(tabId)]: { accountId: 'probeA', host } },
    ['sb:pendingAutoLogins:' + tabId]: { username: 'probe-user', password: 'probe-pass', at: Date.now() },
  });
}, [opened.id, host]);
// 关掉 SW target 让它重启
const cdp = await ctx.browser().newBrowserCDPSession();
const { targetInfos } = await cdp.send('Target.getTargets');
const swInfos = targetInfos.filter((t) => t.type === 'service_worker' || /background\.js/.test(t.url));

for (const t of swInfos) {
  if (!/background\.js/.test(t.url)) continue;
  await cdp.send('Target.closeTarget', { targetId: t.targetId }).catch(() => undefined);
}
await new Promise((r) => setTimeout(r, 1200));

await ext.evaluate(([tabId, origin]) => chrome.tabs.update(tabId, { url: origin + '/login' }), [opened.id, origin]);

let target = null;
for (let i = 0; i < 40; i++) {
  target = ctx.pages().find((p) => p.url().startsWith(origin + '/login'));
  if (target) break;
  await new Promise((r) => setTimeout(r, 250));
}
if (!target) throw new Error('登录页未加载');

await new Promise((r) => setTimeout(r, 9000));

const probe = await target.evaluate(() => {
  let s = null;
  try { s = JSON.parse(sessionStorage.getItem('probe_state') || 'null'); } catch {}
  const live = {
    model: window.__model || { username: '', password: '' },
    events: window.__events || [],
    clicks: window.__clicks || 0,
    errors: window.__errors || 0,
    loginOk: !!window.__loginOk,
    lastSubmit: window.__lastSubmit || null,
    errText: document.getElementById('err')?.textContent || '',
    domPwd: (() => { const d = document.getElementById('pwf')?.contentDocument; const p = d && d.getElementById('p'); return p ? p.value : '(none)'; })(),
    pwdBoundAt: window.__pwdBoundAt || 0,
  };
  const merged = s && (s.clicks || 0) >= (live.clicks || 0) ? s : live;
  return { ...merged, url: location.href };
});

const fail = [];
const ok = (cond, name, extra) => { console.log(`${cond ? '✔' : '✖'} ${name}${extra ? '  ' + extra : ''}`); if (!cond) fail.push(name); };
console.log('events=' + JSON.stringify(probe.events));
console.log('lastSubmit=' + JSON.stringify(probe.lastSubmit));
ok(probe.clicks >= 1, 'A 扩展确实点了登录', `clicks=${probe.clicks}`);
ok(probe.domPwd === 'probe-pass', 'B DOM 里密码已被填上', `dom=${probe.domPwd}`);
ok(probe.model.password === 'probe-pass', 'C 平台状态收到了密码（修复目标）', `modelP=${probe.model.password || '(空)'}`);
const landed = probe.loginOk === true || target.url().endsWith('/home');
ok(landed, 'D 登录成功（未被客户端校验拦下）', `url=${target.url()} errText=${probe.errText}`);
ok(probe.clicks <= 2, 'F 没有无限补点', `clicks=${probe.clicks}`);
ok(probe.pwdBoundAt > 0, 'G 假平台的密码监听器确实晚挂（复现前提成立）', `delay=${PWD_DELAY}ms`);
ok(!/请输入密码/.test(probe.errText), 'E 没有出现「请输入密码」');

console.log(`\n=== ${fail.length === 0 ? '全部通过' : fail.length + ' 项失败: ' + fail.join(' / ')} ===`);
if (errors.length) console.log('pageerror: ' + JSON.stringify(errors.slice(0, 5)));
await ctx.close();
server.close();
process.exit(fail.length ? 1 : 0);

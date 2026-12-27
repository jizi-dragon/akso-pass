// 填表值进 DOM 但状态空：真实登录夹具 + par.open 的待登录凭据，验证延迟挂载密码监听不会丢模型值。
import http from 'node:http';
import { prepareSignedInPass } from './_lib/browser-fixture.mjs';

// 密码监听器晚挂毫秒数
const PWD_DELAY = Number(process.env.PWD_DELAY || 1200);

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

const { context: ctx, page: ext, cloud } = await prepareSignedInPass({
  name: 'autologin-gap',
  hostPermissions: ['*://127.0.0.1/*', 'https://www.dragonrain.top/*'],
});
const errors = [];
ctx.on('page', (p) => p.on('pageerror', (e) => errors.push(String(e).slice(0, 120))));

// 走真实 par.create → par.open 路径：授权、隐私同意、待登录凭据都由扩展自己准备。
const host = `127.0.0.1:${port}`;
const created = await ext.evaluate((siteHost) => chrome.runtime.sendMessage({
  kind: 'par.create', siteHost, tabName: '延迟挂监听复现', username: 'probe-user', password: 'probe-pass', open: false,
}), host);
if (!created?.result?.ok) throw new Error(`建测试账号失败: ${JSON.stringify(created)}`);
const opened = await ext.evaluate((id) => chrome.runtime.sendMessage({ kind: 'par.open', id }), created.result.data.id);
if (!opened?.result?.ok) throw new Error(`打开测试账号失败: ${JSON.stringify(opened)}`);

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
await cloud.close();
server.close();
process.exit(fail.length ? 1 : 0);

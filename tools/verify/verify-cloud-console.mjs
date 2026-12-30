// 个人中心看密码 + 管理台入口移除的浏览器回归：用本地云端桩验证真实扩展页面，
// 不连接生产服务，不访问真实账号。管理台已迁到 akso-cloud 的 /admin，本仓四个页面都不再有任何管理入口。
// 验完关闭浏览器进程。
import { chromium } from 'playwright-core';
import { createHash } from 'node:crypto';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TMP = path.join(ROOT, 'tmp');
const TESTDIST = path.join(TMP, 'ui-cloud-console-dist');
fs.rmSync(TESTDIST, { recursive: true, force: true });
fs.cpSync(path.join(ROOT, 'dist'), TESTDIST, { recursive: true });
const mf = JSON.parse(fs.readFileSync(path.join(TESTDIST, 'manifest.json'), 'utf8'));
mf.host_permissions = ['*://*/*'];
fs.writeFileSync(path.join(TESTDIST, 'manifest.json'), JSON.stringify(mf, null, 2));
const extId = [...createHash('sha256').update(Buffer.from(mf.key, 'base64')).digest('hex').slice(0, 32)]
  .map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');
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

const results = [];
function check(name, ok, detail) {
  results.push(ok);
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}
const hits = [];
const dialogs = [];
const adminUser = { id: 'u-admin', email: 'admin@example.com', displayName: '管理员', role: 'admin', status: 'active', sites: 1, accounts: 1, sessions: 2, createdAt: 1766800000000 };
const normalUser = { id: 'u-user', email: 'member@example.com', displayName: '普通用户', role: 'user', status: 'active', sites: 0, accounts: 0, sessions: 1, createdAt: 1766800000000 };
const projects = [{ id: 'p1', name: '项目甲', note: '', siteCount: 1, accountCount: 1, sortOrder: 0 }];
const sites = [{ id: 's1', host: 'a.example.com', name: '站点甲', displayName: '站点甲', baseUrl: 'https://a.example.com', note: '', kind: '', projectId: 'p1', projectName: '项目甲', accountCount: 1 }];
const boxes = [{ name: '甲一', isDefault: false, disabled: false, autoDisabled: false, count: 1, renameable: true, deletable: true, bindable: true, siteId: '', siteName: '', projectId: 'p1', projectName: '项目甲', sortOrder: 0 }, { name: '默认盒子', isDefault: true, disabled: true, autoDisabled: true, count: 0, renameable: false, deletable: false, bindable: false, siteId: '', siteName: '', projectId: '', projectName: '', sortOrder: 0 }];
const accounts = [{ id: 'a1', username: 'alice', tabName: '甲一账号1', siteId: 's1', siteHost: 'a.example.com', box: '甲一', sortOrder: 0, hasPassword: true, createdAt: 1, updatedAt: 1 }];
const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const u = new URL(req.url, 'http://x');
    const raw = Buffer.concat(chunks).toString('utf8');
    let body = null;
    try { body = raw ? JSON.parse(raw) : null; } catch { body = raw; }
    hits.push({ method: req.method, path: u.pathname + u.search, body });
    const json = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
    // 管理台 API 不应再被扩展调用；真被调用就明确记录（测试末尾断言无命中）
    if (u.pathname.startsWith('/api/admin/')) return json(403, { detail: '管理台已迁至 akso-cloud /admin' });
    const auth = req.headers.authorization === 'Bearer admin-token' ? adminUser : req.headers.authorization === 'Bearer user-token' ? normalUser : null;
    if (u.pathname === '/api/auth/me') return auth ? json(200, { user: auth }) : json(401, { detail: '未登录' });
    if (u.pathname === '/api/auth/profile') return json(200, { profile: { email: auth?.email ?? '', displayName: auth?.displayName ?? '', avatar: '' }, maxAvatarBytes: 5 * 1024 * 1024, dingtalk: { enabled: false, bound: false, unionId: '', activated: false } });
    if (u.pathname === '/api/auth/dingtalk/config') return json(200, { enabled: false });
    if (u.pathname === '/api/ui/state') return json(200, { format: 'akso-cloud-ui-state', revision: 1, defaultBox: '默认盒子', projects, sites, boxes, accounts });
    if (u.pathname === '/api/projects') return json(200, { projects });
    if (u.pathname === '/api/sites') return json(200, { sites });
    if (u.pathname === '/api/accounts' && req.method === 'GET') return json(200, { accounts, boxes: boxes.map((b) => b.name) });
    if (u.pathname === '/api/boxes' && req.method === 'GET') return json(200, { default: '默认盒子', boxes });
    if (u.pathname === '/api/accounts/a1/password' && req.method === 'POST') {
      if (body?.password !== 'cloud-login-pass') return json(403, { detail: 'akso-cloud 登录密码不正确' });
      return json(200, { username: 'alice', password: 'Platform#Secret9' });
    }
    return json(200, { ok: true, detail: 'mocked' });
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}`;
const profile = path.join(TMP, 'ui-cloud-console-profile');
fs.rmSync(profile, { recursive: true, force: true });
const exe = findPwChromium();
if (!exe) { console.error('no chromium'); process.exit(2); }
const ctx = await chromium.launchPersistentContext(profile, { executablePath: exe, headless: true, args: [`--disable-extensions-except=${TESTDIST}`, `--load-extension=${TESTDIST}`, '--no-first-run', '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-features=CalculateNativeWinOcclusion,IntensiveWakeUpThrottling', '--disable-gpu', '--disable-background-networking', '--disable-component-update', '--disable-sync', '--mute-audio', '--disable-default-apps'] });
const page = await ctx.newPage();
await page.setViewportSize({ width: 1440, height: 1000 });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('dialog', async (d) => { dialogs.push(d.message()); await d.accept(); });
const shotDir = process.env.CLOUD_CONSOLE_SHOTS ? path.join(TMP, 'ui-cloud-console-shots') : '';
const shot = async (name) => {
  if (!shotDir) return;
  fs.mkdirSync(shotDir, { recursive: true });
  await page.screenshot({ path: path.join(shotDir, name) });
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const STARTED = Date.now();
const mark = (label) => { if (process.env.VERIFY_PROFILE) console.log(`PROFILE ${((Date.now() - STARTED) / 1000).toFixed(2)}s ${label}`); };
const until = async (fn, ms = 12000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return true;
    await wait(25);
  }
  return false;
};
const navLayout = () => page.evaluate(() => {
  const side = document.querySelector('.sb-side');
  const all = [...document.querySelectorAll('.sb-side .sb-nav-item')];
  const visible = all.filter((el) => !el.hidden && getComputedStyle(el).display !== 'none');
  return {
    labels: visible.map((el) => {
      const copy = el.cloneNode(true);
      copy.querySelectorAll('.sb-nav-icon, .sb-nav-badge').forEach((icon) => icon.remove());
      return copy.textContent?.trim().replace(/\s+/g, ' ') || '';
    }),
    visibleCount: visible.length,
    top: visible.map((el) => el.getBoundingClientRect().top),
    bottom: visible.map((el) => el.getBoundingClientRect().bottom),
    sideHeight: side?.getBoundingClientRect().height || 0,
  };
});
const storedAuth = (token) => page.evaluate(({ base, token }) => chrome.storage.local.set({ 'ql:cloudAuth': { baseUrl: base, token, email: token === 'admin-token' ? 'admin@example.com' : 'member@example.com', displayName: token === 'admin-token' ? '管理员' : '普通用户', avatar: '' } }), { base: BASE, token });
const pageHasNoAdminEntry = () => page.evaluate(() => ({
  adminLinks: document.querySelectorAll('.sb-admin-link, #pf-nav-admin, #pf-admin-panel, #pf-tab-admin, a[href*="view=admin"], [data-admin-section]').length,
  hrefs: [...document.querySelectorAll('a[href]')].map((a) => a.getAttribute('href')).filter((h) => h && h.includes('admin')),
  text: document.body.innerText.includes('管理台'),
}));
let sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker', { timeout: 15000 });
await sw.evaluate(() => {
  const real = globalThis.fetch.bind(globalThis);
  globalThis.__resetCalls = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    const method = String(init.method || 'GET').toUpperCase();
    let body = null;
    try { body = typeof init.body === 'string' && init.body ? JSON.parse(init.body) : (typeof input !== 'string' && input.body ? JSON.parse(await input.clone().text()) : null); } catch {}
    if (url.hostname === 'www.dragonrain.top' && url.pathname === '/api/auth/dingtalk/config') return Response.json({ enabled: false });
    if (url.hostname === 'www.dragonrain.top' && url.pathname === '/api/auth/password-reset-code' && method === 'POST') {
      globalThis.__resetCalls.push({ path: url.pathname, body });
      if (!body?.email?.toLowerCase().endsWith('@aksoinfo.com')) return Response.json({ detail: '仅允许使用 @aksoinfo.com 的邮箱找回密码' }, { status: 403 });
      return Response.json({ ok: true, sentTo: 'd***@aksoinfo.com', expiresInSeconds: 600, resendAfterSeconds: 60 });
    }
    if (url.hostname === 'www.dragonrain.top' && url.pathname === '/api/auth/password-reset/verify' && method === 'POST') {
      globalThis.__resetCalls.push({ path: url.pathname, body });
      if (!body || body.code !== '123456') return Response.json({ detail: '验证码不正确或已过期。' }, { status: 400 });
      return Response.json({ ok: true });
    }
    if (url.hostname === 'www.dragonrain.top' && url.pathname === '/api/auth/password-reset' && method === 'POST') {
      globalThis.__resetCalls.push({ path: url.pathname, body });
      if (!body || body.code !== '123456') return Response.json({ detail: '验证码不正确或已过期。' }, { status: 400 });
      return Response.json({ ok: true });
    }
    if (url.hostname === 'www.dragonrain.top') return Response.json({ detail: 'unexpected production request' }, { status: 599 });
    return real(input, init);
  };
});
const profileUrl = `chrome-extension://${extId}/ui/profile/profile.html`;
const parallelUrl = `chrome-extension://${extId}/ui/parallel/parallel.html`;
const translateUrl = `chrome-extension://${extId}/ui/translate/translate.html`;
const shotUrl = `chrome-extension://${extId}/ui/shot/shot.html`;
try {
  await page.goto(profileUrl);
  // 确保测试页在前台：后台页签的 rAF 会被节流，Playwright actionability 的「稳定」检查
  // 会因此变成约 2s/次；拉回前台后动作恢复毫秒级。
  await page.bringToFront();
  mark('profile goto');
  await page.locator('#pf-guest').waitFor({ state: 'visible' });
  await page.locator('#pf-forgot-btn').waitFor({ state: 'visible' });
  const guestNav = await navLayout();
  const guestNoAdmin = await pageHasNoAdminEntry();
  check('未登录时主导航只有四项且没有任何管理台入口', JSON.stringify(guestNav.labels) === JSON.stringify(['账号中心', '翻译面板', '自动截图', '个人中心']) && guestNoAdmin.adminLinks === 0 && guestNoAdmin.hrefs.length === 0, JSON.stringify({ labels: guestNav.labels, ...guestNoAdmin }));
  check('登录卡保留邮箱/密码登录，不再提供浏览器授权入口', !(await page.locator('body').innerText()).includes('浏览器授权登录'));
  check('设备登录按钮/流程已移除', await page.locator('#pf-device-login').count() === 0 && (await page.content()).includes('忘记密码'));

  await page.fill('#pf-login-email', 'demo@aksoinfo.com', { force: true });
  await page.click('#pf-forgot-btn');
  await page.locator('#pf-reset-panel').waitFor({ state: 'visible' });
  check('忘记密码切换至验证码重置表单', await page.locator('#pf-login-panel').isHidden() && (await page.inputValue('#pf-reset-email')) === 'demo@aksoinfo.com');
  check('重置密码步骤默认隐藏', await page.locator('#pf-reset-password-step').isHidden());
  await page.fill('#pf-reset-email', 'bad-email', { force: true });
  await page.click('#pf-reset-send-code');
  check('重置验证码：拦截非法邮箱格式', await until(async () => (await page.locator('#pf-reset-email-error').innerText()).includes('有效的邮箱')));
  await page.fill('#pf-reset-email', 'someone@example.com', { force: true });
  await page.click('#pf-reset-send-code');
  check('重置验证码：拦截非公司邮箱', await until(async () => (await page.locator('#pf-reset-email-error').innerText()).includes('@aksoinfo.com')));
  check('非公司邮箱不发出验证码请求', (await sw.evaluate(() => globalThis.__resetCalls.length)) === 0);
  await page.fill('#pf-reset-email', 'demo@aksoinfo.com', { force: true });
  await page.click('#pf-reset-send-code');
  check('重置验证码：提示脱敏邮箱和有效期', await until(async () => /若该邮箱已注册.*d\*\*\*@aksoinfo\.com.*10 分钟/.test(await page.locator('#pf-reset-code-hint').innerText())));
  check('发送验证码后仍未解锁密码步骤', await page.locator('#pf-reset-password-step').isHidden());
  await page.fill('#pf-reset-code', '111111', { force: true });
  await page.click('#pf-reset-verify');
  check('验证码校验失败时留在验证步骤', await until(async () => (await page.locator('#pf-reset-code-error').innerText()).includes('验证码')) && await page.locator('#pf-reset-password-step').isHidden() && await page.locator('#pf-reset-panel').isVisible());
  await shot('cloud-console-reset.png');
  await page.fill('#pf-reset-code', '123456', { force: true });
  await page.click('#pf-reset-verify');
  await page.locator('#pf-reset-password-step').waitFor({ state: 'visible' });
  const verifiedCalls = await sw.evaluate(() => globalThis.__resetCalls.filter((x) => x.path === '/api/auth/password-reset/verify'));
  const verifyCall = [...verifiedCalls].reverse().find((x) => x.body?.code === '123456');
  check('验证码校验成功后才显示重置密码步骤', !!verifyCall && verifyCall.body.email === 'demo@aksoinfo.com' && (await sw.evaluate(() => globalThis.__resetCalls.some((x) => x.path === '/api/auth/password-reset'))) === false);
  await page.fill('#pf-reset-password', 'NewPass!234', { force: true });
  await page.fill('#pf-reset-confirm', 'NewPass!234', { force: true });
  await shot('cloud-console-reset-password.png');
  await page.click('#pf-reset-submit');
  await page.locator('#pf-login-panel').waitFor({ state: 'visible' });
  check('重置成功回到登录并保留邮箱与成功提示', (await page.inputValue('#pf-login-email')) === 'demo@aksoinfo.com' && (await page.locator('#pf-login-feedback').innerText()).includes('密码已重置'));
  const resetCalls = await sw.evaluate(() => globalThis.__resetCalls);
  const resetCall = [...resetCalls].reverse().find((x) => x.path === '/api/auth/password-reset');
  check('重置请求带邮箱、验证码和新密码', !!resetCall && resetCall.body.email === 'demo@aksoinfo.com' && resetCall.body.code === '123456' && resetCall.body.newPassword === 'NewPass!234', JSON.stringify(resetCall?.body));
  mark('guest + reset');

  // 管理员与普通用户都一样：四个页面都不再有管理台入口（管理已迁至 akso-cloud /admin）
  for (const [label, token] of [['管理员', 'admin-token'], ['普通用户', 'user-token']]) {
    await storedAuth(token);
    await page.goto(profileUrl);
    await page.locator('#pf-member').waitFor({ state: 'visible' });
    const profileInfo = await pageHasNoAdminEntry();
    const profileNav = await navLayout();
    check(`${label}个人中心：主导航只有四项且无管理台入口/面板`, JSON.stringify(profileNav.labels) === JSON.stringify(['账号中心', '翻译面板', '自动截图', '个人中心']) && profileInfo.adminLinks === 0 && profileInfo.hrefs.length === 0, JSON.stringify({ labels: profileNav.labels, ...profileInfo }));

    await page.goto(parallelUrl);
    await page.locator('.account-card').first().waitFor({ state: 'visible' });
    const parallelInfo = await pageHasNoAdminEntry();
    const parallelNav = await navLayout();
    check(`${label}账号中心：主导航只有四项且无管理台入口`, JSON.stringify(parallelNav.labels) === JSON.stringify(['账号中心', '翻译面板', '自动截图', '个人中心']) && parallelInfo.adminLinks === 0 && parallelInfo.hrefs.length === 0, JSON.stringify({ labels: parallelNav.labels, ...parallelInfo }));

    await page.goto(translateUrl);
    await page.locator('.sb-side').waitFor({ state: 'visible' });
    await until(async () => (await navLayout()).labels.length === 4);
    const translateInfo = await pageHasNoAdminEntry();
    const translateNav = await navLayout();
    check(`${label}翻译面板：主导航只有四项且无管理台入口`, JSON.stringify(translateNav.labels) === JSON.stringify(['账号中心', '翻译面板', '自动截图', '个人中心']) && translateInfo.adminLinks === 0 && translateInfo.hrefs.length === 0, JSON.stringify({ labels: translateNav.labels, ...translateInfo }));

    await page.goto(shotUrl);
    await page.locator('.sb-side').waitFor({ state: 'visible' });
    await until(async () => (await navLayout()).labels.length === 4);
    const shotInfo = await pageHasNoAdminEntry();
    const shotNav = await navLayout();
    check(`${label}自动截图：主导航只有四项且无管理台入口`, JSON.stringify(shotNav.labels) === JSON.stringify(['账号中心', '翻译面板', '自动截图', '个人中心']) && shotInfo.adminLinks === 0 && shotInfo.hrefs.length === 0, JSON.stringify({ labels: shotNav.labels, ...shotInfo }));
    mark(`${token} no admin entry on four pages`);
  }
  check('扩展全程未请求任何 /api/admin/ 管理接口', !hits.some((x) => x.path.startsWith('/api/admin/')), JSON.stringify(hits.filter((x) => x.path.startsWith('/api/admin/'))));

  await page.goto(parallelUrl);
  await page.locator('.account-card').first().waitFor({ state: 'visible' });
  await page.locator('.account-card button', { hasText: '查看密码' }).click({ force: true });
  const revealModal = page.locator('.modal').filter({ hasText: '查看账号密码' });
  await revealModal.locator('input[type=password]').waitFor({ state: 'visible' });
  check('账号卡片可打开查看密码面板', (await revealModal.innerText()).includes('查看账号密码'));
  const revealInput = revealModal.locator('input[type=password]');
  await revealInput.fill('wrong-password', { force: true });
  await revealModal.locator('button', { hasText: /验证并查看/ }).click({ force: true });
  const wrongOk = await until(async () => (await revealModal.locator('.password-feedback').innerText()).includes('登录密码不正确')) && hits.some((x) => /\/api\/accounts\/[^/]+\/password$/.test(x.path) && x.body?.password === 'wrong-password') && await revealModal.locator('.password-reveal-row').isHidden();
  check('查看密码输错时不展示密文', wrongOk, wrongOk ? '' : JSON.stringify({ text: await revealModal.innerText(), tail: hits.slice(-6) }));
  await revealInput.fill('cloud-login-pass', { force: true });
  await revealModal.locator('button', { hasText: /验证并查看/ }).click({ force: true });
  const secretRow = revealModal.locator('.password-reveal-row');
  check('查看密码验证成功显示平台账号和密码', await until(async () => await secretRow.locator('input').inputValue() === 'Platform#Secret9') && (await revealModal.innerText()).includes('alice'));
  const revealed = await secretRow.locator('input').elementHandle();
  await shot('cloud-console-reveal.png');
  await revealModal.locator('button', { hasText: /^关闭$/ }).click({ force: true });
  check('关闭查看密码弹窗后清除明文', revealed ? await until(() => revealed.evaluate((el) => el.value === ''), 1500) && await revealed.evaluate((el) => el.value === '') : false);
  check('页面无未捕获异常', errors.length === 0, errors.join(' | '));
  mark('reveal done');
  console.log(`DIALOGS ${dialogs.join(' / ')}`);
} finally {
  await ctx.close().catch(() => {});
  await new Promise((r) => server.close(r));
  fs.rmSync(TESTDIST, { recursive: true, force: true });
}
const failed = results.filter((x) => !x).length;
console.log(`RESULT ${results.length - failed}/${results.length}`);
process.exit(failed ? 1 : 0);

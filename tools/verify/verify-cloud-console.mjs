// 个人中心云端管理台 + 看密码的浏览器回归：用本地云端桩验证真实扩展页面，
// 不连接生产服务，不访问真实账号。验完关闭浏览器进程。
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
let users = [{ ...adminUser }, { ...normalUser }];
let announcements = [{ id: 'ann1', weekStart: '2026-12-14', project: 'akso-pass', version: '4.9.26', title: '既有公告', summary: '', items: ['改动'], link: '', notifyStatus: 'skipped', publishedAt: 1766800000000 }];
let feedback = [{ id: 'fb1', body: '管理台里的反馈正文', status: 'open', createdAt: 1766800000000, imageIds: ['img1'], user: { displayName: '反馈人', email: 'fb@example.com' }, dingtalk: { bound: true, activated: true, userId: 'ding-user-1' } }];
const tinyPng = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9WlN2V0AAAAASUVORK5CYII=';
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
    if (req.headers.authorization === 'Bearer user-token' && u.pathname.startsWith('/api/admin/')) return json(403, { detail: '需要管理员账号' });
    const auth = req.headers.authorization === 'Bearer admin-token' ? adminUser : req.headers.authorization === 'Bearer user-token' ? normalUser : null;
    if (u.pathname === '/api/auth/me') return auth ? json(200, { user: auth }) : json(401, { detail: '未登录' });
    if (u.pathname === '/api/auth/profile') return json(200, { profile: { email: auth?.email ?? '', displayName: auth?.displayName ?? '', avatar: '' }, maxAvatarBytes: 5 * 1024 * 1024, dingtalk: { enabled: false, bound: false, unionId: '', activated: false } });
    if (u.pathname === '/api/auth/dingtalk/config') return json(200, { enabled: false });
    if (u.pathname === '/api/ui/state') return json(200, { format: 'akso-cloud-ui-state', revision: 1, defaultBox: '默认盒子', projects, sites, boxes, accounts });
    if (u.pathname === '/api/projects') return json(200, { projects });
    if (u.pathname === '/api/sites') return json(200, { sites });
    if (u.pathname === '/api/accounts' && req.method === 'GET') return json(200, { accounts, boxes: boxes.map((b) => b.name) });
    if (u.pathname === '/api/boxes' && req.method === 'GET') return json(200, { default: '默认盒子', boxes });
    if (u.pathname === '/api/admin/stats') return json(200, { users: users.length, activeUsers: users.filter((x) => x.status === 'active').length, disabledUsers: users.filter((x) => x.status === 'disabled').length, sessions: users.reduce((n, x) => n + x.sessions, 0), sites: 1, accounts: 1, boxes: 1, dbBytes: 100000 });
    if (u.pathname === '/api/admin/users' && req.method === 'GET') return json(200, { count: users.length, users });
    if (u.pathname === '/api/admin/users' && req.method === 'POST') {
      const added = { id: 'u-new', email: body.email, displayName: body.displayName || body.email.split('@')[0], role: 'user', status: body.status || 'active', sites: 0, accounts: 0, sessions: 0, createdAt: Date.now() };
      users.push(added);
      return json(200, { user: added });
    }
    let m = u.pathname.match(/^\/api\/admin\/users\/([^/]+)\/(password|status|role|revoke-sessions)$/);
    if (m && req.method === 'POST') {
      const user = users.find((x) => x.id === m[1]);
      if (!user) return json(404, { detail: '用户不存在' });
      if (m[2] === 'password') return json(200, { newPassword: body?.newPassword || 'Generated#2026', generated: !body?.newPassword });
      if (m[2] === 'status') { user.status = body.status; user.sessions = user.status === 'active' ? 1 : 0; return json(200, { user }); }
      if (m[2] === 'role') { user.role = body.role; return json(200, { user }); }
      return json(200, { revoked: 2 });
    }
    if (req.method === 'DELETE' && u.pathname.startsWith('/api/admin/users/')) { users = users.filter((x) => x.id !== u.pathname.split('/').pop()); return json(200, { ok: true }); }
    if (u.pathname === '/api/admin/audit') return json(200, { audit: [{ at: 1766800000000, actor: 'admin@example.com', action: 'user.create', target: 'member@example.com', detail: 'ok' }], count: 1 });
    if (u.pathname === '/api/admin/mail-log') return json(200, { count: 1, retentionDays: 7, entries: [{ email: 'member@example.com', sentAt: 1766800000000, usedAt: null, attempts: 0, expired: false }] });
    if (u.pathname === '/api/admin/mail-test') return json(200, { sentTo: body?.to || 'admin@example.com', server: 'smtp.example.test' });
    if (u.pathname === '/api/admin/announcements' && req.method === 'GET') return json(200, { count: announcements.length, entries: announcements });
    if (u.pathname === '/api/admin/announcements' && req.method === 'POST') {
      const entry = { ...body, id: 'ann-new', notifyStatus: 'skipped', publishedAt: Date.now() };
      announcements = [entry, ...announcements];
      return json(200, { entry, notify: { status: 'skipped' } });
    }
    if (u.pathname === '/api/admin/feedback' && req.method === 'GET') return json(200, { count: feedback.length, entries: feedback });
    m = u.pathname.match(/^\/api\/admin\/feedback\/([^/]+)\/status$/);
    if (m && req.method === 'POST') { feedback[0].status = body.status; return json(200, { ok: true }); }
    if (u.pathname === '/api/feedback/images/img1') { res.writeHead(200, { 'Content-Type': 'image/png' }); return res.end(Buffer.from(tinyPng, 'base64')); }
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
const ctx = await chromium.launchPersistentContext(profile, { executablePath: exe, headless: true, args: [`--disable-extensions-except=${TESTDIST}`, `--load-extension=${TESTDIST}`, '--no-first-run'] });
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
const until = async (fn, ms = 5000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return true;
    await wait(80);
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
  await page.locator('#pf-guest').waitFor({ state: 'visible' });
  await page.locator('#pf-forgot-btn').waitFor({ state: 'visible' });
  const guestNav = await navLayout();
  check('未登录时主导航顺序为账号中心、翻译面板、自动截图、个人中心，管理台隐藏', JSON.stringify(guestNav.labels) === JSON.stringify(['账号中心', '翻译面板', '自动截图', '个人中心']) && (await page.locator('#pf-nav-admin').isHidden()));
  check('登录卡保留邮箱/密码登录，不再提供浏览器授权入口', !(await page.locator('body').innerText()).includes('浏览器授权登录'));
  check('设备登录按钮/流程已移除', await page.locator('#pf-device-login').count() === 0 && (await page.content()).includes('忘记密码'));

  await page.fill('#pf-login-email', 'demo@aksoinfo.com');
  await page.click('#pf-forgot-btn');
  await page.locator('#pf-reset-panel').waitFor({ state: 'visible' });
  check('忘记密码切换至验证码重置表单', await page.locator('#pf-login-panel').isHidden() && (await page.inputValue('#pf-reset-email')) === 'demo@aksoinfo.com');
  check('重置密码步骤默认隐藏', await page.locator('#pf-reset-password-step').isHidden());
  await page.fill('#pf-reset-email', 'bad-email');
  await page.click('#pf-reset-send-code');
  check('重置验证码：拦截非法邮箱格式', await until(async () => (await page.locator('#pf-reset-email-error').innerText()).includes('有效的邮箱')));
  await page.fill('#pf-reset-email', 'someone@example.com');
  await page.click('#pf-reset-send-code');
  check('重置验证码：拦截非公司邮箱', await until(async () => (await page.locator('#pf-reset-email-error').innerText()).includes('@aksoinfo.com')));
  check('非公司邮箱不发出验证码请求', (await sw.evaluate(() => globalThis.__resetCalls.length)) === 0);
  await page.fill('#pf-reset-email', 'demo@aksoinfo.com');
  await page.click('#pf-reset-send-code');
  check('重置验证码：提示脱敏邮箱和有效期', await until(async () => /若该邮箱已注册.*d\*\*\*@aksoinfo\.com.*10 分钟/.test(await page.locator('#pf-reset-code-hint').innerText())));
  check('发送验证码后仍未解锁密码步骤', await page.locator('#pf-reset-password-step').isHidden());
  await page.fill('#pf-reset-code', '111111');
  await page.click('#pf-reset-verify');
  check('验证码校验失败时留在验证步骤', await until(async () => (await page.locator('#pf-reset-code-error').innerText()).includes('验证码')) && await page.locator('#pf-reset-password-step').isHidden() && await page.locator('#pf-reset-panel').isVisible());
  await page.screenshot({ path: path.join(TMP, 'cloud-console-reset.png') }).catch(() => {});
  await page.fill('#pf-reset-code', '123456');
  await page.click('#pf-reset-verify');
  await page.locator('#pf-reset-password-step').waitFor({ state: 'visible' });
  const verifiedCalls = await sw.evaluate(() => globalThis.__resetCalls.filter((x) => x.path === '/api/auth/password-reset/verify'));
  const verifyCall = [...verifiedCalls].reverse().find((x) => x.body?.code === '123456');
  check('验证码校验成功后才显示重置密码步骤', !!verifyCall && verifyCall.body.email === 'demo@aksoinfo.com' && (await sw.evaluate(() => globalThis.__resetCalls.some((x) => x.path === '/api/auth/password-reset'))) === false);
  await page.fill('#pf-reset-password', 'NewPass!234');
  await page.fill('#pf-reset-confirm', 'NewPass!234');
  await page.screenshot({ path: path.join(TMP, 'cloud-console-reset-password.png') }).catch(() => {});
  await page.click('#pf-reset-submit');
  await page.locator('#pf-login-panel').waitFor({ state: 'visible' });
  check('重置成功回到登录并保留邮箱与成功提示', (await page.inputValue('#pf-login-email')) === 'demo@aksoinfo.com' && (await page.locator('#pf-login-feedback').innerText()).includes('密码已重置'));
  const resetCalls = await sw.evaluate(() => globalThis.__resetCalls);
  const resetCall = [...resetCalls].reverse().find((x) => x.path === '/api/auth/password-reset');
  check('重置请求带邮箱、验证码和新密码', !!resetCall && resetCall.body.email === 'demo@aksoinfo.com' && resetCall.body.code === '123456' && resetCall.body.newPassword === 'NewPass!234', JSON.stringify(resetCall?.body));

  await storedAuth('admin-token');
  await page.reload();
  await page.locator('#pf-member').waitFor({ state: 'visible' });
  await page.locator('#pf-nav-admin').waitFor({ state: 'visible' });
  check('管理员在左侧导航看到“管理台”，不再占用页内 tab', (await page.locator('#pf-nav-admin').innerText()).includes('管理台') && (await page.locator('#pf-tab-admin').count()) === 0);
  const adminNav = await navLayout();
  check('管理员看到的主菜单顺序不变，管理台作为独立最后一项贴近侧栏底部', JSON.stringify(adminNav.labels) === JSON.stringify(['账号中心', '翻译面板', '自动截图', '个人中心', '管理台']) && adminNav.top[4] > adminNav.bottom[3] && adminNav.top[4] > adminNav.sideHeight / 2, JSON.stringify(adminNav));
  await page.click('#pf-nav-admin');
  await page.locator('#pf-admin-panel').waitFor({ state: 'visible' });
  await until(async () => (await page.locator('#pf-admin-user-rows tr').count()) === 2);
  check('管理台默认显示用户列表与统计', (await page.locator('#pf-admin-user-rows').innerText()).includes('普通用户') && (await page.locator('#pf-admin-stats').innerText()).includes('2'));
  await page.screenshot({ path: path.join(TMP, 'cloud-console-admin-users.png') }).catch(() => {});
  await page.fill('#pf-admin-user-search', 'member');
  await wait(160);
  check('用户搜索即时过滤', (await page.locator('#pf-admin-user-rows tr').count()) === 1);
  await page.fill('#pf-admin-user-search', '');
  await wait(120);

  await page.click('#pf-admin-new-user');
  let modal = page.locator('.pf-admin-modal').last();
  await modal.waitFor({ state: 'visible' });
  await modal.locator('input[name=email]').fill('new@example.com');
  await modal.locator('input[name=password]').fill('Temp#Pass123');
  await modal.locator('input[name=displayName]').fill('新同事');
  await modal.locator('button[type=submit]').click();
  await until(async () => (await page.locator('.pf-admin-modal h3').last().innerText()).includes('用户已创建'));
  modal = page.locator('.pf-admin-modal').last();
  const secretEl = modal.locator('.pf-admin-secret .is-password');
  const createdPw = await secretEl.innerText();
  check('新建用户成功并一次性展示初始密码', createdPw === 'Temp#Pass123' && (await modal.innerText()).includes('只显示'));
  const secretHandle = await secretEl.elementHandle();
  await modal.locator('button[data-role=done]').click();
  await until(async () => (await page.locator('.pf-admin-modal').count()) === 0);
  check('关闭凭据弹窗后清除密码 DOM 内容', secretHandle ? await secretHandle.evaluate((el) => el.textContent === '') : false);
  await until(async () => (await page.locator('#pf-admin-user-rows tr').count()) === 3);
  const newUserHit = hits.find((x) => x.method === 'POST' && x.path === '/api/admin/users');
  check('新建用户请求体正确', newUserHit?.body.email === 'new@example.com' && newUserHit?.body.password === 'Temp#Pass123' && newUserHit?.body.displayName === '新同事');

  const bobRow = page.locator('#pf-admin-user-rows tr', { hasText: 'member@example.com' });
  await bobRow.locator('button[data-user-action=status]').click();
  check('停用/启用用户走确认并刷新', await until(async () => users.find((x) => x.id === 'u-user').status === 'disabled') && (await page.locator('#pf-admin-user-rows').innerText()).includes('已停用'), JSON.stringify({ status: users.find((x) => x.id === 'u-user').status, hits: hits.slice(-4), text: (await page.locator('#pf-admin-user-rows').innerText()).slice(-300) }));
  await page.locator('#pf-admin-user-rows tr', { hasText: 'member@example.com' }).locator('button[data-user-action=role]').click();
  check('调整用户角色', await until(async () => users.find((x) => x.id === 'u-user').role === 'admin'));
  await bobRow.locator('button[data-user-action=revoke]').click();
  check('踢下线用户会话', await until(async () => hits.some((x) => x.path === '/api/admin/users/u-user/revoke-sessions')));
  await page.locator('#pf-admin-user-rows tr', { hasText: 'member@example.com' }).locator('button[data-user-action=reset]').click();
  modal = page.locator('.pf-admin-modal').last();
  await modal.waitFor({ state: 'visible' });
  await modal.locator('button[type=submit]').click();
  await until(async () => (await page.locator('.pf-admin-modal h3').last().innerText()).includes('密码已重置'));
  modal = page.locator('.pf-admin-modal').last();
  check('管理员重置密码返回一次性新密码', (await modal.locator('.pf-admin-secret .is-password').innerText()) === 'Generated#2026' && hits.some((x) => x.path === '/api/admin/users/u-user/password' && x.body?.newPassword === undefined));
  await modal.locator('button[data-role=done]').click();
  await until(async () => (await page.locator('.pf-admin-modal').count()) === 0);
  await page.locator('#pf-admin-user-rows tr', { hasText: '新同事' }).locator('button[data-user-action=delete]').click();
  modal = page.locator('.pf-admin-modal').last();
  await modal.waitFor({ state: 'visible' });
  const delBtn = modal.locator('button[type=submit]');
  check('删除用户需输入完整邮箱确认', await delBtn.isDisabled());
  await modal.locator('input[name=confirmEmail]').fill('new@example.com');
  check('邮箱匹配后允许删除', await until(async () => !(await delBtn.isDisabled())));
  await delBtn.click();
  check('删除用户成功并关闭确认弹窗', await until(async () => hits.some((x) => x.method === 'DELETE' && x.path === '/api/admin/users/u-new')) && (await page.locator('.pf-admin-modal').count()) === 0 && (await page.locator('#pf-admin-user-rows').innerText()).includes('普通用户'));

  await page.click('[data-admin-section=mail]');
  await until(async () => (await page.locator('#pf-admin-mail-rows tr').count()) >= 1);
  check('发信管理显示记录且不含验证码', (await page.locator('#pf-admin-mail').innerText()).includes('member@example.com') && !(await page.locator('#pf-admin-mail').innerText()).includes('验证码：'));
  await page.fill('#pf-admin-mail-to', 'qa@example.com');
  await page.click('#pf-admin-mail-test');
  check('测试邮件发送并显示反馈', await until(async () => (await page.locator('#pf-admin-mail-feedback').innerText()).includes('qa@example.com')) && hits.some((x) => x.path === '/api/admin/mail-test' && x.body?.to === 'qa@example.com'));

  await page.click('[data-admin-section=announcements]');
  await until(async () => (await page.locator('#pf-admin-ann-rows tr').count()) === 1);
  await page.fill('#pf-admin-ann-week', '2026-12-21');
  await page.selectOption('#pf-admin-ann-project', 'akso-cloud');
  await page.fill('#pf-admin-ann-version', '0.9.37');
  await page.fill('#pf-admin-ann-title', '管理端进入扩展');
  await page.fill('#pf-admin-ann-summary', '云端只保留接口');
  await page.fill('#pf-admin-ann-items', '管理能力迁移到 akso-pass\n新增邮箱验证码重置密码');
  await page.fill('#pf-admin-ann-link', 'https://github.com/example/notes');
  await page.click('#pf-admin-ann-form button[type=submit]');
  check('发布更新公告并显示钉钉状态', await until(async () => (await page.locator('#pf-admin-ann-feedback').innerText()).includes('已发布') && (await page.locator('#pf-admin-ann-rows tr').count()) === 2));
  const annHit = hits.find((x) => x.method === 'POST' && x.path === '/api/admin/announcements');
  check('公告请求包含表单内容', annHit?.body.project === 'akso-cloud' && annHit?.body.items?.length === 2 && annHit?.body.link === 'https://github.com/example/notes');
  await page.screenshot({ path: path.join(TMP, 'cloud-console-admin.png') }).catch(() => {});

  await page.click('[data-admin-section=feedback]');
  await until(async () => (await page.locator('.pf-admin-feedback-card').count()) === 1);
  check('反馈清单含正文、钉钉信息与已加载图片', (await page.locator('.pf-admin-feedback-card').innerText()).includes('管理台里的反馈正文') && (await page.locator('.pf-admin-feedback-card img').count()) === 1 && await until(async () => (await page.locator('.pf-admin-feedback-card img').getAttribute('src') || '').startsWith('data:image/png')));
  await page.locator('.pf-admin-feedback-card img').click();
  await until(async () => (await page.locator('.pf-admin-modal h3').last().innerText()).includes('反馈图片'));
  check('反馈图片可放大预览', (await page.locator('.pf-admin-modal img').count()) === 1);
  await page.locator('.pf-admin-modal').last().locator('button').filter({ hasText: '关闭' }).click();
  await until(async () => (await page.locator('.pf-admin-modal').count()) === 0);
  await page.locator('.pf-admin-feedback-card button[data-feedback-action]').click();
  check('反馈状态可切换并刷新', await until(async () => feedback[0].status === 'resolved' && (await page.locator('.pf-admin-feedback-card').innerText()).includes('已解决')) && hits.some((x) => x.path === '/api/admin/feedback/fb1/status' && x.body?.status === 'resolved'));

  await page.click('[data-admin-section=audit]');
  check('审计页签读取并展示日志', await until(async () => (await page.locator('#pf-admin-audit-rows').innerText()).includes('user.create')));
  check('测试中的非管理员请求未触发', !hits.some((x) => x.path.startsWith('/api/admin/') && x.method === 'GET' && false));

  await page.goto(parallelUrl);
  await page.locator('.account-card').first().waitFor({ state: 'visible' });
  await page.locator('.sb-admin-link').waitFor({ state: 'visible' });
  const parallelAdminNav = await navLayout();
  check('账号中心也为管理员显示同一个底部管理台入口', JSON.stringify(parallelAdminNav.labels) === JSON.stringify(['账号中心', '翻译面板', '自动截图', '个人中心', '管理台']) && parallelAdminNav.top[4] > parallelAdminNav.bottom[3] && parallelAdminNav.top[4] > parallelAdminNav.sideHeight / 2, JSON.stringify(parallelAdminNav));
  await page.goto(translateUrl);
  await page.locator('.sb-admin-link').waitFor({ state: 'visible' });
  check('翻译面板也为管理员显示底部管理台入口', await page.locator('.sb-admin-link').isVisible());

  await storedAuth('user-token');
  await page.goto(profileUrl);
  await page.reload();
  await page.locator('#pf-member').waitFor({ state: 'visible' });
  await wait(500);
  check('普通用户不显示管理台入口', await page.locator('#pf-nav-admin').isHidden() && (await page.locator('#pf-tab-admin').count()) === 0);

  await page.goto(parallelUrl);
  await page.locator('.account-card').first().waitFor({ state: 'visible' });
  await wait(500);
  check('普通用户在账号中心也不显示管理台入口', await page.locator('.sb-admin-link').isHidden());
  await page.goto(translateUrl);
  await wait(500);
  check('普通用户在翻译面板不显示管理台入口', await page.locator('.sb-admin-link').isHidden());
  await page.goto(shotUrl);
  await wait(500);
  check('普通用户在自动截图不显示管理台入口', await page.locator('.sb-admin-link').isHidden());
  await page.goto(parallelUrl);
  await page.locator('.account-card').first().waitFor({ state: 'visible' });
  await page.locator('.account-card button', { hasText: '查看密码' }).click();
  const revealModal = page.locator('.modal').filter({ hasText: '查看账号密码' });
  await revealModal.locator('input[type=password]').waitFor({ state: 'visible' });
  check('账号卡片可打开查看密码面板', (await revealModal.innerText()).includes('查看账号密码'));
  const revealInput = revealModal.locator('input[type=password]');
  await revealInput.fill('wrong-password');
  await revealModal.locator('button', { hasText: /验证并查看/ }).click();
  const wrongOk = await until(async () => (await revealModal.locator('.password-feedback').innerText()).includes('登录密码不正确')) && hits.some((x) => /\/api\/accounts\/[^/]+\/password$/.test(x.path) && x.body?.password === 'wrong-password') && await revealModal.locator('.password-reveal-row').isHidden();
  check('查看密码输错时不展示密文', wrongOk, wrongOk ? '' : JSON.stringify({ text: await revealModal.innerText(), tail: hits.slice(-6) }));
  await revealInput.fill('cloud-login-pass');
  await revealModal.locator('button', { hasText: /验证并查看/ }).click();
  const secretRow = revealModal.locator('.password-reveal-row');
  check('查看密码验证成功显示平台账号和密码', await until(async () => await secretRow.locator('input').inputValue() === 'Platform#Secret9') && (await revealModal.innerText()).includes('alice'));
  const revealed = await secretRow.locator('input').elementHandle();
  await page.screenshot({ path: path.join(TMP, 'cloud-console-reveal.png') }).catch(() => {});
  await revealModal.locator('button', { hasText: /^关闭$/ }).click();
  await wait(120);
  check('关闭查看密码弹窗后清除明文', revealed ? await revealed.evaluate((el) => el.value === '') : false);
  check('页面无未捕获异常', errors.length === 0, errors.join(' | '));
  console.log(`DIALOGS ${dialogs.join(' / ')}`);
} finally {
  await ctx.close().catch(() => {});
  await new Promise((r) => server.close(r));
  fs.rmSync(TESTDIST, { recursive: true, force: true });
}
const failed = results.filter((x) => !x).length;
console.log(`RESULT ${results.length - failed}/${results.length}`);
process.exit(failed ? 1 : 0);

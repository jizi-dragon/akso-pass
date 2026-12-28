import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIST = path.join(root, 'dist');
const PROFILE = path.join(root, 'tmp', 'ui-dingtalk-mock');

function findPwChromium() {
  const mp = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright');
  if (!fs.existsSync(mp)) return null;
  const dirs = fs.readdirSync(mp).filter((d) => /^chromium/i.test(d)).sort().reverse();
  for (const d of dirs) {
    for (const sub of ['chrome-win64', 'chrome-win']) {
      const p = path.join(mp, d, sub, 'chrome.exe');
      if (fs.existsSync(p)) return p;
    }
  }
  return null;
}

const results = [];
const check = (label, ok, detail = '') => {
  results.push(ok);
  console.log(`  ${ok ? 'OK  ' : 'FAIL'} ${label}${detail ? '  ' + detail : ''}`);
};

fs.rmSync(PROFILE, { recursive: true, force: true });
const ctx = await chromium.launchPersistentContext(PROFILE, {
  executablePath: findPwChromium() ?? undefined,
  headless: true,
  viewport: { width: 1280, height: 900 },
  args: [
    `--disable-extensions-except=${DIST}`,
    `--load-extension=${DIST}`,
    '--no-first-run', '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-features=CalculateNativeWinOcclusion,IntensiveWakeUpThrottling', '--disable-gpu', '--disable-background-networking', '--disable-component-update', '--disable-sync', '--mute-audio', '--disable-default-apps',
    '--no-default-browser-check',
  ],
});
const errors = [];
ctx.on('page', (p) => {
  p.on('pageerror', (e) => errors.push(`${p.url()} :: ${e.message}`));
});

// 钉钉授权页与云端回跳页用本地测试桩，整个用例不访问外网。
// 云端 API 由下面的 SW fetch 桩应答；query 里的 authCode/state 原样进入扩展的 webNavigation 回调。
await ctx.route('https://login.dingtalk.com/**', (route) => route.fulfill({
  status: 200,
  contentType: 'text/html; charset=utf-8',
  body: '<!doctype html><title>DingTalk Mock</title><div>钉钉授权页（测试桩）</div>',
}));
await ctx.route('https://www.dragonrain.top/profile*', (route) => route.fulfill({
  status: 200,
  contentType: 'text/html; charset=utf-8',
  body: '<!doctype html><title>Akso Cloud Profile Mock</title>',
}));

try {
  const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker', { timeout: 15000 }));
  const extId = new URL(sw.url()).host;
  await sw.evaluate(() => {
    const mock = { loginState: '', bindState: '', bound: false, activated: false, unionId: 'union-0123456789abcdef', calls: [] };
    globalThis.__mockDing = mock;
    const realFetch = globalThis.fetch.bind(globalThis);
    const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
    const profile = () => ({ email: 'demo@example.com', displayName: '演示用户', avatar: '' });
    const ding = () => ({ enabled: true, bound: mock.bound, unionId: mock.bound ? mock.unionId : '', activated: mock.activated });
    // 真实后端的 bind/unbind/activate 只回 dtPublic（不带 enabled）；profile 才带 enabled。
    const dtPublic = () => ({ bound: mock.bound, unionId: mock.bound ? mock.unionId : '', activated: mock.activated });
    globalThis.fetch = async (input, init = {}) => {
      const url = new URL(typeof input === 'string' ? input : input.url);
      if (url.hostname !== 'www.dragonrain.top') return realFetch(input, init);
      const method = String(init.method || 'GET').toUpperCase();
      const p = url.pathname;
      mock.calls.push(`${method} ${p}`);
      let body = {};
      try {
        if (typeof init.body === 'string') body = JSON.parse(init.body);
        else if (init.body && typeof init.body.arrayBuffer === 'function') body = JSON.parse(new TextDecoder().decode(await init.body.arrayBuffer()));
      } catch { /* ignore */ }
      const headers = new Headers(init.headers || {});
      const auth = headers.get('authorization') || '';
      if (p === '/api/auth/dingtalk/config' && method === 'GET') {
        mock.loginState = `mock-login-state-${mock.calls.length}`;
        return json({ enabled: true, clientId: 'dingmockclientid', sdkUrl: 'https://example.invalid/ddlogin.js', state: mock.loginState, stateExpiresInSeconds: 600 });
      }
      if (p === '/api/auth/dingtalk/exchange' && method === 'POST') {
        if (body.purpose === 'bind') {
          if (body.state !== mock.bindState) return json({ error: 'state mismatch' }, 400);
          return json({ ok: true, needRegister: false, ticket: 'mock-bind-ticket' });
        }
        if (body.state !== mock.loginState) return json({ error: 'login state mismatch' }, 400);
        return json({ ok: true, needRegister: false, token: 'mock-token-123', user: profile() });
      }
      if (p === '/api/auth/key' && method === 'GET') return json({ fernetKey: 'mock-fernet-key' });
      if (p === '/api/auth/dingtalk/bind/start' && method === 'POST') {
        if (!auth.includes('Bearer mock-token-123')) return json({ error: 'unauthorized' }, 401);
        mock.bindState = 'mock-bind-state-1';
        return json({ clientId: 'dingmockclientid', sdkUrl: 'https://example.invalid/ddlogin.js', state: mock.bindState, stateExpiresInSeconds: 600 });
      }
      if (p === '/api/auth/dingtalk/bind' && method === 'POST') {
        if (!auth.includes('Bearer mock-token-123')) return json({ error: 'unauthorized' }, 401);
        if (body.ticket !== 'mock-bind-ticket') return json({ error: 'bad ticket' }, 400);
        mock.bound = true;
        mock.activated = false;
        return json({ profile: profile(), dingtalk: dtPublic() });
      }
      if (p === '/api/auth/dingtalk/unbind' && method === 'POST') {
        mock.bound = false;
        mock.activated = false;
        return json({ profile: profile(), dingtalk: dtPublic() });
      }
      if (p === '/api/auth/dingtalk/activate' && method === 'POST') {
        if (!mock.bound) return json({ error: 'not bound' }, 400);
        mock.activated = true;
        return json({ ok: true, activated: true, dingtalk: dtPublic() });
      }
      if (p === '/api/auth/profile' && method === 'GET') {
        return json({ profile: profile(), maxAvatarBytes: 5 * 1024 * 1024, dingtalk: ding() });
      }
      if (p === '/api/accounts' && method === 'GET') return json({ accounts: [] });
      if (p === '/api/sites' && method === 'GET') return json({ sites: [] });
      if (p === '/api/boxes' && method === 'GET') return json({ boxes: [], default: '' });
      if (p === '/api/auth/me' && method === 'GET') return json({ user: profile() });
      return json({ error: 'mock no handler: ' + method + ' ' + p }, 500);
    };
  });

  const page = await ctx.newPage();
  await page.goto(`chrome-extension://${extId}/ui/profile/profile.html`, { waitUntil: 'domcontentloaded' });
  // 配置从后台异步读取：等按钮真的出现，不在固定延时上赌（整队浏览器回归一起跑时机器更忙）。
  const loginBtnShown = await page.locator('#pf-dingtalk-login').waitFor({ state: 'visible', timeout: 20000 }).then(() => true, () => false);
  check('未登录时显示「钉钉扫码登录」', loginBtnShown && await page.locator('#pf-dingtalk-login').isVisible());
  check('未登录时仍是登录卡片（guest 可见）', await page.locator('#pf-guest').isVisible().catch(() => false));

  await page.locator('#pf-dingtalk-login').click();
  await page.locator('#pf-dingtalk-qr iframe').waitFor({ state: 'attached', timeout: 15000 });
  const src1 = await page.locator('#pf-dingtalk-qr iframe').getAttribute('src');
  const state1 = new URL(src1).searchParams.get('state');
  check('点击后加载钉钉 iframe 扫码页', /^https:\/\/login\.dingtalk\.com\/oauth2\/auth\?/.test(src1) && src1.includes('iframe=true'), state1 ?? '');
  check('iframe 带 redirect_uri / client_id / state', new URL(src1).searchParams.get('redirect_uri') === 'https://www.dragonrain.top/' && new URL(src1).searchParams.get('client_id') === 'dingmockclientid' && Boolean(state1));
  await page.locator('#pf-dingtalk-refresh').click();
  await page.waitForFunction((old) => {
    const f = document.querySelector('#pf-dingtalk-qr iframe');
    return f && new URL(f.src).searchParams.get('state') !== old;
  }, state1, { timeout: 15000 });
  const src2 = await page.locator('#pf-dingtalk-qr iframe').getAttribute('src');
  const state2 = new URL(src2).searchParams.get('state');
  check('刷新二维码获取了新的 state', state2 !== state1, `${state1} -> ${state2}`);

  // 模拟 iframe 发回授权成功的 postMessage（钉钉 SDK 的 payload 形状）
  const dispatched = await page.evaluate((st) => {
    const f = document.querySelector('#pf-dingtalk-qr iframe');
    if (!f) return false;
    const ev = new MessageEvent('message', {
      data: { success: true, redirectUrl: `https://www.dragonrain.top/?authCode=mock-auth-code&state=${encodeURIComponent(st)}` },
      origin: 'https://login.dingtalk.com',
      source: f.contentWindow,
    });
    window.dispatchEvent(ev);
    return true;
  }, state2);
  check('已在页面派发模拟的钉钉成功消息', dispatched);
  await page.waitForFunction(() => document.querySelector('#pf-member')?.hidden === false, null, { timeout: 15000 }).catch(() => {});
  const guestHidden = await page.locator('#pf-guest').isHidden().catch(() => true);
  const memberVisible = await page.locator('#pf-member').isVisible().catch(() => false);
  const bodyText = (await page.locator('body').innerText()).slice(0, 1200);
  check('模拟扫码成功后登录卡片收起 / 成员视图出现', guestHidden || memberVisible, `guestHidden=${guestHidden} member=${memberVisible}`);
  check('登录后界面显示演示账号邮箱', bodyText.includes('demo@example.com'), bodyText.replace(/\s+/g, ' ').slice(0, 180));
  await page.waitForFunction(() => (document.querySelector('#pf-profile-panel')?.innerText || '').includes('未绑定钉钉'), null, { timeout: 20000 }).catch(() => {});
  const dtText1 = (await page.locator('#pf-profile-panel').innerText()).replace(/\s+/g, ' ');
  check('个人资料里钉钉显示未绑定', dtText1.includes('未绑定钉钉'), dtText1.slice(0, 200));
  check('未绑定时显示「绑定钉钉」按钮', await page.locator('#pf-dingtalk-bind').isVisible());

  // 点击绑定 → 新标签页 → 用 SW 把它导航到模拟回调
  const newPagePromise = ctx.waitForEvent('page', { timeout: 15000 }).catch(() => null);
  await page.locator('#pf-dingtalk-bind').click();
  const authPage = await newPagePromise;
  await page.waitForFunction(async () => {
    const b = await chrome.storage.session.get('ql:dingtalkBindPending');
    return b['ql:dingtalkBindPending']?.phase === 'waiting';
  }, null, { timeout: 15000 }).catch(() => {});
  const pendingRaw = await sw.evaluate(async () => {
    const b = await chrome.storage.session.get('ql:dingtalkBindPending');
    return b['ql:dingtalkBindPending'] ?? null;
  });
  check('发起绑定后写入 waiting 状态的 pending', pendingRaw?.phase === 'waiting' && pendingRaw?.state === 'mock-bind-state-1', JSON.stringify({ phase: pendingRaw?.phase, state: pendingRaw?.state, tabId: pendingRaw?.tabId }));
  check('绑定打开了新的钉钉授权标签页', Boolean(authPage || pendingRaw?.tabId));
  if (pendingRaw?.tabId) {
    await sw.evaluate(async (tabId) => {
      await chrome.tabs.update(tabId, { url: 'https://www.dragonrain.top/profile?authCode=mock-bind-code&state=mock-bind-state-1' });
    }, pendingRaw.tabId);
  }
  await page.waitForFunction(() => (document.querySelector('#pf-profile-panel')?.innerText || '').includes('已绑定钉钉'), null, { timeout: 15000 }).catch(() => {});
  const dtText2 = (await page.locator('#pf-profile-panel').innerText()).replace(/\s+/g, ' ');
  check('回跳处理后自动轮询并显示已绑定钉钉', dtText2.includes('已绑定钉钉'), dtText2.slice(0, 260));
  check('已绑定但未激活时显示通知激活区', dtText2.includes('通知尚未激活') && await page.locator('#pf-dingtalk-activate-btn').isVisible());
  check('绑定完成后无需刷新即显示激活区', await page.locator('#pf-dingtalk-activate').isVisible() && dtText2.includes('点击后到钉钉确认机器人发来的消息'));
  check('激活按钮不再要求用户先发消息', (await page.locator('#pf-dingtalk-activate-btn').innerText()).trim() === '发送激活通知');

  await page.locator('#pf-dingtalk-activate-btn').click();
  await page.waitForFunction(() => (document.querySelector('#pf-profile-panel')?.innerText || '').includes('通知已激活'), null, { timeout: 10000 }).catch(() => {});
  const dtText3 = (await page.locator('#pf-profile-panel').innerText()).replace(/\s+/g, ' ');
  check('点击激活后显示通知已激活', dtText3.includes('通知已激活'), dtText3.slice(0, 260));

  page.once('dialog', (d) => d.accept());
  await page.locator('#pf-dingtalk-unbind').click();
  await page.waitForFunction(() => (document.querySelector('#pf-profile-panel')?.innerText || '').includes('未绑定钉钉'), null, { timeout: 10000 }).catch(() => {});
  const dtText4 = (await page.locator('#pf-profile-panel').innerText()).replace(/\s+/g, ' ');
  check('解除绑定后回到未绑定状态', dtText4.includes('未绑定钉钉'), dtText4.slice(0, 220));
  check('解除后「绑定钉钉」按钮重新出现', await page.locator('#pf-dingtalk-bind').isVisible());

  const mock = await sw.evaluate(() => globalThis.__mockDing);
  check('调用过 /api/auth/dingtalk/config', mock.calls.includes('GET /api/auth/dingtalk/config'));
  check('调用过 exchange（登录）', mock.calls.includes('POST /api/auth/dingtalk/exchange'));
  check('调用过 bind/start、bind、unbind、activate', ['POST /api/auth/dingtalk/bind/start', 'POST /api/auth/dingtalk/bind', 'POST /api/auth/dingtalk/unbind', 'POST /api/auth/dingtalk/activate'].every((x) => mock.calls.includes(x)), mock.calls.join(' | '));
  check('页面没有未捕获异常', errors.length === 0, errors.slice(0, 2).join(' | ').slice(0, 200));
  console.log('MOCK CALLS:', mock.calls.join(' | '));
} catch (err) {
  check('E2E 脚本执行完成', false, String(err).slice(0, 500));
  console.error(err);
} finally {
  await ctx.close();
  fs.rmSync(PROFILE, { recursive: true, force: true });
}

const passed = results.filter(Boolean).length;
console.log(`\n=== 钉钉登录/绑定 E2E：${passed}/${results.length} 通过 ===`);
if (passed !== results.length) process.exit(1);
console.log('RESULT: OK');

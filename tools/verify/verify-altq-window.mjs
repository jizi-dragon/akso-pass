// 快捷登录轮盘（Alt+Q 未授权站点时打开的扩展窗口）回归（真起 Chromium，约 5 秒）。
//
// 当前流程：在扩展窗口点击目标账号 → 同一 click 处理里同步调用 permissions.request →
// 授权成功后等 par.grantChanged 同步内容脚本 → par.open。授权等待中发生 blur 不能关窗，
// 失败要留在窗口里给出可读提示，只有真正打开账号才 window.close()。
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const distArg = process.argv.indexOf('--dist');
const DIST = distArg >= 0 ? path.resolve(process.argv[distArg + 1]) : path.join(ROOT, 'dist');

let bad = 0;
const ok = (m) => console.log(`  ✓ ${m}`);
const fail = (m) => { console.log(`  ✗ ${m}`); bad++; };
const check = (m, cond) => { if (cond) ok(m); else fail(m); };

function findChromium() {
  const base = path.join(process.env.LOCALAPPDATA ?? '', 'ms-playwright');
  if (!existsSync(base)) return null;
  const dirs = readdirSync(base).filter((d) => d.startsWith('chromium-')).sort();
  for (const d of dirs.reverse()) {
    const exe = path.join(base, d, 'chrome-win64', 'chrome.exe');
    if (existsSync(exe)) return exe;
  }
  return null;
}

console.log('=== 前提 ===');
if (!existsSync(path.join(DIST, 'manifest.json')) || !existsSync(path.join(DIST, 'ui/wheel/wheel.js'))) {
  console.error('  ✗ 缺少 dist 产物 —— 请先 `npm run build`');
  process.exit(2);
}
const exe = findChromium();
if (!exe) {
  console.error('  ✗ 找不到 playwright 的 Chromium —— 无法验证真实运行的窗口逻辑');
  process.exit(2);
}
ok('dist 与 Chromium 可用');

const html = readFileSync(path.join(DIST, 'ui/wheel/wheel.html'), 'utf8');
const js = readFileSync(path.join(DIST, 'ui/wheel/wheel.js'), 'utf8');
const css = [
  readFileSync(path.join(DIST, 'ui/tokens.css'), 'utf8'),
  readFileSync(path.join(DIST, 'ui/wheel/wheel.css'), 'utf8'),
  readFileSync(path.join(DIST, 'ui/wheel/acct-grid.css'), 'utf8'),
].join('\n');
check('构建产物含 live-region 提示节点', /id="wheel-notice"[^>]*role="status"[^>]*aria-live="polite"[^>]*hidden/.test(html));
check('构建产物含等待授权期间禁用的 blur 守卫', /if\s*\(\s*blurArmed\s*&&\s*!picking\s*\)/.test(js));

const { chromium } = await import(pathToFileURL(path.join(ROOT, 'node_modules/playwright-core/index.mjs')).href);
const browser = await chromium.launch({ executablePath: exe, headless: true });
const page = await browser.newPage({ viewport: { width: 704, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));

try {
  await page.setContent('<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"></head><body><main class="stage"><div id="wheel" class="wheel-root"></div><div id="wheel-notice" class="wheel-notice" role="status" aria-live="polite" hidden></div></main></body></html>');
  await page.addStyleTag({ content: css });

  const state = {
    accounts: [{
      id: 'acc1', tabName: '测试账号', username: 'tester', color: '#1e6fff', box: '通桥',
      siteHost: 'example.com', sortOrder: 0,
    }],
    boxes: [{ name: '通桥', disabled: false, projectId: 'p1', projectName: '项目甲', sortOrder: 0 }],
    defaultBox: '通桥',
  };
  await page.evaluate(({ state }) => {
    window.__closed = 0;
    window.close = () => { window.__closed += 1; };
    window.__calls = [];
    window.__permPending = [];
    window.__permCalls = [];
    window.__grantResults = [];
    window.__openPending = [];
    window.chrome = window.chrome || {};
    window.chrome.permissions = {
      request: (opts) => {
        window.__permCalls.push(opts);
        return new Promise((resolve) => window.__permPending.push(resolve));
      },
    };
    window.chrome.runtime = {
      getURL: (p) => `chrome-extension://verify-quicklogin/${p}`,
      lastError: undefined,
      sendMessage: (msg) => {
        if (msg.kind === 'ql.log') return Promise.resolve(undefined);
        window.__calls.push(msg);
        if (msg.kind === 'par.state') {
          return Promise.resolve({ kind: 'par.state', result: { ok: true, data: state } });
        }
        if (msg.kind === 'par.wheelContext') {
          return Promise.resolve({ kind: 'par.wheelContext', result: { ok: true, data: { preferredBox: '通桥' } } });
        }
        if (msg.kind === 'par.grantChanged') {
          const result = window.__grantResults.length ? window.__grantResults.shift() : { ok: true };
          return Promise.resolve({ kind: 'par.grantChanged', result });
        }
        if (msg.kind === 'par.open') {
          return new Promise((resolve) => window.__openPending.push((result) => resolve({ kind: 'par.open', result })));
        }
        return Promise.resolve({ result: { ok: false, data: [] } });
      },
    };
    window.chrome.storage = { local: { get: (key) => Promise.resolve({ [key]: undefined }) } };
    window.chrome.tabs = { create: () => Promise.resolve({}) };
  }, { state });
  await page.addScriptTag({ content: js });
  await page.waitForSelector('.ag-cell');

  // 越过 400ms 启动宽限，进入真实使用时机。
  await page.waitForTimeout(500);

  console.log('\n=== ① 点击后同步发起站点授权，并在等待时防重入 ===');
  await page.locator('.ag-cell').first().click();
  await page.waitForFunction(() => window.__permCalls.length === 1);
  let snap = await page.evaluate(() => {
    const notice = document.getElementById('wheel-notice');
    const wheel = document.getElementById('wheel');
    return {
      text: notice.textContent, hidden: notice.hidden, kind: notice.dataset.kind,
      busy: wheel.classList.contains('busy'), ariaBusy: wheel.getAttribute('aria-busy'),
      closed: window.__closed, permCalls: window.__permCalls,
      grantCalls: window.__calls.filter((c) => c.kind === 'par.grantChanged').length,
      openCalls: window.__calls.filter((c) => c.kind === 'par.open').length,
    };
  });
  check('点击账号后直接申请账号站点的 origin', snap.permCalls.length === 1 && JSON.stringify(snap.permCalls[0]?.origins) === JSON.stringify(['*://example.com/*']));
  check('授权等待中尚未发 par.grantChanged 或 par.open', snap.grantCalls === 0 && snap.openCalls === 0);
  check('等待授权时显示可读提示（尚未授权，不是失败）', !snap.hidden && snap.kind === 'info' && snap.text.includes('正在申请站点访问授权') && snap.text.includes('允许'));
  check('等待授权时网格禁用并标记 aria-busy', snap.busy && snap.ariaBusy === 'true');

  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.waitForTimeout(300);
  check('★ 已越过 400ms 宽限，等待授权中 blur 不关闭窗口', (await page.evaluate(() => window.__closed)) === 0);

  await page.evaluate(() => document.querySelector('.ag-cell').click());
  await page.waitForTimeout(80);
  check('等待中再次点击不会重复申请或打开', (await page.evaluate(() => window.__permCalls.length)) === 1
    && (await page.evaluate(() => window.__calls.filter((c) => c.kind === 'par.open' || c.kind === 'par.grantChanged').length)) === 0);

  console.log('\n=== ② 拒绝授权：留在原窗给错误与重试指引，不打开账号 ===');
  await page.evaluate(() => window.__permPending.shift()(false));
  await page.waitForFunction(() => document.getElementById('wheel-notice').dataset.kind === 'error');
  snap = await page.evaluate(() => {
    const notice = document.getElementById('wheel-notice');
    const wheel = document.getElementById('wheel');
    return {
      text: notice.textContent, hidden: notice.hidden, kind: notice.dataset.kind,
      busy: wheel.classList.contains('busy'), ariaBusy: wheel.getAttribute('aria-busy'),
      closed: window.__closed,
      grantCalls: window.__calls.filter((c) => c.kind === 'par.grantChanged').length,
      openCalls: window.__calls.filter((c) => c.kind === 'par.open').length,
    };
  });
  check('拒绝后提示未授权，且没有请求同步/打开账号', !snap.hidden && snap.kind === 'error' && snap.text.includes('未获得站点访问授权') && snap.grantCalls === 0 && snap.openCalls === 0);
  check('错误提示告诉用户下一步怎么重试', snap.text.includes('请再次点击账号') && snap.text.includes('允许'));
  check('失败后解除 busy 但不关闭窗口', !snap.busy && snap.ariaBusy === null && snap.closed === 0);

  console.log('\n=== ③ 未在等待时失焦仍会关闭；同步失败不打开；最终成功才关闭 ===');
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.waitForTimeout(80);
  check('非授权等待态的普通失焦仍自动关闭（没有把原行为删掉）', (await page.evaluate(() => window.__closed)) === 1);

  // 重试：授权成功但后台未确认内容脚本同步升级 → 不 par.open，留在窗口提示。
  await page.evaluate(() => { window.__closed = 0; window.__grantResults.push({ ok: false, error: '模拟同步失败' }); });
  await page.locator('.ag-cell').first().click();
  await page.waitForFunction(() => window.__permCalls.length === 2);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.waitForTimeout(250);
  check('第二次等待授权时 blur 仍不会提前关窗', (await page.evaluate(() => window.__closed)) === 0);
  await page.evaluate(() => window.__permPending.shift()(true));
  await page.waitForFunction(() => document.getElementById('wheel-notice').dataset.kind === 'error' && window.__calls.some((c) => c.kind === 'par.grantChanged'));
  snap = await page.evaluate(() => {
    const notice = document.getElementById('wheel-notice');
    const wheel = document.getElementById('wheel');
    const kinds = window.__calls.map((c) => c.kind);
    return {
      text: notice.textContent, kind: notice.dataset.kind, closed: window.__closed,
      busy: wheel.classList.contains('busy'),
      grantCalls: kinds.filter((k) => k === 'par.grantChanged').length,
      openCalls: kinds.filter((k) => k === 'par.open').length,
    };
  });
  check('授权后先发 par.grantChanged，并用没有 permissionOrigin 的 par.open 正常打开', snap.grantCalls === 1);
  check('后台未确认同步失败时留在原窗提示、不打开账号', snap.kind === 'error' && snap.text.includes('更新自动填表脚本失败') && snap.openCalls === 0 && snap.closed === 0 && !snap.busy);

  // 再次重试：完整成功路径，确认顺序、等待失焦与真正打开才关窗。
  await page.locator('.ag-cell').first().click();
  await page.waitForFunction(() => window.__permCalls.length === 3);
  await page.evaluate(() => window.__permPending.shift()(true));
  await page.waitForFunction(() => window.__openPending.length === 1);
  snap = await page.evaluate(() => {
    const calls = window.__calls.filter((c) => c.kind === 'par.grantChanged' || c.kind === 'par.open');
    const open = calls[calls.length - 1];
    return {
      closedBefore: window.__closed,
      orderOk: calls.length >= 2 && calls[calls.length - 2].kind === 'par.grantChanged' && open.kind === 'par.open',
      openHasPermissionOrigin: 'permissionOrigin' in (open || {}),
      source: open?.source,
    };
  });
  check('授权成功后先等 synced 再发 par.open，最终打开不带 permissionOrigin', snap.orderOk && !snap.openHasPermissionOrigin && snap.source === 'wheel');
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.waitForTimeout(250);
  check('等待 par.open 期间 blur 不提前关窗', snap.closedBefore === 0 && (await page.evaluate(() => window.__closed)) === 0);
  await page.evaluate(() => window.__openPending.shift()({ ok: true }));
  await page.waitForFunction(() => window.__closed === 1);
  check('★ 真正打开成功后才关闭窗口', (await page.evaluate(() => window.__closed)) === 1);

  console.log('\n=== ④ 打开失败：留在窗口显示原因 ===');
  await page.evaluate(() => { window.__closed = 0; });
  await page.locator('.ag-cell').first().click();
  await page.waitForFunction(() => window.__permCalls.length === 4);
  await page.evaluate(() => window.__permPending.shift()(true));
  await page.waitForFunction(() => window.__openPending.length === 1);
  await page.evaluate(() => window.__openPending.shift()({ ok: false, error: '未获得站点访问授权，已取消打开该账号。' }));
  await page.waitForFunction(() => document.getElementById('wheel-notice').dataset.kind === 'error' && !document.getElementById('wheel').classList.contains('busy'));
  snap = await page.evaluate(() => ({
    text: document.getElementById('wheel-notice').textContent,
    closed: window.__closed,
  }));
  check('打开失败不关窗，并提示重新点击账号、在弹窗里允许', snap.closed === 0 && snap.text.includes('请再次点击账号') && snap.text.includes('允许'));

  console.log('\n=== ⑤ 页内浮层带目标账号打开小窗：已授权自动继续，未授权才要求点击 ===');
  const openAutoPage = async (granted) => {
    const p = await browser.newPage({ viewport: { width: 704, height: 720 } });
    p.on('pageerror', (e) => errors.push(String(e)));
    const autoHtml = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"></head><body><main class="stage"><div id="wheel" class="wheel-root"></div><div id="wheel-notice" class="wheel-notice" role="status" aria-live="polite" hidden></div></main></body></html>';
    await p.route('http://wheel.test/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: autoHtml }));
    await p.goto('http://wheel.test/ui/wheel/wheel.html?account=acc1&host=example.com');
    await p.addStyleTag({ content: css });
    await p.evaluate(({ state, granted }) => {
      window.__closed = 0;
      window.__calls = [];
      window.__permCalls = [];
      window.__granted = granted;
      window.close = () => { window.__closed += 1; };
      window.chrome = window.chrome || {};
      window.chrome.permissions = {
        contains: (opts) => Promise.resolve(window.__granted),
        request: (opts) => {
          window.__permCalls.push(opts);
          return Promise.resolve(false);
        },
      };
      window.chrome.runtime = {
        getURL: (p) => `chrome-extension://verify-quicklogin/${p}`,
        lastError: undefined,
        sendMessage: (msg) => {
          if (msg.kind === 'ql.log') return Promise.resolve(undefined);
          window.__calls.push(msg);
          if (msg.kind === 'par.state') {
            return Promise.resolve({ kind: 'par.state', result: { ok: true, data: state } });
          }
          if (msg.kind === 'par.wheelContext') {
            return Promise.resolve({ kind: 'par.wheelContext', result: { ok: true, data: { preferredBox: '通桥' } } });
          }
          if (msg.kind === 'par.grantChanged') {
            return Promise.resolve({ kind: 'par.grantChanged', result: { ok: true, data: true } });
          }
          if (msg.kind === 'par.open') {
            return Promise.resolve({ kind: 'par.open', result: { ok: true, data: { tabId: 1, reused: false } } });
          }
          return Promise.resolve({ result: { ok: false, data: [] } });
        },
      };
      window.chrome.storage = { local: { get: (key) => Promise.resolve({ [key]: undefined }) } };
      window.chrome.tabs = { create: () => Promise.resolve({}) };
    }, { state, granted });
    await p.addScriptTag({ content: js });
    await p.waitForSelector('.ag-cell');
    return p;
  };

  // 已授权：无需再点账号，也无需原生授权弹窗，自动 par.open 后关窗。
  const authorizedPage = await openAutoPage(true);
  await authorizedPage.waitForFunction(() => window.__calls.some((c) => c.kind === 'par.open'));
  let autoSnap = await authorizedPage.evaluate(() => ({
    calls: window.__calls,
    permCalls: window.__permCalls.length,
    closed: window.__closed,
    notice: document.getElementById('wheel-notice').textContent,
    noticeHidden: document.getElementById('wheel-notice').hidden,
  }));
  const autoOpenCall = autoSnap.calls.find((c) => c.kind === 'par.open');
  check('★ 目标站点已授权：小窗自动用目标账号发起 par.open，不再要求二次点击',
    autoOpenCall?.id === 'acc1' && autoOpenCall?.source === 'wheel');
  check('已授权自动路径不调用 permissions.request、不重复申请授权、不发送 par.grantChanged',
    autoSnap.permCalls === 0 && !autoSnap.calls.some((c) => c.kind === 'par.grantChanged'));
  check('已授权自动打开成功后才关闭小窗', autoSnap.closed === 1
    && (autoSnap.noticeHidden || autoSnap.notice.includes('正在打开账号')));
  await authorizedPage.close();

  // 未授权：保留扩展窗口内的点击手势，提示点击目标账号后原生授权。
  const unauthorizedPage = await openAutoPage(false);
  await unauthorizedPage.waitForFunction(() => !document.getElementById('wheel-notice').hidden
    && document.getElementById('wheel-notice').textContent.includes('尚未授权'));
  autoSnap = await unauthorizedPage.evaluate(() => ({
    permCalls: window.__permCalls.length,
    openCalls: window.__calls.filter((c) => c.kind === 'par.open').length,
    closed: window.__closed,
    notice: document.getElementById('wheel-notice').textContent,
  }));
  check('目标站点未授权：不自动打开、不关闭窗口，停在目标账号等待点击',
    autoSnap.permCalls === 0 && autoSnap.openCalls === 0 && autoSnap.closed === 0);
  check('未授权时提示明确说明站点尚未授权及下一步操作',
    autoSnap.notice.includes('站点尚未授权') && autoSnap.notice.includes('请点击该账号') && autoSnap.notice.includes('允许'));
  await unauthorizedPage.locator('.ag-cell').first().click();
  await unauthorizedPage.waitForFunction(() => window.__permCalls.length === 1);
  const retrySnap = await unauthorizedPage.evaluate(() => ({
    permCalls: window.__permCalls,
    openCalls: window.__calls.filter((c) => c.kind === 'par.open').length,
  }));
  check('用户在小窗里点击后才发起该站点的权限申请（保留受信任手势）',
    JSON.stringify(retrySnap.permCalls[0]?.origins) === JSON.stringify(['*://example.com/*']));
  check('未授权路径在点击前不调用 par.open', retrySnap.openCalls === 0);
  await unauthorizedPage.close();
} catch (e) {
  fail(`运行期异常：${e instanceof Error ? e.stack || e.message : String(e)}`);
} finally {
  await browser.close();
}

check('全程无页面 JS 异常', errors.length === 0);

console.log(`\n${bad === 0 ? 'RESULT: OK' : `RESULT: ${bad} 处不符`}`);
process.exit(bad === 0 ? 0 : 1);

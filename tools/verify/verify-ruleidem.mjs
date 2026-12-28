// DNR 规则不重复叠加
import { chromium } from 'playwright-core';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIST = path.join(ROOT, 'dist');
const TMP = path.join(ROOT, 'tmp');

function findPwChromium() {
  const mp = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright');
  let dirs;
  try {
    dirs = fs.readdirSync(mp).filter((d) => /^chromium/i.test(d)).sort().reverse();
  } catch {
    return null;
  }
  for (const d of dirs) {
    for (const sub of ['chrome-win64', 'chrome-win']) {
      const p = path.join(mp, d, sub, 'chrome.exe');
      if (fs.existsSync(p)) return p;
    }
  }
  return null;
}

function extensionIdFromKey(keyB64) {
  const der = Buffer.from(keyB64, 'base64');
  const hash = createHash('sha256').update(der).digest('hex');
  return [...hash.slice(0, 32)].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');
}

const TESTDIST = path.join(TMP, 'verify-ruleidem-dist');
fs.rmSync(TESTDIST, { recursive: true, force: true });
fs.cpSync(DIST, TESTDIST, { recursive: true });
const mf = JSON.parse(fs.readFileSync(path.join(TESTDIST, 'manifest.json'), 'utf8'));
mf.host_permissions = ['*://*/*'];
fs.writeFileSync(path.join(TESTDIST, 'manifest.json'), JSON.stringify(mf, null, 2));
const extId = extensionIdFromKey(mf.key);

const PAGE = '<!doctype html><meta charset="utf-8"><title>rule-idem</title><p>account site</p>';
let pageHits = 0;
const server = http.createServer((req, res) => {
  pageHits += 1;
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(PAGE);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const PORT = server.address().port;
const HOST = `127.0.0.1:${PORT}`;

const TOKEN = 'RULE-IDEM-TOKEN';
const TOKEN2 = 'RULE-IDEM-TOKEN-2';
const COOKIE = 'sid=RULEIDEM';
const EXPECTED = 4; // strip + nav + sub + auth

const results = [];
const check = (name, ok, extra = '') => {
  results.push(ok);
  console.log(`${name}: ${ok ? '✔' : '✖'}${extra ? ' ' + extra : ''}`);
};

const profile = path.join(TMP, 'verify-ruleidem-profile');
fs.rmSync(profile, { recursive: true, force: true });
const exe = findPwChromium();
if (!exe) {
  console.error('找不到 Playwright Chromium');
  process.exit(2);
}
const ctx = await chromium.launchPersistentContext(profile, {
  executablePath: exe,
  headless: true,
  args: [
    `--disable-extensions-except=${TESTDIST}`,
    `--load-extension=${TESTDIST}`,
    '--no-first-run', '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-features=CalculateNativeWinOcclusion,IntensiveWakeUpThrottling', '--disable-gpu', '--disable-background-networking', '--disable-component-update', '--disable-sync', '--mute-audio', '--disable-default-apps',
    '--no-proxy-server',
  ],
});

async function sleep(ms) {
  await new Promise((r) => setTimeout(r, ms));
}

async function waitUntil(fn, timeoutMs = 6000, intervalMs = 50) {
  const t0 = Date.now();
  for (;;) {
    let v;
    try { v = await fn(); } catch { v = null; }
    if (v) return v;
    if (Date.now() - t0 >= timeoutMs) return null;
    await sleep(intervalMs);
  }
}

async function killSW() {
  const cdp = await ctx.browser().newBrowserCDPSession();
  const targets = (await cdp.send('Target.getTargets')).targetInfos
    .filter((t) => t.type === 'service_worker' && /background\.js/.test(t.url));
  for (const t of targets) await cdp.send('Target.closeTarget', { targetId: t.targetId }).catch(() => undefined);
  // 等 SW 目标真的消失（不要靠固定 sleep 赌）
  for (let i = 0; i < 60; i++) {
    const { targetInfos } = await cdp.send('Target.getTargets');
    if (!targetInfos.some((t) => t.type === 'service_worker' && /background\.js/.test(t.url))) break;
    await sleep(50);
  }
  await cdp.detach().catch(() => undefined);
}

async function readRules(ext, tabId) {
  return ext.evaluate(async (id) => {
    const rules = await chrome.declarativeNetRequest.getSessionRules();
    const mine = rules.filter((r) => (r.condition.tabIds ?? []).includes(id));
    const auth = mine.find((r) => (r.action.requestHeaders ?? []).some((h) => h.header === 'Authorization'));
    const cookieSet = mine
      .filter((r) => (r.action.requestHeaders ?? []).some((h) => h.header === 'Cookie' && h.operation === 'set'))
      .map((r) => (r.action.requestHeaders ?? []).find((h) => h.header === 'Cookie').value);
    return {
      count: mine.length,
      ids: mine.map((r) => r.id),
      auth: auth ? (auth.action.requestHeaders ?? []).find((h) => h.header === 'Authorization').value : null,
      cookieSet,
    };
  }, tabId);
}

try {
  const ext = await ctx.newPage();
  for (let i = 0; i < 4; i++) {
    try {
      await ext.goto(`chrome-extension://${extId}/ui/parallel/parallel.html`, { timeout: 8000 });
      break;
    } catch (e) {
      if (i === 3) throw e;
      await sleep(800);
    }
  }
  const tab = await ext.evaluate(() => chrome.tabs.create({ url: 'about:blank', active: true }));
  await ext.evaluate(([id, url]) => chrome.tabs.update(id, { url }), [tab.id, `http://${HOST}/page`]);
  await waitUntil(() => pageHits > 0, 4000, 40);

  await ext.evaluate(
    async ([id, host, token, cookie]) => {
      await chrome.storage.session.set({
        'ql:parTabBindings': { [String(id)]: { accountId: 'acc-ruleidem', host } },
        'ql:parTokens': {
          'acc-ruleidem': {
            token,
            cookies: [{ name: 'sid', value: cookie.split('=')[1] }],
          },
        },
      });
    },
    [tab.id, HOST, TOKEN, COOKIE],
  );

  const rulesReady = (wantAuth) => async () => {
    try {
      const r = await readRules(ext, tab.id);
      return r.count === EXPECTED && r.auth === wantAuth && r.cookieSet.length === 2 && r.cookieSet.every((v) => v === COOKIE) ? r : null;
    } catch {
      return null;
    }
  };
  const wakeUntilReady = async (wantAuth, timeoutMs = 25000) => {
    const end = Date.now() + timeoutMs;
    let lastPing = 0;
    for (;;) {
      const ready = await rulesReady(wantAuth)();
      if (ready) return ready;
      if (Date.now() - lastPing > 1200) {
        lastPing = Date.now();
        await ext.evaluate(() => chrome.runtime.sendMessage({ type: 'ql.diag' }).catch(() => null)).catch(() => null);
      }
      if (Date.now() >= end) return null;
      await sleep(100);
    }
  };

  // ── 第一轮：SW 冷启 → restore()
  await killSW();
  await ext.evaluate(() => chrome.runtime.sendMessage({ type: 'ql.diag' }).catch(() => null));
  const first = (await wakeUntilReady(`Bearer ${TOKEN}`, 12000)) ?? { count: 0, ids: [], auth: null, cookieSet: [] };
  check('A 首轮冷启装出 4 条规则（strip/nav/sub/auth）', first.count === EXPECTED, `count=${first.count} ids=${first.ids.join(',')}`);
  check('B AUTH 规则的值是当前 token', first.auth === `Bearer ${TOKEN}`, `auth=${first.auth}`);
  check(
    'C 回放 Cookie 是当前快照',
    first.cookieSet.length === 2 && first.cookieSet.every((v) => v === COOKIE),
    `set=${JSON.stringify(first.cookieSet)}`,
  );

  // ── 第二轮：再冷启一次（换新 token，确认确实是新 SW 重建而不是旧规则残留）
  await killSW();
  await ext.evaluate(async ([id, host, token, cookie]) => {
    await chrome.storage.session.set({
      'ql:parTokens': {
        'acc-ruleidem': {
          token,
          cookies: [{ name: 'sid', value: cookie.split('=')[1] }],
        },
      },
    });
  }, [tab.id, HOST, TOKEN2, COOKIE]);
  await ext.evaluate(() => chrome.runtime.sendMessage({ type: 'ql.diag' }).catch(() => null));
  // 并发跑时 SW 冷启可能被其他浏览器挤到数秒之后；这里持续 ping + 给足等待上限（正常几百毫秒就会返回）。
  const second = (await wakeUntilReady(`Bearer ${TOKEN2}`, 25000)) ?? { count: 0, ids: [], auth: null, cookieSet: [] };
  check(
    'D 第二次冷启后规则数不增长（旧规则被摘掉再重建）',
    second.count === EXPECTED,
    `count=${second.count} ids=${second.ids.join(',')}`,
  );
  check('E 第二轮 AUTH 仍是当前 token', second.auth === `Bearer ${TOKEN2}`, `auth=${second.auth}`);

  console.log(`\n${results.every(Boolean) ? 'RESULT: OK' : 'RESULT: FAIL'}（${results.filter(Boolean).length}/${results.length}）`);
} finally {
  await ctx.close().catch(() => undefined);
  server.close();
}

process.exit(results.every(Boolean) ? 0 : 1);

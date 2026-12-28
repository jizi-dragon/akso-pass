// Cookie 回放范围判据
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

// 测试副本目录
const TESTDIST = path.join(TMP, 'verify-cookiereplay-dist');
fs.rmSync(TESTDIST, { recursive: true, force: true });
fs.cpSync(DIST, TESTDIST, { recursive: true });
const mf = JSON.parse(fs.readFileSync(path.join(TESTDIST, 'manifest.json'), 'utf8'));
mf.host_permissions = ['*://localhost/*', '*://127.0.0.1/*'];
fs.writeFileSync(path.join(TESTDIST, 'manifest.json'), JSON.stringify(mf, null, 2));
const extId = extensionIdFromKey(mf.key);

/* ---------- 本地站点 ---------- */
const SID = 'SID=ACC';
const ALL_TYPES = [
  'main_frame', 'sub_frame', 'xmlhttprequest', 'websocket', 'script',
  'stylesheet', 'image', 'font', 'media', 'object', 'ping', 'csp_report', 'other',
];
const SUB_TYPES = ALL_TYPES.filter((t) => t !== 'main_frame' && t !== 'other');
const hits = [];

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const probe = u.searchParams.get('probe') ?? '';
  const phase = u.searchParams.get('phase') ?? '';
  if (u.pathname === '/api' || u.pathname === '/nav') {
    hits.push({ probe, phase, cookie: req.headers.cookie ?? '', path: u.pathname });
    res.writeHead(200, {
      'content-type': 'application/json',
      'cache-control': 'no-store',
      'access-control-allow-origin': '*',
    });
    res.end('{"ok":true}');
    return;
  }
  if (u.pathname === '/frame') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    res.end(`<!doctype html><meta charset="utf-8"><title>frame</title>
<script>
fetch('http://localhost:${server.address().port}/api?probe=frame&phase=${phase}', { credentials: 'include' })
  .catch(() => {});
</script>
<p>third-party frame</p>
<!-- v4.2.37：ping 是 DNR 里一个**独立**的 resourceType。显式列 resourceTypes 时
     漏掉它就完全不匹配 ⇒ 这是检验"兜底是否真的覆盖冷门类型"的最便宜探针。 -->
<a id="p" href="http://localhost:${server.address().port}/api?probe=framenav&phase=${phase}"
   ping="http://localhost:${server.address().port}/api?probe=evilping&phase=${phase}">go</a>
<script>
setTimeout(() => { document.getElementById('p').click(); }, 800);
</script>`);
    return;
  }
  // /top
  res.writeHead(200, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'set-cookie': 'real=1; Path=/; SameSite=None; Secure',
  });
  res.end(`<!doctype html><meta charset="utf-8"><title>top</title>
<script>
fetch('/api?probe=top&phase=${phase}', { credentials: 'include' }).catch(() => {});
</script>
<iframe src="http://127.0.0.1:${server.address().port}/frame?phase=${phase}" width="320" height="100"></iframe>
<p>account site</p>`);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const PORT = server.address().port;
const TOP_URL = `http://localhost:${PORT}/top?phase=`;

const results = [];
const check = (name, ok, extra = '') => {
  results.push(ok);
  console.log(`${name}: ${ok ? '✔' : '✖'}${extra ? ' ' + extra : ''}`);
};

const profile = path.join(TMP, 'verify-cookiereplay-profile');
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

const setRules = (ext, rules) => ext.evaluate(async (rs) => {
  const existing = await chrome.declarativeNetRequest.getSessionRules();
  const ours = existing.filter((r) => r.id >= 9300 && r.id < 9400).map((r) => r.id);
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: ours,
    addRules: rs,
  });
}, rules);

const ruleFor = (id, kind, tabId) => ({
  id,
  priority: kind === 'strip' ? 1 : 2,
  action: {
    type: 'modifyHeaders',
    requestHeaders: [
      kind === 'strip'
        ? { header: 'Cookie', operation: 'remove' }
        : { header: 'Cookie', operation: 'set', value: SID },
    ],
  },
  condition: {
    resourceTypes: kind === 'strip' ? ALL_TYPES : kind === 'nav' ? ['main_frame', 'other'] : SUB_TYPES,
    requestDomains: ['localhost'],
    ...(kind === 'sub' ? { initiatorDomains: ['localhost'] } : {}),
    tabIds: [tabId],
  },
});

try {
  const waitUntil = async (fn, timeoutMs = 4000, intervalMs = 40) => {
    const t0 = Date.now();
    for (;;) {
      let v;
      try { v = await fn(); } catch { v = null; }
      if (v) return v;
      if (Date.now() - t0 >= timeoutMs) return null;
      await new Promise((r) => setTimeout(r, intervalMs));
    }
  };
  const ext = await ctx.newPage();
  await ext.goto(`chrome-extension://${extId}/ui/parallel/parallel.html`);

  const site = await ctx.newPage();
  await site.goto(TOP_URL + 'baseline', { waitUntil: 'load' });
  await waitUntil(() => {
    const seen = new Set(hits.filter((h) => h.phase === 'baseline').map((h) => h.probe));
    return ['top', 'frame', 'evilping'].every((p) => seen.has(p));
  });

  const tabId = await ext.evaluate(async (url) => {
    const tabs = await chrome.tabs.query({});
    return tabs.find((t) => (t.url ?? '').startsWith(url))?.id ?? null;
  }, `http://localhost:${PORT}/`);
  check('前置：找到账号站点所在页签', typeof tabId === 'number', `tabId=${tabId}`);

  const cookiesOf = (probe, phase) => hits.filter((h) => h.probe === probe && h.phase === phase).map((h) => h.cookie);

  // 基线真实 jar cookie
  const baseTop = cookiesOf('top', 'baseline');
  const baseFrame = cookiesOf('frame', 'baseline');
  check('A0 基线：顶层子资源带真实 jar 的 real=1', baseTop.some((c) => /(?:^|;\s*)real=1(?:;|$)/.test(c)), JSON.stringify(baseTop));
  check('A1 基线：跨域 iframe 的请求也带 real=1（这就是回放前的泄漏面）', baseFrame.some((c) => /(?:^|;\s*)real=1(?:;|$)/.test(c)), JSON.stringify(baseFrame));

  const basePing = hits.filter((h) => h.probe === 'evilping' && h.phase === 'baseline').map((h) => h.cookie);
  check('A2 基线：跨域 iframe 触发的 ping 也带 real=1（ping 是独立 resourceType）',
    basePing.some((c) => /(?:^|;\s*)real=1(?:;|$)/.test(c)), JSON.stringify(basePing));

  // B/C/D. 装三层规则
  await setRules(ext, [ruleFor(9301, 'strip', tabId), ruleFor(9302, 'nav', tabId), ruleFor(9303, 'sub', tabId)]);
  await site.goto(TOP_URL + 'rules', { waitUntil: 'load' });
  await waitUntil(() => {
    const seen = new Set(hits.filter((h) => h.phase === 'rules' && h.path === '/api').map((h) => h.probe));
    return ['top', 'frame', 'evilping'].every((p) => seen.has(p));
  });

  const rulesTop = cookiesOf('top', 'rules');
  const rulesFrame = cookiesOf('frame', 'rules');
  check('B 顶层子资源拿到回放值 SID=ACC 且真实 jar 被剥掉',
    rulesTop.some((c) => /(?:^|;\s*)SID=ACC(?:;|$)/.test(c) && !/real=1/.test(c)),
    JSON.stringify(rulesTop));
  check('C 跨域 iframe 向账号站点发的请求没有任何 Cookie',
    rulesFrame.length > 0 && rulesFrame.every((c) => c === ''), JSON.stringify(rulesFrame));

  const rulesPing = hits.filter((h) => h.probe === 'evilping' && h.phase === 'rules').map((h) => h.cookie);
  check('C2 跨域 iframe 的 ping 同样被剥离（v4.2.37：兜底覆盖 object/ping/csp_report）',
    rulesPing.length > 0 && rulesPing.every((c) => c === ''), JSON.stringify(rulesPing));

  await site.goto(`http://localhost:${PORT}/nav?probe=nav&phase=rules`, { waitUntil: 'load' });
  await waitUntil(() => hits.some((h) => h.probe === 'nav' && h.phase === 'rules'));
  const nav = cookiesOf('nav', 'rules');
  check('D main_frame 导航仍拿到回放值（initiatorDomains 没误伤无发起方的导航）',
    nav.some((c) => /(?:^|;\s*)SID=ACC(?:;|$)/.test(c)), JSON.stringify(nav));

  await setRules(ext, [ruleFor(9301, 'strip', tabId), ruleFor(9302, 'nav', tabId), ruleFor(9304, 'sub-noreinit', tabId)]);
  await site.goto(TOP_URL + 'control', { waitUntil: 'load' });
  await waitUntil(() => hits.some((h) => h.probe === 'frame' && h.phase === 'control'));
  const ctrlFrame = cookiesOf('frame', 'control');
  check('E 反证：子资源规则去掉 initiatorDomains 后，跨域 iframe 立刻拿到 SID=ACC（说明 C 不是没匹配上）',
    ctrlFrame.some((c) => /(?:^|;\s*)SID=ACC(?:;|$)/.test(c)), JSON.stringify(ctrlFrame));
} finally {
  await ctx.close();
  server.close();
  fs.rmSync(TESTDIST, { recursive: true, force: true });
}

console.log(`=== ${results.filter(Boolean).length}/${results.length} 通过 ===`);
process.exit(results.every(Boolean) ? 0 : 1);

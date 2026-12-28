// 选择不被轮询改回判据
import { chromium } from 'playwright-core';
import { createHash } from 'node:crypto';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIST = path.join(ROOT, 'dist');
const TMP = path.join(ROOT, 'tmp');

const fails = [];
function check(name, ok, detail) {
  if (ok) {
    console.log(`  OK   ${name}`);
  } else {
    console.log(`  FAIL ${name}${detail ? ` —— ${detail}` : ''}`);
    fails.push(name);
  }
}

function findPwChromium() {
  const mp = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright');
  const dirs = fs.readdirSync(mp).filter((d) => /^chromium/i.test(d)).sort().reverse();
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

// 被测构建目录
const SRC_DIST = process.env.PROBE_DIST ? path.resolve(ROOT, process.env.PROBE_DIST) : DIST;
const TESTDIST = path.join(TMP, 'verify-ui-select-dist');
fs.rmSync(TESTDIST, { recursive: true, force: true });
fs.cpSync(SRC_DIST, TESTDIST, { recursive: true });
const mf = JSON.parse(fs.readFileSync(path.join(TESTDIST, 'manifest.json'), 'utf8'));
mf.host_permissions = ['*://*/*'];
fs.writeFileSync(path.join(TESTDIST, 'manifest.json'), JSON.stringify(mf, null, 2));
const extId = extensionIdFromKey(mf.key);

// 测试站点列表
const SITES = [
  { id: 's1', host: 'akso-devops.example.com', name: 'akso-devops', displayName: 'akso-devops', baseUrl: 'https://akso-devops.example.com', accountCount: 0, note: '' },
  { id: 's2', host: 'beta-site.example.com', name: 'beta-site', displayName: 'beta-site', baseUrl: 'https://beta-site.example.com', accountCount: 0, note: '' },
  { id: 's3', host: 'cangjie-site.example.com', name: 'cangjie-site', displayName: 'cangjie-site', baseUrl: 'https://cangjie-site.example.com', accountCount: 0, note: '' },
];
const BOXES = [
  { name: '默认盒子', isDefault: true, disabled: false },
  { name: '第二盒子', isDefault: false, disabled: false },
];
const hits = [];
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  hits.push(u.pathname);
  const json = (obj) => {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(obj));
  };
  if (u.pathname === '/api/ui/state') {
    return json({
      format: 'akso-cloud-ui-state',
      revision: 1,
      defaultBox: '默认盒子',
      accounts: [],
      sites: SITES,
      boxes: BOXES,
    });
  }
  if (u.pathname === '/api/accounts') return json({ format: 'akso-cloud-accounts', accounts: [], boxes: BOXES });
  if (u.pathname === '/api/sites') return json({ format: 'akso-cloud-sites', sites: SITES });
  return json({ format: 'unknown', items: [] });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}`;

const profile = path.join(TMP, 'verify-ui-select-profile');
fs.rmSync(profile, { recursive: true, force: true });
const exe = findPwChromium();
if (!exe) {
  console.error('找不到 Playwright Chromium');
  process.exit(2);
}
const ctx = await chromium.launchPersistentContext(profile, {
  executablePath: exe,
  headless: true,
  args: [`--disable-extensions-except=${TESTDIST}`, `--load-extension=${TESTDIST}`, '--no-first-run', '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-features=CalculateNativeWinOcclusion,IntensiveWakeUpThrottling', '--disable-gpu', '--disable-background-networking', '--disable-component-update', '--disable-sync', '--mute-audio', '--disable-default-apps'],
});
try {
  const page = await ctx.newPage();
  // 用可控时钟快进页面里的 3s 轮询，验证"多个轮询周期后选中项不被改回"，
  // 不必真的空等 11s + 4s。假时钟只影响页面时钟，网络与扩展消息仍走真实往返。
  await page.clock.install({ time: Date.now() });
  await page.clock.pauseAt(Date.now() + 2000);
  const advance = async (ms) => {
    await page.clock.runFor(ms);
    await new Promise((r) => setTimeout(r, 80));
  };
  await page.goto(`chrome-extension://${extId}/ui/parallel/parallel.html`);
  await page.evaluate((base) => chrome.storage.local.set({
    'ql:cloudAuth': { baseUrl: base, token: 'verify-fake-token', email: 'verify@local', displayName: 'verify' },
  }), BASE);
  await page.reload();
  await advance(800);

  /* ---- 前置：表单里的下拉被填好了 ---- */
  await page.click('#add-account-btn', { force: true });
  await page.waitForSelector('#add-account-modal:not(.hidden)', { timeout: 5000 });
  await page.waitForSelector('#p-host option', { state: 'attached', timeout: 15000 });
  const modalVisible = await page.evaluate(() => {
    const modal = document.getElementById('add-account-modal');
    return !!modal && !modal.classList.contains('hidden');
  });
  check('「添加账号」弹窗已打开', modalVisible);
  // 推进到一次轮询（3s）落地，确保拿到的是"在线态"填充出来的选项
  await advance(3000);

  const readOptions = () => page.evaluate(() => {
    const sel = document.getElementById('p-host');
    return { value: sel.value, values: [...sel.options].map((o) => o.value) };
  });
  const pick = (id, v) => page.evaluate(([elId, val]) => {
    const sel = document.getElementById(elId);
    sel.value = val;
    sel.dispatchEvent(new Event('input', { bubbles: true }));
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  }, [id, v]);
  const initial = await readOptions();
  check('假云端生效：站点下拉有 3 个站点', initial.values.length === 3, JSON.stringify(initial.values));
  check('初始值 = 列表第一个（akso-devops）', initial.value === 'akso-devops.example.com', initial.value);

  await pick('p-host', 'cangjie-site.example.com');
  const picks = [];
  for (let i = 0; i < 4; i++) {
    await advance(3000);
    const now = await readOptions();
    picks.push(now.value);
  }
  const drifted = [...new Set(picks)];
  check(
    '选第三个站点后经过 4 个轮询周期（12 秒）没被改回',
    picks.every((v) => v === 'cangjie-site.example.com'),
    `期间出现过：${JSON.stringify(drifted)}`,
  );
  const after = await readOptions();
  check('选项集合保持稳定（没有反复重建出多余项）', JSON.stringify(after.values) === JSON.stringify(initial.values), JSON.stringify(after.values));

  /* ---- 场景2：盒子下拉同理 ---- */
  const readBoxes = () => page.evaluate(() => {
    const sel = document.getElementById('p-box');
    return { value: sel.value, values: [...sel.options].map((o) => o.value) };
  });
  const boxInit = await readBoxes();
  if (boxInit.values.includes('第二盒子')) {
    await pick('p-box', '第二盒子');
    const boxPicks = [];
    for (let i = 0; i < 2; i++) {
      await advance(3000);
      boxPicks.push((await readBoxes()).value);
    }
    check('盒子下拉同样不被轮询改回', boxPicks.every((v) => v === '第二盒子'), JSON.stringify([...new Set(boxPicks)]));
  } else {
    check('盒子下拉里应有第二个盒子（假云端给了两个）', false, JSON.stringify(boxInit.values));
  }

  console.log(`\n  （假云端收到的请求：${[...new Set(hits)].slice(0, 6).join(', ')}… 共 ${hits.length} 次）`);
} finally {
  await ctx.close().catch(() => {});
  server.close();
}

console.log(`\n=== 汇总：${fails.length === 0 ? '全部通过' : `${fails.length} 项失败`} ===`);
if (fails.length > 0) {
  for (const f of fails) console.log(`  ✖ ${f}`);
  process.exit(1);
}


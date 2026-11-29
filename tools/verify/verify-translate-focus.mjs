// 翻译焦点判据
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

const CHROME = findPwChromium();
if (!CHROME) {
  console.error('找不到 playwright chromium（先跑一次其他 browser 用例让它落盘）');
  process.exit(1);
}

const PAGE_AUTO = `<!doctype html><meta charset="utf-8"><title>auto</title>
<body style="padding:40px;font:16px sans-serif">
<input id="auto" value="你好世界" style="width:320px;height:34px">
<script>document.getElementById('auto').focus();</script>`;

const PAGE_SHADOW = `<!doctype html><meta charset="utf-8"><title>shadow</title>
<body style="padding:40px;font:16px sans-serif">
<div id="host"></div>
<script>
  const root = document.getElementById('host').attachShadow({mode:'open'});
  root.innerHTML = '<input value="你好世界" style="width:320px;height:34px">';
</script>`;

const PAGE_PLAIN = `<!doctype html><meta charset="utf-8"><title>plain</title>
<body style="padding:40px;font:16px sans-serif">
<input id="plain" value="你好世界" style="width:320px;height:34px">
<button id="btn" style="margin-left:12px">按钮</button>`;

const HTML = { '/auto': PAGE_AUTO, '/shadow': PAGE_SHADOW, '/plain': PAGE_PLAIN };
const server = http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(HTML[req.url ?? ''] ?? PAGE_PLAIN);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}`;

// 被测构建目录
const SRC = process.env.PROBE_DIST ? path.resolve(ROOT, process.env.PROBE_DIST) : DIST;
const PATCHED = path.join(TMP, 'verify-focus-dist');
fs.rmSync(PATCHED, { recursive: true, force: true });
fs.cpSync(SRC, PATCHED, { recursive: true });
const manifest = JSON.parse(fs.readFileSync(path.join(PATCHED, 'manifest.json'), 'utf8'));
manifest.host_permissions = ['*://*/*'];
fs.writeFileSync(path.join(PATCHED, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
const EXT_ID = extensionIdFromKey(manifest.key);

const profile = fs.mkdtempSync(path.join(TMP, 'verify-focus-profile-'));
const ctx = await chromium.launchPersistentContext(profile, {
  executablePath: CHROME,
  headless: true,
  args: [
    `--disable-extensions-except=${PATCHED}`,
    `--load-extension=${PATCHED}`,
    '--no-first-run',
    '--disable-features=Translate',
  ],
});
await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });

const iconState = (page) => page.evaluate(() => {
  const el = document.getElementById('ql_translate_icon');
  if (!el) return { exists: false };
  return { exists: true, display: getComputedStyle(el).display };
});
const readClip = (page) => page.evaluate(async () => {
  try { return await navigator.clipboard.readText(); } catch { return '__READ_ERR__'; }
});
const primeClip = (page, text) => page.evaluate(async (t) => {
  await navigator.clipboard.writeText(t);
}, text);

try {
  console.log(`dist = ${SRC}`);

  {
    const page = await ctx.newPage();
    await page.goto(`${BASE}/auto`);
    await page.waitForTimeout(1200);
    const st = await iconState(page);
    check('自动聚焦页出现图标', st.exists && st.display !== 'none', JSON.stringify(st));

    await primeClip(page, '__sentinel__');
    await page.keyboard.press('Control+x');
    await page.waitForTimeout(2500);
    const clip = await readClip(page);
    const value = await page.evaluate(() => document.getElementById('auto').value);
    check('自动聚焦页 Ctrl+X 写入译文', clip === 'hello world', `clip=${clip}`);
    check('自动聚焦页原输入未被改动', value === '你好世界', `value=${value}`);
    await page.close();
  }

  // ② shadow DOM 里的输入框
  {
    const page = await ctx.newPage();
    await page.goto(`${BASE}/shadow`);
    await page.waitForTimeout(900);
    await page.evaluate(() => document.querySelector('#host').shadowRoot.querySelector('input').focus());
    await page.waitForTimeout(500);
    const st = await iconState(page);
    check('shadow 输入框出现图标', st.exists && st.display !== 'none', JSON.stringify(st));

    await primeClip(page, '__sentinel__');
    await page.keyboard.press('Control+x');
    await page.waitForTimeout(2500);
    const clip = await readClip(page);
    const value = await page.evaluate(() => document.querySelector('#host').shadowRoot.querySelector('input').value);
    check('shadow 输入框 Ctrl+X 写入译文', clip === 'hello world', `clip=${clip}`);
    check('shadow 输入框内容未被剪走', value === '你好世界', `value=${value}`);
    await page.close();
  }

  // ③ 焦点离开输入框后，Ctrl+X 不许再翻译上一个框
  {
    const page = await ctx.newPage();
    await page.goto(`${BASE}/plain`);
    await page.waitForTimeout(900);
    await page.click('#plain');
    await page.waitForTimeout(300);
    await page.click('#btn');
    await page.waitForTimeout(400);
    await primeClip(page, '__sentinel__');
    await page.keyboard.press('Control+x');
    await page.waitForTimeout(1800);
    const clip = await readClip(page);
    check('焦点不在输入框时不接管 Ctrl+X', clip === '__sentinel__', `clip=${clip}`);
    await page.close();
  }

  // ④ 普通输入框回归
  {
    const page = await ctx.newPage();
    await page.goto(`${BASE}/plain`);
    await page.waitForTimeout(900);
    await page.click('#plain');
    await page.waitForTimeout(400);
    const st = await iconState(page);
    check('普通输入框图标仍在（回归）', st.exists && st.display !== 'none', JSON.stringify(st));
    await page.close();
  }
} finally {
  await ctx.close().catch(() => undefined);
  server.close();
  fs.rmSync(profile, { recursive: true, force: true });
}

console.log('');
if (fails.length) {
  console.log(`FAILED ${fails.length} 项：${fails.join(' / ')}`);
  process.exit(1);
}
console.log('全部通过');

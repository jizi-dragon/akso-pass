// 扩展装载冒烟
import { createHash } from 'node:crypto';
import fs, { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { chromium } from 'playwright-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIST = path.join(root, 'dist');
const PROFILE = path.join(root, 'tmp', 'ui-load-smoke');

// 找 playwright 自带 Chromium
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

// 从 key 算扩展 id
function extensionIdFromKey(keyB64) {
  const der = Buffer.from(keyB64, 'base64');
  const hash = createHash('sha256').update(der).digest('hex');
  return [...hash.slice(0, 32)].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');
}

const results = [];
function check(label, ok, detail = '') {
  results.push(ok);
  console.log(`  ${ok ? 'OK  ' : 'FAIL'} ${label}${detail ? `  ${detail}` : ''}`);
}

console.log('=== 前提 ===');
check('dist/manifest.json 存在（跑前必须 npm run build）', existsSync(path.join(DIST, 'manifest.json')));
if (!existsSync(path.join(DIST, 'manifest.json'))) process.exit(1);

const manifest = JSON.parse(readFileSync(path.join(DIST, 'manifest.json'), 'utf8'));
const extId = extensionIdFromKey(manifest.key);
check('能从 manifest.key 算出扩展 ID', /^[a-p]{32}$/.test(extId), extId);
const chromePath = findPwChromium();
check('找到了 playwright 自带的 Chromium', Boolean(chromePath),
  chromePath ? path.basename(path.dirname(path.dirname(chromePath))) : 'ms-playwright 下没有 chromium-*');

rmSync(PROFILE, { recursive: true, force: true });
mkdirSync(PROFILE, { recursive: true });

const ctx = await chromium.launchPersistentContext(PROFILE, {
  executablePath: chromePath ?? undefined,
  headless: true,
  args: [
    `--disable-extensions-except=${DIST}`,
    `--load-extension=${DIST}`,
    '--no-first-run', '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-features=CalculateNativeWinOcclusion,IntensiveWakeUpThrottling', '--disable-gpu', '--disable-background-networking', '--disable-component-update', '--disable-sync', '--mute-audio', '--disable-default-apps',
    '--no-default-browser-check',
  ],
});

/** 收集页面里的未捕获错误与 console.error */
const hardErrors = [];
ctx.on('page', (p) => {
  p.on('pageerror', (e) => hardErrors.push(`${p.url()} :: pageerror :: ${e.message}`));
  p.on('console', (m) => {
    if (m.type() === 'error') hardErrors.push(`${p.url()} :: console.error :: ${m.text()}`);
  });
});

try {
  console.log('\n=== ① 扩展被装载（能导航到自有页面）===');
  const page = await ctx.newPage();
  const resp = await page.goto(`chrome-extension://${extId}/ui/popup/popup.html`,
    { waitUntil: 'domcontentloaded' }).catch((e) => ({ error: String(e) }));
  check('能打开 `chrome-extension://<id>/ui/popup/popup.html`', !resp?.error,
    resp?.error ? resp.error.slice(0, 90) : '');
  if (resp?.error) throw new Error('扩展没装上 ⇒ 后面都验不了');

  await page.waitForTimeout(400);

  //
  //   **全部报"缺失"** —— 而它们**就在磁盘上**。
  //
  //   ⇒ 那条判据测的是**访问控制边界**，不是"文件在不在"。
  //
  //
  console.log('\n=== ② 产物齐全性（分两类判：能取的从页面内 fetch，不能取的查磁盘）===');
  const fetchable = [...new Set([
    ...Object.values(manifest.icons ?? {}),
    ...Object.values(manifest.action?.default_icon ?? {}),
  ])];
  check('前提：至少列出 1 个可取的图标', fetchable.length > 0, `${fetchable.length} 个`);
  const fetched = await page.evaluate(async (rels) => {
    const out = {};
    for (const rel of rels) {
      try {
        const r = await fetch(chrome.runtime.getURL(rel));
        out[rel] = r.status;
      } catch (e) {
        out[rel] = `ERR:${String(e).slice(0, 40)}`;
      }
    }
    return out;
  }, fetchable);
  const badIcons = Object.entries(fetched).filter(([, s]) => s !== 200);
  check('图标能从扩展页面内取到（web_accessible）', badIcons.length === 0,
    badIcons.length ? badIcons.map(([k, v]) => `${k}=${v}`).join(' ')
      : `${fetchable.length} 个全部 200`);

  // 磁盘上的扩展文件清单
  const onDisk = [];
  for (const cs of manifest.content_scripts ?? []) for (const js of cs.js ?? []) onDisk.push(js);
  if (manifest.background?.service_worker) onDisk.push(manifest.background.service_worker);
  check('前提：至少列出 1 个"不可经协议取"的产物', onDisk.length > 0, `${onDisk.length} 个`);
  const missingDisk = [...new Set(onDisk)].filter((rel) => !existsSync(path.join(DIST, rel)));
  check('content script 与 SW 文件都在 dist 里', missingDisk.length === 0,
    missingDisk.length ? `缺 ${missingDisk.join(', ')}`
      : `${new Set(onDisk).size} 个全部存在`);

  //
  //   不登记的表现是"新页面从来不被试装"，而**校验仍然全绿**
  console.log('\n=== ③ 自有页面能打开且无未捕获错误 ===');
  const OWN_PAGES = [
    'ui/popup/popup.html',
    'ui/parallel/parallel.html',
    'ui/translate/translate.html',
    'ui/wheel/wheel.html',
    // v4.5.1：自动截图控制台
    'ui/shot/shot.html',
    // 4.7.9：个人中心
    'ui/profile/profile.html',
    // 4.9.1：隐私告知与授权
    'ui/onboarding/onboarding.html',
  ];
  // 源码里的 html 清单
  const htmlOnDisk = readdirSync(path.join(root, 'packages', 'extension', 'src', 'ui'), { recursive: true })
    .map(String)
    .filter((f) => f.endsWith('.html'))
    .map((f) => `ui/${f.split(path.sep).join('/')}`)
    .sort();
  const listed = [...OWN_PAGES].sort();
  check(
    '自有页面清单与源码里的 html 一一对应（新增页面必须登记，否则从不试装）',
    htmlOnDisk.length === listed.length && htmlOnDisk.every((f, i) => f === listed[i]),
    `源码 ${htmlOnDisk.length} 个：${htmlOnDisk.join(', ')}`,
  );
  for (const p of OWN_PAGES) {
    const pg = await ctx.newPage();
    const errs = [];
    pg.on('pageerror', (e) => errs.push(e.message));
    await pg.goto(`chrome-extension://${extId}/${p}`, { waitUntil: 'domcontentloaded' });
    await pg.waitForTimeout(400);
    check(`${p} 能打开`, true, `「${await pg.title()}」`);
    check(`${p} 无未捕获错误`, errs.length === 0, errs.slice(0, 1).join(' ').slice(0, 80));
    await pg.close();
  }

  console.log('\n=== ④ SW 真的活着（能应答消息，不只是"页面能开"）===');
  const replied = await page.evaluate(async () => {
    try {
      const r = await chrome.runtime.sendMessage({ kind: 'ql.diag' });
      return { ok: true, kind: r?.kind ?? null, logs: r?.result?.data?.logs?.length ?? null };
    } catch (e) {
      return { ok: false, err: String(e) };
    }
  });
  check('SW 对 `ql.diag` 有应答（不是"无接收端"）', replied.ok === true,
    replied.ok ? `kind=${replied.kind} logs=${replied.logs}` : replied.err.slice(0, 90));
  check('`ql.diag` 回了 logs 数组（SW 的落盘通道在线）',
    replied.ok && Number.isInteger(replied.logs), String(replied.logs));

  // ---------------- ⑤ 装载期没有致命错误
  console.log('\n=== ⑤ 装载与开页面期间没有致命错误 ===');
  const unexpected = hardErrors.filter((e) =>
    !/Could not establish connection|Receiving end does not exist|net::ERR_|ERR_BLOCKED/i.test(e));
  check('没有未捕获错误', unexpected.length === 0, unexpected.slice(0, 2).join(' | ').slice(0, 160));
  for (const e of unexpected.slice(0, 5)) console.log(`      ${e.slice(0, 130)}`);
} finally {
  await ctx.close();
  rmSync(PROFILE, { recursive: true, force: true });
}

const passed = results.filter(Boolean).length;
console.log(`\n=== 汇总：${passed}/${results.length} 通过 ===`);
if (passed !== results.length) {
  results.forEach((ok, i) => { if (!ok) console.log(`  第 ${i + 1} 项失败`); });
  process.exit(1);
}
console.log('RESULT: OK');

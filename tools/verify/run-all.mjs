// 批量跑验证脚本

import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');

const args = process.argv.slice(2);
const wantBrowser = args.includes('--browser');
const wantStatic = args.includes('--static');
const wantBrowserOnly = args.includes('--browser-only');
const listOnly = args.includes('--list');
const onlyIdx = args.indexOf('--only');
const only = onlyIdx >= 0 ? args[onlyIdx + 1] : null;
const timeoutIdx = args.indexOf('--timeout-ms');
const TIMEOUT_MS = timeoutIdx >= 0 ? Number(args[timeoutIdx + 1]) : 180_000;

// 真起浏览器的脚本名单
const BROWSER_SCRIPTS = new Set([
  'verify-acct-grid.mjs',
  'verify-adopt.mjs',
  'verify-altq-window.mjs',
  'verify-autologin-gap.mjs',
  'verify-autologin.mjs',
  'verify-bindframe.mjs',
  'verify-boxmgmt.mjs',
  'verify-cloud-console.mjs',
  'verify-cookiereplay.mjs',
  'verify-debugjump.mjs',
  'verify-defbox.mjs',
  'verify-defect.mjs',
  'verify-dingtalk.mjs',
  'verify-dnrscheme.mjs',
  'verify-duplicate.mjs',
  'verify-dynsnap.mjs',
  'verify-edge.mjs',
  'verify-favui.mjs',
  'verify-fillrhythm.mjs',
  'verify-httpscheme.mjs',
  'verify-impgrant.mjs',
  'verify-jarhygiene.mjs',
  'verify-load.mjs',
  'verify-llm-key.mjs',
  'verify-order-ui.mjs',
  'verify-ruleidem.mjs',
  'verify-translate-focus.mjs',
  'verify-ui-select.mjs',
  'verify-v310.mjs',
]);

// 发现全部验证脚本
const all = fs.readdirSync(HERE)
  .filter((f) => f.startsWith('verify-') && f.endsWith('.mjs'))
  .sort();

// 双向核对脚本名单
function assertRoster() {
  const actually = new Set();
  for (const f of all) {
    const src = fs.readFileSync(path.join(HERE, f), 'utf8');
    // 统一夹具封装了 playwright-core；直接导入夹具与直接导入 playwright 都算浏览器脚本。
    if (/playwright-core|from\s+['"]playwright|_lib\/browser-fixture/.test(src)) actually.add(f);
  }
  const missing = [...actually].filter((f) => !BROWSER_SCRIPTS.has(f));
  const extra = [...BROWSER_SCRIPTS].filter((f) => !actually.has(f) && all.includes(f));
  const ghost = [...BROWSER_SCRIPTS].filter((f) => !all.includes(f));
  if (missing.length || extra.length || ghost.length) {
    console.error('BROWSER_SCRIPTS 名单与源码不一致 —— 快/慢分组会分错：');
    if (missing.length) console.error(`  漏登记（真的起了 Chromium 却没进名单）：${missing.join(', ')}`);
    if (extra.length) console.error(`  多登记（没起 Chromium 却在名单里）：${extra.join(', ')}`);
    if (ghost.length) console.error(`  名单里有不存在的脚本：${ghost.join(', ')}`);
    console.error('  修法：改本文件顶部的 BROWSER_SCRIPTS（它是唯一权威）。');
    process.exit(3);
  }
}
assertRoster();

const scripts = all
  .filter((f) => (only ? f.includes(only) : true))
  .filter((f) => {
    if (wantStatic && !wantBrowserOnly) return !BROWSER_SCRIPTS.has(f);
    if (wantBrowserOnly && !wantStatic) return BROWSER_SCRIPTS.has(f);
    return true;
  });

if (listOnly) {
  const stat = all.filter((f) => !BROWSER_SCRIPTS.has(f));
  const brow = all.filter((f) => BROWSER_SCRIPTS.has(f));
  console.log(`可用验证脚本 ${all.length} 个（另有 probe-create.mjs 为诊断探针，不含在内）：`);
  console.log(`\n  ── 静态 ${stat.length} 个（不需要浏览器，秒级）──`);
  stat.forEach((s) => console.log('    ' + s));
  console.log(`\n  ── 浏览器 ${brow.length} 个（真起 Chromium）──`);
  brow.forEach((s) => console.log('    ' + s));
  process.exit(0);
}

if (!scripts.length) {
  console.error(only ? `--only ${only} 没有匹配到任何脚本` : '未找到任何 verify-*.mjs');
  process.exit(2);
}

if (!wantBrowser && !wantStatic && !wantBrowserOnly) {
  console.error('拒绝运行：跑全部会真起 Chromium，请显式确认。\n');
  console.error(`  待运行 ${scripts.length} 个脚本：`);
  scripts.forEach((s) => console.error('    ' + s));
  console.error('\n用法：');
  console.error('  node tools/verify/run-all.mjs --static              只跑静态脚本（秒级，日常改一行就跑它）');
  console.error('  node tools/verify/run-all.mjs --browser-only        只跑浏览器脚本');
  console.error('  node tools/verify/run-all.mjs --browser              跑全部');
  console.error('  node tools/verify/run-all.mjs --browser --only v310  只跑匹配的');
  console.error('  node tools/verify/run-all.mjs --list                 只列清单');
  process.exit(2);
}

if (!fs.existsSync(path.join(ROOT, 'dist', 'manifest.json'))) {
  console.error('缺少 dist/manifest.json —— 请先 `npm run build`');
  console.error('（每个脚本都用 manifest 的 key 反推稳定扩展 ID，没有 dist 会直接抛错）');
  process.exit(2);
}

function runOne(file) {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(process.execPath, [path.join(HERE, file)], {
      cwd: ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });

    const timer = setTimeout(() => {
      child.kill();
      resolve({ file, code: 'TIMEOUT', ms: Date.now() - started, out });
    }, TIMEOUT_MS);

    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ file, code, ms: Date.now() - started, out });
    });
  });
}

console.log(`=== 运行 ${scripts.length} 个验证脚本（单个超时 ${TIMEOUT_MS / 1000}s）===\n`);

const results = [];
for (const file of scripts) {
  process.stdout.write(`▶ ${file} ... `);
  const r = await runOne(file);
  const mark = r.code === 0 ? '✔ 通过' : `✖ 失败(${r.code})`;
  console.log(`${mark}  ${(r.ms / 1000).toFixed(1)}s`);
  if (r.code !== 0) {
    // 失败时把尾部输出打出来，便于直接定位
    const tail = r.out.trim().split(/\r?\n/).slice(-18).join('\n');
    console.log(tail.split('\n').map((l) => '    │ ' + l).join('\n'));
    console.log('');
  }
  results.push(r);
}

const passed = results.filter((r) => r.code === 0).length;
console.log(`\n=== 汇总：${passed}/${results.length} 通过 ===`);
for (const r of results) {
  if (r.code !== 0) console.log(`  ✖ ${r.file}  (exit ${r.code})`);
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const logPath = path.join(ROOT, 'tmp', `verify-run-${stamp}.log`);
try {
  fs.mkdirSync(path.dirname(logPath), { recursive: true });
  fs.writeFileSync(logPath, results.map((r) =>
    `\n${'='.repeat(70)}\n# ${r.file}  exit=${r.code}  ${(r.ms / 1000).toFixed(1)}s\n${'='.repeat(70)}\n${r.out}`
  ).join('\n'), 'utf8');
  console.log(`明细已写入 ${path.relative(ROOT, logPath)}`);
} catch (e) {
  console.log(`（明细落盘失败，不影响结论：${e.message}）`);
}

process.exit(passed === results.length ? 0 : 1);

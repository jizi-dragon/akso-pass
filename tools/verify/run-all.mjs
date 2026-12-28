// 批量跑验证脚本

import fs from 'node:fs';
import os from 'node:os';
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
const jobsIdx = args.indexOf('--jobs');
const rawJobs = jobsIdx >= 0 ? args[jobsIdx + 1] : process.env.VERIFY_JOBS;
const parsedJobs = rawJobs === undefined ? NaN : Number(rawJobs);
const JOBS = Number.isInteger(parsedJobs) && parsedJobs > 0
  ? parsedJobs
  : Math.min(8, Math.max(2, (os.availableParallelism?.() ?? os.cpus().length) - 1));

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
  'verify-jarhygiene.mjs',
  'verify-load.mjs',
  'verify-llm-key.mjs',
  'verify-order-ui.mjs',
  'verify-ruleidem.mjs',
  'verify-translate-focus.mjs',
  'verify-ui-select.mjs',
  'verify-v310.mjs',
]);

// 会改写仓库真实源码/文档的 falsify 脚本：彼此串行，且在它们运行期间不启动任何其它静态脚本。
// 它们可以安全地与 BROWSER_SCRIPTS 并行（浏览器脚本只读已构建的 dist 与夹具自身的临时副本）。
const EXCLUSIVE_SCRIPTS = new Set([
  'verify-falsify-forensics.mjs',
  'verify-falsify-icons.mjs',
  'verify-falsify-permgates.mjs',
  'verify-falsify-shot.mjs',
  'verify-falsify-usagestats.mjs',
  'verify-falsify-userdocs.mjs',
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
for (const f of EXCLUSIVE_SCRIPTS) {
  if (!all.includes(f)) {
    console.error(`EXCLUSIVE_SCRIPTS 里有不存在的脚本：${f}`);
    process.exit(3);
  }
  if (BROWSER_SCRIPTS.has(f)) {
    console.error(`EXCLUSIVE_SCRIPTS 与 BROWSER_SCRIPTS 重叠：${f}`);
    process.exit(3);
  }
}

const scripts = all
  .filter((f) => (only ? f.includes(only) : true))
  .filter((f) => {
    if (wantStatic && !wantBrowserOnly) return !BROWSER_SCRIPTS.has(f);
    if (wantBrowserOnly && !wantStatic) return BROWSER_SCRIPTS.has(f);
    return true;
  });

// 估算耗时（秒）只用于调度：长脚本先启动，缩短并发池的尾巴；不改变覆盖与结果顺序。
const DURATION_HINT = {
  'verify-cloud-console.mjs': 45,
  'verify-fillrhythm.mjs': 38,
  'verify-falsify-logredaction.mjs': 35,
  'verify-falsify-loglevel.mjs': 22,
  'verify-httpscheme.mjs': 20,
  'verify-order-ui.mjs': 19,
  'verify-jarhygiene.mjs': 18,
  'verify-llm-key.mjs': 17,
  'verify-defect.mjs': 16,
  'verify-duplicate.mjs': 16,
  'verify-autologin-gap.mjs': 16,
  'verify-dingtalk.mjs': 15,
  'verify-autologin.mjs': 14,
  'verify-favui.mjs': 13,
  'verify-load.mjs': 13,
  'verify-adopt.mjs': 12,
  'verify-falsify-typescale.mjs': 15,
  'verify-edge.mjs': 12,
  'verify-debugjump.mjs': 11,
  'verify-cookiereplay.mjs': 11,
  'verify-ruleidem.mjs': 10,
  'verify-bindframe.mjs': 9,
  'verify-altq-window.mjs': 8,
  'verify-falsify-frameisolation.mjs': 9,
  'verify-falsify-spacing.mjs': 8,
  'verify-falsify-defectfix.mjs': 7,
  'verify-translate-focus.mjs': 9,
  'verify-dnrscheme.mjs': 7,
  'verify-dynsnap.mjs': 6,
  'verify-acct-grid.mjs': 5,
  'verify-ui-select.mjs': 5,
  'verify-type-scale.mjs': 4,
  'verify-falsify-radius.mjs': 4,
};
const priority = scripts
  .map((_, i) => i)
  .sort((a, b) => (DURATION_HINT[scripts[b]] ?? 1) - (DURATION_HINT[scripts[a]] ?? 1));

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
  console.error('  node tools/verify/run-all.mjs --browser --jobs 8     指定并发数（默认取 CPU 数-1，最多 8）');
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

const concurrency = Math.min(JOBS, scripts.length);
const exclusiveCount = scripts.filter((f) => EXCLUSIVE_SCRIPTS.has(f)).length;
console.log(`=== 运行 ${scripts.length} 个验证脚本（并发 ${concurrency}，独占写源码脚本 ${exclusiveCount} 个串行，单个超时 ${TIMEOUT_MS / 1000}s）===\n`);

// 并发执行：各脚本使用独立的扩展副本、测试档案与动态端口（固定 443 的夹具已按回环地址错开）。
// 独占写源码的 falsify 脚本在一条串行通道上运行：它们存续期间只允许浏览器脚本同时跑，
// 其它读源码的静态脚本等所有独占脚本结束后再进入并发池。
// 结果仍按 scripts 的原始顺序写入明细日志，终端按完成顺序逐条输出。
const results = new Array(scripts.length);
const waiting = new Set(scripts.map((_, i) => i));
const exclusiveWaiting = new Set(
  scripts.map((f, i) => (EXCLUSIVE_SCRIPTS.has(f) ? i : -1)).filter((i) => i >= 0),
);
let running = 0;
let nonBrowserRunning = 0;
let exclusiveRunning = false;

const pickNext = () => {
  if (!exclusiveRunning && exclusiveWaiting.size > 0 && nonBrowserRunning === 0) {
    const i = exclusiveWaiting.values().next().value;
    exclusiveWaiting.delete(i);
    waiting.delete(i);
    return i;
  }
  if (exclusiveRunning || exclusiveWaiting.size > 0) {
    const i = priority.find((idx) => waiting.has(idx) && BROWSER_SCRIPTS.has(scripts[idx]));
    if (i !== undefined) { waiting.delete(i); return i; }
    return -1;
  }
  const i = priority.find((idx) => waiting.has(idx));
  if (i !== undefined) waiting.delete(i);
  return i ?? -1;
};

const printResult = (r) => {
  const mark = r.code === 0 ? '✔ 通过' : `✖ 失败(${r.code})`;
  const lines = [`▶ ${r.file} ... ${mark}  ${(r.ms / 1000).toFixed(1)}s`];
  if (r.code !== 0) {
    // 失败时把尾部输出打出来，便于直接定位
    const tail = r.out.trim().split(/\r?\n/).slice(-18).join('\n');
    lines.push(tail.split('\n').map((l) => '    │ ' + l).join('\n'), '');
  }
  process.stdout.write(lines.join('\n') + '\n');
};

await new Promise((resolveAll) => {
  const pump = () => {
    while (running < concurrency) {
      const i = pickNext();
      if (i < 0) break;
      const file = scripts[i];
      const exclusive = EXCLUSIVE_SCRIPTS.has(file);
      running += 1;
      if (!BROWSER_SCRIPTS.has(file)) nonBrowserRunning += 1;
      if (exclusive) exclusiveRunning = true;
      runOne(file).then((r) => {
        results[i] = r;
        printResult(r);
        running -= 1;
        if (!BROWSER_SCRIPTS.has(file)) nonBrowserRunning -= 1;
        if (exclusive) exclusiveRunning = false;
        pump();
      });
    }
    if (running === 0 && waiting.size === 0 && exclusiveWaiting.size === 0) resolveAll();
  };
  pump();
});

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

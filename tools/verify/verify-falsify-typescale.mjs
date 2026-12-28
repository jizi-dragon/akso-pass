// 字号判据的反证
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const TMP = path.join(ROOT, 'tmp');
const COPY = path.join(TMP, 'falsify-typescale');
const GATE = 'tools/verify/verify-type-scale.mjs';
const runFile = promisify(execFile);
const LIMIT = Math.max(2, Math.min(8, os.availableParallelism?.() ?? os.cpus().length ?? 4));

const results = [];
const check = (n, ok, extra = '') => {
  results.push(ok);
  console.log(`  ${ok ? 'OK  ' : 'FAIL'} ${n}${extra ? '  ' + extra : ''}`);
};

function buildCopy(dest) {
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });
  for (const rel of ['packages/extension/src', 'tools/verify']) {
    fs.cpSync(path.join(ROOT, rel), path.join(dest, rel), { recursive: true, force: true });
  }
  // 跨仓字号令牌路径（各副本的 ROOT/.. 都是 tmp）
  const cloudCss = path.resolve(ROOT, '..', 'akso-cloud', 'app', 'web', 'static', 'site.css');
  if (fs.existsSync(cloudCss)) {
    const destDir = path.join(TMP, 'akso-cloud', 'app', 'web', 'static');
    fs.mkdirSync(destDir, { recursive: true });
    fs.copyFileSync(cloudCss, path.join(destDir, 'site.css'));
  }
}

// 执行替换并校验锚点
function poke(dir, rel, from, to) {
  const p = path.join(dir, rel);
  const src = fs.readFileSync(p, 'utf8');
  // 行尾归一化判定
  const crlf = src.includes('\r\n');
  const norm = (s) => s.replace(/\r\n/g, '\n');
  const hits = norm(src).split(norm(from)).length - 1;
  if (hits !== 1) {
    console.log(`      （锚点命中 ${hits} 次，应为 1 —— ${rel}）`);
    return false;
  }
  const out = norm(src).replace(norm(from), norm(to));
  fs.writeFileSync(p, crlf ? out.replace(/\n/g, '\r\n') : out, 'utf8');
  return true;
}

// 在各自副本里跑判据取退出码
async function runGate(dir) {
  try {
    const { stdout, stderr } = await runFile(process.execPath, [path.join(dir, GATE)], { cwd: dir, encoding: 'utf8' });
    return { code: 0, out: `${stdout}${stderr}` };
  } catch (e) {
    return { code: typeof e.code === 'number' ? e.code : 1, out: `${e.stdout ?? ''}${e.stderr ?? ''}` };
  }
}

const TOKENS = 'packages/extension/src/ui/tokens.css';
const PARALLEL_CSS = 'packages/extension/src/ui/parallel/parallel.css';
const GRID = 'packages/extension/src/ui/wheel/grid-style.ts';

const CASES = [
  {
    name: '① 把 `--fs-13` 改成 14px（与 akso-cloud 的刻度不再相同）',
    section: '①',
    apply: (dir) => poke(dir, TOKENS, '  --fs-13: 13px;', '  --fs-13: 14px;'),
  },
  {
    name: '① 加一档 `--fs-14: 14px`（约定之外，且与 13 只差 1px）',
    section: '①',
    apply: (dir) => poke(dir, TOKENS, '  --fs-13: 13px;', '  --fs-13: 13px;\n  --fs-14: 14px;'),
  },
  {
    name: '② 把一处字号改回裸 px（退回改前的形态）',
    section: '② 不许有裸 px 字号 / ③ 只许引用那 7 档',
    apply: (dir) => poke(dir, PARALLEL_CSS,
      '.account-card .alias {\n  font-weight: 650;\n  font-size: var(--fs-13);',
      '.account-card .alias {\n  font-weight: 650;\n  font-size: 13.5px;'),
  },
  {
    name: '③ 引用 `var(--fs-14)`（没定义的档）',
    section: '② 不许有裸 px 字号 / ③ 只许引用那 7 档',
    apply: (dir) => poke(dir, PARALLEL_CSS,
      '.account-card .alias {\n  font-weight: 650;\n  font-size: var(--fs-13);',
      '.account-card .alias {\n  font-weight: 650;\n  font-size: var(--fs-14);'),
  },
  {
    name: '⑤ 拿掉 Shadow DOM 那份的兜底（`var(--fs-13, 13px)` → `var(--fs-13)`）',
    section: '⑤',
    apply: (dir) => poke(dir, GRID,
      'font-size: var(--fs-13, 13px); font-weight: 650;',
      'font-size: var(--fs-13); font-weight: 650;'),
  },
  {
    name: '⑤ 兜底值与令牌值不一致（`var(--fs-13, 13px)` → `var(--fs-13, 15px)`）',
    section: '⑤',
    apply: (dir) => poke(dir, GRID,
      'font-size: var(--fs-13, 13px); font-weight: 650;',
      'font-size: var(--fs-13, 15px); font-weight: 650;'),
  },
];

console.log('=== 建立基线副本 + 并发反证副本 ===');
fs.rmSync(COPY, { recursive: true, force: true });
const caseDirs = CASES.map((_, i) => path.join(TMP, `falsify-typescale-case-${i}`));
buildCopy(COPY);
check('副本已建', fs.existsSync(path.join(COPY, GATE)));

// 基线与每个反证各自一份独立副本（避免串行重置整棵源码树），最多 LIMIT 个 gate 并发。
async function runCase(i) {
  const dir = caseDirs[i];
  buildCopy(dir);
  const applied = CASES[i].apply(dir);
  if (!applied) return { applied: false, result: null };
  return { applied: true, result: await runGate(dir) };
}
const baseP = runGate(COPY);
const casePs = CASES.map((_, i) => runCase(i));
const [base, caseOutcomes] = await Promise.all([baseP, Promise.all(casePs)]);

console.log('\n=== 基线：未注入任何缺陷时必须是绿的 ===');
if (base.code === 0) {
  check('基线绿（RESULT: OK）', true);
} else {
  check('基线绿（RESULT: OK）', false, '基线就红了 —— 后续反证无意义');
  console.log(`      ── 判据退出码 ${base.code}，完整输出 ──`);
  for (const line of base.out.trimEnd().split('\n')) console.log(`      ${line}`);
}

console.log('\n=== 逐个注入"修复前"的写法：判据必须变红，且红在对的那一节 ===');
for (let i = 0; i < CASES.length; i += 1) {
  const c = CASES[i];
  const { applied, result } = caseOutcomes[i];
  if (!applied) {
    check(`${c.name} —— **锚点没命中**（判据脚本里的 poke 目标与源码不符，先修判据）`, false);
    continue;
  }
  const { code, out } = result;
  if (code === 0) {
    check(`${c.name} —— 判据**没有变红**：这条断言是恒真的，它没在验任何东西`, false);
    continue;
  }
  const at = out.indexOf(`=== ${c.section}`);
  const seg = at < 0 ? '' : out.slice(at, out.indexOf('\n=== ', at + 4) < 0 ? undefined : out.indexOf('\n=== ', at + 4));
  if (!seg.includes('FAIL')) {
    check(`${c.name} —— 判据红了，但**不是在这一节**（${c.section} 里没有 FAIL）`, false);
  } else {
    const line = seg.split('\n').find((l) => l.includes('FAIL'))?.trim() ?? '';
    check(`${c.name} ⇒ 变红`, true, line.slice(0, 90));
  }
}

console.log('\n=== 清理副本 ===');
{
  let cleaned = true;
  for (const dir of [COPY, ...caseDirs]) {
    for (let i = 0; i < 3 && fs.existsSync(dir); i++) {
      try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }); } catch { /* 再试一次 */ }
    }
    if (fs.existsSync(dir)) cleaned = false;
  }
  check('副本已删除（真实工作区**从未被改动**）', cleaned,
    cleaned ? '' : `副本还在 ${path.relative(ROOT, COPY)} 等（gitignored，可手删）`);
}

const bad = results.filter((r) => !r).length;
console.log(`\n=== ${results.length - bad}/${results.length} 反证通过 ===`);
process.exit(bad === 0 ? 0 : 1);

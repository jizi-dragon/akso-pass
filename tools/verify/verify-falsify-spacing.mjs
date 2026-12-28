// 间距判据的反证
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const TMP = path.join(ROOT, 'tmp');
const COPY = path.join(TMP, 'falsify-spacing');
const GATE = 'tools/verify/verify-spacing.mjs';
const runFile = promisify(execFile);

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
  const cloudCss = path.resolve(ROOT, '..', 'akso-cloud', 'app', 'web', 'static', 'site.css');
  if (fs.existsSync(cloudCss)) {
    const destDir = path.join(TMP, 'akso-cloud', 'app', 'web', 'static');
    fs.mkdirSync(destDir, { recursive: true });
    fs.copyFileSync(cloudCss, path.join(destDir, 'site.css'));
  }
}

/** 注入；返回false表示锚点没唯一命中（判据脚本本身该改） */
function poke(dir, rel, from, to) {
  const p = path.join(dir, rel);
  const src = fs.readFileSync(p, 'utf8');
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
    name: '① 把 `--sp-3` 改成 10px（与 akso-cloud 的刻度不再相同）',
    assert: '14 档的名字与值都等于约定值',
    apply: (dir) => poke(dir, TOKENS, '  --sp-3:  12px;', '  --sp-3:  10px;'),
  },
  {
    name: '① 删掉 `--sp-13`（少一档 ⇒ 不叫"同一套刻度"）',
    assert: '14 档的名字与值都等于约定值',
    apply: (dir) => poke(dir, TOKENS, '  --sp-13: 88px;\n', ''),
  },
  {
    name: '② 把 40 处间距改回裸 px（退回改前的形态）',
    assert: '在刻度上的比例',
    apply: (dir) => {
      const p = path.join(dir, PARALLEL_CSS);
      const src = fs.readFileSync(p, 'utf8');
      const px = { '--sp-hair': '1px', '--sp-0': '2px', '--sp-1': '4px', '--sp-2': '8px',
        '--sp-3': '12px', '--sp-4': '16px', '--sp-5': '20px', '--sp-6': '24px',
        '--sp-7': '30px', '--sp-8': '40px', '--sp-9': '48px', '--sp-10': '56px',
        '--sp-11': '64px', '--sp-12': '80px', '--sp-13': '88px' };
      let out = src.replace(/\r\n/g, '\n');
      let n = 0;
      for (const [tok, v] of Object.entries(px)) {
        const re = new RegExp(`var\\(\\${tok}\\)`, 'g');
        const m = out.match(re);
        if (m) { n += m.length; out = out.replace(re, v); }
      }
      console.log(`      （注入了 ${n} 处裸 px）`);
      fs.writeFileSync(p, src.includes('\r\n') ? out.replace(/\n/g, '\r\n') : out, 'utf8');
      return n > 20;
    },
  },
  {
    name: '③ 把一处 `--sp-hair` 改回裸 `1px`（描边令牌被绕过）',
    assert: '只以 `--sp-hair` 出现',
    apply: (dir) => poke(dir, PARALLEL_CSS,
      '.account-card .sub .box-tag {\n  display: inline-block;\n  font-size: var(--fs-11);\n  padding: var(--sp-hair) var(--sp-2);',
      '.account-card .sub .box-tag {\n  display: inline-block;\n  font-size: var(--fs-11);\n  padding: 1px var(--sp-2);'),
  },
  {
    name: '④ 拿掉 Shadow DOM 那份的兜底（`var(--sp-3, 12px)` → `var(--sp-3)`）',
    assert: '无兜底的 --sp-* 引用',
    apply: (dir) => poke(dir, GRID, 'padding: var(--sp-2, 8px) var(--sp-2, 8px) var(--sp-2, 8px) var(--sp-3, 12px);',
      'padding: var(--sp-2, 8px) var(--sp-2, 8px) var(--sp-2, 8px) var(--sp-3);'),
  },
  {
    name: '⑤ 兜底值与令牌值不一致（`var(--sp-9, 48px)` → `var(--sp-9, 40px)`）',
    assert: '兜底值与令牌值一致',
    apply: (dir) => poke(dir, GRID, 'padding: var(--sp-9, 48px) var(--sp-4, 16px) var(--sp-8, 40px);',
      'padding: var(--sp-9, 40px) var(--sp-4, 16px) var(--sp-8, 40px);'),
  },
];

console.log('=== 建立基线副本 + 并发反证副本 ===');
const caseDirs = CASES.map((_, i) => path.join(TMP, `falsify-spacing-case-${i}`));
buildCopy(COPY);
check('副本已建', fs.existsSync(path.join(COPY, GATE)));

const runCase = async (i) => {
  const dir = caseDirs[i];
  buildCopy(dir);
  if (!CASES[i].apply(dir)) return { applied: false, result: null };
  return { applied: true, result: await runGate(dir) };
};
const [base, caseOutcomes] = await Promise.all([
  runGate(COPY),
  Promise.all(CASES.map((_, i) => runCase(i))),
]);

console.log('\n=== 基线：未注入任何缺陷时必须是绿的 ===');
if (base.code === 0) {
  check('基线绿（RESULT: OK）', true);
} else {
  check('基线绿（RESULT: OK）', false, '基线就红了 —— 后续反证无意义');
  console.log(`      ── 判据退出码 ${base.code}，完整输出 ──`);
  for (const line of base.out.trimEnd().split('\n')) console.log(`      ${line}`);
}

console.log('\n=== 逐个注入"修复前"的写法：判据必须变红，且**红在指名的那条断言上** ===');
for (let i = 0; i < CASES.length; i += 1) {
  const c = CASES[i];
  const { applied, result } = caseOutcomes[i];
  if (!applied) {
    check(`${c.name} —— **锚点没命中**（poke 目标与源码不符，先修反证器）`, false);
    continue;
  }
  const { code, out } = result;
  if (code === 0) {
    check(`${c.name} —— 判据**没有变红**：这条断言是恒真的，它没在验任何东西`, false);
    continue;
  }
  const hit = out.split('\n').find((l) => l.includes(c.assert) && l.includes('FAIL'));
  if (hit) {
    check(`${c.name} ⇒ 变红`, true, hit.trim().slice(0, 86));
  } else {
    check(`${c.name} —— 判据红了，但**不是「${c.assert}」这条**（见下方完整输出）`, false);
    for (const line of out.trimEnd().split('\n')) console.log(`      ${line}`);
  }
}

console.log('\n=== 清理副本 ===');
{
  let cleaned = true;
  for (const dir of [COPY, ...caseDirs]) {
    for (let i = 0; i < 3 && fs.existsSync(dir); i++) {
      try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }); } catch { /* Windows 句柄释放有延迟，再试 */ }
    }
    if (fs.existsSync(dir)) cleaned = false;
  }
  check('副本已删除（真实工作区**从未被改动**）', cleaned,
    cleaned ? '' : `副本还在 ${path.relative(ROOT, COPY)} 等（gitignored，可手删）`);
}

const bad = results.filter((r) => !r).length;
console.log(`\n=== ${results.length - bad}/${results.length} 反证通过 ===`);
process.exit(bad === 0 ? 0 : 1);

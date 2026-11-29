// 字号判据的反证
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const COPY = path.join(ROOT, 'tmp', 'falsify-typescale');
const GATE = 'tools/verify/verify-type-scale.mjs';

const results = [];
const check = (n, ok, extra = '') => {
  results.push(ok);
  console.log(`  ${ok ? 'OK  ' : 'FAIL'} ${n}${extra ? '  ' + extra : ''}`);
};

function buildCopy() {
  fs.mkdirSync(COPY, { recursive: true });
  for (const rel of ['packages/extension/src', 'tools/verify']) {
    fs.cpSync(path.join(ROOT, rel), path.join(COPY, rel), { recursive: true, force: true });
  }
  // 跨仓字号令牌路径
  const cloudCss = path.resolve(ROOT, '..', 'akso-cloud', 'app', 'web', 'static', 'site.css');
  if (fs.existsSync(cloudCss)) {
    const dest = path.join(COPY, '..', 'akso-cloud', 'app', 'web', 'static');
    fs.mkdirSync(dest, { recursive: true });
    fs.copyFileSync(cloudCss, path.join(dest, 'site.css'));
  }
}

// 执行替换并校验锚点
function poke(rel, from, to) {
  const p = path.join(COPY, rel);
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

// 跑副本判据取退出码
function runGate() {
  try {
    const out = execFileSync('node', [GATE], { cwd: COPY, encoding: 'utf8' });
    return { code: 0, out };
  } catch (e) {
    return { code: typeof e.status === 'number' ? e.status : 1, out: `${e.stdout ?? ''}${e.stderr ?? ''}` };
  }
}

const TOKENS = 'packages/extension/src/ui/tokens.css';
const PARALLEL_CSS = 'packages/extension/src/ui/parallel/parallel.css';
const GRID = 'packages/extension/src/ui/wheel/grid-style.ts';

const CASES = [
  {
    name: '① 把 `--fs-13` 改成 14px（与 akso-cloud 的刻度不再相同）',
    section: '①',
    apply: () => poke(TOKENS, '  --fs-13: 13px;', '  --fs-13: 14px;'),
  },
  {
    name: '① 加一档 `--fs-14: 14px`（约定之外，且与 13 只差 1px）',
    section: '①',
    apply: () => poke(TOKENS, '  --fs-13: 13px;', '  --fs-13: 13px;\n  --fs-14: 14px;'),
  },
  {
    //      实测命中 **18 次**，于是反证器直接报"锚点没命中"。
    //      "第一处不是你想改的那处**不会报错**"）。
    //   ⇒ 带上它**所在那行的类名**做前缀。
    name: '② 把一处字号改回裸 px（退回改前的形态）',
    section: '② 不许有裸 px 字号 / ③ 只许引用那 7 档',
    apply: () => poke(PARALLEL_CSS,
      '.account-card .alias {\n  font-weight: 650;\n  font-size: var(--fs-13);',
      '.account-card .alias {\n  font-weight: 650;\n  font-size: 13.5px;'),
  },
  {
    // ③ 引用一个没定义的档 ⇒ "都引用那 7 档之一"必须红
    name: '③ 引用 `var(--fs-14)`（没定义的档）',
    section: '② 不许有裸 px 字号 / ③ 只许引用那 7 档',
    apply: () => poke(PARALLEL_CSS,
      '.account-card .alias {\n  font-weight: 650;\n  font-size: var(--fs-13);',
      '.account-card .alias {\n  font-weight: 650;\n  font-size: var(--fs-14);'),
  },
  {
    name: '⑤ 拿掉 Shadow DOM 那份的兜底（`var(--fs-13, 13px)` → `var(--fs-13)`）',
    section: '⑤',
    apply: () => poke(GRID,
      'font-size: var(--fs-13, 13px); font-weight: 650;',
      'font-size: var(--fs-13); font-weight: 650;'),
  },
  {
    // ⑤ 兜底值与令牌值不一致 ⇒ 两种情形渲染不同
    name: '⑤ 兜底值与令牌值不一致（`var(--fs-13, 13px)` → `var(--fs-13, 15px)`）',
    section: '⑤',
    apply: () => poke(GRID,
      'font-size: var(--fs-13, 13px); font-weight: 650;',
      'font-size: var(--fs-13, 15px); font-weight: 650;'),
  },
];

console.log('=== 建立副本 ===');
buildCopy();
check('副本已建', fs.existsSync(path.join(COPY, GATE)));

console.log('\n=== 基线：未注入任何缺陷时必须是绿的 ===');
{
  const { code, out } = runGate();
  if (code === 0) {
    check('基线绿（RESULT: OK）', true);
  } else {
    check('基线绿（RESULT: OK）', false, '基线就红了 —— 后续反证无意义');
    console.log(`      ── 判据退出码 ${code}，完整输出 ──`);
    for (const line of out.trimEnd().split('\n')) {
      console.log(`      ${line}`);
    }
  }
}

console.log('\n=== 逐个注入"修复前"的写法：判据必须变红，且红在对的那一节 ===');
// 从源码重拷被测文件
function resetFiles() {
  for (const rel of ['packages/extension/src', 'tools/verify']) {
    fs.cpSync(path.join(ROOT, rel), path.join(COPY, rel), { recursive: true, force: true });
  }
}

for (const c of CASES) {
  resetFiles();
  if (!c.apply()) {
    check(`${c.name} —— **锚点没命中**（判据脚本里的 poke 目标与源码不符，先修判据）`, false);
    continue;
  }
  const { code, out } = runGate();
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
  let cleaned = false;
  for (let i = 0; i < 3 && !cleaned; i++) {
    try {
      fs.rmSync(COPY, { recursive: true, force: true, maxRetries: 3 });
      cleaned = !fs.existsSync(COPY);
    } catch {
      // 再试一次（Windows 上文件句柄释放有延迟）
    }
  }
  check('副本已删除（真实工作区**从未被改动**）', cleaned,
    cleaned ? '' : `副本还在 ${path.relative(ROOT, COPY)}（gitignored，可手删）`);
}

const bad = results.filter((r) => !r).length;
console.log(`\n=== ${results.length - bad}/${results.length} 反证通过 ===`);
process.exit(bad === 0 ? 0 : 1);

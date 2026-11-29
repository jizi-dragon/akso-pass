// 字号刻度判据

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..', '..');          // tools/verify/ → 仓库根（两层）
const SRC = join(ROOT, 'packages', 'extension', 'src');
// 云端 CSS 路径
const CLOUD_CSS = resolve(ROOT, '..', 'akso-cloud', 'app', 'web', 'static', 'site.css');

const results = [];
const check = (name, ok, extra = '') => {
  results.push(ok);
  console.log(`  ${ok ? 'OK  ' : 'FAIL'} ${name}${extra ? '  ' + extra : ''}`);
};

// 剥 CSS 块注释
function stripCssComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      walk(p, out);
    } else if (/\.(css|ts)$/.test(name)) {
      out.push(p);
    }
  }
  return out;
}

console.log('=== 前提 ===');
const tokensPath = join(SRC, 'ui', 'tokens.css');
const tokensRaw = readFileSync(tokensPath, 'utf8');
const tokens = stripCssComments(tokensRaw);
const rootBlock = /:root\s*\{([\s\S]*?)\n\}/.exec(tokens);
check('取到了 tokens.css 的 :root 块', rootBlock !== null);
const declared = new Map();
for (const m of (rootBlock?.[1] ?? '').matchAll(/^\s*(--fs-[\w-]+)\s*:\s*([^;]+);/gm)) {
  declared.set(m[1], m[2].trim());
}
check('tokens.css 里声明了字号令牌', declared.size > 0, `${declared.size} 个`);

console.log('\n=== ① 两端是同一套刻度 ===');
// 字号七档契约
const EXPECTED = {
  '--fs-11': '11px', '--fs-12': '12px', '--fs-13': '13px',
  '--fs-15': '15px', '--fs-18': '18px', '--fs-32': '32px', '--fs-54': '54px',
};
const wrongValue = Object.entries(EXPECTED)
  .filter(([k, v]) => declared.get(k) !== v)
  .map(([k, v]) => `${k}: 本仓 ${declared.get(k) ?? '(缺)'} ≠ 约定 ${v}`);
check('7 档的名字与值都等于约定值', wrongValue.length === 0, wrongValue.join(' / '));
const extraTokens = [...declared.keys()].filter((k) => !(k in EXPECTED));
check('没有约定之外的 `--fs-*`', extraTokens.length === 0, extraTokens.join(' '));

try {
  const cloudCss = readFileSync(CLOUD_CSS, 'utf8');
  const cloudRoot = /:root\s*\{([\s\S]*?)\n\}/.exec(cloudCss)?.[1] ?? '';
  const cloudFs = new Map(
    [...cloudRoot.matchAll(/^\s*(--fs-[\w-]+)\s*:\s*([^;]+);/gm)].map((m) => [m[1], m[2].trim()]),
  );
  const diff = Object.entries(EXPECTED)
    .filter(([k, v]) => cloudFs.get(k) !== v)
    .map(([k, v]) => `${k}: akso-cloud ${cloudFs.get(k) ?? '(缺)'} ≠ ${v}`);
  check('akso-cloud 的那 7 档与本仓逐字相同', diff.length === 0,
    diff.join(' / ') || `两侧各 ${cloudFs.size} / ${declared.size} 档`);
} catch {
  console.log('  SKIP akso-cloud 不在同级目录 —— 跨仓那一半由 akso-cloud 的 '
    + 'tools/verify_two_ends_tokens.py 守（它在 acceptance 里跑）');
}

console.log('\n=== ② 不许有裸 px 字号 / ③ 只许引用那 7 档 ===');
const files = walk(SRC);
check('src 下有可扫的源文件', files.length > 0, `${files.length} 个`);

const literalHits = [];
const badVarHits = [];
for (const p of files) {
  const rel = relative(SRC, p).replace(/\\/g, '/');
  const text = stripCssComments(readFileSync(p, 'utf8'));
  text.split('\n').forEach((line, i) => {
    // 去掉兜底值后的行
    const withoutFallbacks = line.replace(/var\(\s*--fs-[\w-]+\s*,\s*[\d.]+px\s*\)/g, 'VAR');
    for (const m of withoutFallbacks.matchAll(/font-size:\s*([\d.]+px)/g)) {
      literalHits.push(`${rel}:${i + 1}  ${m[1]}`);
    }
    for (const m of text.split('\n')[i].matchAll(/var\(\s*(--fs-[\w-]+)/g)) {
      if (!(m[1] in EXPECTED)) {
        badVarHits.push(`${rel}:${i + 1}  ${m[1]}`);
      }
    }
  });
}
check('没有裸 px 的 font-size 字面量', literalHits.length === 0,
  literalHits.slice(0, 6).join(' / ') || '全仓 0 处');
check('每一处 font-size 都引用那 7 档之一', badVarHits.length === 0,
  [...new Set(badVarHits)].slice(0, 6).join(' / ') || '全仓 0 处');

// 字号声明计数
let fsCount = 0;
for (const p of files) {
  fsCount += (stripCssComments(readFileSync(p, 'utf8')).match(/font-size:/g) ?? []).length;
}
check('自证：全仓确实有 font-size（否则上两条恒真）', fsCount > 40, `${fsCount} 处`);

console.log('\n=== ④ 档与档之间不得只差 1px（≥13px 部分）===');
const grades = [...declared.entries()]
  .map(([k, v]) => [k, parseFloat(v)])
  .filter(([, px]) => Number.isFinite(px) && px >= 13)
  .sort((a, b) => a[1] - b[1]);
const tooClose = [];
for (let i = 1; i < grades.length; i++) {
  const gap = grades[i][1] - grades[i - 1][1];
  if (gap < 2) {
    tooClose.push(`${grades[i - 1][0]}=${grades[i - 1][1]}px 与 ${grades[i][0]}=${grades[i][1]}px 只差 ${gap}px`);
  }
}
check('≥13px 的相邻档相差 ≥2px', tooClose.length === 0,
  tooClose.join(' / ') || `${grades.length} 档参与（小的两档 <13px 属微标签层，不受此约束）`);

console.log('\n=== ⑤ 注入宿主页 Shadow DOM 的样式必须带兜底值 ===');
// 读 grid-style.ts
const gridStyle = readFileSync(join(SRC, 'ui', 'wheel', 'grid-style.ts'), 'utf8');
const shadowStrings = [...gridStyle.matchAll(/export const (\w+_CSS) = `([\s\S]*?)`;/g)];
check('grid-style.ts 里找到了导出的样式字符串', shadowStrings.length > 0, `${shadowStrings.length} 个`);

const noFallback = [];
for (const [, name, body] of shadowStrings) {
  body.split('\n').forEach((line, i) => {
    for (const m of line.matchAll(/var\(\s*(--fs-[\w-]+)\s*\)/g)) {
      noFallback.push(`${name}:${i + 1}  var(${m[1]}) 无兜底`);
    }
  });
}
check('Shadow DOM 那份里没有"无兜底的 --fs-* 引用"', noFallback.length === 0,
  noFallback.slice(0, 5).join(' / ') || '全部带兜底');

// Shadow DOM 里的字号引用
const fsInShadow = shadowStrings.reduce(
  (n, [, , body]) => n + (body.match(/font-size:\s*var\(--fs-/g) ?? []).length, 0);
check('自证：Shadow DOM 那份里确实有字号引用（否则上一条恒真）', fsInShadow > 0, `${fsInShadow} 处`);

// 兜底值与令牌不一致
const mismatch = [];
for (const [, name, body] of shadowStrings) {
  for (const m of body.matchAll(/var\(\s*(--fs-[\w-]+)\s*,\s*([\d.]+)px\s*\)/g)) {
    const tokVal = EXPECTED[m[1]];
    if (tokVal && tokVal !== `${m[2]}px`) {
      mismatch.push(`${name}: ${m[1]} 的兜底 ${m[2]}px ≠ 令牌值 ${tokVal}`);
    }
  }
}
check('兜底值与令牌值一致（两种情形渲染相同）', mismatch.length === 0,
  [...new Set(mismatch)].slice(0, 5).join(' / ') || '全部一致');

// 失败断言数
const bad = results.filter((r) => !r).length;
console.log(`\n=== 汇总：${results.length - bad}/${results.length} 通过 ===`);
console.log(bad === 0 ? 'RESULT: OK' : `RESULT: ${bad} 处不符`);
process.exit(bad === 0 ? 0 : 1);

// 间距刻度判据

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..', '..');
const SRC = join(ROOT, 'packages', 'extension', 'src');
const CLOUD_CSS = resolve(ROOT, '..', 'akso-cloud', 'app', 'web', 'static', 'site.css');

/** 契约：名字与值（与 akso-cloud 逐字相同） */
const EXPECTED = {
  '--sp-0': '2px', '--sp-1': '4px', '--sp-2': '8px', '--sp-3': '12px',
  '--sp-4': '16px', '--sp-5': '20px', '--sp-6': '24px', '--sp-7': '30px',
  '--sp-8': '40px', '--sp-9': '48px', '--sp-10': '56px', '--sp-11': '64px',
  '--sp-12': '80px', '--sp-13': '88px',
};
// 描边档变量名
const HAIR = '--sp-hair';
const HAIR_PX = '1px';
// 刻度覆盖率阈值
const MIN_ON_SCALE_RATIO = 0.75;

const results = [];
const check = (name, ok, extra = '') => {
  results.push(ok);
  console.log(`  ${ok ? 'OK  ' : 'FAIL'} ${name}${extra ? '  ' + extra : ''}`);
};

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

console.log('=== 前提 / ① 两端是同一套间距刻度 ===');
const tokensRaw = readFileSync(join(SRC, 'ui', 'tokens.css'), 'utf8');
const rootBlock = /:root\s*\{([\s\S]*?)\n\}/.exec(stripCssComments(tokensRaw));
check('取到了 tokens.css 的 :root 块', rootBlock !== null);
const declared = new Map();
for (const m of (rootBlock?.[1] ?? '').matchAll(/^\s*(--sp-[\w-]+)\s*:\s*([^;]+);/gm)) {
  declared.set(m[1], m[2].trim());
}
check('tokens.css 里声明了间距令牌', declared.size > 0, `${declared.size} 个`);

const wrong = Object.entries(EXPECTED).filter(([k, v]) => declared.get(k) !== v)
  .map(([k, v]) => `${k}: 本仓 ${declared.get(k) ?? '(缺)'} ≠ 约定 ${v}`);
check('14 档的名字与值都等于约定值', wrong.length === 0, wrong.join(' / '));
check('`--sp-hair` 存在且为 1px', declared.get(HAIR) === HAIR_PX,
  `${HAIR}=${declared.get(HAIR)}`);
const extra = [...declared.keys()].filter((k) => !(k in EXPECTED) && k !== HAIR);
check('没有约定之外的 `--sp-*`', extra.length === 0, extra.join(' '));

try {
  const cloudRoot = /:root\s*\{([\s\S]*?)\n\}/.exec(readFileSync(CLOUD_CSS, 'utf8'))?.[1] ?? '';
  const cloudSp = new Map(
    [...cloudRoot.matchAll(/^\s*(--sp-[\w-]+)\s*:\s*([^;]+);/gm)].map((m) => [m[1], m[2].trim()]),
  );
  const diff = Object.entries(EXPECTED).filter(([k, v]) => cloudSp.get(k) !== v)
    .map(([k, v]) => `${k}: akso-cloud ${cloudSp.get(k) ?? '(缺)'} ≠ ${v}`);
  check('akso-cloud 的那 14 档与本仓逐字相同', diff.length === 0,
    diff.join(' / ') || `两侧各 ${cloudSp.size} / ${Object.keys(EXPECTED).length} 档`);
} catch {
  console.log('  SKIP akso-cloud 不在同级目录 —— 跨仓那一半由它的 verify_two_ends_tokens.py 守');
}

console.log('\n=== ② 绝大多数间距声明在刻度上 / ③ 1px 只许是 --sp-hair ===');
const files = walk(SRC);
check('src 下有可扫的源文件', files.length > 0, `${files.length} 个`);

const RX = /(?<![\w-])(padding|margin|gap|row-gap|column-gap)(?:-(?:top|right|bottom|left|inline|block))?\s*:\s*([^;{}]+)/g;
let total = 0;
let onScale = 0;
const nakedHair = [];
const nakedPx = [];
for (const p of files) {
  const rel = relative(SRC, p).replace(/\\/g, '/');
  const text = stripCssComments(readFileSync(p, 'utf8'));
  for (const m of text.matchAll(RX)) {
    const body = m[2];
    //   而 `padding: 8px 12px` 不算。
    const decl = m[0];
    if (!/\d+(?:\.\d+)?px/.test(decl) && !/var\(--sp-/.test(decl)) {
      continue;
    }
    total += 1;
    const tokCount = (decl.match(/var\(--sp-/g) ?? []).length;
    const pxCount = (decl.match(/\d+(?:\.\d+)?px/g) ?? []).length;
    if (tokCount >= pxCount) {
      onScale += 1;
    } else {
      nakedPx.push(`${rel}  ${decl.trim().slice(0, 70)}`);
    }
    if (/(?<![\w-])1px/.test(decl) && !/var\(--sp-hair/.test(decl)) {
      nakedHair.push(`${rel}  ${decl.trim().slice(0, 70)}`);
    }
  }
}
check('自证：确实扫到了间距声明（否则下面的比例恒真）', total > 100, `${total} 处`);
const ratio = total ? onScale / total : 0;
check(`在刻度上的比例 ≥ ${MIN_ON_SCALE_RATIO}`, ratio >= MIN_ON_SCALE_RATIO,
  `${onScale}/${total} = ${(ratio * 100).toFixed(0)}%（与 akso-cloud 同一阈值）`);
check('`1px` 只以 `--sp-hair` 出现（它是描边不是留白）', nakedHair.length === 0,
  nakedHair.slice(0, 5).join(' / ') || '0 处裸 1px');
console.log(`      （不在刻度上的剩余 ${nakedPx.length} 处：`
  + `${nakedPx.slice(0, 3).map((s) => s.split('  ')[1].trim()).join(' | ') || '无'}）`);

console.log('\n=== ④⑤ 注入宿主页 Shadow DOM 的样式必须带兜底、且兜底值等于令牌值 ===');
const gridStyle = readFileSync(join(SRC, 'ui', 'wheel', 'grid-style.ts'), 'utf8');
const strings = [...gridStyle.matchAll(/export const (\w+_CSS) = `([\s\S]*?)`;/g)];
check('grid-style.ts 里找到了导出的样式字符串', strings.length > 0, `${strings.length} 个`);

const noFallback = [];
const mismatch = [];
for (const [, name, body] of strings) {
  body.split('\n').forEach((line, i) => {
    for (const m of line.matchAll(/var\(\s*(--sp-(?:hair|\d+))\s*\)/g)) {
      noFallback.push(`${name}:${i + 1}  var(${m[1]}) 无兜底`);
    }
    for (const m of line.matchAll(/var\(\s*(--sp-(?:hair|\d+))\s*,\s*([\d.]+)px\s*\)/g)) {
      const want = m[1] === HAIR ? HAIR_PX : EXPECTED[m[1]];
      if (want && want !== `${m[2]}px`) {
        mismatch.push(`${name}: ${m[1]} 的兜底 ${m[2]}px ≠ 令牌值 ${want}`);
      }
    }
  });
}
check('Shadow DOM 那份里没有"无兜底的 --sp-* 引用"', noFallback.length === 0,
  noFallback.slice(0, 5).join(' / ') || '全部带兜底');
check('兜底值与令牌值一致（两种情形渲染相同）', mismatch.length === 0,
  [...new Set(mismatch)].slice(0, 5).join(' / ') || '全部一致');
const spInShadow = strings.reduce(
  (n, [, , body]) => n + (body.match(/var\(--sp-/g) ?? []).length, 0);
check('自证：Shadow DOM 那份里确实有间距令牌引用（否则上两条恒真）', spInShadow > 0,
  `${spInShadow} 处`);

// 失败断言数
const bad = results.filter((r) => !r).length;
console.log(`\n=== 汇总：${results.length - bad}/${results.length} 通过 ===`);
console.log(bad === 0 ? 'RESULT: OK' : `RESULT: ${bad} 处不符`);
process.exit(bad === 0 ? 0 : 1);

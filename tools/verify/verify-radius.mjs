// 圆角刻度判据

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..', '..');
const SRC = join(ROOT, 'packages', 'extension', 'src');
const CLOUD_CSS = resolve(ROOT, '..', 'akso-cloud', 'app', 'web', 'static', 'site.css');

// 四档圆角值
const EXPECTED = {
  '--sb-radius-sm': '8px',
  '--sb-radius': '12px',
  '--sb-radius-lg': '16px',
  '--sb-radius-pill': '999px',
};
// 云端侧圆角变量名
const CLOUD_NAMES = ['--r-s', '--r-m', '--r-l', '--r-full'];
// 令牌→档号
const EXPECTED_TIER = {
  '--sb-radius-sm': 0, '--sb-radius': 1, '--sb-radius-lg': 2, '--sb-radius-pill': 3,
};
const RADIUS_RX = /(?<![\w-])border-radius\s*:\s*([^;{}]+)/;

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
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(css|ts)$/.test(name)) out.push(p);
  }
  return out;
}

console.log('=== 前提 / ① 圆角四档 ===');
const tokensRaw = readFileSync(join(SRC, 'ui', 'tokens.css'), 'utf8');
const rootBlock = /:root\s*\{([\s\S]*?)\n\}/.exec(stripCssComments(tokensRaw));
check('取到了 tokens.css 的 :root 块', rootBlock !== null);
const declared = new Map();
for (const m of (rootBlock?.[1] ?? '').matchAll(/^\s*(--sb-radius[\w-]*)\s*:\s*([^;]+);/gm)) {
  declared.set(m[1], m[2].trim());
}
const wrong = Object.entries(EXPECTED).filter(([k, v]) => declared.get(k) !== v)
  .map(([k, v]) => `${k}: 本仓 ${declared.get(k) ?? '(缺)'} ≠ 约定 ${v}`);
check('四档的名字与值都等于约定', wrong.length === 0, wrong.join(' / '));
const extra = [...declared.keys()].filter((k) => !(k in EXPECTED));
check('没有约定之外的 `--sb-radius*`', extra.length === 0, extra.join(' '));

try {
  const cloudRoot = /:root\s*\{([\s\S]*?)\n\}/.exec(readFileSync(CLOUD_CSS, 'utf8'))?.[1] ?? '';
  const cloudR = new Map(
    [...cloudRoot.matchAll(/^\s*(--r-[\w-]+)\s*:\s*([^;]+);/gm)].map((m) => [m[1], m[2].trim()]),
  );
  const mine = ['--sb-radius-sm', '--sb-radius', '--sb-radius-lg', '--sb-radius-pill']
    .map((k) => EXPECTED[k]);
  const theirs = CLOUD_NAMES.map((k) => cloudR.get(k));
  const same = mine.length === theirs.length && mine.every((v, i) => v === theirs[i]);
  check('akso-cloud 的四档值与本仓逐字相同（按值的次序比）', same,
    same ? `${mine.join(' / ')}` : `本仓 ${mine.join('/')} ≠ 那边 ${theirs.join('/')}`);
} catch {
  console.log('  SKIP akso-cloud 不在同级目录 —— 跨仓那一半由它的 verify_two_ends_tokens.py 守');
}

console.log('\n=== ② 不许有裸 px 圆角 / ③ 只许引用那四档 ===');
const files = walk(SRC);
const RX = /(?<![\w-])border-radius\s*:\s*([^;{}]+)/g;
const naked = [];
const badVar = [];
let total = 0;
for (const p of files) {
  const rel = relative(SRC, p).replace(/\\/g, '/');
  const text = stripCssComments(readFileSync(p, 'utf8'));
  for (const m of text.matchAll(RX)) {
    total += 1;
    const body = m[1];
    // 剩下的圆角值
    const rest = body.replace(/var\(\s*--sb-radius[\w-]*\s*(?:,\s*[\d.]+px\s*)?\)/g, 'VAR');
    for (const mm of rest.matchAll(/([\d.]+px)/g)) {
      naked.push(`${rel}  border-radius: ${body.trim().slice(0, 60)}  (${mm[1]})`);
    }
    for (const mm of body.matchAll(/var\(\s*(--sb-radius[\w-]*)/g)) {
      if (!(mm[1] in EXPECTED)) badVar.push(`${rel}  ${mm[1]}`);
    }
  }
}
check('自证：确实扫到了 border-radius（否则下面两条恒真）', total > 30, `${total} 处`);
check('没有裸 px 的 border-radius', naked.length === 0,
  naked.slice(0, 5).join(' / ') || `${total} 处全部走令牌`);
check('每一处都引用那四档之一', badVar.length === 0,
  [...new Set(badVar)].slice(0, 5).join(' / ') || '全仓 0 处');

console.log('\n=== ④⑤ 注入宿主页 Shadow DOM 的样式必须带兜底、且兜底值等于令牌值 ===');
const gridStyle = readFileSync(join(SRC, 'ui', 'wheel', 'grid-style.ts'), 'utf8');
const strings = [...gridStyle.matchAll(/export const (\w+_CSS) = `([\s\S]*?)`;/g)];
const noFb = [];
const mismatch = [];
for (const [, name, body] of strings) {
  body.split('\n').forEach((line, i) => {
    for (const m of line.matchAll(/var\(\s*(--sb-radius[\w-]*)\s*\)/g)) {
      noFb.push(`${name}:${i + 1}  var(${m[1]}) 无兜底`);
    }
    for (const m of line.matchAll(/var\(\s*(--sb-radius[\w-]*)\s*,\s*([\d.]+px)\s*\)/g)) {
      const want = EXPECTED[m[1]];
      if (want && want !== m[2]) mismatch.push(`${name}: ${m[1]} 的兜底 ${m[2]} ≠ 令牌值 ${want}`);
    }
  });
}
check('Shadow DOM 那份里没有"无兜底的 --sb-radius* 引用"', noFb.length === 0,
  noFb.slice(0, 5).join(' / ') || '全部带兜底');
check('兜底值与令牌值一致（两种情形渲染相同）', mismatch.length === 0,
  [...new Set(mismatch)].slice(0, 5).join(' / ') || '全部一致');
const inShadow = strings.reduce((n, [, , b]) => n + (b.match(/var\(--sb-radius/g) ?? []).length, 0);
check('自证：Shadow DOM 那份里确实有圆角引用（否则上两条恒真）', inShadow > 0, `${inShadow} 处`);

console.log('\n=== ⑥ 几个同名选择器必须停在指定档 ===');
// 角色→档小名单
const ROLES = {
  // 选择器                 期望档
  '.card': 2,                 // 卡片 → 16
  '.account-card': 2,
  '.site-list .site-card': 2,
  '.empty': 2,
  '.modal-card': 2,
  '.import-panel': 1,         // 面板/容器 → 12
  '.batch-bar': 1,
  '.box-option': 1,
  button: 1,                  // 控件 → 12
};
const filesAll = walk(SRC);
const roleRows = [];
for (const p of filesAll) {
  const rel = relative(SRC, p).replace(/\\/g, '/');
  const text = stripCssComments(readFileSync(p, 'utf8'));
  const cur = [];
  for (const line of text.split('\n')) {
    const t = line.trim();
    if (t.endsWith('{') && !t.startsWith('@')) { cur.push(t.slice(0, -1).trim()); continue; }
    if (t === '}') { cur.pop(); continue; }
    const m = RADIUS_RX.exec(line);
    if (!m || cur.length !== 1) continue;   // ★ 只看**单层**选择器（与跨仓判据同一口径）
    const sel = cur[0];
    if (!(sel in ROLES)) continue;
    const toks = [...m[1].matchAll(/var\(\s*(--[\w-]+)/g)].map((x) => x[1]);
    if (toks.length !== 1) continue;
    roleRows.push({ rel, sel, tier: EXPECTED_TIER[toks[0]], want: ROLES[sel] });
  }
}
const roleBad = roleRows.filter((r) => r.tier !== r.want)
  .map((r) => `${r.rel}  ${r.sel}: 档 ${r.tier} ≠ 期望 ${r.want}`);
check('自证：确实匹配到了名单里的选择器（否则上一条恒真）', roleRows.length > 0,
  `${roleRows.length} 处`);
check('名单里的选择器都停在指定档', roleBad.length === 0,
  roleBad.slice(0, 5).join(' / ') || `${roleRows.length} 处全部就位`);

// 失败断言数
const bad = results.filter((r) => !r).length;
console.log(`\n=== 汇总：${results.length - bad}/${results.length} 通过 ===`);
console.log(bad === 0 ? 'RESULT: OK' : `RESULT: ${bad} 处不符`);
process.exit(bad === 0 ? 0 : 1);

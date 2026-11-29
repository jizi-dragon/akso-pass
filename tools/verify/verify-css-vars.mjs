// CSS 变量卫生判据

import { readFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const UI = path.join(ROOT, 'packages', 'extension', 'src', 'ui');

const results = [];
function check(label, ok, detail = '') {
  results.push(ok);
  console.log(`  ${ok ? 'OK  ' : 'FAIL'} ${label}${detail ? `  ${detail}` : ''}`);
}

const stripComments = (t) => t.replace(/\/\*[\s\S]*?\*\//g, ' ');

// 收集一个 HTML 的 CSS 链
function cssChain(htmlAbs) {
  const seen = [];
  const cycles = [];
  const missing = [];
  const queue = [];
  const html = readFileSync(htmlAbs, 'utf8');
  for (const tag of html.match(/<link[^>]+rel=["']stylesheet["'][^>]*>/gi) ?? []) {
    const m = /href=["']([^"']+)["']/i.exec(tag);
    if (m) queue.push({ p: path.resolve(path.dirname(htmlAbs), decodeURIComponent(m[1])), from: htmlAbs, depth: 0 });
  }
  while (queue.length) {
    const { p, from, depth } = queue.shift();
    if (!existsSync(p)) {
      //   于是"链很短"与"一切正常"在输出上长得一模一样。
      //   而**这个脚本当时是全绿的**。
      missing.push(`${path.basename(from)} → ${path.relative(UI, p).replace(/\\/g, '/')}`);
      continue;
    }
    if (seen.includes(p)) {
      // 已在链上 ⇒ 这是一条**重复引用**（环，或菱形依赖）
      cycles.push(`${path.basename(from)} → ${path.basename(p)}`);
      continue;
    }
    if (depth > 8) { cycles.push(`深度 > 8：${path.basename(p)}`); continue; }
    seen.push(p);
    const css = stripComments(readFileSync(p, 'utf8'));
    for (const m of css.matchAll(/@import\s+(?:url\()?["']([^"']+)["']/g)) {
      queue.push({ p: path.resolve(path.dirname(p), m[1]), from: p, depth: depth + 1 });
    }
  }
  return { chain: seen, cycles, missing };
}

console.log('=== 前提 ===');
check('src/ui 存在', existsSync(UI));
if (!existsSync(UI)) process.exit(1);
const htmls = readdirSync(UI, { recursive: true })
  .map((f) => path.join(UI, String(f)))
  .filter((f) => f.endsWith('.html'));
check('至少有一个扩展自有页面', htmls.length > 0, `${htmls.length} 个`);
if (!htmls.length) process.exit(1);

const allUi = readdirSync(UI, { recursive: true })
  .map((f) => path.join(UI, String(f)))
  .filter((f) => f.endsWith('.css'));
check('至少有一个样式文件', allUi.length > 0, `${allUi.length} 个`);

let totalChainFiles = 0;
for (const html of htmls) {
  const rel = path.relative(UI, html).replace(/\\/g, '/');
  console.log(`\n=== ${rel} ===`);
  const { chain, cycles, missing } = cssChain(html);
  totalChainFiles += chain.length;
  check(`${rel} 的每个 <link> 都指向存在的文件`, missing.length === 0,
    missing.length ? `缺失：${missing.join(' / ')}` : `${chain.length} 个都命中`);
  check(`${rel} 的样式链非空`, chain.length > 0,
    chain.map((c) => path.basename(c)).join(' → ') || '（空）');
  check(`${rel} 的样式链无环、无重复引用`, cycles.length === 0,
    cycles.join(' ') || `${chain.length} 个文件`);
  if (!chain.length) continue;

  // ── 收集:定义与引用
  const defs = new Map();          // 变量名 → [文件, ...]
  const usedNoFb = new Map();      // 无 fallback 的 var()
  const selfRef = [];
  for (const c of chain) {
    const base = path.basename(c);
    const t = stripComments(readFileSync(c, 'utf8'));
    for (const m of t.matchAll(/(--[A-Za-z0-9_-]+)\s*:/g)) {
      if (!defs.has(m[1])) defs.set(m[1], []);
      if (!defs.get(m[1]).includes(base)) defs.get(m[1]).push(base);
    }
    for (const m of t.matchAll(/(--[A-Za-z0-9_-]+)\s*:\s*var\(\s*(--[A-Za-z0-9_-]+)/g)) {
      if (m[1] === m[2]) selfRef.push(`${base}: ${m[1]}`);
    }
    // `var(--x)` 无逗号 ⇒ 无 fallback
    for (const m of t.matchAll(/var\(\s*(--[A-Za-z0-9_-]+)\s*\)/g)) {
      if (!usedNoFb.has(m[1])) usedNoFb.set(m[1], new Set());
      usedNoFb.get(m[1]).add(base);
    }
  }

  check(`判据前提：链上至少定义 1 个变量（否则下面全是空断言）`, defs.size > 0,
    `${defs.size} 个`);

  // ── ③ 无 fallback 且解析不到
  const unresolved = [...usedNoFb.entries()]
    .filter(([name]) => !defs.has(name))
    .map(([name, where]) => `${name}(在 ${[...where].join(',')})`);
  check(`${rel} 无「var() 无 fallback 又解析不到」`, unresolved.length === 0,
    unresolved.join(' ') || `检查了 ${usedNoFb.size} 个`);

  //
  // ★ 为什么把范围放到"整个 UI 目录"而不是"本页的链"：
  //   第 36/48/56 行被用**（按钮渐变、页面底色）——
  const allUiText = allUi.map((p) => stripComments(readFileSync(p, 'utf8'))).join('\n');
  const INTENTIONALLY_SHARED = {
    '--fs-32': '展示级大标题档；与 akso-cloud 共用同一套刻度，本仓暂未使用（最大的字是 18px 的空态图标）',
    '--fs-54': '展示级大标题档；同上，两端刻度必须逐字相同',
    '--sp-11': '间距刻度第 12 档（64px）；与 akso-cloud 共用同一套 14 档，本仓最大的留白是 56px',
    '--sp-12': '间距刻度第 13 档（80px）；同上 —— 两端刻度必须逐字相同，缺一档就不叫"同一套"',
    '--sp-13': '间距刻度第 14 档（88px）；同上',
  };
  const badAllow = Object.entries(INTENTIONALLY_SHARED)
    .filter(([, why]) => !why || why.trim().length < 12)
    .map(([k]) => k);
  check(`${rel} 共用刻度豁免的每条都写明了理由`, badAllow.length === 0,
    badAllow.join(' ') || `${Object.keys(INTENTIONALLY_SHARED).length} 条`);

  const unused = [...defs.keys()].filter(
    (name) => !(name in INTENTIONALLY_SHARED)
      && !new RegExp(`var\\(\\s*${name.replace(/[-]/g, '\\-')}\\b`).test(allUiText));
  check(`${rel} 定义的变量都有人用（反方向）`, unused.length === 0,
    unused.join(' ') || `检查了 ${defs.size} 个`);

  // ── ④ 自引用
  check(`${rel} 无自引用变量（--x: var(--x)）`, selfRef.length === 0, selfRef.join(' '));

  // ── ⑤ 同一条链上重复定义
  const dup = [...defs.entries()].filter(([, files]) => files.length > 1);
  if (dup.length) {
    console.log(`  （参考）链上重复定义的变量 ${dup.length} 个：` +
      dup.map(([n, f]) => `${n}(${f.join(',')})`).join(' '));
  }
}

console.log('\n=== 自证：确实解析到了多份 CSS（否则上面每页都只看了 1 个文件）===');
check('跨页面累计解析的链文件数 >= 页面数', totalChainFiles >= htmls.length,
  `${totalChainFiles} 个文件 / ${htmls.length} 个页面`);

console.log('\n=== 块注释配平（吃掉规则不会报错，只能靠判据）===');
const SRC = path.join(ROOT, 'packages', 'extension', 'src');
const srcFiles = readdirSync(SRC, { recursive: true })
  .map((f) => path.join(SRC, String(f)))
  .filter((f) => f.endsWith('.ts') || f.endsWith('.css'));
check('src 下有可扫的源文件', srcFiles.length > 0, `${srcFiles.length} 个`);
const unbalanced = [];
const lineCommentFakeClosers = [];
for (const f of srcFiles) {
  const text = readFileSync(f, 'utf8');
  let depth = 0;
  let quote = null;
  let lineComment = false;
  let line = 1;
  let pendingCloseInLineComment = 0;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    const n = text[i + 1];
    if (c === '\n') { line += 1; lineComment = false; continue; }
    if (lineComment) {
      if (c === '*' && n === '/') { pendingCloseInLineComment += 1; i += 1; }
      continue;
    }
    if (quote) {
      if (c === '\\') { i += 1; continue; }
      if (c === quote) { quote = null; }
      continue;
    }
    if (depth === 0 && (c === "'" || c === '"' || c === '`')) { quote = c; continue; }
    if (c === '/' && n === '/' && depth === 0) { lineComment = true; i += 1; continue; }
    if (c === '/' && n === '*') { depth += 1; i += 1; continue; }
    if (c === '*' && n === '/') { depth -= 1; i += 1; continue; }
  }
  if (depth !== 0) {
    unbalanced.push(`${path.relative(SRC, f).replace(/\\/g, '/')}(深度 ${depth}，末行 ${line})`);
  }
  if (pendingCloseInLineComment > 0) {
    lineCommentFakeClosers.push(`${path.relative(SRC, f).replace(/\\/g, '/')}(${pendingCloseInLineComment} 处)`);
  }
}
check(`src 下 ${srcFiles.length} 个源文件的块注释都配平`, unbalanced.length === 0,
  (unbalanced.length ? `未配平：${unbalanced.join(' / ')}` : `扫了 ${srcFiles.length} 个文件`)
  + (lineCommentFakeClosers.length
    ? `；其中 ${lineCommentFakeClosers.length} 个文件的行注释里含结束标记（扫描器已正确跳过）：${lineCommentFakeClosers.join(' / ')}`
    : '；无行注释干扰源'));

const passed = results.filter(Boolean).length;
console.log(`\n=== 汇总：${passed}/${results.length} 通过 ===`);
if (passed !== results.length) {
  results.forEach((ok, i) => { if (!ok) console.log(`  第 ${i + 1} 项失败`); });
  process.exit(1);
}
console.log('RESULT: OK');

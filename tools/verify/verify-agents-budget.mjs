// AGENTS.md 预算与同步

import { readFileSync, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const AG = path.join(ROOT, 'AGENTS.md');
const RULES = path.join(ROOT, 'docs', 'RULES.md');

// AGENTS.md 体积上限
const BUDGET = 48 * 1024;

const results = [];
function check(label, ok, detail = '') {
  results.push(ok);
  console.log(`  ${ok ? 'OK  ' : 'FAIL'} ${label}${detail ? `  ${detail}` : ''}`);
}

console.log('=== 前提 ===');
check('AGENTS.md 存在', existsSync(AG));
check('docs/RULES.md 存在', existsSync(RULES),
  existsSync(RULES) ? '' : '★ 规则正文没有独立文件 ⇒ ① 的拆分被回退了');
if (!existsSync(AG) || !existsSync(RULES)) process.exit(1);

const ag = readFileSync(AG, 'utf8');
const rules = readFileSync(RULES, 'utf8');

console.log('\n=== ① AGENTS.md 在指令预算内 ===');
const size = statSync(AG).size;
check(`AGENTS.md < ${BUDGET / 1024} KB`, size < BUDGET,
  `实测 ${(size / 1024).toFixed(1)} KB`
  + (size < BUDGET ? '' : ' ★ 超出 ⇒ 载入时会被截断，最后的规则读不全'));

console.log('\n=== ② 索引与正文的编号集合一致 ===');
const numsOf = (t) => [...t.matchAll(/^\| (\d+) \|/gm)].map((m) => Number(m[1])).sort((a, b) => a - b);
const agNums = numsOf(ag);
const ruleNums = numsOf(rules);
check('前提：两边的编号集合都非空', agNums.length > 0 && ruleNums.length > 0,
  `索引 ${agNums.length} / 正文 ${ruleNums.length}`);
const missingInRules = agNums.filter((n) => !ruleNums.includes(n));
const missingInAg = ruleNums.filter((n) => !agNums.includes(n));
check('索引里每条在正文里都有', missingInRules.length === 0,
  missingInRules.length ? `★ 缺 ${missingInRules.join(',')}` : `${agNums.length} 条`);
check('正文里每条在索引里都有', missingInAg.length === 0,
  missingInAg.length ? `★ 缺 ${missingInAg.join(',')}` : `${ruleNums.length} 条`);
check('两边的编号都连续（1..N 无缺号）',
  agNums.join(',') === ruleNums.join(',') && agNums.every((n, i) => n === i + 1),
  `1..${Math.max(...agNums, ...ruleNums)}`);

console.log('\n=== ③ 两个文件互相有指针 ===');
check('AGENTS.md 指向 docs/RULES.md', /docs\/RULES\.md/.test(ag));
// 取规则索引表行
const headerTable = ag.split('\n').filter((l) => l.startsWith('> |')).join('\n');
check('AGENTS.md 头部索引表里列出 RULES.md', /RULES\.md/.test(headerTable),
  `头部表 ${headerTable.split('\n').length} 行`);
check('docs/RULES.md 指回 ../AGENTS.md', /\.\.\/AGENTS\.md/.test(rules));
check('docs/RULES.md 指向 docs/PITFALLS.md', /PITFALLS\.md/.test(rules));

const passed = results.filter(Boolean).length;
console.log(`\n=== 汇总：${passed}/${results.length} 通过 ===`);
if (passed !== results.length) {
  results.forEach((ok, i) => { if (!ok) console.log(`  第 ${i + 1} 项失败`); });
  process.exit(1);
}
console.log('RESULT: OK');

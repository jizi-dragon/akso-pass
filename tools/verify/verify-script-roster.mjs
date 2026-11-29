// 脚本与 README 同步判据

import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..', '..');
const DIR = join(ROOT, 'tools', 'verify');
const README = join(DIR, 'README.md');

const results = [];
const check = (name, ok, extra = '') => {
  results.push(ok);
  console.log(`  ${ok ? 'OK  ' : 'FAIL'} ${name}${extra ? '  ' + extra : ''}`);
};

// 磁盘上的判据脚本
const onDisk = readdirSync(DIR).filter((f) => /^verify-.*\.mjs$/.test(f)).sort();
const readme = readFileSync(README, 'utf8');

console.log('=== 前提 ===');
check('扫到了 `verify-*.mjs`', onDisk.length > 0, `${onDisk.length} 个`);
check('自证：盘上脚本数 > 20（否则下面的"都在"会恒真）', onDisk.length > 20,
  `${onDisk.length} 个`);

console.log('\n=== ① 盘上每个脚本都在 README 里 ===');
const notListed = onDisk.filter((f) => !readme.includes(f));
check('没有"在盘上却从未进过 README"的脚本', notListed.length === 0,
  notListed.join(' ') || `${onDisk.length} 个全部在册`);

console.log('\n=== ② 反向：README 里不许提到不存在的脚本 ===');
// 已下线脚本名单
const RETIRED = new Map([
  ['verify-track.mjs', '验 v3.9 环形扇区；该形态 v4.1 已被网格取代（覆盖转到 '
    + 'verify-acct-grid / verify-boxmgmt / verify-defbox）。网格版的切盒/页码点目前无覆盖'],
]);

const ghosts = [];
const ghostRetired = [];
for (const line of readme.split('\n')) {
  if (!line.trim().startsWith('|')) continue; // 只看表格行
  for (const m of line.matchAll(/`(verify-[\w-]+\.mjs)`/g)) {
    if (onDisk.includes(m[1])) continue;
    if (RETIRED.has(m[1])) {
      if (!/下线|已删|retired/i.test(line)) ghostRetired.push(m[1]);
      continue;
    }
    ghosts.push(m[1]);
  }
}
check('表格里没有指向不存在脚本的条目（已下线的除外）', ghosts.length === 0,
  [...new Set(ghosts)].join(' ') || '0 条幽灵');
check('已下线的脚本在 README 里被明说"下线"（不是悄悄消失）',
  ghostRetired.length === 0, [...new Set(ghostRetired)].join(' ') || '0 条未标注');
// 已下线却仍在盘上
const resurrected = [...RETIRED.keys()].filter((f) => onDisk.includes(f));
check('已下线的脚本确实不在盘上（名单没过期）', resurrected.length === 0,
  resurrected.join(' ') || '0 个复活');

console.log('\n=== ③ README 里那个"共 N 个"必须等于实际 ===');
// 文档里的计数声明
const declared = new Set();
for (const m of readme.matchAll(/本表里的"(\d+) 个"/g)) declared.add(Number(m[1]));
for (const m of readme.matchAll(/verify-\*\.mjs\)\.Count\s*#\s*(\d+)/g)) declared.add(Number(m[1]));
const wrongCounts = [...declared].filter((n) => n !== onDisk.length);
check('计数声明与实际个数一致', wrongCounts.length === 0,
  wrongCounts.length
    ? `声明 ${wrongCounts.join('/')} ≠ 实际 ${onDisk.length}`
    : `声明与实际都是 ${onDisk.length}`);
check('自证：README 里确实有计数声明（否则上一条恒真）', declared.size > 0,
  `${declared.size} 处：${[...declared].join('/')}`);

// 失败断言数
const bad = results.filter((r) => !r).length;
console.log(`\n=== 汇总：${results.length - bad}/${results.length} 通过 ===`);
if (bad) {
  console.log('\n★ 修法：把新脚本补进 `tools/verify/README.md` 的那张表（一行），');
  console.log('  并把"本表里的 `N 个`"与 `(Get-ChildItem …).Count  # N` 那个数字改成实际值。');
}
console.log(bad === 0 ? 'RESULT: OK' : `RESULT: ${bad} 处不符`);
process.exit(bad === 0 ? 0 : 1);

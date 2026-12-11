// 功能使用统计判据的反证（verify-usage-stats.mjs）
//
// ★ 规则 17：门禁必须先反证再相信 —— 一条「永远绿」的判据等于没有判据。
//   这里把 `shared/usage-stats.ts` 逐条改坏，确认判据**当场变红**，再复原。
//   改坏的每一条都对应一个真实会发生的错误：少记一次、放行未登记的 id、
//   读盘失败把功能打挂、砍掉 90 天窗口、趋势图直接跳过没有数据的那天。
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..', '..');
const SRC = join(ROOT, 'packages', 'extension', 'src', 'shared', 'usage-stats.ts');
const CHECK = join(HERE, 'verify-usage-stats.mjs');

const ORIGINAL = readFileSync(SRC, 'utf8');

function run() {
  const r = spawnSync(process.execPath, [CHECK], { encoding: 'utf8', cwd: ROOT });
  return { pass: r.status === 0, out: (r.stdout || '') + (r.stderr || '') };
}

function mutate(from, to) {
  if (!ORIGINAL.includes(from)) return null;
  writeFileSync(SRC, ORIGINAL.replace(from, to), 'utf8');
  return true;
}

const CASES = [
  { name: '① 少记一次（total 不再累加）', from: 'stats.total += 1;', to: 'stats.total += 0;' },
  {
    name: '② 放行未登记的功能 id',
    from: 'if (!FEATURE_IDS.has(id)) return stats;',
    to: 'if (false) return stats;',
  },
  {
    name: '③ 读盘失败直接抛（把统计故障传导给功能）',
    from: 'return { total: 0, days: {}, features: {} };\n  }\n}',
    to: "throw new Error('boom');\n  }\n}",
  },
  {
    name: '④ 砍掉 90 天窗口（天数无限增长）',
    from: 'if (days.length > USAGE_KEEP_DAYS) {',
    to: 'if (false && days.length > USAGE_KEEP_DAYS) {',
  },
  {
    name: '⑤ 趋势图跳过没有数据的那天（序列出现洞）',
    from: 'out.push({ day: key, count: stats.days[key] ?? 0 });',
    to: 'if (stats.days[key]) out.push({ day: key, count: stats.days[key] });',
  },
];

let bad = 0;
let skipped = 0;
try {
  console.log('\n=== 反证前提：未改动时应全绿 ===');
  const baseline = run();
  if (!baseline.pass) {
    console.log('  ✗ 基线就不绿，反证无意义：');
    console.log(baseline.out.split('\n').filter((l) => l.includes('✗')).join('\n'));
    process.exit(1);
  }
  console.log('  ✓ 基线通过');

  for (const c of CASES) {
    console.log(`\n=== ${c.name} ===`);
    if (mutate(c.from, c.to) === null) {
      console.log('  ⚠ 锚点在源码里找不到，跳过（源码变了要更新本条反证）');
      skipped += 1;
      continue;
    }
    const r = run();
    if (r.pass) {
      console.log('  ✗ 改坏之后判据仍然通过 —— 这条判据没有牙齿');
      bad += 1;
    } else {
      const firstFail = r.out.split('\n').find((l) => l.includes('✗')) ?? '(无具体断言)';
      console.log(`  ✓ 判据变红：${firstFail.trim()}`);
    }
  }
} finally {
  writeFileSync(SRC, ORIGINAL, 'utf8');
}

console.log('\n=== 复原后复查 ===');
const restored = run();
if (restored.pass) console.log('  ✓ 源码已复原，判据重新全绿');
else {
  console.log('  ✗ 复原后仍不绿，源码可能被写坏');
  bad += 1;
}

console.log(
  `\n=== 汇总：${CASES.length - skipped} 条反证${bad === 0 ? '全部按预期变红' : `有 ${bad} 条没变红`}` +
    `${skipped ? `（${skipped} 条锚点缺失被跳过）` : ''} ===`,
);
process.exit(bad === 0 && skipped === 0 ? 0 : 1);

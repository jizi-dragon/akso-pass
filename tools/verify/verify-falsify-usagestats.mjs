// 功能使用统计判据的反证（verify-usage-stats.mjs）
//
// ★ 规则 17：门禁必须先反证再相信 —— 一条「永远绿」的判据等于没有判据。
//   这里把数据层与「日志面板」的接线逐条改坏，确认判据**当场变红**，再复原。
//   改坏的每一条都对应一个真实会发生的错误：少记一次、放行未登记的 id、
//   读盘失败把功能打挂、放行负数/浮点、日志面板改用会 drain 的 `ql.diag`、
//   SW 用 drain() 顶替只读的 peek()。
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..', '..');
const SRC_DIR = join(ROOT, 'packages', 'extension', 'src');
const STATS = join(SRC_DIR, 'shared', 'usage-stats.ts');
const PROFILE = join(SRC_DIR, 'ui', 'profile', 'profile.ts');
const WORKER = join(SRC_DIR, 'background', 'service-worker.ts');
const CHECK = join(HERE, 'verify-usage-stats.mjs');

/** 被改动的文件的原始内容（复原时逐个写回） */
const ORIGINALS = new Map();
for (const file of [STATS, PROFILE, WORKER]) ORIGINALS.set(file, readFileSync(file, 'utf8'));

function run() {
  const r = spawnSync(process.execPath, [CHECK], { encoding: 'utf8', cwd: ROOT });
  return { pass: r.status === 0, out: (r.stdout || '') + (r.stderr || '') };
}

function mutate(file, from, to) {
  const original = ORIGINALS.get(file);
  // 源码在 Windows 上可能是 CRLF：锚点按 LF 写、比较时统一归一化，
  // 否则整条反证会被静默跳过（跳过=没验，等价于这条判据没有牙齿）。
  const normalized = original.replace(/\r\n/g, '\n');
  const target = from.replace(/\r\n/g, '\n');
  if (!normalized.includes(target)) return null;
  writeFileSync(file, normalized.replace(target, to), 'utf8');
  return true;
}

const CASES = [
  {
    name: '① 少记一次（total 不再累加）',
    file: STATS,
    from: 'stats.total += 1;',
    to: 'stats.total += 0;',
  },
  {
    name: '② 放行未登记的功能 id',
    file: STATS,
    from: 'if (!FEATURE_IDS.has(id)) return stats;',
    to: 'if (false) return stats;',
  },
  {
    name: '③ 读盘失败直接抛（把统计故障传导给功能）',
    file: STATS,
    from: '    return { total: 0, features: {} };\n  }\n}',
    to: "    throw new Error('boom');\n  }\n}",
  },
  {
    name: '④ 不清洗非法计数（放行负数/0/浮点）',
    file: STATS,
    from: 'if (typeof count !== \u0027number\u0027 || !Number.isFinite(count) || count <= 0) continue;',
    to: 'if (false) continue;',
  },
  {
    name: '⑤ 日志面板改用会 drain 的 ql.diag',
    file: PROFILE,
    from: "send({ kind: 'ql.logs' })",
    to: "send({ kind: 'ql.diag' })",
  },
  {
    name: '⑥ SW 用 drain() 顶替只读的 peek()',
    file: WORKER,
    from: 'records: peek()',
    to: 'records: drain()',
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
    if (mutate(c.file, c.from, c.to) === null) {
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
    // 每条都立刻复原，避免后一条在坏代码上叠加
    for (const [file, text] of ORIGINALS) writeFileSync(file, text, 'utf8');
  }
} finally {
  for (const [file, text] of ORIGINALS) writeFileSync(file, text, 'utf8');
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

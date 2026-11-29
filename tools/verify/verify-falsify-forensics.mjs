// 取证打码判据的反证

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..', '..');
const TARGET = join(ROOT, 'packages', 'extension', 'src', 'background', 'core', 'parallel-session.ts');
const REDACT = join(ROOT, 'packages', 'extension', 'src', 'shared', 'redact.ts');
const CHECK = join(HERE, 'verify-forensics-redaction.mjs');

const originals = new Map([
  [TARGET, readFileSync(TARGET, 'utf8')],
  [REDACT, readFileSync(REDACT, 'utf8')],
]);

/** 跑验收脚本，返回它在本次修改下是否通过。 */
function checkPasses() {
  const r = spawnSync(process.execPath, [CHECK], { encoding: 'utf8', cwd: ROOT });
  return { pass: r.status === 0, out: (r.stdout || '') + (r.stderr || '') };
}

const CASES = [
  {
    name: '① forensics 不打码（回到修复前）',
    file: TARGET,
    apply: (s) => s.replace(
      /appendRing\(LOCAL_KEYS\.forensics, 120, \{[\s\S]*?\}\);/,
      'appendRing(LOCAL_KEYS.forensics, 120, { t: Date.now(), ev, ...detail });',
    ),
  },
  {
    name: '② diag 不打码',
    file: TARGET,
    apply: (s) => s.replace(
      "  appendRing('ql:diag', 60, redact(`${stampLocal()} ${msg}`));",
      "  appendRing('ql:diag', 60, `${stampLocal()} ${msg}`);",
    ),
  },
  {
    name: '③ 敏感键名单只剩裸 `password`（漏掉 accessToken/userPassword 这类复合键名）',
    file: REDACT,
    apply: (s) => s.replace(
      /const SENSITIVE_KEYS = \[[\s\S]*?\];/,
      "const SENSITIVE_KEYS = ['password'];",
    ),
  },
];

const results = [];
try {
  for (const c of CASES) {
    const orig = originals.get(c.file);
    const mutated = c.apply(orig);
    if (mutated === orig) {
      console.log(`  ??    ${c.name} —— 锚点没匹配上，这条反证**没验到东西**`);
      results.push(false);
      continue;
    }
    writeFileSync(c.file, mutated, 'utf8');
    const { pass, out } = checkPasses();
    const ok = !pass;   // 必须**失败**
    results.push(ok);
    console.log(`  ${ok ? 'OK  ' : 'FAIL'} ${c.name} ⇒ ${pass ? '★ 仍然全绿（判据无效）' : '如期变红 ✓'}`);
    if (!ok) console.log(out.split('\n').slice(-8).join('\n'));
    writeFileSync(c.file, orig, 'utf8');   // 每条之后都还原，避免用例互相污染
  }
} finally {
  for (const [f, s] of originals) writeFileSync(f, s, 'utf8');
}

// 还原核对
const same = [...originals].every(([f, s]) => readFileSync(f, 'utf8') === s);
const { pass: stillGreen } = checkPasses();
console.log(`\n=== 还原核对 ===`);
console.log(`  逐字节一致: ${same ? 'OK' : '★ 不一致'}`);
console.log(`  验收脚本恢复全绿: ${stillGreen ? 'OK' : '★ 仍红'}`);

const passed = results.filter(Boolean).length;
console.log(`\nRESULT: ${passed}/${results.length} 反证通过${same && stillGreen ? '（验收有效且已还原）' : '（★ 还原或基线有问题）'}`);
process.exit(passed === results.length && same && stillGreen ? 0 : 1);

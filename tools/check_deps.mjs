// 幽灵依赖门禁

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

const declared = new Set([
  ...Object.keys(pkg.dependencies || {}),
  ...Object.keys(pkg.devDependencies || {}),
  ...Object.keys(pkg.optionalDependencies || {}),
  ...Object.keys(pkg.peerDependencies || {}),
]);

const SCAN_DIRS = ['tools', 'scripts'];
const EXTS = new Set(['.mjs', '.js', '.cjs', '.ts']);

function walk(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'baseline') continue;
      out.push(...walk(full));
    } else if (EXTS.has(path.extname(entry.name))) {
      out.push(full);
    }
  }
  return out;
}

// 匹配三方模块 import
const SPEC_RE = new RegExp(
  [
    String.raw`^[ \t]*(?:import|export)\b[^;\n]*?\bfrom\s*['"]([^'"]+)['"]`,
    String.raw`^[ \t]*import\s*\(\s*['"]([^'"]+)['"]\s*\)`,
    String.raw`^[ \t]*const\s+\w+\s*=\s*require\s*\(\s*['"]([^'"]+)['"]\s*\)`,
  ].join('|'),
  'gm',
);

const isBare = (spec) =>
  Boolean(spec) && !spec.startsWith('.') && !spec.startsWith('/') && !spec.startsWith('node:');

const pkgNameOf = (spec) => {
  const parts = spec.split('/');
  return spec.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
};

const files = SCAN_DIRS.flatMap((d) => walk(path.join(ROOT, d)));
const undeclared = new Map();
let checked = 0;
let bareCount = 0;

for (const file of files) {
  const src = fs.readFileSync(file, 'utf8');
  for (const m of src.matchAll(SPEC_RE)) {
    const spec = m[1] || m[2] || m[3];
    if (!spec) continue;
    checked++;
    if (!isBare(spec)) continue;
    bareCount++;
    const name = pkgNameOf(spec);
    if (!declared.has(name)) {
      if (!undeclared.has(name)) undeclared.set(name, new Set());
      undeclared.get(name).add(path.relative(ROOT, file).replace(/\\/g, '/'));
    }
  }
}

console.log(`扫描 ${files.length} 个脚本文件：${checked} 处模块说明符，其中三方裸模块 ${bareCount} 处`);
console.log(`已声明依赖 ${declared.size} 个: ${[...declared].sort().join(', ')}`);

if (bareCount === 0) {
  console.error('\nDEP_SUSPECT —— 一处三方裸模块都没扫到，门禁很可能已退化（正则/范围失效）。');
  console.error('若确实已无三方依赖，请删除本门禁而不是让它静默空转。');
  process.exit(1);
}

if (undeclared.size === 0) {
  console.log('\nDEP_OK —— 所有三方裸模块导入都已在 package.json 中声明');
  process.exit(0);
}

console.error('\nDEP_FAIL —— 发现未声明的依赖（这些脚本换机器就会跑不起来）：');
for (const [name, where] of undeclared) {
  console.error(`  ✗ ${name}`);
  for (const f of where) console.error(`      ${f}`);
}
console.error('\n处置：加进 package.json 的 devDependencies，或改用 node: 前缀的内置模块。');
process.exit(1);

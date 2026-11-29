// 日志级别判据的反证
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
// 仓库根（上两层）
const ROOT = resolve(HERE, '..', '..');
const COPY = join(ROOT, 'tmp', 'falsify-loglevel');
const LOG_REL = join('packages', 'extension', 'src', 'shared', 'log.ts');

const results = [];
const check = (name, ok, extra = '') => {
  results.push(ok);
  console.log(`  ${ok ? 'OK  ' : 'FAIL'} ${name}${extra ? '  ' + extra : ''}`);
};

// 建可构建副本
function buildCopy() {
  rmSync(COPY, { recursive: true, force: true });
  mkdirSync(COPY, { recursive: true });
  for (const d of ['packages', 'tools', 'scripts', 'assets']) {
    cpSync(join(ROOT, d), join(COPY, d), {
      recursive: true,
      filter: (src) => !src.includes('node_modules') && !src.includes('__pycache__'),
    });
  }
  const tsconfig = join(ROOT, 'tsconfig.json');
  if (existsSync(tsconfig)) cpSync(tsconfig, join(COPY, 'tsconfig.json'));
  cpSync(join(ROOT, 'package.json'), join(COPY, 'package.json'));
  try {
    symlinkSync(join(ROOT, 'node_modules'), join(COPY, 'node_modules'), 'junction');
  } catch (e) {
    console.error(`无法为副本建 node_modules 链接：${e.message}`);
    console.error('（Windows 上需要"开发者模式"或管理员权限；这一步失败则本反证器无法运行）');
    process.exit(2);
  }
}

const run = (cmd, args) => spawnSync(cmd, args, {
  cwd: COPY, encoding: 'utf8', shell: process.platform === 'win32',
});

const build = () => {
  const r = run('npm', ['run', 'build']);
  return { code: r.status, out: (r.stdout || '') + (r.stderr || '') };
};

const gate = () => {
  const r = run('node', [join('tools', 'verify', 'verify-log-redaction.mjs')]);
  const out = (r.stdout || '') + (r.stderr || '');
  const sec = out.includes('=== 16.') ? out.split('=== 16.').pop() : '';
  return { code: r.status, out, sec };
};

const fails = (sec) => sec.split('\n').filter((l) => l.includes('FAIL')).map((l) => l.trim());

console.log('=== 基线：副本必须能构建，且第 16 节全绿 ===');
buildCopy();
let b = build();
check('副本构建成功（★ 这条不过，后面所有"变红"都是假通过）', b.code === 0);
if (b.code !== 0) {
  console.log((b.out || '').split('\n').slice(-12).map((l) => '     │ ' + l).join('\n'));
  rmSync(COPY, { recursive: true, force: true });
  process.exit(1);
}
let g = gate();
check('基线：第 16 节全绿', g.code === 0, fails(g.sec).join(' / ').slice(0, 110));

// 副本里的日志文件
const LOG_PATH = join(COPY, LOG_REL);
const LOG_ORIGINAL = readFileSync(LOG_PATH, 'utf8');

/** 在原文件上做一次替换（锚点必须恰好命中1次），返回是否成功。 */
function pokeInPlace(oldStr, newStr) {
  const crlf = LOG_ORIGINAL.includes('\r\n');
  const n = LOG_ORIGINAL.replace(/\r\n/g, '\n');
  if (n.split(oldStr).length - 1 !== 1) return false;
  const out = n.replace(oldStr, newStr);
  writeFileSync(LOG_PATH, crlf ? out.replace(/\n/g, '\r\n') : out, 'utf8');
  return true;
}

const restore = () => writeFileSync(LOG_PATH, LOG_ORIGINAL, 'utf8');

console.log('\n=== 注入 ①：级别退回模块局部变量 ⇒ 摇树删掉 ===');
const OLD_LEVEL = `export function setLogLevel(level: LogLevel): void {
  globalThis.__qlLogLevel = level;
}`;
const NEW_LEVEL = `let currentLevelFallback: LogLevel = 'info';
export function setLogLevel(level: LogLevel): void {
  currentLevelFallback = level;
}`;
if (!pokeInPlace(OLD_LEVEL, NEW_LEVEL)) {
  check('注入 ① 的锚点没命中', false);
} else {
  build();
  g = gate();
  check('注入 ① ⇒ 判据变红（且理由指向"产物里没有"）', g.code !== 0,
    fails(g.sec).find((l) => l.includes('产物') || l.includes('globalThis'))?.slice(0, 100) ?? '');
  restore();
}

console.log('\n=== 注入 ②：`log()` 不再经 `shouldLog()` 现读 ===');
if (!pokeInPlace('  if (!shouldLog(level)) return;',
  "  if (LEVEL_ORDER[level] < LEVEL_ORDER['info']) return;")) {
  check('注入 ② 的锚点没命中', false);
} else {
  build();
  g = gate();
  check('注入 ② ⇒ 判据变红（改级别要重载才生效）', g.code !== 0,
    fails(g.sec)[0]?.slice(0, 100) ?? '');
  restore();
}

console.log('\n=== 注入 ③：删掉 dist/ ⇒ 前提必须红，不许静默跳过 ===');
rmSync(join(COPY, 'dist'), { recursive: true, force: true });
g = gate();
check('dist/ 不在 ⇒ 前提红（不是静默绿）', g.code !== 0, fails(g.sec)[0]?.slice(0, 100) ?? '');

console.log('\n=== 清理 ===');
rmSync(COPY, { recursive: true, force: true });
check('副本已删除（真实源码与 dist 全程未改）', !existsSync(COPY));

const bad = results.filter((r) => !r).length;
console.log(`\nRESULT: ${results.length - bad}/${results.length} 反证通过`);
if (bad) {
  console.log('失败项见上面的 FAIL 行。');
  process.exit(1);
}
console.log('（① 摇树删掉级别存储 ⇒ 红；② 不现读 ⇒ 红；③ 没有 dist ⇒ 前提红）');

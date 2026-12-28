// 日志级别判据的反证
import { execFile } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const HERE = dirname(fileURLToPath(import.meta.url));
// 仓库根（上两层）
const ROOT = resolve(HERE, '..', '..');
const TMP = join(ROOT, 'tmp');
const BASE = join(TMP, 'falsify-loglevel');
const LOG_REL = join('packages', 'extension', 'src', 'shared', 'log.ts');
const runFile = promisify(execFile);

const results = [];
const check = (name, ok, extra = '') => {
  results.push(ok);
  console.log(`  ${ok ? 'OK  ' : 'FAIL'} ${name}${extra ? '  ' + extra : ''}`);
};

// 建可构建副本（每个反证各一份，避免互相覆盖源码/dist）
function buildCopy(dest) {
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(dest, { recursive: true });
  for (const d of ['packages', 'tools', 'scripts', 'assets']) {
    cpSync(join(ROOT, d), join(dest, d), {
      recursive: true,
      filter: (src) => !src.includes('node_modules') && !src.includes('__pycache__'),
    });
  }
  const tsconfig = join(ROOT, 'tsconfig.json');
  if (existsSync(tsconfig)) cpSync(tsconfig, join(dest, 'tsconfig.json'));
  cpSync(join(ROOT, 'package.json'), join(dest, 'package.json'));
  try {
    symlinkSync(join(ROOT, 'node_modules'), join(dest, 'node_modules'), 'junction');
  } catch (e) {
    console.error(`无法为副本建 node_modules 链接：${e.message}`);
    console.error('（Windows 上需要"开发者模式"或管理员权限；这一步失败则本反证器无法运行）');
    process.exit(2);
  }
}

const run = async (dir, cmd, args) => {
  try {
    const { stdout, stderr } = await runFile(cmd, args, {
      cwd: dir, encoding: 'utf8', shell: process.platform === 'win32', maxBuffer: 64 * 1024 * 1024,
    });
    return { status: 0, stdout, stderr };
  } catch (e) {
    return { status: typeof e.code === 'number' ? e.code : 1, stdout: e.stdout ?? '', stderr: e.stderr ?? '' };
  }
};

const build = async (dir) => {
  try {
    const { stdout, stderr } = await runFile(process.execPath, ['scripts/build.mjs'], {
      cwd: dir, encoding: 'utf8', shell: true, maxBuffer: 64 * 1024 * 1024,
    });
    return { code: 0, out: (stdout || '') + (stderr || '') };
  } catch (e) {
    return { code: typeof e.code === 'number' ? e.code : 1, out: (e.stdout ?? '') + (e.stderr ?? '') };
  }
};

const gate = async (dir) => {
  const r = await run(dir, 'node', [join('tools', 'verify', 'verify-log-redaction.mjs')]);
  const out = (r.stdout || '') + (r.stderr || '');
  const sec = out.includes('=== 16.') ? out.split('=== 16.').pop() : '';
  return { code: r.status, out, sec };
};

const fails = (sec) => sec.split('\n').filter((l) => l.includes('FAIL')).map((l) => l.trim());

const CASE_DIRS = [1, 2, 3].map((i) => join(TMP, `falsify-loglevel-case-${i}`));
const LOG_PATH = (dir) => join(dir, LOG_REL);

/** 在指定副本的原文件上做一次替换（锚点必须恰好命中1次），返回是否成功。 */
function pokeInPlace(dir, oldStr, newStr) {
  const p = LOG_PATH(dir);
  const original = readFileSync(p, 'utf8');
  const crlf = original.includes('\r\n');
  const n = original.replace(/\r\n/g, '\n');
  if (n.split(oldStr).length - 1 !== 1) return false;
  const out = n.replace(oldStr, newStr);
  writeFileSync(p, crlf ? out.replace(/\n/g, '\r\n') : out, 'utf8');
  return true;
}

const OLD_LEVEL = `export function setLogLevel(level: LogLevel): void {
  globalThis.__qlLogLevel = level;
}`;
const NEW_LEVEL = `let currentLevelFallback: LogLevel = 'info';
export function setLogLevel(level: LogLevel): void {
  currentLevelFallback = level;
}`;

console.log('=== 基线：副本必须能构建，且第 16 节全绿 ===');
buildCopy(BASE);
const baseBuild = await build(BASE);
check('副本构建成功（★ 这条不过，后面所有"变红"都是假通过）', baseBuild.code === 0);
if (baseBuild.code !== 0) {
  console.log((baseBuild.out || '').split('\n').slice(-12).map((l) => '     │ ' + l).join('\n'));
  rmSync(BASE, { recursive: true, force: true });
  process.exit(1);
}
const baseGate = await gate(BASE);
check('基线：第 16 节全绿', baseGate.code === 0, fails(baseGate.sec).join(' / ').slice(0, 110));

// 三个注入在各自副本并行：①②各自重新构建，③删掉 dist 验证前提红。
const prepareCase = (idx, oldStr, newStr) => {
  buildCopy(CASE_DIRS[idx]);
  const ok = pokeInPlace(CASE_DIRS[idx], oldStr, newStr);
  return ok;
};

const prep1 = prepareCase(0, OLD_LEVEL, NEW_LEVEL);
const prep2 = prepareCase(1, '  if (!shouldLog(level)) return;',
  "  if (LEVEL_ORDER[level] < LEVEL_ORDER['info']) return;");
buildCopy(CASE_DIRS[2]);
rmSync(join(CASE_DIRS[2], 'dist'), { recursive: true, force: true });

const [g1, g2, g3] = await Promise.all([
  prep1 ? (async () => { await build(CASE_DIRS[0]); return gate(CASE_DIRS[0]); })() : null,
  prep2 ? (async () => { await build(CASE_DIRS[1]); return gate(CASE_DIRS[1]); })() : null,
  gate(CASE_DIRS[2]),
]);

console.log('\n=== 注入 ①：级别退回模块局部变量 ⇒ 摇树删掉 ===');
if (!prep1) {
  check('注入 ① 的锚点没命中', false);
} else {
  check('注入 ① ⇒ 判据变红（且理由指向"产物里没有"）', g1.code !== 0,
    fails(g1.sec).find((l) => l.includes('产物') || l.includes('globalThis'))?.slice(0, 100) ?? '');
}

console.log('\n=== 注入 ②：`log()` 不再经 `shouldLog()` 现读 ===');
if (!prep2) {
  check('注入 ② 的锚点没命中', false);
} else {
  check('注入 ② ⇒ 判据变红（改级别要重载才生效）', g2.code !== 0,
    fails(g2.sec)[0]?.slice(0, 100) ?? '');
}

console.log('\n=== 注入 ③：删掉 dist/ ⇒ 前提必须红，不许静默跳过 ===');
check('dist/ 不在 ⇒ 前提红（不是静默绿）', g3.code !== 0, fails(g3.sec)[0]?.slice(0, 100) ?? '');

console.log('\n=== 清理 ===');
for (const dir of [BASE, ...CASE_DIRS]) rmSync(dir, { recursive: true, force: true });
check('副本已删除（真实源码与 dist 全程未改）', !existsSync(BASE) && CASE_DIRS.every((d) => !existsSync(d)));

const bad = results.filter((r) => !r).length;
console.log(`\nRESULT: ${results.length - bad}/${results.length} 反证通过`);
if (bad) {
  console.log('失败项见上面的 FAIL 行。');
  process.exit(1);
}
console.log('（① 摇树删掉级别存储 ⇒ 红；② 不现读 ⇒ 红；③ 没有 dist ⇒ 前提红）');

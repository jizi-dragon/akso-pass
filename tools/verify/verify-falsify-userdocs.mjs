// 用户文档判据的反证
import { readFileSync, writeFileSync, copyFileSync, unlinkSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..', '..');
const MANUAL = join(ROOT, 'docs', 'USER-MANUAL.md');
const CHECK = join(HERE, 'verify-user-docs.mjs');

const BACKUP = `${MANUAL}.falsify-bak`;
copyFileSync(MANUAL, BACKUP);
const ORIGINAL = readFileSync(MANUAL, 'utf8');

function checkPasses() {
  const r = spawnSync(process.execPath, [CHECK], { encoding: 'utf8', cwd: ROOT });
  return { pass: r.status === 0, out: (r.stdout || '') + (r.stderr || '') };
}

/** 五处真缺陷（锚点是当前手册里的原句，替换成修复前/旧功能时期的原文） */
const CASES = [
  {
    name: '① §2.3 密码字段又说「AES-GCM 加密保存在本机，不上传任何服务器」',
    find: '4. **密码**：登录该系统用的密码。密码上传云端账号库（服务端加密），**本机不留口令**，本机只保存账号结构。',
    repl: '4. **密码**：密码以 **AES-GCM 加密保存在本机**，不上传任何服务器。',
  },
  {
    name: '② §十三 又说「密码 AES-GCM 加密存放本机，任何服务器都拿不到」',
    find: '- **平台密码只存云端**：密码上传云端账号库，由服务端用 Fernet 加密保存；**本机不留口令**，本机只保存账号列表等元数据。',
    repl: '- **平台密码存本机**：账号与平台口令存在**本机**，密码用 AES-GCM 加密存放本机，任何服务器（包括扩展作者）都拿不到。',
  },
  {
    name: '③ §十二 又说数据只在本机、备份文件等效密码本（内含解密种子）',
    find: '账号、站点、盒子都以云端为准；本机只是缓存。换一台电脑安装扩展、登录同一个云端账号，数据会自动回来。',
    repl: '账号、站点、盒子都存在本机浏览器配置里。**备份文件等效密码本**（内含解密种子），换机请走「导出数据 → 新机导入数据」。',
  },
  {
    name: '④ §十二 又把「同步数据」写成已移除的导出数据入口（含加密密码）',
    find: '1. **同步数据**：从云端重新拉取账号、站点、盒子；换电脑或在云端改过数据后点一下。',
    repl: '1. **导出数据**：把当前的**授权站点、全部账号（含加密密码）、盒子配置**导出到文件；导入数据可恢复。',
  },
  {
    name: '⑤ Q9 又教「换机走导出→导入」且说数据在本机',
    find: '在。登录同一个云端账号即可同步，账号、站点、盒子和口令都从云端恢复。',
    repl: '账号与加密密码存在**本机浏览器配置**里，不随浏览器账号同步。换机请走「导出数据 → 新机导入数据」（见 4.3）。',
  },
];

const results = [];
console.log('=== 基线（未改动）：判据必须通过 ===');
const base = checkPasses();
console.log(`  ${base.pass ? 'OK  ' : 'FAIL'} 基线${base.pass ? '通过' : '不通过 —— 先修判据本身'}`);
if (!base.pass) results.push(false);

try {
  for (const c of CASES) {
    const mutated = ORIGINAL.replace(c.find, c.repl);
    if (mutated === ORIGINAL) {
      console.log(`\n=== ${c.name} ===`);
      console.log('  SKIP  锚点没匹配上 —— 这条反证**没验到东西**（源码变了？）');
      results.push(false);
      continue;
    }
    writeFileSync(MANUAL, mutated, 'utf8');
    const { pass, out } = checkPasses();
    const ok = !pass;
    results.push(ok);
    console.log(`\n=== ${c.name} ===`);
    console.log(`  ${ok ? 'OK  ' : 'FAIL'} ${ok ? '如期变红 —— 反证有效' : '★ 缺陷版下仍然绿 ⇒ 这条验收是空断言！'}`);
    if (!ok) console.log(out.split('\n').slice(-6).map((l) => `      ${l}`).join('\n'));
    writeFileSync(MANUAL, ORIGINAL, 'utf8'); // 立刻还原
  }
} finally {
  writeFileSync(MANUAL, ORIGINAL, 'utf8');
  try { unlinkSync(BACKUP); } catch { /* 已删 */ }
}

console.log('\n=== 还原核对 ===');
const restored = readFileSync(MANUAL, 'utf8') === ORIGINAL;
console.log(`  ${restored ? 'OK  ' : 'FAIL'} USER-MANUAL.md 已还原（逐字节）`);
const after = checkPasses();
console.log(`  ${after.pass ? 'OK  ' : 'FAIL'} 判据恢复全绿`);

const passed = results.filter(Boolean).length;
console.log(`\nRESULT: ${passed}/${results.length} 反证通过`
  + `${restored && after.pass ? '（验收有效且已还原）' : '（★ 还原或基线有问题）'}`);

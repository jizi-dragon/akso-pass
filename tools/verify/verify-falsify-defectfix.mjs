// 缺陷判据的反证
import { execFile } from 'node:child_process';
import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const TMP = path.join(ROOT, 'tmp');
const COPY = path.join(TMP, 'falsify-defectfix');
const dirStore = new AsyncLocalStorage();
const runFile = promisify(execFile);

let bad = 0;
const ok = (m) => console.log(`  ✓ ${m}`);
const fail = (m) => { console.log(`  ✗ ${m}`); bad++; };

// 复制可运行副本
function buildCopy(dest = COPY) {
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });
  for (const rel of ['packages/extension/src', 'tools/verify']) {
    fs.mkdirSync(path.join(dest, path.dirname(rel)), { recursive: true });
    fs.cpSync(path.join(ROOT, rel), path.join(dest, rel), { recursive: true });
  }
  fs.mkdirSync(path.join(dest, 'packages', 'extension', 'src'), { recursive: true });
}

// 注入修复前写法
function poke(rel, from, to) {
  const p = path.join(dirStore.getStore() || COPY, rel);
  //   "锚点没命中"，读起来像判据脚本写错了，实际是行尾差异。
  const src = fs.readFileSync(p, 'utf8');
  const crlf = src.includes('\r\n');
  const norm = (s) => s.replace(/\r\n/g, '\n');
  const srcN = norm(src);
  const fromN = norm(from);
  //   "这条断言是恒真的"。实测已因此误判两次（D 与 F）。
  //   ⇒ 数一下出现次数，不是 1 就明确失败。
  const hits = srcN.split(fromN).length - 1;
  if (hits !== 1) {
    console.log(`      （锚点命中 ${hits} 次，应为 1 —— ${rel}）`);
    return false;
  }
  const outN = srcN.replace(fromN, norm(to));
  fs.writeFileSync(p, crlf ? outN.replace(/\n/g, '\r\n') : outN, 'utf8');
  return true;
}

/** 取出"某一节"的输出（从该节标题到下一个`===`标题） */
function sectionOf(out, heading) {
  const at = out.indexOf(heading);
  if (at < 0) {
    return null;
  }
  const rest = out.slice(at + heading.length);
  const nextAt = rest.indexOf('\n=== ');
  return nextAt < 0 ? rest : rest.slice(0, nextAt);
}

/** 跑副本里的判据，返回 { code, out } */
async function runVerifier(dir = COPY) {
  try {
    const { stdout, stderr } = await runFile(process.execPath,
      [path.join(dir, 'tools', 'verify', 'verify-defectfix.mjs')],
      { encoding: 'utf8', cwd: dir, maxBuffer: 16 * 1024 * 1024 });
    return { code: 0, out: `${stdout}${stderr}` };
  } catch (e) {
    return { code: typeof e.code === 'number' ? e.code : 1, out: `${e.stdout ?? ''}${e.stderr ?? ''}` };
  }
}

// 八个反证用例
const CASES = [
  {
    name: 'A. 把 `reused` 改回字面量 false',
    section: '=== A.',
    file: 'packages/extension/src/background/core/parallel-session.ts',
    probe: 'reused: false',
    apply: () => poke('packages/extension/src/background/core/parallel-session.ts',
      'return { tabId, reused: reused };', 'return { tabId, reused: false };'),
  },
  {
    name: 'B. 拆掉凭据的来源域校验（改回"只认 tab"的旧分支）',
    section: '=== B.',
    file: 'packages/extension/src/background/service-worker.ts',
    probe: 'boundHostOf',
    apply: () => poke('packages/extension/src/background/service-worker.ts',
      `    const boundHost = parallelSession.boundHostOf(tabId);
    const boundHostBare = boundHost ? hostNoPortOf(boundHost) : undefined;
    const senderHost = originHostOf(sender.origin ?? sender.url);
    if (!boundHostBare || senderHost !== boundHostBare) {`,
      `    if (false) {`),
  },
  {
    name: 'C. 叛逃清扫改回补丁版 indexedDB.databases()',
    section: '=== C.',
    file: 'packages/extension/src/content/shield-main.ts',
    probe: 'indexedDB.databases(',
    apply: () => poke('packages/extension/src/content/shield-main.ts',
      'const dbs = (await rawIdbDatabases.call(rawIdbFactory)) ?? [];',
      'const dbs = (await indexedDB.databases()) ?? [];'),
  },
  {
    name: 'D. 把"在数据源处"注回一条用户可见文案',
    section: '=== D.',
    file: 'packages/extension/src/background/core/cloud-store.ts',
    probe: '在数据源处',
    apply: () => poke('packages/extension/src/background/core/cloud-store.ts',
      "throw new Error('云端未授权：请先在管理页点「重新登录」登录云端账号库');",
      "throw new Error('云端未授权：请先在数据源处登录云端账号库');"),
  },
  {
    name: 'E. 拿掉旧名单清理的守卫 + 在 loadSites 里直接写盘',
    section: '=== E.',
    file: 'packages/extension/src/ui/parallel/parallel.ts',
    probe: 'purgeLegacyHostLists',
    apply: () => {
      //   "锚点没命中"，而真实原因是**它自己没把结果传出来**。
      const a = poke('packages/extension/src/ui/parallel/parallel.ts',
        `  if (!stale.length) {
    return;
  }
  await chrome.storage.local.remove(stale);`,
        '  await chrome.storage.local.remove(stale);');
      const b = poke('packages/extension/src/ui/parallel/parallel.ts',
        '  await purgeLegacyHostLists();',
        "  await chrome.storage.local.set({ 'ql:probe': 1 });\n  await purgeLegacyHostLists();");
      return a && b;
    },
  },
  {
    name: 'F. 把 send() 改回裸 resolve（不读 lastError / 不合成失败）',
    section: '=== F.',
    file: 'packages/extension/src/ui/send.ts',
    probe: 'chrome.runtime.lastError',
    //   判据照样绿，于是"没变红"被误读成"判据恒真"。
    apply: () => poke('packages/extension/src/ui/send.ts',
      'export function send(req: RuntimeRequest, timeoutMs: number = SEND_TIMEOUT_MS): Promise<RuntimeResponse> {',
      `export function send(req: RuntimeRequest, _timeoutMs: number = SEND_TIMEOUT_MS): Promise<RuntimeResponse> {
  // @ts-expect-error 反证注入：修复前的实现就是这一行
  return new Promise((resolve) => { chrome.runtime.sendMessage(req, resolve); });
}
function sendFixedBody(req: RuntimeRequest, timeoutMs: number = SEND_TIMEOUT_MS): Promise<RuntimeResponse> {`),
  },
  {
    name: 'G. 站点地址改回「不校验 host 就直接发云端」',
    section: '=== I.',
    file: 'packages/extension/src/ui/parallel/parallel.ts',
    probe: 'siteHostError',
    // 修复前的写法就是 `const host = parsed.host; if (!host) { … }` —— 中文名照样放行。
    apply: () => poke('packages/extension/src/ui/parallel/parallel.ts',
      '  const invalid = siteHostError(rawHost);',
      '  const invalid = null as string | null; // 反证注入：修复前没有 host 校验'),
  },
  {
    name: 'H. 站点提交改回不发协议（http 站点在云端被记成 https）',
    section: '=== I.',
    file: 'packages/extension/src/ui/parallel/parallel.ts',
    probe: 'scheme: parsed.scheme',
    apply: () => poke('packages/extension/src/ui/parallel/parallel.ts',
      '      scheme: parsed.scheme ?? (await readSchemeHint(host)),',
      '      // 反证注入：修复前这里没有 scheme'),
  },
];

console.log('=== 建立副本 ===');
buildCopy();
ok(`副本已建：${path.relative(ROOT, COPY)}`);

console.log('\n=== 基线：未注入任何缺陷时判据必须是绿的 ===');
{
  const { code, out } = await runVerifier();
  if (code === 0) {
    ok('基线绿（RESULT: OK）');
  } else {
    fail(`基线就红了 —— 后续反证无意义。输出：\n${out.trim().split('\n').slice(-12).join('\n')}`);
  }
}

console.log('\n=== 逐个注入"修复前"的写法：判据必须变红，且红在对的那一节 ===');
const caseDirs = CASES.map((_, i) => path.join(TMP, `falsify-defectfix-case-${i}`));
const outcomes = await Promise.all(CASES.map((c, i) => dirStore.run(caseDirs[i], async () => {
  buildCopy(caseDirs[i]);
  const applied = c.apply();
  const result = applied ? await runVerifier(caseDirs[i]) : null;
  return { applied, result };
})));
for (let i = 0; i < CASES.length; i += 1) {
  const c = CASES[i];
  const { applied, result } = outcomes[i];
  if (!applied) {
    fail(`${c.name} —— **锚点没命中**（判据脚本里的 poke 目标与源码不符，先修判据）`);
    continue;
  }
  const { code, out } = result;
  if (code === 0) {
    // ★ 诊断：把注入后的关键文件、以及判据对它的实际解读打出来。
    //   "判据恒真"与"注入根本没落地"在只看结论时长得一模一样。
    try {
      const p = path.join(caseDirs[i], c.file);
      const src = fs.readFileSync(p, 'utf8');
      const stripped = src.replace(/\/\*[\s\S]*?\*\//g, ' ')
        .replace(/^[ \t]*\/\/.*$/gm, ' ');
      console.log(`      （诊断）注入后仍含 "${c.probe}"：原文 ${src.includes(c.probe)}，`
        + `剥注释后 ${stripped.includes(c.probe)}`);
    } catch { /* 诊断失败不影响结论 */ }
    fail(`${c.name} —— 判据**没有变红**：这条断言是恒真的，它没在验任何东西`);
    continue;
  }
  // 反证必须红在对应小节
  const after = sectionOf(out, c.section);
  if (after === null) {
    fail(`${c.name} —— 判据红了，但**不是在这一节**（找不到 ${c.section}）`);
  } else if (!after.includes('✗')) {
    fail(`${c.name} —— 判据红了，但 ${c.section} 这一节里没有 ✗（红在别处）`);
  } else {
    const line = after.split('\n').find((l) => l.includes('✗'))?.trim() ?? '';
    ok(`${c.name} ⇒ 变红：${line.slice(0, 96)}`);
  }
}

console.log('\n=== 清理副本 ===');
for (const dir of [COPY, ...caseDirs]) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
ok('副本已删除（真实工作区**从未被改动**）');

console.log(`\n${bad === 0 ? 'RESULT: OK（反证有效且已还原）' : `RESULT: ${bad} 处不符`}`);
process.exit(bad === 0 ? 0 : 1);

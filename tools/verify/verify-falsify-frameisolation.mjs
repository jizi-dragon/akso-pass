// 帧隔离判据的反证
import { execFile } from 'node:child_process';
import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const COPY = path.join(ROOT, 'tmp', 'falsify-frameisolation');
const TMP = path.join(ROOT, 'tmp');
const dirStore = new AsyncLocalStorage();
const runFile = promisify(execFile);

let bad = 0;
const ok = (m) => console.log(`  ✓ ${m}`);
const fail = (m) => {
  console.log(`  ✗ ${m}`);
  bad++;
};

// 复制只读判据副本
function buildCopy(dest = COPY) {
  fs.rmSync(dest, { recursive: true, force: true });
  for (const rel of ['packages/extension/src', 'tools/verify']) {
    fs.mkdirSync(path.join(dest, path.dirname(rel)), { recursive: true });
    fs.cpSync(path.join(ROOT, rel), path.join(dest, rel), { recursive: true });
  }
}

// 注入修复前写法
function poke(rel, from, to) {
  const p = path.join(dirStore.getStore() || COPY, rel);
  // 读文件（CRLF 安全）
  const src = fs.readFileSync(p, 'utf8');
  const crlf = src.includes('\r\n');
  const norm = (s) => s.replace(/\r\n/g, '\n');
  const srcN = norm(src);
  const fromN = norm(from);
  const hits = srcN.split(fromN).length - 1;
  if (hits !== 1) {
    console.log(`      （锚点命中 ${hits} 次，应为 1 —— ${rel}）`);
    return false;
  }
  const outN = srcN.replace(fromN, norm(to));
  fs.writeFileSync(p, crlf ? outN.replace(/\n/g, '\r\n') : outN, 'utf8');
  return true;
}

/** 取出某一节的输出（从该节标题到下一个 `=== ` 标题） */
function sectionOf(out, heading) {
  const at = out.indexOf(heading);
  if (at < 0) return null;
  const rest = out.slice(at + heading.length);
  const nextAt = rest.indexOf('\n=== ');
  return nextAt < 0 ? rest : rest.slice(0, nextAt);
}

async function runVerifier(dir = COPY) {
  try {
    const { stdout, stderr } = await runFile(process.execPath,
      [path.join(dir, 'tools', 'verify', 'verify-frameisolation.mjs')],
      { encoding: 'utf8', cwd: dir, maxBuffer: 16 * 1024 * 1024 });
    return { code: 0, out: `${stdout}${stderr}` };
  } catch (e) {
    return { code: typeof e.code === 'number' ? e.code : 1, out: `${e.stdout ?? ''}${e.stderr ?? ''}` };
  }
}

/* ── 九个反证 ── */
const CASES = [
  {
    name: 'A. 把 bind 改回"广播到所有 frame"',
    section: '=== A.',
    file: 'packages/extension/src/background/core/parallel-session.ts',
    apply: () => poke(
      'packages/extension/src/background/core/parallel-session.ts',
      `      { type: CONTENT_MESSAGE.bridgeDown, payload },
      { frameId: 0 },`,
      '      { type: CONTENT_MESSAGE.bridgeDown, payload },',
    ),
  },
  {
    name: 'B. 拆掉 hello 的来源归属校验',
    section: '=== B.',
    file: 'packages/extension/src/background/core/parallel-session.ts',
    //   两道都拆会连带 C 变化，反证就不再是"只动一处"。
    apply: () => poke(
      'packages/extension/src/background/core/parallel-session.ts',
      '          if (!senderMatchesBinding(sender, binding)) {',
      '          if (false) {',
    ),
  },
  {
    name: 'D. 导航护栏不再看归属',
    section: '=== D.',
    file: 'packages/extension/src/background/core/parallel-session.ts',
    apply: () => poke(
      'packages/extension/src/background/core/parallel-session.ts',
      '    if (!ownedBy(url, binding.host)) {',
      '    if (false) {',
    ),
  },
  {
    name: 'E. 删掉 DNR 的 initiatorDomains',
    section: '=== E.',
    file: 'packages/extension/src/background/core/tab-rules.ts',
    apply: () => poke(
      'packages/extension/src/background/core/tab-rules.ts',
      '      initiatorDomains: [hostNoPortOf(host)],\n',
      '',
    ),
  },
  {
    name: 'F. hasHostAccess 的 catch 改回 fail-open',
    section: '=== F.',
    file: 'packages/extension/src/background/core/cloud-store.ts',
    apply: () => poke(
      'packages/extension/src/background/core/cloud-store.ts',
      `  try {
    return await chrome.permissions.contains({ origins: [pattern] });
  } catch {
    return false;
  }`,
      `  try {
    return await chrome.permissions.contains({ origins: [pattern] });
  } catch {
    return true;
  }`,
    ),
  },
  {
    name: 'G. 回放侧不再校验 Cookie 形状',
    section: '=== G.',
    file: 'packages/extension/src/background/core/parallel-session.ts',
    apply: () => poke(
      'packages/extension/src/background/core/parallel-session.ts',
      '.filter((c) => !IDENTITY_COOKIE_BLACKLIST.has(c.name) && saneCookiePair(c.name, c.value))',
      '.filter((c) => !IDENTITY_COOKIE_BLACKLIST.has(c.name))',
    ),
  },
  {
    name: 'H. 删掉裸 JWT 打码规则',
    section: '=== H.',
    file: 'packages/extension/src/shared/redact.ts',
    //   只改名会因为注释残留而假绿。
    apply: () => poke(
      'packages/extension/src/shared/redact.ts',
      "  { name: '裸 JWT', re: /\\beyJ[A-Za-z0-9_-]{8,}\\.[A-Za-z0-9_-]{8,}\\.[A-Za-z0-9_-]*/g, to: REDACTED },\n",
      '',
    ),
  },
  {
    name: 'I. handleBind 不再校验当前 frame 的 host',
    section: '=== I.',
    file: 'packages/extension/src/content/shield-main.ts',
    apply: () => poke(
      'packages/extension/src/content/shield-main.ts',
      "    if (!locationMatchesHost(siteHost ?? '')) {",
      '    if (false) {',
    ),
  },
  {
    name: 'J. 去掉 AUTH 规则的 https 限定',
    section: '=== J.',
    file: 'packages/extension/src/background/core/tab-rules.ts',
    apply: () => poke(
      'packages/extension/src/background/core/tab-rules.ts',
      "      ...(scheme === 'https' ? { regexFilter: '^https://' } : {}),\n",
      '',
    ),
  },
  {
    name: 'K. 去掉 Cookie 子资源规则的 initiatorDomains',
    section: '=== K.',
    file: 'packages/extension/src/background/core/tab-rules.ts',
    apply: () => poke(
      'packages/extension/src/background/core/tab-rules.ts',
      "      ...(kind === 'sub' ? { initiatorDomains: [hostNoPortOf(host)] } : {}),\n",
      '',
    ),
  },
  {
    name: 'L. 兜底资源类型漏掉 ping',
    section: '=== K.',
    file: 'packages/extension/src/background/core/tab-rules.ts',
    apply: () => poke(
      'packages/extension/src/background/core/tab-rules.ts',
      "  'ping',\n",
      '',
    ),
  },
  {
    name: 'M. 去掉 Cookie 回放的 https 限定',
    section: '=== K.',
    file: 'packages/extension/src/background/core/tab-rules.ts',
    apply: () => poke(
      'packages/extension/src/background/core/tab-rules.ts',
      "      ...(kind !== 'strip' && scheme === 'https' ? { regexFilter: '^https://' } : {}),\n",
      '',
    ),
  },
  {
    name: 'N. scheme 翻转不再重建回放规则',
    section: '=== K.',
    file: 'packages/extension/src/background/core/tab-rules.ts',
    apply: () => poke(
      'packages/extension/src/background/core/tab-rules.ts',
      '      || meta.cookieScheme !== scheme\n',
      '',
    ),
  },
];

console.log('=== 建立副本 ===');
buildCopy();
ok(`副本已建：${path.relative(ROOT, COPY)}`);

console.log('\n=== 基线：未注入时判据必须绿 ===');
{
  const { code, out } = await runVerifier();
  if (code === 0) {
    ok('基线绿（RESULT: OK）');
  } else {
    fail(`基线就红了 —— 后续反证无意义。输出：\n${out.trim().split('\n').slice(-12).join('\n')}`);
  }
}

console.log('\n=== 逐个注入"修复前"的写法：判据必须变红，且红在对的一节 ===');
const caseDirs = CASES.map((_, i) => path.join(TMP, `falsify-frameisolation-case-${i}`));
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
    fail(`${c.name} —— 判据**没有变红**：这条断言是恒真的，它没在验任何东西`);
    continue;
  }
  const section = sectionOf(out, c.section);
  if (section === null) {
    fail(`${c.name} —— 判据红了，但**不是在这一节**（找不到 ${c.section}）`);
  } else if (!section.includes('✗')) {
    fail(`${c.name} —— 判据红了，但 ${c.section} 这一节里没有 ✗（红在别处）`);
  } else {
    const line = section.split('\n').find((l) => l.includes('✗'))?.trim() ?? '';
    ok(`${c.name} ⇒ 变红：${line.slice(0, 96)}`);
  }
}

console.log('\n=== 清理副本 ===');
for (const dir of [COPY, ...caseDirs]) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
ok('副本已删除（真实工作区**从未被改动**）');

console.log(`\n${bad === 0 ? 'RESULT: OK（反证有效且已还原）' : `RESULT: ${bad} 处不符`}`);
process.exit(bad === 0 ? 0 : 1);

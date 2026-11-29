// 取证通道打码判据

import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
// 仓库根（上两层）
const ROOT = resolve(HERE, '..', '..');
const SRC = join(ROOT, 'packages', 'extension', 'src');

const results = [];
function check(label, ok, detail = '') {
  results.push(ok);
  console.log(`  ${ok ? 'OK  ' : 'FAIL'} ${label}${detail ? `  ${detail}` : ''}`);
}

// storage 桩
const store = {};
const chromeStub = {
  storage: {
    local: {
      get: async (key) => (key in store ? { [key]: store[key] } : {}),
      set: async (obj) => { Object.assign(store, obj); },
    },
  },
};

// 加载 esbuild
const esbuild = await import('esbuild');
// 打被测模块的 bundle
const bundle = await esbuild.build({
  stdin: {
    contents: [
      "export * from './parallel-session';",
      "export { ringIdle } from './ring-write';",
    ].join('\n'),
    resolveDir: join(SRC, 'background', 'core'),
    sourcefile: 'verify-entry.ts',
    loader: 'ts',
  },
  bundle: true,
  write: false,
  format: 'iife',
  globalName: '__qlPs',
  target: 'chrome110',
  platform: 'browser',
  logLevel: 'silent',
});
const code = bundle.outputFiles[0].text;

// 取 bundle 导出
const mod = new Function('chrome', `${code}\nreturn __qlPs;`)(chromeStub);
const { forensics } = mod;
// 取 ringIdle 导出
const { ringIdle } = mod;

check('模块能在最小 chrome 桩下求值', typeof forensics === 'function',
  typeof forensics === 'function' ? '' : `拿到的是 ${typeof forensics}`);

console.log('\n=== 1. 凭据落盘必须被打掉（漏了就是明文进诊断包）===');
{
  const SECRET = 'Liyulong0901';
  const TOKEN = 'eyJhbGciOiJIUzI1NiJ9.payload.sig';
  await forensics('autoLogin', {
    tabId: 42,
    password: SECRET,
    username: 'alice@example.com',
    accessToken: TOKEN,
    nested: { userPassword: SECRET, note: 'keep-me' },
    attempts: 3,
    reason: 'fields-reset',
    // 值里嵌着凭据的字符串，走另一条规则（值的形状）
    blob: `connect password=${SECRET} ok`,
  });
  await ringIdle();

  const raw = JSON.stringify(store['ql:forensics'] ?? []);
  check('`password` 字段未落盘原文', !raw.includes(SECRET), raw.includes(SECRET) ? '★ 泄露' : '');
  check('`accessToken`（复合键名）未落盘原文', !raw.includes(TOKEN), raw.includes(TOKEN) ? '★ 泄露' : '');
  check('嵌套对象里的 `userPassword` 也被打掉', !raw.includes(`"userPassword":"${SECRET}"`));
  check('字符串值里嵌的凭据被打掉', !raw.includes(`password=${SECRET}`) || raw.includes('«已打码»'));
  check('落盘里出现了打码占位符', raw.includes('«已打码»'));
}

console.log('\n=== 2. 正常字段必须保留（吞掉它们 = 诊断包失去价值）===');
{
  const raw = JSON.stringify(store['ql:forensics'] ?? []);
  check('事件名保留', raw.includes('autoLogin'));
  check('tabId 保留', raw.includes('42'));
  check('attempts 保留', raw.includes('"attempts":3'));
  check('reason 保留', raw.includes('fields-reset'));
  check('非敏感字符串保留', raw.includes('alice@example.com'));
  check('嵌套里的非敏感字段保留', raw.includes('keep-me'));
  check('结构没被压成一个字符串（仍是对象）',
    Array.isArray(store['ql:forensics']) && typeof store['ql:forensics'].at(-1) === 'object');
}

console.log('\n=== 3. 环形缓冲仍然工作（改打码不该改行为）===');
{
  for (let i = 0; i < 130; i++) await forensics('evt', { i });
  await ringIdle();
  const arr = store['ql:forensics'];
  check('环形上限 120 生效', arr.length === 120, `实际 ${arr.length}`);
  check('保留的是**最新**的那批（不是最旧的）', arr.at(-1).i === 129, `末条 i=${arr.at(-1)?.i}`);
}

console.log('\n=== 4. 结构：`forensics`/`diag` 的落盘点必须过打码 ===');
{
  const { readFileSync } = await import('node:fs');
  const ps = readFileSync(join(SRC, 'background', 'core', 'parallel-session.ts'), 'utf8');

  //
  // ★ 这一小段判据本身踩过**两个**坑，都值得留着：
  //      两条断言恒假（**假红**）。
  //      只截到 81 个字符。
  //
  //   且**找不到就判失败**，绝不静默返回空串。
  const bodyOf = (name) => {
    const head = new RegExp(
      `(?:^|\\n)\\s*(?:export\\s+)?(?:async\\s+)?function\\s+${name}\\s*\\(`,
    ).exec(ps);
    if (!head) return null;
    // 从签名开头扫到"参数表闭合的 `)` 之后的第一个 `{`"
    let depth = 0;
    let bodyStart = -1;
    for (let j = ps.indexOf('(', head.index); j < ps.length; j++) {
      const c = ps[j];
      if (c === '(') depth++;
      else if (c === ')') {
        depth--;
        if (depth === 0) {
          const brace = ps.indexOf('{', j);
          if (brace < 0) return null;
          bodyStart = brace;
          break;
        }
      }
    }
    if (bodyStart < 0) return null;
    let d = 0;
    for (let j = bodyStart; j < ps.length; j++) {
      if (ps[j] === '{') d++;
      else if (ps[j] === '}') { d--; if (d === 0) return ps.slice(bodyStart, j + 1); }
    }
    return null;
  };

  const fBody = bodyOf('forensics');
  const dBody = bodyOf('diag');
  check('能定位到 `forensics` 的函数体（判据自身的前提）', fBody !== null);
  check('能定位到 `diag` 的函数体（判据自身的前提）', dBody !== null);
  check('`forensics` 用了 redactDetail（对象级打码）', !!fBody && fBody.includes('redactDetail('));
  check('`forensics` 用了 redact（值形状打码）', !!fBody && fBody.includes('redact('));
  check('`diag` 用了 redact', !!dBody && dBody.includes('redact('));

  // 反向查裸写落点
  const suspicious = [];
  for (const key of ['ql:diag', 'ql:forensics']) {
    const re = new RegExp(`local\\.set\\(\\{[^}]*${key.replace(':', '\\:')}`, 'g');
    for (const m of ps.matchAll(re)) {
      const around = ps.slice(Math.max(0, m.index - 400), m.index + 200);
      if (!around.includes('redact')) suspicious.push(key);
    }
  }
  check('没有绕过打码的 storage.local 落盘点', suspicious.length === 0,
    suspicious.length ? `可疑：${[...new Set(suspicious)].join(', ')}` : '');
}

console.log('\n=== 5. 打码代码绝不能抛（抛异常会终止 MV3 的 worker）===');
{
  const circular = { name: 'x' }; circular.self = circular;
  let threw = null;
  try {
    await forensics('weird', {
      circular,
      big: 123n,
      fn: () => 1,
      sym: Symbol('s'),
      undef: undefined,
      nil: null,
      deep: { a: { b: { c: { d: 'password=oops12345' } } } },
    });
  } catch (e) { threw = e; }
  check('循环引用 / BigInt / 函数 / Symbol 都不抛', threw === null, threw ? String(threw) : '');
  await ringIdle();
  const raw = JSON.stringify(store['ql:forensics'].at(-1));
  check('深层的口令也打掉了', !raw.includes('oops12345'));
  check('循环引用被标注', raw.includes('[circular]'));
  check('BigInt 被安全串化', raw.includes('123n'));
}

// 通过断言数
const passed = results.filter(Boolean).length;
console.log(`\n=== 汇总：${passed}/${results.length} 通过 ===`);
if (passed !== results.length) {
  results.forEach((ok, i) => { if (!ok) console.log(`  第 ${i + 1} 项失败`); });
  process.exit(1);
}
console.log('RESULT: OK');

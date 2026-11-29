// 日志打码验收

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
// 仓库根（上两层）
const ROOT = resolve(HERE, '..', '..');
const SRC = join(ROOT, 'packages', 'extension', 'src');

// 它与真实构建用同一个编译器 ⇒ 验的就是将要发布的那份代码。
//
const esbuild = await import('esbuild');
const REDACT_TS = join(SRC, 'shared', 'redact.ts');
const LOG_TS = join(SRC, 'shared', 'log.ts');

const bundle = await esbuild.build({
  entryPoints: [LOG_TS],
  bundle: true,
  write: false,
  format: 'iife',
  globalName: '__qlLog',
  target: 'chrome110',
  platform: 'browser',
  logLevel: 'silent',
});
const code = bundle.outputFiles[0].text;
const mod = new Function(`${code}\nreturn __qlLog;`)();
const { redact, REDACTED, formatArgs, getLogger, setLogLevel, drain, clearBuffer } = mod;
void formatArgs; // 目前只用它做内部拼接，保留解构以便后续加用例

const results = [];
function check(label, ok, detail = '') {
  results.push(ok);
  console.log(`  ${ok ? 'OK  ' : 'FAIL'} ${label}${detail ? `  ${detail}` : ''}`);
}

console.log('\n=== 1. 必须被打掉的（漏了就是凭据外泄）===');
const SECRETS = [
  ['等号赋值', 'password=Liyulong0901', 'Liyulong0901'],
  ['冒号赋值', 'token: abcdef1234567890', 'abcdef1234567890'],
  ['大写键名', 'PASSWORD=hunter2xyz', 'hunter2xyz'],
  ['连字符键名', 'api-key=sk-abcdefghijklmn', 'sk-abcdefghijklmn'],
  ['下划线键名', 'private_key=secretvalue', 'secretvalue'],
  // ★ 下面几条是实测踩过的边界，都曾经**完全绕过**打码
  ['JSON 键名带引号', '"secret": "s3cr3t-value-here"', 's3cr3t-value-here'],
  ['整个 JSON 对象', '{"password": "p@ss", "token": "t0k3n9x"}', 'p@ss'],
  ['JSON 第二个键', '{"password": "p@ss", "token": "t0k3n9x"}', 't0k3n9x'],
  ['单引号包键名', "secret='x'", 'x'],
  ['Bearer 头', 'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.abc.def', 'eyJhbGciOiJIUzI1NiJ9'],
  ['Basic 头', 'Authorization: Basic dXNlcjpwYXNzd29yZA==', 'dXNlcjpwYXNzd29yZA'],
  ['设备流 device_code', 'GET /device-token?device_code=9f8e7d6c5b4a', '9f8e7d6c5b4a'],
  ['设备流 user_code', 'GET /approve?user_code=WXYZ-1234', 'WXYZ-1234'],
  ['Fernet 密钥', 'fernetKey = dGhpcy1pcy1hLWZha2UtMzJieXRlLWtleS1mb3ItdGVzdA==',
    'dGhpcy1pcy1hLWZha2UtMzJieXRlLWtleS1mb3ItdGVzdA=='],
  ['裸长十六进制', 'hash 8f14e45fceea167a5a36dedd4bea2543 end',
    '8f14e45fceea167a5a36dedd4bea2543'],
  ['平台的 encKey', 'encKey: 3c9909afec25354d551dae21590bb26e', '3c9909afec25354d551dae21590bb26e'],
  ['裸 JWT（无键名）', 'captured eyJhbGciOiJIUzI1NiJ9.eyJ1aWQiOjEsInUiOiJhbGljZSJ9.sig_part-1 end',
    'eyJhbGciOiJIUzI1NiJ9'],
];
for (const [label, sample, secret] of SECRETS) {
  const out = redact(sample);
  check(`${label}: ${sample.slice(0, 46)}`, !out.includes(secret), `-> ${out.slice(0, 58)}`);
}

{
  const out = redact('password="a"');
  check('单字符短口令（单独断言，避开占位符里的 a）',
    out === `password="${REDACTED}"`, `-> ${out}`);
}

console.log('\n=== 2. 不该被打掉的（过度匹配会让日志失去价值）===');
const KEEP = [
  'user@example.com',
  '115.231.78.4:44791',
  'GET /api/vault/snapshot HTTP/1.1 200 OK',
  'ql:auto-login',
  '账号 42 个，站点 7 个',
  '9f2c1b3a-4d5e-6f70-8192-a3b4c5d6e7f8',
  '2026-10-09 13:08:19.123',
  'status=active',
  'tabId=12345 frameId=0',
];
for (const sample of KEEP) {
  const out = redact(sample);
  check(`${sample.slice(0, 46)}`, out === sample, out === sample ? '' : `-> ${out}`);
}

console.log('\n=== 3. 幂等（Formatter / sink 可能被复用多层）===');
{
  const once = redact('password=abc12345');
  check('打两次与打一次相同', redact(once) === once, `${once} -> ${redact(once)}`);
}

console.log('\n=== 4. log() 的端到端（对象序列化 + 打码）===');
{
  clearBuffer();
  setLogLevel('debug');
  const captured = [];
  const realConsole = { ...console };
  for (const m of ['debug', 'info', 'warn', 'error']) console[m] = (...a) => captured.push(a.join(' '));

  const lg = getLogger('test');
  lg.info('password=%s', 'Liyulong0901');
  lg.warn('token=abcdef1234567890');
  lg.error('submit rejected', { username: 'alice', password: 'sup3rs3cret', attempts: 3 });
  lg.debug('正常信息：user@example.com tabId=42');

  for (const m of ['debug', 'info', 'warn', 'error']) console[m] = realConsole[m];

  const joined = captured.join('\n');
  check('log() 里的分隔参数口令被打掉', !joined.includes('Liyulong0901'));
  check('log() 里的 token 被打掉', !joined.includes('abcdef1234567890'));
  check('★ 对象里的 password 被打掉（对象直传路径）', !joined.includes('sup3rs3cret'));
  check('对象的其它字段仍可读（没被整个吞掉）', joined.includes('alice') && joined.includes('attempts'));
  check('正常信息保留', joined.includes('user@example.com') && joined.includes('tabId=42'));
  check('命名空间前缀存在', joined.includes('ql:test'));

  const buf = drain();
  check('环形缓冲里也没有凭据', !JSON.stringify(buf).includes('sup3rs3cret'));
  check('环形缓冲真的收到了记录', buf.length >= 4, `${buf.length} 条`);
  check('缓冲里的 msg 已打码', buf.every((r) => !r.msg.includes('Liyulong0901')));
}

console.log('\n=== 5. 结构：除 log.ts 外不许直接调 console ===');
{
  const offenders = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) { walk(full); continue; }
      if (!name.endsWith('.ts')) continue;
      if (full === LOG_TS) continue;                       // 唯一允许的地方
      const text = readFileSync(full, 'utf8');
      text.split('\n').forEach((line, i) => {
        // 只看**代码**：跳过整行注释
        if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
        if (/\bconsole\s*\.\s*(log|info|warn|error|debug)\b/.test(line)) {
          offenders.push(`${full.replace(ROOT + '\\', '').replace(ROOT + '/', '')}:${i + 1}`);
        }
      });
    }
  };
  walk(SRC);
  check(
    '源码里零裸 console.*（log.ts 除外）',
    offenders.length === 0,
    offenders.length ? `命中 ${offenders.length} 处：${offenders.join(', ')}` : '',
  );
}

console.log('\n=== 6. 闭环：`shared/log.ts` 的产出必须有消费者 ===');
{
  //
  //   | 判据 | 防的是 |
  //   |---|---|
  //
  // **诊断包里一条都没有**，SW 一被回收就永远看不到了。
  // 那不是"日志少"，是**日志系统没闭环**。
  const consumers = [];
  const walk2 = (dir) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) { walk2(full); continue; }
      if (!name.endsWith('.ts') || full === LOG_TS) continue;
      const text = readFileSync(full, 'utf8');
      text.split('\n').forEach((line, i) => {
        if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
        if (/\bdrain\s*\(/.test(line)) {
          consumers.push(`${full.replace(ROOT + '\\', '').replace(ROOT + '/', '')}:${i + 1}`);
        }
      });
    }
  };
  walk2(SRC);
  check('`drain()` 至少有一个消费者（否则日志没人读）', consumers.length > 0,
    consumers.length ? consumers.join(', ') : '★ 零调用点');

  // 读 SW 源码
  const sw = readFileSync(join(SRC, 'background', 'service-worker.ts'), 'utf8');
  const diagCase = /case 'ql\.diag'[\s\S]*?return \{ kind: 'ql\.diag'/.exec(sw);
  check('`ql.diag` handler 把日志缓冲带上（诊断包才拿得到）',
    !!diagCase && /out\.logs\s*=\s*drain\(\)/.test(diagCase[0]));

  // 读平行管理页源码
  const panel = readFileSync(join(SRC, 'ui', 'parallel', 'parallel.ts'), 'utf8');
  const bundle = /const bundle = \{[\s\S]*?\n    \};/.exec(panel);
  check('诊断包的 bundle 里含 `appLogs`', !!bundle && /appLogs\s*:/.test(bundle[0]));
  check('诊断包的 bundle 里含 `logLevel`', !!bundle && /logLevel\s*:/.test(bundle[0]));

  //   会静默返回空串、断言恒假，而报错读起来像"被测代码有问题"）
  check('判据前提：确实取到了 `ql.diag` 的 case 块', !!diagCase);
  check('判据前提：确实取到了诊断包的 bundle 块', !!bundle);
}

// 剥注释与字符串
const stripLiterals = (code) => code
  .replace(/\/\*[\s\S]*?\*\//g, ' ')                       // ① 块注释
  .replace(/`(?:\\[\s\S]|[^`\\])*`/g, '``')                // ② 模板串
  .replace(/'(?:\\[\s\S]|[^'\\\n])*'/g, "''")              // ③ 单引号串
  .replace(/"(?:\\[\s\S]|[^"\\\n])*"/g, '""')              // ④ 双引号串
  .replace(/\/\/[^\n]*/g, ' ');                            // ⑤ 行注释（必须在字符串之后）

console.log('\n=== 7. 三通道分工：`diag()` 不许写在热路径上 ===');
{
  // ## 为什么需要这一节
  //
  //
  // 因此一起死过）会在几秒内被"缓存命中"刷出缓冲。
  //
  // ⇒ 这是一条**设计规则**，不是风格偏好：
  //
  //   | 通道 | 存储 | 谁该用 |
  //   |---|---|---|
  const ps = readFileSync(join(SRC, 'background', 'core', 'parallel-session.ts'), 'utf8');

  const bodyOf = (src, name) => {
    const head = new RegExp(
      `(?:^|\\n)\\s*(?:export\\s+)?(?:async\\s+)?function\\s+${name}\\s*\\(`,
    ).exec(src);
    if (!head) return null;
    let depth = 0;
    let bodyStart = -1;
    for (let j = src.indexOf('(', head.index); j < src.length; j++) {
      if (src[j] === '(') depth++;
      else if (src[j] === ')') {
        depth--;
        if (depth === 0) {
          const brace = src.indexOf('{', j);
          if (brace < 0) return null;
          bodyStart = brace;
          break;
        }
      }
    }
    if (bodyStart < 0) return null;
    let d = 0;
    for (let j = bodyStart; j < src.length; j++) {
      if (src[j] === '{') d++;
      else if (src[j] === '}') { d--; if (d === 0) return src.slice(bodyStart, j + 1); }
    }
    return null;
  };

  const enfBody = bodyOf(ps, 'isEnforceable');
  check('判据前提：确实取到了 `isEnforceable` 的函数体', enfBody !== null);

  const enfCode = enfBody ? stripLiterals(enfBody) : '';

  //
  //
  const quickReturn = /if\s*\(\s*cached\s*!==\s*undefined\s*\)\s*\{([\s\S]*?)\n\s*\}/.exec(enfCode);
  check('判据前提：确实取到了 `isEnforceable` 的缓存命中分支', quickReturn !== null);
  const branch = quickReturn ? quickReturn[1] : '';
  check(
    '缓存命中分支（真热路径）里没有 `diag()` —— 它每次调用都会走到',
    !!quickReturn && !/\bdiag\s*\(/.test(branch),
    /\bdiag\s*\(/.test(branch) ? '★ 热路径又在写 storage 缓冲了' : '',
  );
  check('缓存命中分支有 `log.debug` 轨迹（降级不是删掉）', /log\.debug\(/.test(branch));

  check('`diag()` 仍被用于罕见失败面（未被一刀切删掉）',
    /\bvoid diag\(/.test(stripLiterals(ps)));

  check('`parallel-session` 模块取 logger 走 `getLogger`',
    /getLogger\('parallel-session'\)/.test(ps));
}

console.log('\n=== 8. 离线判定：`OfflineError` / `isOfflineError` 只有一处声明 ===');
{
  // ## 为什么这条值得单列
  //
  //
  //
  //
  const walkTypes = [];
  const walkDir = (dir) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) { walkDir(full); continue; }
      if (name.endsWith('.ts')) walkTypes.push(full);
    }
  };
  walkDir(SRC);

  const classDefs = [];
  const fnDefs = [];
  for (const f of walkTypes) {
    const code = stripLiterals(readFileSync(f, 'utf8'));
    const rel = f.replace(ROOT + '\\', '').replace(ROOT + '/', '');
    if (/export\s+class\s+OfflineError\b/.test(code)) classDefs.push(rel);
    if (/export\s+function\s+isOfflineError\s*\(/.test(code)) fnDefs.push(rel);
  }

  check('`OfflineError` 类只声明一处', classDefs.length === 1,
    classDefs.length === 1 ? classDefs[0] : `★ ${classDefs.length} 处：${classDefs.join(', ')}`);
  check('`isOfflineError` 只声明一处', fnDefs.length === 1,
    fnDefs.length === 1 ? fnDefs[0] : `★ ${fnDefs.length} 处：${fnDefs.join(', ')}`);

  // 判定必须用**标记字段**，不能用 `instanceof`
  const offlineSrc = readFileSync(join(SRC, 'background', 'core', 'offline.ts'), 'utf8');
  const fnBody = /export\s+function\s+isOfflineError[\s\S]*?\n\}/.exec(stripLiterals(offlineSrc));
  check('判据前提：取到了 `isOfflineError` 的函数体', fnBody !== null);
  check('判定用标记字段（`isOfflineError === true`），**不用** `instanceof`',
    !!fnBody && /isOfflineError\s*===\s*true/.test(fnBody[0]) && !/instanceof/.test(fnBody[0]));

  const psrc = stripLiterals(readFileSync(join(SRC, 'background', 'core', 'parallel-store.ts'), 'utf8'));
  check('离线回落分支有日志（`log.warn` 出现在 loadSnapshot 附近）',
    /log\.warn\([^)]*离线[\s\S]{0,200}?loadSnapshot\(/.test(psrc)
    || /loadSnapshot\(\)[\s\S]{0,120}?log\.warn\(/.test(psrc));
}

console.log('\n=== 9. SW 入口：消息分流不许静默落空 ===');
{
  // ## 这一节防的是什么
  //
  //
  //
  //      不一致时的失败形态正是上面那个静默落空）。
  // ★★ 这里的**剥离范围**踩了两个坑，都值得记：
  //
  //   ① `@ts-expect-error` **本身是注释** ⇒ 在 `stripLiterals` 之后**查不到**。
  //      它必须去**原始**源码里找。
  //      被剥成 `''` ⇒ 提取到 **0 个 kind**。
  //
  //     并且对"集合可能为空"的判据一律加**自证前提**。
  const swSrc = readFileSync(join(SRC, 'background', 'service-worker.ts'), 'utf8');
  const swCode = stripLiterals(swSrc);

  // 但 `@ts-expect-error` 要从**原始**里取对应区间。
  const dispatchBody = /async function dispatch\(req: RuntimeRequest[^)]*\)[\s\S]*?\n\}/.exec(swCode);
  check('判据前提：取到了 `dispatch` 的函数体', dispatchBody !== null);
  const d = dispatchBody ? dispatchBody[0] : '';

  check('`dispatch` 有 `default` 分支（未知 kind 不再静默落空）', /^\s*default:\s*\{/m.test(d));
  check('`default` 分支记了日志', /default:\s*\{[\s\S]{0,400}?log\.error\(/.test(d));

  //
  // ★★★ 锚点换过两次，都值得记：
  //      "`default` 没标 @ts-expect-error"（**指向错误的根因**）。
  //      ⇒ 仍然匹配不上，而这次我差点又去改断言而不是改锚点。
  const rawDefault = (/\n\s*default:\s*\{[\s\S]*?fail\(/.exec(swSrc) ?? [''])[0];
  check('`default` 用 `@ts-expect-error` 显式标注类型逃逸',
    /@ts-expect-error/.test(rawDefault));
  check('判据前提：确实取到了 `default` 分支的原文', rawDefault.length > 0);

  const failBody = /function fail\(error: unknown\)[\s\S]*?\n\}/.exec(swCode);
  check('判据前提：取到了 `fail` 的函数体', failBody !== null);
  check('`fail()` 记了日志（26 个 handler 的失败收口）',
    !!failBody && /log\.error\(/.test(failBody[0]));

  check('`dispatch` 入口有 `log.debug` trace', /log\.debug\(/.test(d));

  const ts = await import('typescript');
  const msgsRaw = readFileSync(join(SRC, 'shared', 'messages.ts'), 'utf8');
  const sf = ts.createSourceFile('messages.ts', msgsRaw, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let reqUnionType = null;
  sf.forEachChild((n) => {
    if (ts.isTypeAliasDeclaration(n) && n.name.text === 'RuntimeRequest') {
      reqUnionType = n.type;
    }
  });
  const reqUnion = reqUnionType ? { 1: msgsRaw.slice(reqUnionType.pos, reqUnionType.end) } : null;
  check('判据前提：取到了 `RuntimeRequest` 联合', reqUnion !== null);
  const reqKinds = new Set(
    (reqUnionType && ts.isUnionTypeNode(reqUnionType) ? reqUnionType.types : [])
      .map((t) => {
        const m = ts.isTypeLiteralNode(t)
          ? t.members.find((x) => ts.isPropertySignature(x) && x.name?.getText(sf) === 'kind')
          : undefined;
        const lit = m?.type;
        return lit && ts.isLiteralTypeNode(lit) && ts.isStringLiteral(lit.literal) ? lit.literal.text : null;
      })
      .filter(Boolean),
  );
  const caseKinds = new Set(
    (swSrc.match(/case\s*'[^']+':/g) ?? []).map((s) => /'([^']+)'/.exec(s)[1]),
  );
  const preKinds = new Set(
    (swSrc.match(/\.kind === '[^']+'/g) ?? []).map((s) => /'([^']+)'/.exec(s)[1]),
  );

  //   两条断言"都通过"而其实什么都没验。
  check('判据前提：契约 kind 集合非空', reqKinds.size > 0, `${reqKinds.size} 个`);
  check('判据前提：dispatch case 集合非空', caseKinds.size > 0, `${caseKinds.size} 个`);

  check('契约里的每个 kind 都有处理分支（dispatch 或前置分流）',
    [...reqKinds].every((k) => caseKinds.has(k) || preKinds.has(k)),
    [...reqKinds].filter((k) => !caseKinds.has(k) && !preKinds.has(k)).join(', '));
  check('`dispatch` 没有契约之外的孤例 case',
    [...caseKinds].every((k) => reqKinds.has(k)),
    [...caseKinds].filter((k) => !reqKinds.has(k)).join(', '));
  console.log(`      （契约 ${reqKinds.size} 个 kind；dispatch 侧 ${caseKinds.size} 个 case；`
    + `前置分流 ${preKinds.size} 个）`);
}

console.log('\n=== 10. 网络平面：规则装不上/摘不掉必须可见 ===');
{
  // ## 这一节防的是什么
  //
  //
  // ★★ 更危险的是**两条规则都装失败**那种形态：
  //   只是**以错误的身份在跑**（串号）。
  //
  //   装了没生效 vs 该失效的还生效）。
  //
  //
  //
  //       （行号虽然一致，但混用容易出错）。所以下面切两遍，各查各的。
  const trSrc = readFileSync(join(SRC, 'background', 'core', 'tab-rules.ts'), 'utf8');
  const trCode = stripLiterals(trSrc);

  const bodyOfFn = (src, name) => {
    const head = new RegExp(
      `(?:^|\\n)\\s*(?:export\\s+)?(?:async\\s+)?function\\s+${name}\\s*\\(`,
    ).exec(src);
    if (!head) return null;
    let depth = 0;
    let bodyStart = -1;
    for (let j = src.indexOf('(', head.index); j < src.length; j++) {
      if (src[j] === '(') depth++;
      else if (src[j] === ')') {
        depth--;
        if (depth === 0) {
          const brace = src.indexOf('{', j);
          if (brace < 0) return null;
          bodyStart = brace;
          break;
        }
      }
    }
    if (bodyStart < 0) return null;
    let d = 0;
    for (let j = bodyStart; j < src.length; j++) {
      if (src[j] === '{') d++;
      else if (src[j] === '}') { d--; if (d === 0) return src.slice(bodyStart, j + 1); }
    }
    return null;
  };
  const applyOf = (src) => {
    const m = /async applyBinding\([\s\S]*?\n  \},/.exec(src);
    return m ? m[0] : null;
  };

  // ① 找标识符 ⇒ 用剥过的
  check('`tab-rules` 取 logger 走 `getLogger`', /getLogger\(/.test(trCode));
  // ② 找字面量内容 ⇒ 用原文
  check('`tab-rules` 的 logger 命名空间是 `tab-rules`', /getLogger\('tab-rules'\)/.test(trSrc));

  const addOne = bodyOfFn(trCode, 'addOne');
  check('判据前提：取到了 `addOne` 的函数体', addOne !== null);
  check('`addOne` 失败时 `log.error`（装不上必须显眼）',
    !!addOne && /log\.error\(/.test(addOne));
  const addOneRaw = bodyOfFn(trSrc, 'addOne');
  check('`addOne` 的"装不上"留痕是 `log.error` 且文案未被降级',
    !!addOneRaw && /log\.error\('addRule #%d \*\*失败\*\*：%s'/.test(addOneRaw));
  check('`addOne` 仍然写 `diag()`（人读文本，进诊断包）',
    !!addOne && /diag\(/.test(addOne));

  const abCode = applyOf(trCode);
  const abRaw = applyOf(trSrc);
  check('判据前提：取到了 `applyBinding` 的实现（剥过）', abCode !== null);
  check('判据前提：取到了 `applyBinding` 的实现（原文）', abRaw !== null);
  check('`applyBinding` 有 `log.debug` 轨迹', !!abCode && /log\.debug\(/.test(abCode));
  check('`applyBinding` 对"有 token 却装不上 AUTH"报 `log.error`',
    !!abRaw && /AUTH/.test(abRaw) && /log\.error\(/.test(abRaw));
  check('`applyBinding` 对"COOKIE 规则未装上"报 `log.error`',
    !!abRaw && /COOKIE/.test(abRaw) && /log\.error\(/.test(abRaw));
  check('移除规则失败报 `log.error`（方向与安装失败相反）',
    !!abRaw && /移除/.test(abRaw) && /log\.error\(/.test(abRaw));
}

console.log('\n=== 11. 凭据**不进日志调用**（纵深防御）===');
{
  // ## 这一节防的是什么
  //
  //
  // ## 为什么需要第二道
  //
  // 都可能漏过。而"从不把明文交出去"**不依赖任何正则**。
  //
  // ⇒ 两种形态必须分开：
  //
  // ★ 判据（两条，都要）：
  //   ① 模板串**插值**里不得出现凭据标识符；
  //
  //   那样会在第一个 `)` 就截断，而括号在日志里很常见）。
  const CRED = [
    'deviceCode', 'userCode', 'token', 'fernetKey', 'password', 'passwd', 'pwd',
    'secret', 'credential', 'credentials', 'authorization', 'cookieValue', 'cookie',
  ];
  const credRe = (s) => CRED.filter((c) => new RegExp(`(?<![\\w.])${c}(?![\\w])`).test(s));

  const walkAll = [];
  const walkDir2 = (dir) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) { walkDir2(full); continue; }
      if (name.endsWith('.ts')) walkAll.push(full);
    }
  };
  walkDir2(SRC);

  const interpolationLeaks = [];
  const argLeaks = [];
  let callCount = 0;

  for (const f of walkAll) {
    const rel = f.replace(ROOT + '\\', '').replace(ROOT + '/', '');
    const src = readFileSync(f, 'utf8');
    const code = stripLiterals(src); // 剥掉注释：别被"解释为什么不用 X"的说明弄红（规则 23）
    for (const m of code.matchAll(/\blog\.(?:debug|info|warn|error)\(/g)) {
      callCount += 1;
      // 配平括号取参数区
      let d = 1;
      let j = m.index + m[0].length;
      const start = j;
      while (j < code.length && d > 0) {
        if (code[j] === '(') d += 1;
        else if (code[j] === ')') d -= 1;
        j += 1;
      }
      const args = code.slice(start, j - 1);
      const ln = code.slice(0, m.index).split('\n').length;
      for (const tm of args.matchAll(/\$\{([^}]*)\}/g)) {
        const hit = credRe(tm[1]);
        if (hit.length) interpolationLeaks.push(`${rel}:${ln} \${…${hit[0]}…}`);
      }
      //      会被剥掉 ⇒ 判据会**假红**。
    }
  }

  for (const f of walkAll) {
    const rel = f.replace(ROOT + '\\', '').replace(ROOT + '/', '');
    const raw = readFileSync(f, 'utf8');
    const noComment = raw
      .replace(/\/\*[\s\S]*?\*\//g, ' ')
      .replace(/(^|[^:])\/\/[^\n]*/g, '$1 ');
    for (const m of noComment.matchAll(/\blog\.(?:debug|info|warn|error)\(/g)) {
      let d = 1;
      let j = m.index + m[0].length;
      const start = j;
      while (j < noComment.length && d > 0) {
        if (noComment[j] === '(') d += 1;
        else if (noComment[j] === ')') d -= 1;
        j += 1;
      }
      const args = noComment.slice(start, j - 1);
      const ln = noComment.slice(0, m.index).split('\n').length;
      // ① 模板串插值
      for (const tm of args.matchAll(/\$\{([^}]*)\}/g)) {
        const hit = credRe(tm[1]);
        if (hit.length) interpolationLeaks.push(`${rel}:${ln} 插值含 ${hit[0]}`);
      }
      // ② 参数区（去掉第一个格式串之后的部分）
      const afterFmt = args.replace(/^\s*(`(?:\\[\s\S]|[^`\\])*`|'(?:\\[\s\S]|[^'\\\n])*')/, '');
      //   不能看"整段里有没有痕迹"。
      //
      //   于是缺陷版
      //   ⇒ 反证报"缺陷版下仍然绿"⇒ **判据有洞**。
      //
      //   ⇒ 安全形态只有三种，且必须**紧贴该标识符**：
      //   其余一律视为"把值传了出去"。
      for (const c of credRe(afterFmt)) {
        const benign = new RegExp(
          `(?<![\\w.])${c}(?![\\w])\\s*(\\?|\\.length|\\?\\.length|\\.slice\\(|!==?\\s*null|===?\\s*null)`
          + `|Boolean\\(\\s*${c}\\s*\\)`
          + `|(?<![\\w.])${c}(?![\\w])[^,)]*\\?[^,)]*:`,
        ).test(afterFmt);
        if (!benign) argLeaks.push(`${rel}:${ln} 裸传 ${c}`);
      }
    }
  }

  check('判据前提：确实扫到了 `log.*` 调用', callCount > 0, `${callCount} 处`);
  check('没有任何 `log.*` 的模板串插值里出现凭据标识符',
    interpolationLeaks.length === 0, interpolationLeaks.join(' | '));
  check('凭据标识符只以"存在性判断/长度"形式出现在日志参数里',
    argLeaks.length === 0, argLeaks.join(' | '));
  console.log(`      （扫过 ${callCount} 处 \`log.*\` 调用；凭据清单 ${CRED.length} 个）`);
}

console.log('\n=== 12. DOM 一致性：HTML ↔ TS 双向 ===');
{
  // ## 这一节补的是规则 20 的**另一半**
  //
  //
  //   它不一定崩，但用户会看到：
  //     · 一段**讲废弃功能、与当前行为相反**的说明文字
  //        而本地数据源**已整体废除**）。
  //
  //   加进这个列表时必须写清**为什么它可以不被引用** ——
  //   否则它就退化成"新增孤儿 id 的合法通道"。
  const STATIC_ONLY_IDS = {
    'box-modal-title': '静态标题（当前只有一种用法）',
  };

  // 剥 HTML 注释
  const stripHtmlComments = (s) => s.replace(/<!--[\s\S]*?-->/g, ' ');

  const htmlFiles = [];
  const walkHtml = (dir) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) { walkHtml(full); continue; }
      if (name.endsWith('.html')) htmlFiles.push(full);
    }
  };
  walkHtml(SRC);

  // 全部 TS 源码
  const tsAll = [];
  const walkTs = (dir) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) { walkTs(full); continue; }
      if (name.endsWith('.ts')) tsAll.push(readFileSync(full, 'utf8'));
    }
  };
  walkTs(SRC);
  const tsText = tsAll.join('\n');

  const orphans = [];
  let idTotal = 0;
  for (const f of htmlFiles) {
    const rel = f.replace(ROOT + '\\', '').replace(ROOT + '/', '');
    const ids = [...stripHtmlComments(readFileSync(f, 'utf8')).matchAll(/\bid="([^"]+)"/g)]
      .map((m) => m[1]);
    idTotal += ids.length;
    for (const id of ids) {
      if (!tsText.includes(id) && !(id in STATIC_ONLY_IDS)) {
        orphans.push(`${rel}: ${id}`);
      }
    }
  }

  // ★ 空集自证（规则 24）：一个 id 都没扫到时上面恒真
  check('判据前提：确实扫到了 HTML 里的 id', idTotal > 0, `${idTotal} 个`);
  check('没有"HTML 有 id、TS 零引用"的孤儿标记（白名单除外）',
    orphans.length === 0, orphans.join(' | '));
  console.log(`      （${htmlFiles.length} 个页面 / ${idTotal} 个 id；`
    + `白名单 ${Object.keys(STATIC_ONLY_IDS).length} 个）`);
}

console.log('\n=== 13. 静默失败必须留痕（"失败与成功长得一样"的那几条）===');
{
  //
  //   把真正重要的记录挤掉（规则 22）。
  //
  //     语义判断没有便宜的判据）。这里用**显式白名单**：每条写明
  //     "失败时用户看到什么"，只有答案是"和成功一样"的才进来。
  //
  //   ★ 关键实现细节：判据必须落在 **catch 块内部**。
  //     而那种假绿正是本条要防的形态。
  //
  //       "**函数体内**有 ≥minLevel 的留痕"。
  //       （规则 24）。**先确认形态，再选判据。**
  const CASES = [
    {
      file: 'background/core/account-cache.ts',
      fn: 'loadSnapshot',
      kind: 'catch',
      minLevel: 'warn',
      why: '读缓存抛错 ⇒ 静默返回 null ⇒ 离线时列表是空的，'
        + '与"从未同步过"长得一样。用户归因到网络，真因是本机缓存读不出来',
    },
    {
      file: 'background/core/favorites.ts',
      fn: 'listFavorites',
      kind: 'catch',
      minLevel: 'warn',
      why: '读 storage 失败 ⇒ 回落内置默认 ⇒ **用户自建的收藏整份消失，'
        + '界面上显示的是默认书签**（对用户说谎）',
    },
    {
      file: 'background/core/site-auth.ts',
      fn: 'probeScheme',
      kind: 'fallback',
      minLevel: 'warn',
      why: '两个 scheme 探测都失败 ⇒ 静默按 https 兜底 ⇒ '
        + '用户只看到"页签打开后一片错误页"，没有别的信号',
    },
    {
      file: 'background/core/parallel-session.ts',
      fn: 'schemeOfAccount',
      kind: 'catch',
      minLevel: 'warn',
      why: '读账号失败 ⇒ 按 https 兜底，而**内网平台是纯 http**（10.100.0.105）'
        + '⇒ 页签按 https 打开 = 打不开。'
        + '★ 与 `site-auth.ts::probeScheme`（上面那条）**逐字同形**，当时却没被点名',
    },
    {
      file: 'background/core/parallel-session.ts',
      fn: 'terminateLoginState',
      kind: 'catch',
      minLevel: 'warn',
      why: '最后页签关闭时 jar 清扫失败 ⇒ **该账号的 Cookie 仍留在真实 jar 里**，'
        + '而"真实 jar 不驻留扩展账号的会话"是规则 4 / 隔离平面 4 的核心不变量。'
        + '★ 失败与成功在日志里完全一样（`diag` 只写在入口）',
    },
    {
      file: 'ui/translate/translate.ts',
      fn: 'init',
      kind: 'catch',
      minLevel: 'warn',
      why: '读翻译设置失败 ⇒ 回落硬编码默认 ⇒ 用户看到"**我的设置被重置了**"，'
        + '而不是"读失败了"。★ 与 `favorites.listFavorites`（上面那条）**逐字同形**',
    },
    {
      file: 'background/core/favorites.ts',
      fn: 'resolveFavoriteUrl',
      kind: 'catch',
      minLevel: 'warn',
      why: '三种因（路径非法 / 取不到活动页签 / 基准不是合法 URL）在这里**归一**成 '
        + '同一个 null，而调用方一律提示"书签路径无效"⇒ **真因永远打不出来**。'
        + '★ 与 `site-auth.ts::probeScheme`（上面那条）同形：多因归一',
    },
    {
      file: 'background/core/favorites.ts',
      fn: 'activeOrigin',
      kind: 'catch',
      minLevel: 'warn',
      why: '取活动页签失败 ⇒ 静默返回空基准 ⇒ 上面的 `resolveFavoriteUrl` 误报'
        + '"路径无效"。★ 与 `favorites.listFavorites`（上面那条）同一个文件、同一种"读失败"',
    },
    {
      file: 'background/core/cloud-store.ts',
      fn: 'fetchCloudBoxes',
      kind: 'catch',
      minLevel: 'warn',
      why: '对账参考数据取不到 ⇒ 返回 null；**所有调用方都静默降级**'
        + '（`par.boxes` 空、`preferredBox` 落空、轮盘用默认盒）⇒ 用户看到'
        + '"盒子没同步"，诊断包里零痕迹。2026-10-12 那次就查了很久',
    },
    {
      file: 'background/core/auto-login-cache.ts',
      fn: 'clearPageLoginState',
      kind: 'catch',
      minLevel: 'warn',
      why: '点"退出"后清页签 localStorage 失败 ⇒ **下个账号进同一页签会读到上一个账号的残留**'
        + '，而界面一切正常。★ 与 `parallel-session.terminateLoginState`（上面那条）同形：'
        + '"清理本该发生但没发生"',
    },
    {
      file: 'background/core/cloud-device.ts',
      fn: 'pollDeviceFlow',
      kind: 'fallback',
      minLevel: 'warn',
      why: '登录成功后补取邮箱失败 ⇒ 界面退化成不显示"已登录谁"。'
        + '函数里**没有 catch**（失败被 `fetchMeEmail` 吞成空串），失败路径是'
        + '`if (!email)` 的 else 分支 ⇒ 用 `fallback` 形态断言',
    },
    {
      file: 'ui/popup/popup.ts',
      fn: 'refreshUpdateHint',
      kind: 'catch',
      minLevel: 'warn',
      why: '更新提醒查询失败 ⇒ 弹窗**不显示新版本** ⇒ 与"已是最新"长得一样。'
        + '★ 本文件此前**零 logger**（4 处静默 catch）',
    },
    {
      file: 'content/translate.ts',
      fn: 'getSettings',
      kind: 'catch',
      minLevel: 'warn',
      why: 'content script 读设置失败 ⇒ 按默认值渲染 ⇒ 网页上的翻译行为"变了"，'
        + '用户以为设置丢了。★ 与 `ui/translate/translate.ts::init`（上面那条）**逐字同形**；'
        + '而它原先还是 `debug` 级 ⇒ 默认 `info` 下连本地环都不进（规则 25）',
    },
    {
      file: 'background/service-worker.ts',
      fn: 'wheelContextFor',
      kind: 'catch',
      minLevel: 'warn',
      why: '站点清单取不到 ⇒ 轮盘按默认盒定位，与"这台机器确实没有关联站点"'
        + '在界面上**完全一样** ⇒ 用户报"轮盘里少了盒子"时无从下手',
    },
  ];

  const fnBody = (src, name) => {
    const m = new RegExp(`(?:function\\s+|async\\s+|^\\s*)${name}\\s*\\(`, 'm').exec(src);
    if (!m) return null;
    const parenOpen = src.indexOf('(', m.index);
    if (parenOpen < 0) return null;
    let pdepth = 0;
    let afterParams = -1;
    for (let i = parenOpen; i < src.length; i++) {
      if (src[i] === '(') pdepth++;
      else if (src[i] === ')') {
        pdepth--;
        if (pdepth === 0) { afterParams = i + 1; break; }
      }
    }
    if (afterParams < 0) return null;
    const matchBrace = (from) => {
      const open = src.indexOf('{', from);
      if (open < 0) return null;
      let depth = 0;
      for (let i = open; i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') {
          depth--;
          if (depth === 0) return { open, close: i };
        }
      }
      return null;
    };
    let cursor = afterParams;
    for (let attempt = 0; attempt < 8; attempt++) {
      const hit = matchBrace(cursor);
      if (hit === null) return null;
      const next = src.slice(hit.close + 1).replace(/^\s+/, '')[0] ?? '';
      if (next !== '' && '>|,);['.includes(next)) {
        cursor = hit.close + 1;
        continue;
      }
      return src.slice(hit.open, hit.close + 1);
    }
    return null;
  };

  /** 取出**每一个** catch 子句的块体。 */
  const catchBodies = (src) => {
    const out = [];
    for (const m of src.matchAll(/catch\s*(?:\([^)]*\))?\s*\{/g)) {
      const open = src.indexOf('{', m.index + m[0].length - 1);
      let depth = 0;
      for (let i = open; i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') {
          depth--;
          if (depth === 0) { out.push(src.slice(open, i + 1)); break; }
        }
      }
    }
    return out;
  };

  const LEVELS = ['debug', 'info', 'warn', 'error'];
  const hasLog = (text, minIdx) => {
    for (const m of text.matchAll(/\blog\.(debug|info|warn|error)\s*\(/g)) {
      if (LEVELS.indexOf(m[1]) >= minIdx) return true;
    }
    return /\b(diag|forensics)\s*\(/.test(text);
  };

  for (const c of CASES) {
    const src = readFileSync(join(SRC, c.file), 'utf8');
    const body = fnBody(src, c.fn);
    // ★ 自证前提（规则 23）：先确认真的取到了那段代码
    check(`前提：取到了 ${c.file} 的 ${c.fn}()`, body !== null);
    if (!body) continue;

    const minIdx = LEVELS.indexOf(c.minLevel);
    const short = c.why.slice(0, 34);

    if (c.kind === 'catch') {
      const catches = catchBodies(body);
      check(`前提：${c.fn}() 里有 catch`, catches.length > 0, `${catches.length} 个`);
      check(`${c.fn}() 的 catch 里有 ≥${c.minLevel} 级留痕 —— ${short}…`,
        catches.some((b) => hasLog(b, minIdx)));
    } else {
      check(`前提：${c.fn}() 是 fallback 形态（无 catch）`,
        catchBodies(body).length === 0);
      check(`${c.fn}() 内有 ≥${c.minLevel} 级留痕 —— ${short}…`, hasLog(body, minIdx));
    }
  }

  const WINDOW = 900;
  const ANCHORED = [
    {
      file: 'background/core/parallel-session.ts',
      //         ⇒ 又一次恒假。
      //   ⇒ 教训：**锚点必须唯一、且必须贴着被断言的东西**。
      //       唯一 + 单行这两条同时满足的只有"留痕自己的前缀"。
      anchor: "log.warn('terminateLoginState(%s) jar",
      before: true,
      minLevel: 'warn',
      why: '最后页签关闭时 jar 清扫失败 ⇒ **该账号的 Cookie 仍留在真实 jar 里**，'
        + '而"真实 jar 不驻留扩展账号的会话"是规则 4 / 隔离平面 4 的核心不变量。'
        + '★ 失败与成功在日志里完全一样（`diag` 只写在入口）',
    },
    {
      file: 'background/core/tab-rules.ts',
      anchor: 'existing = await chrome.declarativeNetRequest.getSessionRules();',
      window: 300, // 太宽会越界到下一个函数的留痕
      minLevel: 'error',
      why: '读 session 规则失败 ⇒ ① 孤儿 DNR 规则**永久留在浏览器里**；'
        + '② 规则 id 从 BASE 重新分配而旧规则还活着 ⇒ `updateSessionRules`（原子批量）'
        + '整批被拒 ⇒ **AUTH 与 COOKIE 两个平面一起失效**，而运维只看到下游那句"addRule 失败"',
    },
    {
      file: 'ui/wheel/wheel.ts',
      anchor: 'const failed = [a, b, c].filter((r) => r.status ===',
      minLevel: 'warn',
      why: '三处盒子配置读失败 ⇒ 轮盘按默认值渲染：盒子可能少、**已停用的盒子重新出现** ⇒ '
        + '用户看到"我停用的盒子又回来了"',
    },
  ];
  for (const c of ANCHORED) {
    const src = readFileSync(join(SRC, c.file), 'utf8');
    const hits = src.split(c.anchor).length - 1;
    check(`前提：锚点在 ${c.file} 里唯一（命中 ${hits} 次）`, hits === 1);
    if (hits !== 1) continue;
    const at = src.indexOf(c.anchor);
    const W = c.window ?? WINDOW;
    const window = c.before
      ? src.slice(Math.max(0, at - W), at + c.anchor.length)
      : src.slice(at, at + W);
    const minIdx = LEVELS.indexOf(c.minLevel);
    check(`前提：${c.file} 的窗口里本来就有留痕调用（否则断言恒假）`,
      /\blog\.(debug|info|warn|error)\s*\(/.test(window) || /\b(diag|forensics)\s*\(/.test(window));
    check(`${c.file} 的失败处理处有 ≥${c.minLevel} 级留痕 —— ${c.why.slice(0, 30)}…`,
      hasLog(window, minIdx));
  }
}

console.log('\n=== 14. 日志落盘通道必须接线（接口摆着 ≠ 接上了）===');
{
  // ★★ 为什么单独一节：
  //
  //   **全仓零调用** —— 一个摆在那里、从没接线的接口。
  //   ⇒ 用户**事后**去导出诊断包时，环往往已经空了。
  //   **最需要日志的时刻，日志已经没了。**
  //
  //   这里是"**机制摆在那里时要问『它真的被接上了吗』**"。
  //
  //   修好那个之后它**有**调用点了 ⇒ 那条判据**变绿**，
  //   而"**读得到吗**"这个问题从来没被问到。
  const SW = join(SRC, 'background', 'service-worker.ts');
  const LOG = join(SRC, 'shared', 'log.ts');
  const swRaw = readFileSync(SW, 'utf8');
  const logSrc = readFileSync(LOG, 'utf8');
  // ★★ 必须**剥注释**再断言调用点。
  //   **拆掉真实调用后判据仍然绿**，反证器直接报
  //   `FAIL 缺陷版下仍然绿 ⇒ 这条验收是空断言！`
  const sw = swRaw
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\n]*/g, ' ');

  check('log.ts 导出了 setSink', /export function setSink\(/.test(logSrc));
  check('log.ts 导出了 restoreToRing（读回来的那一半）',
    /export function restoreToRing\(/.test(logSrc));

  //
  //   ★★★ 判据设计踩过一次，值得写下来：
  //
  check('service-worker.ts **模块级调用**了 installLogPersist（落盘那半接线）',
    /^installLogPersist\(\);$/m.test(sw));

  // ③ 读回来的那一半也要接（否则日志落盘了却进不了诊断包）
  check('service-worker.ts **模块级调用**了 replayLogPersist（回灌那半接线）',
    /^void replayLogPersist\(\);$/m.test(sw));

  check('installLogPersist 里调了 setSink（装配点存在）',
    /function installLogPersist\(\)[\s\S]*?\bsetSink\s*\(/.test(sw));

  const sinkFn = /function installLogPersist\(\)[\s\S]*?\n\}/.exec(sw);
  check('前提：取到了 installLogPersist 的函数体', sinkFn !== null);
  if (sinkFn) {
    const body = sinkFn[0];
    // sink 回调体内不许出现 log.* 调用
    const callbacks = [...body.matchAll(/setSink\(\([^)]*\)\s*=>\s*\{[\s\S]*?\n\s*\}\)/g)];
    check('前提：setSink 的回调被取到', callbacks.length > 0);
    for (const cb of callbacks) {
      check('sink 回调里没有 log() 调用（否则无限递归 → SW 终止）',
        !/\blog\s*\.\s*(debug|info|warn|error)\s*\(/.test(cb[0]));
    }
  }
  check('落盘写有 .catch（log() 的 try 拦不住 Promise 拒绝）',
    /flushLogPersist\(\)\.catch\(/.test(sw));

  const consts = readFileSync(join(SRC, 'shared', 'constants.ts'), 'utf8');
  check('落盘键在 LOCAL_KEYS 里声明', /logPersist:\s*'[^']+'/.test(consts));
  check('SW 用的是 LOCAL_KEYS.logPersist 而不是裸字符串',
    /LOCAL_KEYS\.logPersist/.test(sw));

  // 取 restoreToRing 函数体
  const restoreFn = /export function restoreToRing\([\s\S]*?\n\}/.exec(logSrc);
  check('前提：取到了 restoreToRing 的函数体', restoreFn !== null);
  if (restoreFn) {
    check('restoreToRing **不调 sink**（否则回灌会自己喂自己）',
      !/\bsink\s*\(/.test(restoreFn[0]));
    check('restoreToRing **不调 log()**（回灌不是新事件）',
      !/\blog\s*\(/.test(restoreFn[0]));
  }
}

console.log('\n=== 15. 前端日志必须能到落盘通道（跨环境转发）===');
{
  // ★★ 为什么单独一节：
  //
  //   它们在**本环境**记的日志永远进不了诊断包。
  //   ★ 不是"忘了加"，是**加了也看不到** ⇒ 于是没人加。
  //
  //   本节管"**别的环境的**日志有没有到 SW"。
  const LOG = join(SRC, 'shared', 'log.ts');
  const MSGS = join(SRC, 'shared', 'messages.ts');
  const SW = join(SRC, 'background', 'service-worker.ts');
  const PANEL = join(SRC, 'ui', 'parallel', 'parallel.ts');

  const logSrc = readFileSync(LOG, 'utf8');
  const msgSrc = readFileSync(MSGS, 'utf8');
  const swRaw = readFileSync(SW, 'utf8');
  const panelRaw = readFileSync(PANEL, 'utf8');
  // 剥注释后的 SW
  const sw = swRaw.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ');
  // 剥注释后的面板
  const panel = panelRaw.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ');

  // ① 契约里有这个 kind（两侧都要）
  check('RuntimeRequest 契约里有 ql.log',
    /\{\s*kind:\s*'ql\.log';\s*records:/.test(msgSrc));
  check('RuntimeResponse 契约里有 ql.log',
    /\{\s*kind:\s*'ql\.log';\s*result:/.test(msgSrc));

  check('log.ts 导出 setForwarder', /export function setForwarder\(/.test(logSrc));
  check('log.ts 导出 getForwardingLogger',
    /export function getForwardingLogger\(/.test(logSrc));
  check('getForwardingLogger 转发前调用 redact()',
    /forwarder\(\{[^}]*msg:\s*redact\(/.test(logSrc));

  check('SW 的 dispatch 里有 ql.log 分支', /case\s*'ql\.log':/.test(sw));
  check('ql.log 用 restoreToRing 入环（与诊断包同一个环）',
    /case\s*'ql\.log':[\s\S]{0,400}?restoreToRing\(/.test(sw));

  // ④ 前端**真的装了**转发器（模块级调用，不是只定义）
  //
  //   而判据仍然绿 —— 这就是"判据盯错了对象"（规则 27）。
  //
  //       是定义方 / 接收端（SW 装了等于自说自话）。
  const walkTs = (dir, out = []) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) { walkTs(full, out); continue; }
      if (name.endsWith('.ts')) out.push(full);
    }
    return out;
  };
  const users = [];
  for (const dir of [join(SRC, 'ui'), join(SRC, 'content')]) {
    for (const f of walkTs(dir)) {
      const raw = readFileSync(f, 'utf8');
      // 剥注释后的源码
      const code = raw.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ');
      if (!/getForwardingLogger\s*\(/.test(code)) continue;
      const rel = f.replace(ROOT + '\\', '').replace(ROOT + '/', '');
      users.push({ rel, installed: /installLogForwarding\s*\(\)/.test(code) || /^setForwarder\s*\(/m.test(code) });
    }
  }
  // ★ 自证（规则 24）：名单为空时上面恒真
  check('判据前提：扫到了用 getForwardingLogger 的前端文件', users.length > 0, `${users.length} 个`);
  check('每个用 getForwardingLogger 的文件都装了转发器',
    users.every((u) => u.installed),
    users.filter((u) => !u.installed).map((u) => u.rel).join(' | '));
  check('parallel.ts 用的是 getForwardingLogger（不是 getLogger）',
    /getForwardingLogger\(/.test(panel) && !/\bgetLogger\(/.test(panel));

  // 静默失败留痕用例
  const CASES = [
    { fn: 'sendSafe', minLevel: 'debug',
      why: '所有后台通信的收口 —— 静默 null 时设备流轮询会无声停住' },
    { fn: 'loadBrowserAccounts', minLevel: 'warn',
      why: 'par.offline 取不到 ⇒ 不显示"只读副本"提示 ⇒ 界面说谎' },
  ];
  for (const c of CASES) {
    // 取函数体（配对花括号）
    const m = new RegExp(`(?:async\\s+)?function\\s+${c.fn}\\s*\\(`).exec(panel);
    check(`前提：取到了 parallel.ts 的 ${c.fn}()`, m !== null);
    if (!m) continue;
    const open = panel.indexOf('{', m.index);
    let depth = 0; let body = null;
    for (let i = open; i < panel.length; i++) {
      if (panel[i] === '{') depth++;
      else if (panel[i] === '}') { depth--; if (!depth) { body = panel.slice(open, i + 1); break; } }
    }
    check(`前提：取到了 ${c.fn}() 的函数体`, body !== null);
    if (!body) continue;
    const levels = ['debug', 'info', 'warn', 'error'];
    const minIdx = levels.indexOf(c.minLevel);
    let hit = false;
    for (const mm of body.matchAll(/\blog\.(debug|info|warn|error)\s*\(/g)) {
      if (levels.indexOf(mm[1]) >= minIdx) hit = true;
    }
    check(`${c.fn}() 内有 ≥${c.minLevel} 级留痕 —— ${c.why.slice(0, 30)}…`, hit);
  }
}

console.log('\n=== 16. 级别开关必须在**产物**里活着（摇树删掉 = 排障入口不存在）===');
{
  // dist 的 background.js
  const DIST_BG = join(ROOT, 'dist', 'background.js');
  const logSrc = readFileSync(LOG_TS, 'utf8');
  const distSrc = existsSync(DIST_BG) ? readFileSync(DIST_BG, 'utf8') : '';

  check('前提：dist/background.js 存在（先跑 `npm run build`）', existsSync(DIST_BG));
  if (existsSync(DIST_BG)) {
    check('源码把级别存在 `globalThis.__qlLogLevel` 上（摇树删不掉的形式）',
      /globalThis\.__qlLogLevel/.test(logSrc));
    // ② 产物：那个属性真的还在
    const n = (distSrc.match(/__qlLogLevel/g) || []).length;
    check('★★ 产物 `dist/background.js` 里 `__qlLogLevel` 仍在（≥1 次）', n >= 1, `${n} 次`);
    // ③ 反方向：级别**不许**再退回模块局部变量
    //      而"删掉"在源码里看不出来（源码里它是合法的 TS）。
    check('源码里没有退回模块局部的 `let currentLevel`',
      !/^\s*let\s+currentLevel\b/m.test(logSrc));
    check('`log()` 经 `shouldLog()` 现读级别（改完立刻生效）',
      /if\s*\(!shouldLog\(level\)\)/.test(logSrc));
  }
}

// 通过断言数
const passed = results.filter(Boolean).length;
console.log(`\n=== 汇总：${passed}/${results.length} 通过 ===`);
if (passed !== results.length) {
  results.forEach((ok, i) => { if (!ok) console.log(`  第 ${i + 1} 项失败`); });
  process.exit(1);
}
console.log('RESULT: OK');

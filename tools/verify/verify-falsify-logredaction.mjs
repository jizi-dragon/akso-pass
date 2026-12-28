// 日志打码判据的反证

import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import os from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..', '..'); // tools/verify/ → 仓库根（两层）
const CHECK = join(HERE, 'verify-log-redaction.mjs');

const SRC = join(ROOT, 'packages', 'extension', 'src');
const LOG_TS = join(SRC, 'shared', 'log.ts');
const SW_TS = join(SRC, 'background', 'service-worker.ts');
const PANEL_TS = join(SRC, 'ui', 'parallel', 'parallel.ts');
const PS_TS = join(SRC, 'background', 'core', 'parallel-session.ts');
// parallel-store 源文件
const PSTORE_TS = join(SRC, 'background', 'core', 'parallel-store.ts');
const MSGS_TS = join(SRC, 'shared', 'messages.ts');
const TABRULES_TS = join(SRC, 'background', 'core', 'tab-rules.ts');
const PH_TS = join(SRC, 'ui', 'parallel', 'parallel.html');
// ★ 第 13 节（静默失败必须留痕）的三个目标
const ACACHE_TS = join(SRC, 'background', 'core', 'account-cache.ts');
const FAV_TS = join(SRC, 'background', 'core', 'favorites.ts');
const SAUTH_TS = join(SRC, 'background', 'core', 'site-auth.ts');
// 翻译页源文件
const TRANSLATE_TS = join(SRC, 'ui', 'translate', 'translate.ts');
const WHEEL_TS = join(SRC, 'ui', 'wheel', 'wheel.ts');

const CASES = [
  {
    label: '① 打码被绕过（formatArgs 直接返回原文）⇒ 凭据原样输出',
    file: LOG_TS,
    anchor: '  return redact(text);',
    broken: '  return text;  // 缺陷版：不调用 redact',
  },
  {
    label: '② 只打码第一个参数（漏掉分隔参数）⇒ password=%s 形态失效',
    file: LOG_TS,
    anchor: "  const text = typeof first === 'string' ? interpolate(first, rest) : args.map(stringify).join(' ');",
    broken: "  const text = typeof first === 'string' ? first : args.map(stringify).join(' ');",
  },
  {
    // ★ 本节判据（闭环）的反证 —— 原先没有
    //     于是文件没被改、判据当然绿 ⇒ 反证器报 `空断言`。
    //     （规则 25 记过"锚点不要带 \n"；本轮它又咬了两次。）
    label: '③ 拆掉 `ql.diag` 里的 drain() ⇒ 日志又没人读了',
    file: SW_TS,
    anchor: 'out.logs = drain();',
    broken: '',
  },
  {
    label: '④ 拆掉诊断包的 `appLogs` ⇒ handler 带了前端也不收',
    file: PANEL_TS,
    anchor: '      appLogs: (diagRes as { result?: { data?: { logs?: unknown[]; logLevel?: string } } } | null)\n'
          + '        ?.result?.data?.logs ?? [],',
    broken: '',
  },
  {
    label: '⑤ 热路径改回 `diag()` ⇒ 环形 60 又被刷满、真实失败被挤掉',
    file: PS_TS,
    anchor: "    log.debug('isEnforceable(%s) → 缓存 %s', host, cached);",
    broken: '    void diag(`isEnforceable(${host}) → 缓存 ${cached}`);\n',
  },
  {
    //   所以"没有报错"完全不能说明判据在验东西。
    label: '⑥ `parallel-store` 又自定义一份 `OfflineError` ⇒ 判定改 `instanceof` 就会静默失效',
    file: PSTORE_TS,
    anchor: "export { OfflineError, isOfflineError } from './offline';",
    broken: "export { OfflineError, isOfflineError } from './offline';\n"
          + 'export class OfflineError extends Error { readonly isOfflineError = true; }',
  },
  {
    //   ★★ 锚点同样去掉了行尾 `\n`（见 ③ 的说明）。
    label: '⑦ 拆掉 `dispatch` 的 `default` ⇒ 未知 kind 又静默落空',
    file: SW_TS,
    anchor: '    default: {',
    broken: '    // 缺陷版：把 default 注释掉',
  },
  {
    //     ⇒ 只有真的加一个 kind 才能证明它现在会红。
    label: '⑧ 契约加一个 kind 而 dispatch 不实现 ⇒ 契约同步判据必须红',
    file: MSGS_TS,
    anchor: "  | { kind: 'par.list' }",
    broken: "  | { kind: 'par.list' }\n  | { kind: 'definitely.not.implemented' }",
  },
  {
    //
    //     （`debug` 默认不输出，等于没有）。
    //
    //
    //     用"整行内容"作为锚点即可，替换后那两行参数仍然接得上。
    label: '⑨ 把 `addOne` 失败的 `log.error` 降级为 `log.debug` ⇒ 装不上又变静默',
    file: TABRULES_TS,
    //     与这里的 `…%s',` 不同。
    anchor: "log.error('addRule #%d **失败**：%s',",
    broken: "log.debug('addRule #%d **失败**：%s',",
  },
  {
    //   ★ 锚点用**实测原文**（猜标签名会 SKIP）。
    label: '⑫ 重新放一个孤儿 id（HTML 有、TS 零引用）⇒ 双向判据必须红',
    file: PH_TS,
    anchor: '            <button id="cloud-account" class="cloud-account hidden" type="button"',
    broken: '            <button id="cloud-account" class="cloud-account hidden" type="button"\n'
          + '              aria-haspopup="menu" aria-expanded="false"></button>\n'
          + '            <div id="definitely-orphan-id"></div>',
  },
  {
    label: '⑬ 拆掉 loadSnapshot 的 catch 留痕 ⇒ 离线读缓存失败又变静默',
    file: ACACHE_TS,
    anchor: "    log.warn('loadSnapshot 读缓存失败 ⇒ 离线时没有可回落的数据：%s', (e as Error)?.message ?? e);",
    broken: '    // 缺陷版：留痕被拆掉，失败与"从未同步过"又长得一样',
  },
  {
    label: '⑭ 拆掉 probeScheme 的失败留痕 ⇒ 两个探测都失败又变静默',
    file: SAUTH_TS,
    anchor: "  log.warn('probeScheme(%s) 两个探测都失败（https 与 http 的 favicon 都不通）⇒ '",
    broken: "  void 0; // 缺陷版：失败留痕被拆掉",
  },
  {
    label: '⑮ 拆掉 listFavorites 的 catch 留痕 ⇒ 收藏静默变成默认书签',
    file: FAV_TS,
    anchor: "    log.warn('listFavorites 读 storage.local 失败 ⇒ 回落到内置默认书签（用户的收藏这次看不到）：%s',",
    broken: '    // 缺陷版：留痕被拆掉',
  },
  {
    label: '㉓ 拆掉 schemeOfAccount 的 catch 留痕 ⇒ 读账号失败静默按 https（内网 http 打不开）',
    file: PS_TS,
    anchor: "    log.warn('schemeOfAccount(%s) 读账号失败 ⇒ 按 https 兜底（内网 http 站点会打不开）：%s',",
    broken: '    // 缺陷版：留痕被拆掉 ⇒ 又变成"只看到打不开的页面"',
  },
  {
    label: '㉔ 拆掉 terminateLoginState 的 jar 清扫留痕 ⇒ Cookie 留在真实 jar 而无人知',
    file: PS_TS,
    anchor: "    log.warn('terminateLoginState(%s) jar 清扫失败 ⇒ 该账号的 Cookie 可能仍留在真实 jar 里：%s',",
    broken: '    // 缺陷版：留痕被拆掉（原来的注释"清扫失败不影响快照终结"）',
  },
  {
    //   所以它顺带验了"第二种口径也真的能红"。
    label: '㉕ 拆掉 getSessionRules 失败的 error 留痕 ⇒ 孤儿规则与 id 撞车都静默',
    file: TABRULES_TS,
    anchor: "log.error('getSessionRules 失败 ⇒ 孤儿规则无法清理、且规则 id 将从 %d 重新分配（会撞上旧规则，'",
    broken: "// 缺陷版：留痕被拆掉",
  },
  {
    label: '㉖ 拆掉 readTranslationSettings 失败的留痕 ⇒ 用户以为"我的设置被重置了"',
    file: TRANSLATE_TS,
    anchor: "    log.warn('读翻译设置失败 ⇒ 本次渲染用默认值（用户之前改的设置这一次看不到）：%s',",
    broken: '    // 缺陷版：留痕被拆掉',
  },
  {
    label: '㉗ 拆掉 readBoxConfig 的失败留痕 ⇒ 轮盘静默显示错的盒子集合',
    file: WHEEL_TS,
    anchor: "    log.warn('读盒子配置失败 %d/3 处 ⇒ 轮盘按默认值渲染（盒子可能少、已停用的可能又出现）：%s',",
    broken: '    // 缺陷版：留痕被拆掉',
  },
  {
    //   回到"接口摆在那里从没接线"的状态。
    //     于是文件没被改、判据当然绿 ⇒ 反证器报 `空断言`。
    label: '⑯ 注释掉 installLogPersist() 的模块级调用 ⇒ 落盘通道又断线',
    file: SW_TS,
    anchor: 'installLogPersist();',
    broken: '// 缺陷版：不装 sink（日志只活在内存里，SW 一回收就没了）',
  },
  {
    // ★ 第 14 节的第二半：读回来的那一半断掉。
    label: '⑰ 拆掉 replayLogPersist 的模块级调用 ⇒ 历史日志进不了诊断包',
    file: SW_TS,
    anchor: 'void replayLogPersist();',
    broken: '// 缺陷版：不回灌历史日志',
  },
  {
    //   ★ 这一条防的是"回灌那条路把落盘通道变成反馈回路"。
    label: '⑱ restoreToRing 里调 sink ⇒ 回灌变成自我重写的回路',
    file: LOG_TS,
    anchor: '  const keep = usable.slice(-RING_SIZE);',
    broken: '  const keep = usable.slice(-RING_SIZE);\n'
          + '  // 缺陷版：把记录喂回 sink（回路）\n'
          + '  if (sink) for (const r of keep) sink(r);',
  },
  {
    //   ⇒ 前端日志又只留在自己的环境里，永远进不了诊断包。
    //   ★ 锚点不带 `\n`（规则 25 的教训）。
    label: '⑲ 拆掉 parallel.ts 的 installLogForwarding() 调用 ⇒ 前端日志又出不去',
    file: PANEL_TS,
    anchor: 'installLogForwarding();',
    broken: 'void 0; // 缺陷版：不装转发器',
  },
  {
    label: '⑳ ql.log 不再 restoreToRing（转发白做）',
    file: SW_TS,
    anchor: 'const accepted = restoreToRing(records);',
    broken: 'const accepted = records.length; // 缺陷版：不入环',
  },
  {
    label: '㉑ getForwardingLogger 转发前不打码',
    file: LOG_TS,
    anchor: '        forwarder({ t: Date.now(), level, ns, msg: redact(formatArgs(a)) });',
    broken: '        forwarder({ t: Date.now(), level, ns, msg: formatArgs(a) });',
  },
  {
    label: '㉒ sendSafe 的 catch 又变静默 ⇒ 后台不通时界面一切照旧',
    file: PANEL_TS,
    anchor: "    log.debug('sendSafe(%s) 失败 ⇒ 折成 null（后台重启/无接收端？）：%s',",
    broken: '    // 缺陷版：静默',
  },
];

const runFile = promisify(execFile);
const TMP = join(ROOT, 'tmp');
const LIMIT = Math.max(2, Math.min(6, os.availableParallelism?.() ?? os.cpus().length ?? 4));
const relOf = (f) => f.slice(ROOT.length + 1);

// 每个用例在自己的临时副本里注入缺陷并运行验收；真实仓库源码从不被改动。
function prepareCaseCopy(i) {
  const dir = join(TMP, `falsify-logredaction-case-${i}`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (const rel of ['packages/extension/src', 'tools/verify']) {
    cpSync(join(ROOT, rel), join(dir, rel), { recursive: true, force: true });
  }
  const distBg = join(ROOT, 'dist', 'background.js');
  if (existsSync(distBg)) {
    mkdirSync(join(dir, 'dist'), { recursive: true });
    cpSync(distBg, join(dir, 'dist', 'background.js'));
  }
  return dir;
}

async function runCheck(dir) {
  const check = join(dir, 'tools', 'verify', 'verify-log-redaction.mjs');
  try {
    await runFile(process.execPath, [check], { cwd: dir, stdio: 'pipe', encoding: 'utf8' });
    return false; // 退出码 0 = 没红
  } catch {
    return true; // 非 0 = 红了
  }
}

const failures = [];
const initial = new Map();
for (const c of CASES) {
  if (!initial.has(c.file)) initial.set(c.file, readFileSync(c.file, 'utf8'));
}

console.log('=== 基线（未改动）：验收必须通过 ===');
const baselineGreen = !(await runCheck(ROOT));
console.log(`  ${baselineGreen ? 'OK  ' : 'FAIL'} 基线${baselineGreen ? '通过' : '不通过 —— 先修验收本身'}`);
if (!baselineGreen) failures.push('基线就不通过');

const caseResults = new Array(CASES.length);
let next = 0;
async function worker() {
  for (;;) {
    const i = next++;
    if (i >= CASES.length) return;
    const c = CASES[i];
    const dir = prepareCaseCopy(i);
    try {
      const rel = relOf(c.file);
      const target = join(dir, rel);
      const original = readFileSync(target, 'utf8');
      const crlf = original.includes('\r\n');
      const norm = (s) => s.replace(/\r\n/g, '\n');
      const originalN = norm(original);
      const anchorN = norm(c.anchor);
      if (!originalN.includes(anchorN)) {
        caseResults[i] = { kind: 'skip', label: c.label, rel };
        continue;
      }
      const brokenN = originalN.replace(anchorN, norm(c.broken));
      // 在副本中一次性替换锚点
      writeFileSync(target, crlf ? brokenN.replace(/\n/g, '\r\n') : brokenN, 'utf8');
      const red = await runCheck(dir);
      caseResults[i] = { kind: red ? 'red' : 'green', label: c.label, rel };
    } catch (e) {
      caseResults[i] = { kind: 'error', label: c.label, rel: relOf(c.file), message: String(e) };
    }
  }
}
await Promise.all(Array.from({ length: LIMIT }, () => worker()));

for (const r of caseResults) {
  console.log(`\n=== ${r.label} ===`);
  if (r.kind === 'skip') {
    console.log(`  SKIP 锚点没找到（源码变了？）${r.rel}`);
    failures.push(`${r.label}：锚点没找到`);
  } else if (r.kind === 'red') {
    console.log('  OK   如期变红 —— 反证有效');
  } else if (r.kind === 'green') {
    console.log('  FAIL 缺陷版下仍然绿 ⇒ 这条验收是空断言！');
    failures.push(`${r.label}：缺陷版下仍绿`);
  } else {
    console.log(`  FAIL 用例执行异常：${r.message}`);
    failures.push(`${r.label}：${r.message}`);
  }
}
for (let i = 0; i < CASES.length; i++) rmSync(join(TMP, `falsify-logredaction-case-${i}`), { recursive: true, force: true });

console.log('\n=== 还原核对 ===');
// 真实文件从未被改写：逐字节等于运行前快照，并且修复标记仍在。
const touched = [...new Set(CASES.map((c) => c.file))];
const COVERED = [LOG_TS, SW_TS, PANEL_TS, PS_TS, PSTORE_TS, MSGS_TS, TABRULES_TS, PH_TS,
  ACACHE_TS, SAUTH_TS, FAV_TS,
  TRANSLATE_TS, WHEEL_TS];
const uncovered = touched.filter((f) => !COVERED.includes(f));
if (uncovered.length) failures.push(`还原核对漏了：${uncovered.join(', ')}`);

for (const f of COVERED) {
  const short = f.slice(ROOT.length + 1);
  // 每个文件里那个"本轮修好的东西"必须仍在
  const marker = f === LOG_TS ? 'return redact(text);'
    : f === SW_TS ? 'out.logs = drain();'
    : f === PANEL_TS ? 'appLogs:'
    : f === PS_TS ? "log.debug('isEnforceable(%s) → 缓存 %s', host, cached);"
    : f === PSTORE_TS ? "export { OfflineError, isOfflineError } from './offline';"
    : f === MSGS_TS ? "| { kind: 'par.list' }"
    : f === TABRULES_TS ? "log.error('addRule #%d **失败**：%s',"
    : f === PH_TS ? 'id="cloud-account"'
    : f === ACACHE_TS ? 'log.warn(\'loadSnapshot 读缓存失败'
    : f === SAUTH_TS ? "log.warn('probeScheme(%s) 两个探测都失败"
    : f === FAV_TS ? 'log.warn(\'listFavorites 读 storage.local 失败'
    : f === TRANSLATE_TS ? 'log.warn(\'读翻译设置失败'
    : 'log.warn(\'读盒子配置失败';
  const restored = readFileSync(f, 'utf8');
  const ok = restored === initial.get(f) && restored.includes(marker)
    && !restored.includes('definitely.not.implemented')
    && !restored.includes('// 缺陷版：不记 error')
    && !restored.includes('// 缺陷版：留痕被拆掉')
    && !restored.includes('// 缺陷版：失败留痕被拆掉');
  if (!ok) failures.push(`${short} 还原不完整（marker=${marker}）`);
  console.log(`  ${ok ? 'OK  ' : 'FAIL'} ${short} 已还原（含 ${marker.slice(0, 40)}）`);
}

const total = CASES.length + 1;
const passed = total - failures.length;
console.log(`\nRESULT: ${passed}/${total} ${failures.length ? '—— 失败：' + failures.join('; ') : '反证通过（验收有效且已还原）'}`);
process.exit(failures.length ? 1 : 0);

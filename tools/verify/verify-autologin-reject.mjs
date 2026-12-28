// 回绝即停与时间基准判据

import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..', '..');
const SRC = join(ROOT, 'packages', 'extension', 'src');
const TOOLS = join(ROOT, 'tools', 'verify');

const results = [];
const check = (name, ok, extra = '') => {
  results.push({ name, ok });
  console.log(`  ${ok ? 'OK  ' : 'FAIL'} ${name}${extra ? '  ' + extra : ''}`);
};

const read = (rel, base = SRC) => readFileSync(join(base, rel), 'utf8');
const countOf = (hay, needle) => {
  let n = 0;
  let i = hay.indexOf(needle);
  while (i !== -1) {
    n += 1;
    i = hay.indexOf(needle, i + needle.length);
  }
  return n;
};
// 只认代码不认注释
const stripComments = (s) =>
  s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/[^\n]*/g, '$1');

// 被测的 SW 源文件
const SW = 'background/service-worker.ts';
const CONTENT = 'content/auto-login.ts';
const TIME = 'shared/time.ts';
const PS = 'background/core/parallel-session.ts';
const TR = 'background/core/tab-rules.ts';
const UI = 'ui/parallel/parallel.ts';
const FALSIFY_FORENSICS = 'verify-falsify-forensics.mjs';

const sw = read(SW);
const content = read(CONTENT);
const time = read(TIME);
const ps = read(PS);
const tr = read(TR);
const ui = read(UI);
const falsifyForensics = read(FALSIFY_FORENSICS, TOOLS);
const allSrc = [sw, content, time, ps, tr, ui];
const allCode = stripComments(allSrc.join('\n'));

console.log('=== 前提 ===');
check('三个源文件都读得到（service-worker / auto-login / time）',
  [sw, content, time].every((s) => s.length > 500));
check('`stampLocal` 只有一处实现（代码里 `getTimezoneOffset` 只出现 1 次）',
  countOf(allCode, 'getTimezoneOffset') === 1,
  `${countOf(allCode, 'getTimezoneOffset')} 次（注释里的引用不算）`);
check('`shared/time.ts` 导出 `stampLocal`（导出名就是契约）',
  /export function stampLocal\(/.test(time));

// 取拒绝分支那段代码
const REJECT_IF = "if (!boundHostBare || senderHost !== boundHostBare) {";
const rejectAt = sw.indexOf(REJECT_IF);
const rejectWin = rejectAt === -1 ? '' : sw.slice(rejectAt, rejectAt + 1600);

console.log('\n=== ② 后台：拒绝必须明确回 `retry: false` ===');
check('找得到拒绝分支（`!boundHostBare || senderHost !== boundHostBare`）',
  rejectAt !== -1, rejectAt === -1 ? '锚点没匹配上' : '');
check('拒绝分支回 `{ retry: false, reason: … }`（不是 `null` —— 那会让内容脚本继续退避）',
  /sendResponse\(\{\s*retry:\s*false,\s*reason:[\s\S]{0,120}?\}\);/.test(rejectWin));
check('拒绝日志走降噪函数 `noteAutoLoginRejected(`（同 tab+frame+reason 十秒内只记首条）',
  /noteAutoLoginRejected\(\{/.test(rejectWin) && /function noteAutoLoginRejected\(/.test(sw));
check('降噪函数把被吞掉的次数带出来（`suppressed`）',
  /suppressed/.test(sw) && /forensics\('autoLoginRejected'/.test(sw));
check('降噪窗口是显式常量 `REJECT_DEDUPE_MS`（不是散落的魔法数）',
  /const REJECT_DEDUPE_MS = 10_000;/.test(sw));

console.log('\n=== ③ 后台：没有待登录凭据也要回绝 ===');
check('没有 pending 时回 `retry: false` + `no-pending-creds`',
  /sendResponse\(creds \?\? \{\s*retry:\s*false,\s*reason:\s*'no-pending-creds'\s*\}\)/.test(sw));

// 取守卫那段代码
const GUARD = "if (res && typeof res === 'object' && (res as { retry?: unknown }).retry === false) {";
const SCHED = 'window.setTimeout(() => void requestCredentials(attempt + 1)';
const guardAt = content.indexOf(GUARD);
const schedAt = content.indexOf(SCHED);

console.log('\n=== ④ 内容脚本：收到回绝就停（且排在退避之前） ===');
check('找得到 `retry === false` 守卫', guardAt !== -1, guardAt === -1 ? '锚点没匹配上' : '');
check('守卫**排在**退避调度之前（顺序反了 = 还会再问一次，且这一条最难从行为上看出来）',
  guardAt !== -1 && schedAt !== -1 && guardAt < schedAt,
  guardAt === -1 || schedAt === -1 ? '锚点缺失' : `guard@${guardAt} sched@${schedAt}`);
const guardWin = guardAt === -1 ? '' : content.slice(guardAt, guardAt + 600);
check('守卫块里 `return`（不是 `return requestCredentials(...)` 之类的续命写法）',
  /return;\s*\}/.test(guardWin));
check('守卫之后没有"先排下一次、再判断"的残留（代码里该形态只出现 1 次）',
  countOf(stripComments(content), '(res as { retry?: unknown }).retry === false') === 1,
  `${countOf(stripComments(content), '(res as { retry?: unknown }).retry === false')} 次`);

// 诊断埋点文本
const diagNeedle = '${stampLocal()} ${msg}';
const isoSlice = 'toISOString().slice(11, 23)';

console.log('\n=== ⑤ 诊断包只许一种时间基准（本地 + 偏移 + 日期） ===');
check('代码里没有 `toISOString().slice(11, 23)`（UTC 无日期，正是要被消灭的形态）',
  countOf(allCode, isoSlice) === 0, `${countOf(allCode, isoSlice)} 次（注释里的引用不算）`);
check('两处 diag 环写入都走 `stampLocal()`（parallel-session + tab-rules）',
  countOf(allSrc.join('\n'), diagNeedle) === 2, `${countOf(allSrc.join('\n'), diagNeedle)} 处`);
check('诊断包 `exportedAt` 用 `stampLocal()`（备份导出已移除，仅保留唯一一处）',
  countOf(allSrc.join('\n'), 'exportedAt: stampLocal()') === 1,
  `${countOf(allSrc.join('\n'), 'exportedAt: stampLocal()')} 处`);
check('没有 `exportedAt: new Date().toISOString()` 残留',
  countOf(allSrc.join('\n'), 'exportedAt: new Date().toISOString()') === 0);
check('反证脚本的两个注入锚点也跟上了（`verify-falsify-forensics.mjs` 不再钉旧形态）',
  countOf(falsifyForensics, isoSlice) === 0 && countOf(falsifyForensics, 'stampLocal()') === 2,
  `${countOf(falsifyForensics, isoSlice)} / ${countOf(falsifyForensics, 'stampLocal()')}`);

console.log('\n=== ⑥ 自证：改回缺陷形态必须变红 ===');

const redOf = (name, mutate) => {
  const m = mutate();
  if (m === null) return false;
  const preds = {
    '后台拒绝回 null': () => /sendResponse\(\{\s*retry:\s*false,\s*reason:[\s\S]{0,120}?\}\);/.test(m.sw ?? ''),
    '内容脚本继续退避': () => {
      const g = (m.content ?? '').indexOf(GUARD);
      const s = (m.content ?? '').indexOf(SCHED);
      return g !== -1 && s !== -1 && g < s;
    },
    'exportedAt 回到 ISO': () => countOf(m.ui ?? '', 'exportedAt: stampLocal()') === 1,
    '诊断包出现 UTC 无日期': () => countOf(m.ps ?? '', isoSlice) === 0,
  }[name];
  return preds ? preds() : false;
};

const f1 = redOf('后台拒绝回 null', () => ({
  sw: sw.replace(/sendResponse\(\{\s*retry:\s*false,\s*reason:[\s\S]{0,160}?\}\);/, 'sendResponse(null);'),
}));
check('① 拒绝分支改回 `sendResponse(null)` ⇒ ②-a 的判据变红', f1 === false);

const f2 = redOf('内容脚本继续退避', () => ({
  content: content.replace(GUARD, "if (res && typeof res === 'object' && (res as { retry?: unknown }).retry === true) {"),
}));
check('② 内容脚本把 `retry === false` 改成 `=== true` ⇒ ④-a 的判据变红', f2 === false);

const f3 = redOf('exportedAt 回到 ISO', () => ({
  ui: ui.replace('exportedAt: stampLocal(),', 'exportedAt: new Date().toISOString(),'),
}));
check('③ 诊断包 `exportedAt` 回到 `toISOString()` ⇒ ⑤-c 的判据变红', f3 === false);

const f4 = redOf('诊断包出现 UTC 无日期', () => ({
  ps: ps.replace(diagNeedle, '${new Date().toISOString().slice(11, 23)} ${msg}'),
}));
check('④ diag 环写入回到 UTC 无日期 ⇒ ⑤-a 的判据变红', f4 === false);

// 失败断言数
const bad = results.filter((r) => !r.ok).length;
console.log(`\n=== 汇总：${results.length - bad}/${results.length} 通过 ===`);
if (bad) {
  console.log('\n★ 修法：按上面 FAIL 的那一条，把源码改回「明确回绝」/「stampLocal」形态；');
  console.log('  两条契约分别落在 `service-worker.ts` 的拒绝分支与 `content/auto-login.ts` 的守卫。');
}
console.log(bad === 0 ? 'RESULT: OK' : `RESULT: ${bad} 处不符`);
process.exit(bad === 0 ? 0 : 1);

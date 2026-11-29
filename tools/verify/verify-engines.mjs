// 翻译引擎只许两路

import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..', '..');
const SRC = join(ROOT, 'packages', 'extension', 'src');

const results = [];
const check = (name, ok, extra = '') => {
  results.push({ name, ok });
  console.log(`  ${ok ? 'OK  ' : 'FAIL'} ${name}${extra ? '  ' + extra : ''}`);
};

const read = (rel) => readFileSync(join(SRC, rel), 'utf8');
const countOf = (hay, needle) => {
  let n = 0;
  let i = hay.indexOf(needle);
  while (i !== -1) {
    n += 1;
    i = hay.indexOf(needle, i + needle.length);
  }
  return n;
};
// 只认代码的剥离
const stripComments = (s) =>
  s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/[^\n]*/g, '$1');

let engines;
let uiTs;
let uiHtml;
let sw;
try {
  engines = read('shared/engines.ts');
  uiTs = read('ui/translate/translate.ts');
  uiHtml = read('ui/translate/translate.html');
  sw = read('background/service-worker.ts');
} catch (e) {
  console.log(`  FAIL 前提：源文件读不到 —— ${e.message}`);
  process.exit(1);
}
// 统一换行
const nl = (s) => s.replace(/\r\n/g, '\n');
const E = stripComments(nl(engines));
const U = stripComments(nl(uiTs));
const H = nl(uiHtml);
const W = stripComments(nl(sw));

const engineIds = (s) => {
  const m = /export type EngineId =([^;]+);/.exec(s);
  return m ? m[1].split('|').map((v) => v.trim().replace(/'/g, '')) : [];
};
const implOf = (s) => {
  const m = /const IMPL[^{]*\{([\s\S]*?)\n\};/.exec(s);
  return m ? m[1] : '';
};
const orderOf = (s) => {
  const m = /const FREE_ENGINES[^=]*=\s*\[([^\]]*)\]/.exec(s);
  return m ? [...m[1].matchAll(/'([a-z]+)'/g)].map((x) => x[1]) : [];
};
const uiIds = (s) => {
  const m = /const ENGINES: EngineMeta\[\] = \[([\s\S]*?)\n\];/.exec(s);
  return m ? [...m[1].matchAll(/id: '([a-z]+)'/g)].map((x) => x[1]) : [];
};
const legacyOf = (s) => {
  const m = /const legacy[^{]*\{([\s\S]*?)\n  \};/.exec(s);
  return m ? m[1] : '';
};

const preds = {
  ids: (s) => engineIds(s).join(',') === 'auto,deepseek,youdao,mymemory',
  impl: (s) => {
    const b = implOf(s);
    return (
      countOf(b, 'viaYoudao') === 1 &&
      countOf(b, 'viaMyMemory') === 1 &&
      countOf(b, 'via') === 2 &&
      !s.includes('viaTransmart') &&
      !s.includes('viaLingva')
    );
  },
  order: (s) => orderOf(s).join(',') === 'youdao,mymemory',
  legacy: (s) => {
    const b = legacyOf(s);
    return countOf(s, 'transmart') === 1 &&
      countOf(s, 'lingva') === 1 &&
      b.includes("transmart: 'auto'") &&
      b.includes("lingva: 'auto'");
  },
  timeout: (s) =>
    s.includes('const YOUDAO_TIMEOUT_MS = 3000;') &&
    s.includes('timeoutOf(engine)') &&
    countOf(s, 'timeoutOf(') >= 3,
  ui: (s) => {
    const ids = uiIds(s);
    return (
      ids.join(',') === 'auto,deepseek,youdao,mymemory' &&
      !U.includes("id: 'transmart'") &&
      !U.includes("id: 'lingva'")
    );
  },
};

console.log('=== ① 引擎清单：只剩两路 ===');
check('② `EngineId` 恰好四值（auto / deepseek / youdao / mymemory）', preds.ids(E), `实际 ${engineIds(E).join(' | ')}`);
check('③ `IMPL` 恰好两路，且全仓没有 viaTransmart / viaLingva', preds.impl(E));
check('④ 自动顺序是 youdao → mymemory（有道在前）', preds.order(E), `实际 ${orderOf(E).join(' → ')}`);
check('⑤ transmart / lingva 各只出现一次且都落回 auto', preds.legacy(E));

console.log('\n=== ② 超时：查词不该陪整句等满 8s ===');
check('⑥ 有道 3s + 显式分支走 `timeoutOf(engine)`', preds.timeout(E));

console.log('\n=== ③ 界面与文案不再提下架的引擎 ===');
check('⑦ UI 引擎卡恰好 4 条且无下架项', preds.ui(U));
check('⑦-b 翻译面板的告知条只提 网易有道 / MyMemory', H.includes('网易有道 / MyMemory') && !H.includes('腾讯') && !H.includes('Lingva'));
check(
  '⑦-c 词典释义的报错文案指向 MyMemory，不再指向腾讯',
  W.includes('「MyMemory」') && !W.includes('腾讯交互翻译'),
);
check('⑦-d 历史记录的引擎占用注释不再是 transmart', !E.includes('transmart /') && !U.includes('transmart /'));

console.log('\n=== ④ 自证：改回缺陷形态必须变红 ===');

const red = (label, mutate, key) => {
  const m = mutate();
  const empty = m === null || m === undefined;
  check(`⑧ ${label} ⇒ 判据变红`, !empty && preds[key](m) === false);
};

red('把 transmart 加回 `EngineId`', () =>
  E.replace(
    "export type EngineId = 'auto' | 'deepseek' | 'youdao' | 'mymemory';",
    "export type EngineId = 'auto' | 'deepseek' | 'transmart' | 'youdao' | 'mymemory';",
  ), 'ids');

red('把 `lingva: viaLingva` 加回 `IMPL`', () =>
  E.replace('  mymemory: viaMyMemory,\n};', '  mymemory: viaMyMemory,\n  lingva: viaLingva,\n};'), 'impl');

red('把自动顺序改回 MyMemory 优先', () =>
  E.replace("const FREE_ENGINES: readonly FreeEngineId[] = ['youdao', 'mymemory'];",
    "const FREE_ENGINES: readonly FreeEngineId[] = ['mymemory', 'youdao'];"), 'order');

red('把老设置值的回落表删掉一格', () =>
  E.replace("    lingva: 'auto',\n", ''), 'legacy');

red('把有道的超时改回 8s 一把梭', () =>
  E.replace('const YOUDAO_TIMEOUT_MS = 3000;', 'const YOUDAO_TIMEOUT_MS = 8000;'), 'timeout');

red('把「腾讯」引擎卡加回设置页', () =>
  U.replace("  {\n    id: 'youdao',", "  {\n    id: 'transmart',\n    name: '腾讯交互翻译 TranSmart',\n    desc: 'x',\n  },\n  {\n    id: 'youdao',"), 'ui');

const bad = results.filter((r) => !r.ok).length;
console.log(`\n=== 汇总：${results.length - bad}/${results.length} 通过 ===`);
if (bad) {
  console.log('\n★ 修法：`shared/engines.ts` 的 EngineId / IMPL / FREE_ENGINES / normalizeEngineId 四处对齐；');
  console.log('  界面文案在 `ui/translate/translate.html` 与 `translate.ts` 的 ENGINES 表。');
}
console.log(bad === 0 ? 'RESULT: OK' : `RESULT: ${bad} 处不符`);
process.exit(bad === 0 ? 0 : 1);

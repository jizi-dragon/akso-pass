// 死协议判据
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripComments as stripCommentsShared } from './_lib/strip-comments.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SRC = path.join(ROOT, 'packages', 'extension', 'src');

let bad = 0;
const ok = (m) => console.log(`  ✓ ${m}`);
const fail = (m) => { console.log(`  ✗ ${m}`); bad++; };

/** 所有 TS 源文件（相对 SRC 的路径） */
function walk(dir) {
  const out = [];
  for (const e of readdirSync(dir)) {
    const p = path.join(dir, e);
    if (statSync(p).isDirectory()) {
      out.push(...walk(p));
    } else if (e.endsWith('.ts')) {
      out.push(p);
    }
  }
  return out;
}

// 剥注释（判据读代码）
const stripComments = stripCommentsShared;

const FILES = walk(SRC).map((abs) => ({
  rel: path.relative(SRC, abs).replace(/\\/g, '/'),
  code: stripComments(readFileSync(abs, 'utf8')),
}));

// 只声明协议的源文件
const DEF_ONLY = new Set(['shared/messages.ts', 'shared/types.ts']);

/** 收集某个正则在哪些文件里命中 */
function filesMatching(re) {
  const hits = new Set();
  for (const f of FILES) {
    if (re.test(f.code)) {
      hits.add(f.rel);
    }
  }
  return hits;
}

// 只有两个文件的协议白名单
const ALLOWED_SINGLE_FILE = {
  hold: '`hold` 是 BridgeDownPayload（background → 壳的应答），壳只接收不发送',
  'ql.diag': '管理页「导出诊断」按钮已移除；ql.diag 保留为 service-worker 诊断接口，由 tools/verify 台架直接发送调用',
};

console.log('=== 前提 ===');
for (const must of ['shared/messages.ts', 'shared/types.ts', 'background/service-worker.ts']) {
  if (FILES.some((f) => f.rel === must)) {
    ok(`${must} 存在`);
  } else {
    fail(`${must} 读不到 —— 锚点漂了，后面的结论全不可信`);
  }
}
if (bad) {
  console.error('\n前提不成立，直接停。');
  process.exit(2);
}

// 判一个协议名的对端
function checkFamily(label, re) {
  console.log(`\n=== ${label} ===`);
  const defFile = FILES.find((f) => f.rel === (label.includes('桥') ? 'shared/types.ts' : 'shared/messages.ts'));
  const names = new Set();
  for (const m of defFile.code.matchAll(re)) {
    names.add(m[1]);
  }
  if (!names.size) {
    fail(`在 ${defFile.rel} 里一个都没抓到 —— 正则锚点漂了？`);
    return;
  }
  console.log(`  （共 ${names.size} 个：${[...names].join(', ')}）`);

  const dead = [];
  for (const name of names) {
    // 找引用该协议名的文件
    const hits = filesMatching(new RegExp(`['"\`]${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"\`]`));
    const outsideDef = [...hits].filter((h) => !DEF_ONLY.has(h));

    if (ALLOWED_SINGLE_FILE[name]) {
      ok(`${name} —— 白名单：${ALLOWED_SINGLE_FILE[name]}`);
      continue;
    }

    if (outsideDef.length === 0) {
      dead.push({ name, kind: '类型孤儿（只被声明，没有任何处理方）', hits: [...hits] });
    } else if (outsideDef.length === 1 && /service-worker\.ts|parallel-session\.ts/.test(outsideDef[0])) {
      dead.push({ name, kind: '零发送方（只有处理方，永不被走到）', hits: [...hits] });
    }
  }

  if (dead.length) {
    for (const d of dead) {
      fail(`${d.name} —— ${d.kind}　命中：${d.hits.join(', ')}`);
    }
  } else {
    ok(`${names.size} 个协议都有对端（发送方或处理方之外至少还有一个文件）`);
  }
}

checkFamily('扩展内部消息 kind（`messages.ts`）', /\{\s*kind:\s*'([a-z][a-zA-Z0-9.]*)'/g);

checkFamily('桥上行 op（`types.ts` 的 BridgeUpPayload）', /\{\s*op:\s*'([a-zA-Z][a-zA-Z0-9]*)'/g);

console.log(`\n${bad === 0 ? 'RESULT: OK' : `RESULT: ${bad} 处不符`}`);
process.exit(bad === 0 ? 0 : 1);

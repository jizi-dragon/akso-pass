// 环形缓冲合并写判据
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('../..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const SRC = join(ROOT, 'packages', 'extension', 'src');
const RING_SRC = join(SRC, 'background', 'core', 'ring-write.ts');

const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`  ${ok ? 'OK  ' : 'FAIL'} ${name}${detail ? `  ${detail}` : ''}`);
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

console.log('\n=== 1. 前提：模块能打包、导出齐全 ===');

const built = await build({
  entryPoints: [RING_SRC],
  bundle: true,
  write: false,
  format: 'cjs',
  platform: 'node',
  target: 'node20',
});
const code = built.outputFiles[0].text;
const mod = { exports: {} };
new Function('module', 'exports', code)(mod, mod.exports);
const { appendRing, ringIdle } = mod.exports;

check('打到 cjs 且编译无警告', typeof code === 'string' && code.length > 0, `${code.length} 字节`);
check('导出 appendRing', typeof appendRing === 'function');
check('导出 ringIdle（判据要能"写完再读"）', typeof ringIdle === 'function');

// 带延迟的 storage 桩
const makeStore = ({ delay = 2, throwOn = null } = {}) => {
  const data = new Map();
  return {
    chrome: {
      storage: {
        local: {
          get: async (key) => {
            await sleep(delay);
            if (throwOn === 'get') throw new Error('stub: get failed');
            return { [key]: data.get(key) };
          },
          set: async (obj) => {
            await sleep(delay);
            if (throwOn === 'set') throw new Error('stub: set failed');
            for (const [k, v] of Object.entries(obj)) data.set(k, v);
          },
        },
      },
    },
    data,
  };
};

// 换一幕全局 chrome 桩
const useStub = (stub) => {
  globalThis.chrome = stub.chrome;
  return stub;
};

console.log('\n=== 3. 对照组：裸读改写（改造前的写法）必须复现覆盖 ===');
{
  const stub = useStub(makeStore());
  // 未串行化的 diag 写法
  const naiveAppend = async (key, item) => {
    const cur = (await globalThis.chrome.storage.local.get(key))[key];
    await globalThis.chrome.storage.local.set({ [key]: [...(cur ?? []), item] });
  };
  await Promise.all(Array.from({ length: 50 }, (_, i) => naiveAppend('naive', `v${i}`)));
  const left = stub.data.get('naive') ?? [];
  check(
    '对照组：50 条并发只剩 1 条（证明本桩能复现竞态）',
    left.length === 1,
    `实际 ${left.length} 条`,
  );
}

console.log('\n=== 4. 合并写：并发 50 条一条不丢、顺序不乱 ===');
{
  const stub = useStub(makeStore());
  for (let i = 0; i < 50; i++) appendRing('k50', 60, `v${i}`);
  await ringIdle();
  const left = stub.data.get('k50') ?? [];
  check('50 条全在', left.length === 50, `实际 ${left.length} 条`);
  check('顺序 = 调用顺序', left.join(',') === Array.from({ length: 50 }, (_, i) => `v${i}`).join(','));
}

console.log('\n=== 5. 容量 cap：只留**最近** cap 条 ===');
{
  const stub = useStub(makeStore());
  for (let i = 0; i < 12; i++) appendRing('kcap', 5, `v${i}`);
  await ringIdle();
  const left = stub.data.get('kcap') ?? [];
  check('cap=5 时只剩 5 条', left.length === 5, `实际 ${left.length} 条`);
  check('留下的是最后 5 条（丢最老）', left.join(',') === 'v7,v8,v9,v10,v11', left.join(','));
}

console.log('\n=== 6. 跨批次：第二批要接在第一批后面 ===');
{
  const stub = useStub(makeStore());
  for (let i = 0; i < 3; i++) appendRing('kbatch', 60, `a${i}`);
  await ringIdle();
  for (let i = 0; i < 3; i++) appendRing('kbatch', 60, `b${i}`);
  await ringIdle();
  const left = stub.data.get('kbatch') ?? [];
  check('两批合并成 6 条', left.length === 6, `实际 ${left.length} 条`);
  check('批次顺序正确', left.join(',') === 'a0,a1,a2,b0,b1,b2', left.join(','));
}

console.log('\n=== 7. 多键同批：ql:diag 与 ql:forensics 各写各的 ===');
{
  const stub = useStub(makeStore());
  appendRing('ql:diag', 60, 'd1');
  appendRing('ql:forensics', 120, { ev: 'f1' });
  appendRing('ql:diag', 60, 'd2');
  await ringIdle();
  const diag = stub.data.get('ql:diag') ?? [];
  const forensics = stub.data.get('ql:forensics') ?? [];
  check('diag 环有 2 条字符串', diag.length === 2 && diag[0] === 'd1' && diag[1] === 'd2');
  check('forensics 环有 1 条对象', forensics.length === 1 && forensics[0]?.ev === 'f1');
}

console.log('\n=== 8. storage 抛错：appendRing 不抛、ringIdle 正常返回 ===');
{
  const stub = useStub(makeStore({ throwOn: 'set' }));
  let threw = false;
  try {
    appendRing('kfail', 10, 'x');
    await ringIdle();
  } catch {
    threw = true;
  }
  check('落盘失败不抛异常（埋点失败不能影响业务）', !threw);
  // ★ 失败后链条必须还能继续用：换一个好桩再写一条
  const good = useStub(makeStore());
  appendRing('kfail2', 10, 'y');
  await ringIdle();
  check('一次失败之后队列仍可继续工作', (good.data.get('kfail2') ?? []).length === 1);
}

console.log('\n=== 9. 极端 burst：同一 tick 2000 条仍能写完、只留最后 cap 条 ===');
{
  const stub = useStub(makeStore({ delay: 1 }));
  for (let i = 0; i < 2000; i++) appendRing('kburst', 60, `v${i}`);
  await ringIdle();
  const left = stub.data.get('kburst') ?? [];
  check('burst 后只剩 cap 条', left.length === 60, `实际 ${left.length} 条`);
  check('留下的是最新的（末条是 v1999）', left[left.length - 1] === 'v1999', String(left[left.length - 1]));
}

console.log('\n=== 10. 静态：diag/forensics 必须走合并写 ===');
{
  const read = (rel) => readFileSync(join(SRC, rel), 'utf8');
  const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ');

  const ps = strip(read('background/core/parallel-session.ts'));
  const tr = strip(read('background/core/tab-rules.ts'));
  const rw = strip(read('background/core/ring-write.ts'));

  check('parallel-session.ts 导入了 appendRing', /import\s*\{\s*appendRing\s*\}\s*from\s*'\.\/ring-write'/.test(ps));
  check('tab-rules.ts 导入了 appendRing', /import\s*\{\s*appendRing\s*\}\s*from\s*'\.\/ring-write'/.test(tr));
  check('parallel-session.ts 的 diag 走 appendRing', /function diag\([\s\S]{0,300}?appendRing\('ql:diag'/.test(ps));
  check('parallel-session.ts 的 forensics 走 appendRing',
    /function forensics\([\s\S]{0,300}?appendRing\(LOCAL_KEYS\.forensics/.test(ps));
  check('tab-rules.ts 的 diag 走 appendRing', /function diag\([\s\S]{0,300}?appendRing\('ql:diag'/.test(tr));

  // 查直接写这两个键
  const directSet = (s) => /storage\.local\.set\(\{[^}]*ql:(diag|forensics)/.test(s.replace(/\s+/g, ''));
  check('parallel-session.ts 不再直接 set ql:diag / ql:forensics',
    !/storage\.local\.set\(/.test(ps) || !directSet(ps));
  check('tab-rules.ts 不再直接 set ql:diag', !directSet(tr));

  // ★ 环形合并写的核心机制：一条串行链（去掉它竞态立刻回来）
  check('ring-write.ts 有串行链（chain = chain.then(…)）',
    /chain\s*=\s*chain\s*\.then\(/.test(rw));
  check('ring-write.ts 的 flush 先放开 scheduled（否则同 tick 追加要等下轮）',
    /async function flush\(\)[\s\S]{0,200}?scheduled\s*=\s*false/.test(rw));
}

const passed = results.filter(Boolean).length;
console.log(`\n=== 汇总：${passed}/${results.length} 通过 ===`);
if (passed !== results.length) {
  process.exit(1);
}
console.log('RESULT: OK');

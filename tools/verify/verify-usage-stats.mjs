// 功能使用统计判据（个人中心「数据统计」+「日志信息」的数据层）
//
// ★ 这条判据治的是「统计错了但没人发现」：
//   ① 计数错（少记/多记/串功能）——页面上的数字看起来正常，只是不对；
//   ② 统计把功能拖挂 —— 统计写入必须静默失败，不能把功能打挂；
//      且写入必须收敛到 service worker 串行执行（多上下文并发读-改-写会丢次数）；
//   ③ 统计变成留痕 —— 只要多记一个字段（页面地址/账号/结果），它就从「计数」变成「记录」；
//   ④ 看日志把现场证据吃掉 —— 日志面板必须走只读的 `ql.logs`，不能复用会 drain 的 `ql.diag`。
//   ⇒ 所以这里既验「记对了」，也验「坏盘不抛」「表里没有内容字段」「日志面板是只读的」。
//
// 口径（2026-12-11 用户口径）：**只要次数，不要图表**；只统计四个走快捷键的功能。
//
// 做法：esbuild 把 shared/usage-stats.ts 打成 CJS，用假的 StorageArea 驱动纯逻辑；
//      不真起浏览器（与 verify-deeplinks 同一套路），秒级。
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const EXT = path.join(ROOT, 'packages', 'extension', 'src');
const SRC = path.join(EXT, 'shared', 'usage-stats.ts');
const OUT = path.join(ROOT, 'tmp', 'usage-stats.cjs');

let bad = 0;
const ok = (m) => console.log(`  ✓ ${m}`);
const fail = (m) => {
  console.log(`  ✗ ${m}`);
  bad++;
};
const is = (label, actual, expected) => {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) ok(label);
  else fail(`${label}\n      实际 ${a}\n      期望 ${e}`);
};
const truthy = (label, value) => (value ? ok(label) : fail(label));

if (!fs.existsSync(SRC)) {
  console.error(`✗ 找不到 ${SRC}`);
  process.exit(2);
}

fs.mkdirSync(path.dirname(OUT), { recursive: true });
await build({
  entryPoints: [SRC],
  outfile: OUT,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  logLevel: 'silent',
});

const mod = await import(pathToFileURL(OUT).href + `?t=${Date.now()}`);
const { USAGE_FEATURES, readUsage, recordUsage, clearUsage } = mod;

const KEY = 'ql:usageStats';
const EMPTY = { total: 0, features: {} };

/** 假 StorageArea：get(defaults) 语义与 chrome.storage 一致（缺键回落默认） */
function makeArea(seed = {}) {
  const store = { ...seed };
  const area = {
    store,
    failGet: false,
    failSet: false,
    async get(defaults) {
      if (area.failGet) throw new Error('get boom');
      const out = {};
      for (const [k, v] of Object.entries(defaults ?? {})) out[k] = k in store ? store[k] : v;
      return out;
    },
    async set(obj) {
      if (area.failSet) throw new Error('set boom');
      Object.assign(store, obj);
    },
  };
  return area;
}

console.log('\n=== ① 登记表：恰好四个快捷键功能 ===');
{
  const ids = USAGE_FEATURES.map((f) => f.id);
  is('登记的功能数 = 4', ids.length, 4);
  is('id 无重复', ids.length, new Set(ids).size);
  is('id 集合被钉死（用户口径的四个）', [...ids].sort(), [
    'quickJump',
    'quickLogin',
    'quickStatus',
    'translate',
  ]);
  truthy('id 全是 camelCase 标识符', ids.every((id) => /^[a-z][A-Za-z0-9]*$/.test(id)));
  truthy(
    '每条都有 name / shortcut / hint',
    USAGE_FEATURES.every((f) => f.name && f.shortcut && f.hint),
  );
  truthy(
    '快捷键文案是 Alt+Q / Alt+W / Alt+2 / Ctrl+X',
    JSON.stringify(USAGE_FEATURES.map((f) => f.shortcut)),
    JSON.stringify(['Alt+Q', 'Alt+W', 'Alt+2', 'Ctrl+X']),
  );
  truthy('没有 group 字段（只要次数，不分组画图）', USAGE_FEATURES.every((f) => f.group === undefined));
}

console.log('\n=== ② 计数：只累加次数，不记时间 ===');
{
  const area = makeArea();
  await recordUsage('translate', area);
  const after1 = await readUsage(area);
  is('第一次：total=1', after1.total, 1);
  is('第一次：features.translate=1', after1.features.translate, 1);
  is('第一次：没有 days 字段', Object.prototype.hasOwnProperty.call(after1, 'days'), false);

  await recordUsage('translate', area);
  const after2 = await readUsage(area);
  is('第二次：total=2', after2.total, 2);
  is('第二次：features.translate=2', after2.features.translate, 2);

  await recordUsage('quickLogin', area);
  const after3 = await readUsage(area);
  is('另一功能只加自己那一格', after3.features.quickLogin, 1);
  is('另一功能不串到 translate', after3.features.translate, 2);
  is('总计数 = 各功能之和', after3.total, 3);
}

console.log('\n=== ③ 未登记的 id 不计（功能下线后不留幽灵行）===');
{
  const area = makeArea();
  await recordUsage('translate', area);
  const before = await readUsage(area);
  const after = await recordUsage('noSuchFeature', area);
  is('未登记 id：total 不变', after.total, before.total);
  is('未登记 id：不产生 features 行', Object.keys(after.features), ['translate']);
}

console.log('\n=== ④ 坏盘：读/写失败都不抛，功能不受影响 ===');
{
  const area = makeArea();
  area.failGet = true;
  let threw = false;
  let value = null;
  try {
    value = await readUsage(area);
  } catch {
    threw = true;
  }
  truthy('get 抛错时 readUsage 不抛', !threw);
  is('get 抛错时回落空结构', value, EMPTY);

  const area2 = makeArea();
  area2.failSet = true;
  threw = false;
  let snapshot = null;
  try {
    snapshot = await recordUsage('translate', area2);
  } catch {
    threw = true;
  }
  truthy('set 抛错时 recordUsage 不抛', !threw);
  is('set 抛错仍返回内存快照', snapshot?.total, 1);

  const area3 = makeArea({ [KEY]: 'not-an-object' });
  const tolerated = await readUsage(area3);
  is('盘上是字符串时回落空结构', tolerated, EMPTY);
}

console.log('\n=== ⑤ 落盘结构的清洗（负数 / 0 / 浮点 / 未登记功能）===');
{
  const area = makeArea({
    [KEY]: {
      total: 7,
      features: { translate: 3, quickLogin: -2, quickStatus: 0, ghost: 9, quickJump: 2.7 },
    },
  });
  const stats = await readUsage(area);
  is('未登记功能被丢', Object.keys(stats.features).sort(), ['quickJump', 'translate']);
  is('非正值被丢', stats.features.quickLogin, undefined);
  is('0 次不落库', stats.features.quickStatus, undefined);
  is('浮点被取整', stats.features.quickJump, 2);
}

console.log('\n=== ⑥ 清空 ===');
{
  const area = makeArea();
  await recordUsage('translate', area);
  await recordUsage('quickJump', area);
  await clearUsage(area);
  is('清空后归零', await readUsage(area), EMPTY);
}

console.log('\n=== ⑦ 调用点：四个功能都真的接了，且只接在成功分支 ===');
{
  const files = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) files.push(full);
    }
  };
  walk(EXT);

  const known = new Set(USAGE_FEATURES.map((f) => f.id));
  const calls = [];
  const directWriters = [];
  for (const file of files) {
    if (file.endsWith(path.join('shared', 'usage-stats.ts'))) continue;
    const rel = path.relative(EXT, file).replace(/\\/g, '/');
    const text = fs.readFileSync(file, 'utf8');
    // 三种写法都算调用点：页面 / 内容脚本走 reportUsage（发消息），SW 走 recordUsageQueued
    for (const m of text.matchAll(/\b(?:recordUsage|reportUsage|recordUsageQueued)\(\s*'([^']+)'/g)) {
      calls.push({ id: m[1], file: rel });
    }
    // 直接写盘只允许发生在 SW；其它上下文一律走消息，否则并发 read-modify-write 会丢计数
    if (rel !== 'background/service-worker.ts' && /\brecordUsage(?:Queued)?\(/.test(text)) {
      directWriters.push(rel);
    }
  }
  const used = new Set(calls.map((c) => c.id));
  is('调用点用的 id 全在登记表里', [...used].filter((id) => !known.has(id)), []);
  is('四个功能都有调用点', [...known].filter((id) => !used.has(id)), []);
  // 四个功能全部收敛到 SW 的「成功点」各记一笔：内容脚本/页面只发消息，不再自己写。
  // 多出来的调用点必须在这里显式登记，否则就是重复计数。
  is('每个功能的调用点数量与设计一致（全部在 SW 成功点）', [
    ...known,
  ].map((id) => `${id}:${calls.filter((c) => c.id === id).length}`).sort(), [
    'quickJump:1',
    'quickLogin:1',
    'quickStatus:1',
    'translate:1',
  ].sort());
  is('调用点全部在 service worker', calls.filter((c) => c.file !== 'background/service-worker.ts'), []);
  console.log(`  · 调用点：${calls.map((c) => `${c.id}@${c.file}`).join('、')}`);

  is('非 service worker 代码不直接写统计', directWriters, []);
  const workerSrc = fs.readFileSync(path.join(EXT, 'background', 'service-worker.ts'), 'utf8');
  // Alt+W：状态切换成功后页面会被刷新，计数必须在 SW 里、在 sendResponse 之前完成
  is('SW 在 status.change 成功点计数', /statusChangeFor\([\s\S]{0,600}recordUsageQueued\('quickStatus'\)/.test(workerSrc), true);
  // Alt+2 / Alt+Q：同样按「SW 判定成功」计数，不依赖内容脚本存活
  is('SW 在 debug.open 成功点计数', /case 'debug\.open'[\s\S]{0,2400}recordUsageQueued\('quickJump'\)/.test(workerSrc), true);
  is('SW 只统计来自轮盘的 par.open（经统一 quickLogin 计数入口）', /req\.source === 'wheel'[\s\S]{0,160}recordQuickLoginQueued\(\)/.test(workerSrc), true);
  is('par.openWheel 的已授权直接打开路径也只在成功后记 quickLogin',
    /case 'par\.openWheel':[\s\S]{0,1800}await recordQuickLoginQueued\(\)[\s\S]{0,160}return \{ opened: true, direct: true \}/.test(workerSrc), true);
  is('SW 的翻译统计也走串行队列', workerSrc.includes("recordUsageQueued('translate')"), true);
  const protocol = fs.readFileSync(path.join(EXT, 'shared', 'messages.ts'), 'utf8');
  is('协议里不再有 usage.record（内容脚本不参与计数）', protocol.includes("kind: 'usage.record'"), false);
}

console.log('\n=== ⑧ 统计不是留痕：数据层不出现内容字段 ===');
{
  const text = fs.readFileSync(SRC, 'utf8');
  // 去掉注释再断言（注释里会解释「不记账号」，那是反话，不能把它算成痕迹）
  const stripped = text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/[^\n]*/g, '$1');
  const forbidden = ['password', 'token', 'url', 'href', 'title', 'email', 'account'];
  const hit = forbidden.filter((word) => new RegExp(`\\b${word}\\b`, 'i').test(stripped));
  is('interface / 逻辑里没有内容字段', hit, []);
}

console.log('\n=== ⑨ 日志面板：只读快照，不能 drain 现场证据 ===');
{
  const profileTs = fs.readFileSync(path.join(EXT, 'ui', 'profile', 'profile.ts'), 'utf8');
  const profileHtml = fs.readFileSync(path.join(EXT, 'ui', 'profile', 'profile.html'), 'utf8');
  const messages = fs.readFileSync(path.join(EXT, 'shared', 'messages.ts'), 'utf8');
  const worker = fs.readFileSync(path.join(EXT, 'background', 'service-worker.ts'), 'utf8');
  const logTs = fs.readFileSync(path.join(EXT, 'shared', 'log.ts'), 'utf8');

  truthy('页面有日志区（#pf-log）', profileHtml.includes('id="pf-log"'));
  truthy('页面有导出日志按钮（#pf-log-export）', profileHtml.includes('id="pf-log-export"'));
  truthy('页面用只读的 ql.logs', profileTs.includes("'ql.logs'"));
  truthy('页面不再用会 drain 的 ql.diag', !profileTs.includes("'ql.diag'"));
  truthy('协议里有 ql.logs 请求', /\{\s*kind:\s*'ql\.logs'\s*\}/.test(messages));
  truthy('协议里有 ql.logs 响应', /kind:\s*'ql\.logs';\s*result:\s*Result</.test(messages));
  truthy('SW 处理 ql.logs', worker.includes("case 'ql.logs'"));
  truthy('SW 的 ql.logs 用 peek() 而不是 drain()', /case 'ql\.logs'[\s\S]{0,400}peek\(\)/.test(worker));
  truthy('log.ts 提供 peek()', logTs.includes('export function peek'));
}

console.log(`\n=== 汇总：${bad === 0 ? '全部通过' : `${bad} 条不通过`} ===`);
process.exit(bad === 0 ? 0 : 1);

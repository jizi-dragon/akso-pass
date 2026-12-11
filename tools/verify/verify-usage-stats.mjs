// 功能使用统计判据（个人中心「数据统计」的数据层）
//
// ★ 这条判据治的是「统计错了但没人发现」：
//   ① 计数错（少记/多记/丢天）——页面上的数字看起来正常，只是不对；
//   ② 统计把功能拖挂 —— recordUsage 在业务路径上被 await/void，抛一次就影响功能；
//   ③ 统计变成留痕 —— 只要多记一个字段（页面地址/账号/结果），它就从「计数」变成「记录」。
//   ⇒ 所以这里既验「记对了」，也验「坏盘不抛」「表里没有内容字段」。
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
const {
  USAGE_FEATURES,
  USAGE_KEEP_DAYS,
  usageDayKey,
  readUsage,
  recordUsage,
  clearUsage,
  recentDays,
} = mod;

const KEY = 'ql:usageStats';
const day = (y, m, d) => new Date(y, m - 1, d, 10, 0, 0);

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

console.log('\n=== ① 功能登记表 ===');
{
  const ids = USAGE_FEATURES.map((f) => f.id);
  is('id 无重复', ids.length, new Set(ids).size);
  truthy('id 全是 camelCase 标识符', ids.every((id) => /^[a-z][A-Za-z0-9]*$/.test(id)));
  truthy(
    '每条都有 name / group / hint',
    USAGE_FEATURES.every((f) => f.name && f.group && f.hint),
  );
  truthy('至少登记了 5 个功能（页面要能画出分组）', USAGE_FEATURES.length >= 5);
}

console.log('\n=== ② 计数与时间 ===');
{
  const area = makeArea();
  const t1 = day(2026, 12, 11).getTime();
  const t2 = t1 + 60_000;
  await recordUsage('translate', area, new Date(t1));
  const after1 = await readUsage(area);
  is('第一次：total=1', after1.total, 1);
  is('第一次：feature.total=1', after1.features.translate?.total, 1);
  is('第一次：last=时间戳', after1.features.translate?.last, t1);
  is('第一次：当天 days=1', after1.days['2026-12-11'], 1);

  await recordUsage('translate', area, new Date(t2));
  const after2 = await readUsage(area);
  is('第二次：total=2', after2.total, 2);
  is('第二次：last 更新为后一次', after2.features.translate?.last, t2);
  is('第二次：当天累加为 2', after2.days['2026-12-11'], 2);

  await recordUsage('screenshot', area, new Date(t2));
  const after3 = await readUsage(area);
  is('另一功能只加自己那一格', after3.features.screenshot?.total, 1);
  is('总计数按功能累加', after3.total, 3);

  await recordUsage('screenshot', area, day(2026, 12, 12));
  const after4 = await readUsage(area);
  is('跨天：新的一天独立记', after4.days['2026-12-12'], 1);
  is('跨天：前一天不受影响（两次翻译 + 一次截图）', after4.days['2026-12-11'], 3);
  is('跨天：总计数继续累加', after4.total, 4);
}

console.log('\n=== ③ 未登记的 id 不计（功能下线后不留幽灵行）===');
{
  const area = makeArea();
  await recordUsage('translate', area, day(2026, 12, 11));
  const before = await readUsage(area);
  const after = await recordUsage('noSuchFeature', area, day(2026, 12, 11));
  is('未登记 id：total 不变', after.total, before.total);
  is('未登记 id：不产生 features 行', Object.keys(after.features), ['translate']);
}

console.log('\n=== ④ 90 天窗口（字典序截断，留最近的）===');
{
  const days = {};
  for (let i = 0; i < USAGE_KEEP_DAYS + 5; i += 1) {
    const d = new Date(2026, 0, 1 + i);
    days[usageDayKey(d)] = 1;
  }
  const area = makeArea({ [KEY]: { total: 100, days, features: {} } });
  const stats = await recordUsage('translate', area, day(2027, 1, 1));
  is('裁剪后天数 = 上限', Object.keys(stats.days).length, USAGE_KEEP_DAYS);
  truthy('最旧的那几天被丢掉', !('2026-01-01' in stats.days) && !('2026-01-05' in stats.days));
  truthy('最新的一天还在', '2027-01-01' in stats.days);
}

console.log('\n=== ⑤ 坏盘：读/写失败都不抛，功能不受影响 ===');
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
  is('get 抛错时回落空结构', value, { total: 0, days: {}, features: {} });

  const area2 = makeArea();
  area2.failSet = true;
  threw = false;
  let snapshot = null;
  try {
    snapshot = await recordUsage('translate', area2, day(2026, 12, 11));
  } catch {
    threw = true;
  }
  truthy('set 抛错时 recordUsage 不抛', !threw);
  is('set 抛错仍返回内存快照', snapshot?.total, 1);

  const area3 = makeArea({ [KEY]: 'not-an-object' });
  const tolerated = await readUsage(area3);
  is('盘上是字符串时回落空结构', tolerated, { total: 0, days: {}, features: {} });
}

console.log('\n=== ⑥ 落盘结构的清洗（非法日期键 / 负数 / 未登记功能）===');
{
  const area = makeArea({
    [KEY]: {
      total: 7,
      days: { '2026-12-11': 3, '2026-13-99x': 2, bad: 1, '2026-12-10': -2, '2026-12-09': 0 },
      features: { translate: { total: 3, last: 1 }, ghost: { total: 9, last: 9 } },
    },
  });
  const stats = await readUsage(area);
  is('非法日期键被丢', Object.keys(stats.days).sort(), ['2026-12-11']);
  is('非正值被丢', stats.days['2026-12-11'], 3);
  is('未登记功能被丢', Object.keys(stats.features), ['translate']);
}

console.log('\n=== ⑦ 近 N 天序列（补 0、连续、末项是今天）===');
{
  const now = day(2026, 12, 11);
  const stats = { total: 3, days: { '2026-12-11': 2, '2026-12-09': 1 }, features: {} };
  const series = recentDays(stats, 30, now);
  is('长度 = 请求天数', series.length, 30);
  is('末项是今天', series[series.length - 1], { day: '2026-12-11', count: 2 });
  is('缺的那天补 0', series[series.length - 3], { day: '2026-12-09', count: 1 });
  is('再往前一天是 0', series[series.length - 4], { day: '2026-12-08', count: 0 });
  truthy(
    '日期连续无洞（相邻两天差 1 天）',
    series.every((row, i) => {
      if (i === 0) return true;
      const prev = new Date(`${series[i - 1].day}T00:00:00`);
      const cur = new Date(`${row.day}T00:00:00`);
      return Math.round((cur - prev) / 86_400_000) === 1;
    }),
  );
}

console.log('\n=== ⑧ 清空 ===');
{
  const area = makeArea();
  await recordUsage('translate', area, day(2026, 12, 11));
  await clearUsage(area);
  is('清空后归零', await readUsage(area), { total: 0, days: {}, features: {} });
}

console.log('\n=== ⑨ 调用点的 id 都登记过（拼错会在生成期就红）===');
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
  const used = new Set();
  for (const file of files) {
    if (file.endsWith(path.join('shared', 'usage-stats.ts'))) continue;
    const text = fs.readFileSync(file, 'utf8');
    for (const m of text.matchAll(/\brecordUsage\(\s*'([^']+)'/g)) used.add(m[1]);
  }
  truthy('源码里确实有调用点（否则这条恒真）', used.size >= 4);
  const unknown = [...used].filter((id) => !known.has(id));
  is('调用点用的 id 全在登记表里', unknown, []);
  const unusedInPage = [...known].filter((id) => !used.has(id));
  console.log(`  · 已登记但暂无调用点：${unusedInPage.length ? unusedInPage.join('、') : '无'}`);
}

console.log('\n=== ⑩ 统计不是留痕：数据层不出现内容字段 ===');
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

console.log(`\n=== 汇总：${bad === 0 ? '全部通过' : `${bad} 条不通过`} ===`);
process.exit(bad === 0 ? 0 : 1);

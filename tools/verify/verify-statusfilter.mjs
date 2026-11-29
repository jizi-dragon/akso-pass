// 状态过滤纯逻辑判据
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SRC = path.join(ROOT, 'packages', 'extension', 'src', 'background', 'core', 'instance-status.ts');
const OUT = path.join(ROOT, 'tmp', 'instance-status.cjs');

let bad = 0;
const ok = (m) => console.log(`  ✓ ${m}`);
const fail = (m) => {
  console.log(`  ✗ ${m}`);
  bad++;
};

if (!fs.existsSync(SRC)) {
  console.error(`✗ 找不到 ${SRC}`);
  process.exit(2);
}

fs.mkdirSync(path.dirname(OUT), { recursive: true });
await build({
  entryPoints: [SRC],
  outfile: OUT,
  bundle: true,
  format: 'cjs',
  platform: 'node',
  target: 'node20',
  logLevel: 'silent',
});
const { pageLoadStatuses, parseInstanceContext, isInstanceContext } = await import(
  pathToFileURL(OUT).href
);
if (typeof pageLoadStatuses !== 'function') {
  console.error('✗ instance-status.ts 没有导出 pageLoadStatuses');
  process.exit(2);
}
if (typeof parseInstanceContext !== 'function' || typeof isInstanceContext !== 'function') {
  console.error('✗ instance-status.ts 没有导出 parseInstanceContext / isInstanceContext');
  process.exit(2);
}

globalThis.location = { origin: 'https://qllocal.test' };
globalThis.document = { querySelector: () => null };

const FORM = {
  code: 0,
  message: '',
  data: { lifecycle: { id: 'LC1', name: '变更控制生命周期' }, statusName: '草稿' },
};

const reply = (body) => ({ status: 200, text: async () => JSON.stringify(body) });

async function run(listData, opts = {}) {
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes('/Layout/GetFormInstance')) {
      return reply(opts.form ?? FORM);
    }
    if (u.includes('/Status/GetListByBasicId')) {
      return reply({ code: 0, message: '', data: listData });
    }
    return reply({ code: 0, message: '', data: null });
  };
  return pageLoadStatuses({ objectId: 'OBJ1', instanceId: 'INST1', menuId: '' });
}

const codes = (r) => r.statuses.map((s) => s.code);

// 1. 混合：停用 + 已删除被过滤，缺省字段保留
{
  const r = await run([
    { id: 's1', code: 'draft', name: '草稿', isEnabled: true },
    { id: 's2', code: 'obsolete', name: '已作废', isEnabled: false },
    { id: 's3', code: 'archived', name: '已归档', isDeleted: true },
    { id: 's4', code: 'done', name: '已完成' },
  ]);
  const got = codes(r);
  if (r.ok && got.join(',') === 'draft,done') {
    ok('isEnabled=false 与 isDeleted=true 被过滤，缺省字段保留');
  } else {
    fail(`过滤结果不对：${JSON.stringify(got)} ok=${r.ok}`);
  }
  if (r.hiddenCount === 2) {
    ok('hiddenCount=2');
  } else {
    fail(`hiddenCount=${r.hiddenCount}，期望 2`);
  }
  if (r.lifecycleName === '变更控制生命周期') {
    ok('lifecycleName 透传');
  } else {
    fail(`lifecycleName=${r.lifecycleName}`);
  }
}

{
  const r = await run([
    { id: 'a', code: 'a', name: 'A', isEnabled: 0 },
    { id: 'b', code: 'b', name: 'B', isEnabled: 'false' },
    { id: 'c', code: 'c', name: 'C', enabled: false },
    { id: 'd', code: 'd', name: 'D', isEnabled: 1 },
  ]);
  const got = codes(r);
  if (got.join(',') === 'd') {
    ok('0 / "false" / enabled:false 都按停用处理');
  } else {
    fail(`数值形态过滤结果不对：${JSON.stringify(got)}`);
  }
}

{
  const form = {
    code: 0,
    message: '',
    data: { lifecycle: { id: 'LC1', name: 'LC' }, statusName: '已作废' },
  };
  const r = await run(
    [
      { id: 's1', code: 'draft', name: '草稿', isEnabled: false },
      { id: 's2', code: 'void', name: '已作废', isEnabled: false },
    ],
    { form },
  );
  if (r.ok && r.statuses.length === 0) {
    ok('全停用时 statuses 为空');
  } else {
    fail(`全停用仍有 ${r.statuses.length} 项`);
  }
  if (r.hiddenCount === 2) {
    ok('全停用时 hiddenCount=2');
  } else {
    fail(`全停用 hiddenCount=${r.hiddenCount}`);
  }
  if (r.currentDisabled === true) {
    ok('当前状态落在停用项上 → currentDisabled=true');
  } else {
    fail('currentDisabled 没有置位');
  }
}

{
  const r = await run([
    { id: 's1', code: 'draft', name: '草稿' },
    { id: 's2', code: 'done', name: '已完成' },
  ]);
  if (r.ok && r.statuses.length === 2 && r.hiddenCount === 0) {
    ok('无启停字段时全部保留（不误杀）');
  } else {
    fail(`无字段时被过滤：${JSON.stringify(codes(r))} hidden=${r.hiddenCount}`);
  }
}

{
  const listPage = parseInstanceContext('https://qllocal.test/web/view?mid=m1&bid=b1');
  if (listPage && !isInstanceContext(listPage)) {
    ok('列表页（只有 mid/bid、没有 id）不算实例页');
  } else {
    fail(`列表页被误判为实例页：${JSON.stringify(listPage)}`);
  }

  const instancePage = parseInstanceContext('https://qllocal.test/web/view?mid=m1&bid=b1&id=i1');
  if (instancePage && isInstanceContext(instancePage)) {
    ok('带 id 的数据页算实例页');
  } else {
    fail('数据页（带 id）没有通过实例页判定');
  }

  const adminPage = parseInstanceContext('https://qllocal.test/admin/config/basic-objects/edit/base?id=o1');
  if (adminPage && !isInstanceContext(adminPage)) {
    ok('管理端 /admin 的 id 是配置对象 id，不算实例页');
  } else {
    fail('管理端页面被误判为实例页');
  }

  if (parseInstanceContext('chrome-extension://abc/x.html') === null) {
    ok('非 http(s) 页面直接解析失败');
  } else {
    fail('chrome-extension:// 页面不该被解析');
  }
}

console.log(bad === 0 ? '\nRESULT: OK' : `\nRESULT: FAIL (${bad})`);
process.exit(bad === 0 ? 0 : 1);

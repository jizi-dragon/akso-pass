// 深链拼装纯逻辑判据
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SRC = path.join(ROOT, 'packages', 'extension', 'src', 'shared', 'deeplinks.ts');
const OUT = path.join(ROOT, 'tmp', 'deeplinks.cjs');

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
  platform: 'node',
  format: 'cjs',
  logLevel: 'silent',
});
const { objectConfigUrl, lifecycleConfigUrl, workflowListUrl, workflowEditUrl, objectListLayoutUrl, objectFormLayoutUrl, objectRelationUrl, viewManagementUrl, buildDebugTargets } = await import(
  pathToFileURL(OUT).href + `?t=${Date.now()}`
);

const OBJ = '3a1934a8-738a-dd93-dfb0-de2669ba0a11';
const LIFE = '3a1934a8-738a-f302-f044-e3dd70e30e6a';
const BASE = 'https://standard-val.aksoegmp.com';

const eq = (label, actual, expected) => {
  if (actual === expected) {
    ok(label);
  } else {
    fail(`${label}\n      期望: ${expected}\n      实际: ${actual}`);
  }
};

console.log('A. 深链的形状');
eq('对象配置页', objectConfigUrl(BASE, OBJ), `${BASE}/admin/config/basic-objects/edit/base?id=${OBJ}&__edit=2`);
eq('对象列表布局页', objectListLayoutUrl(BASE, OBJ), `${BASE}/admin/config/basic-objects/edit/list-layout?id=${OBJ}`);
eq('对象表单布局页', objectFormLayoutUrl(BASE, OBJ), `${BASE}/admin/config/form-layout/list?bid=${OBJ}`);
eq('对象生命周期页', lifecycleConfigUrl(BASE, LIFE), `${BASE}/admin/config/lifecycle/${LIFE}?__edit=2`);
eq('工作流列表页', workflowListUrl(BASE), `${BASE}/admin/config/workflow`);
eq('工作流编辑器（config id）', workflowEditUrl(BASE, 'cfg 1'), `${BASE}/admin/config/workflow/edit?__edit=2&id=cfg%201`);

console.log('B. 非默认端口 / http 站点');
eq('保留 origin 端口', objectConfigUrl('http://127.0.0.1:8080', OBJ), `http://127.0.0.1:8080/admin/config/basic-objects/edit/base?id=${OBJ}&__edit=2`);
eq('http 内网 origin', workflowListUrl('http://10.100.0.105'), 'http://10.100.0.105/admin/config/workflow');

console.log('C. id 必须被编码（防 query 注入）');
eq('对象 id 里的 & 被编码', objectConfigUrl(BASE, 'a&b=c'), `${BASE}/admin/config/basic-objects/edit/base?id=a%26b%3Dc&__edit=2`);
eq('列表布局 ?id= 里的 & 被编码', objectListLayoutUrl(BASE, 'a&b=c'), `${BASE}/admin/config/basic-objects/edit/list-layout?id=a%26b%3Dc`);
eq('表单布局 ?bid= 里的 & 被编码', objectFormLayoutUrl(BASE, 'a&b=c'), `${BASE}/admin/config/form-layout/list?bid=a%26b%3Dc`);
eq('生命周期 id 里的斜杠被编码', lifecycleConfigUrl(BASE, '../x'), `${BASE}/admin/config/lifecycle/..%2Fx?__edit=2`);
eq('对象 id 里的空格被编码', objectConfigUrl(BASE, 'a b'), `${BASE}/admin/config/basic-objects/edit/base?id=a%20b&__edit=2`);

console.log('D. 工作流列表不带假参数');
const wf = workflowListUrl(BASE);
if (wf.includes('?')) {
  fail(`工作流列表不应带 query：${wf}`);
} else {
  ok('工作流列表没有 query（不伪造 objectId 筛选）');
}

console.log('E. 候选矩阵可扩展（加一条就多一格）');
const object = { id: OBJ, code: 'change_control__c', name: '变更控制' };
const lifecycle = { id: LIFE, name: '变更控制生命周期' };
const baseTargets = buildDebugTargets(BASE, object, lifecycle);
eq('默认七条候选', baseTargets.length, 7);
eq('候选顺序稳定', baseTargets.map((t) => t.kind).join(','), 'object,listLayout,view,formLayout,relation,lifecycle,workflow');
eq('第一格指向对象配置', baseTargets[0].href, objectConfigUrl(BASE, OBJ));
eq('第二格指向列表布局', baseTargets[1].href, objectListLayoutUrl(BASE, OBJ));
eq('第四格指向表单布局', baseTargets[3].href, objectFormLayoutUrl(BASE, OBJ));
eq('第五格指向对象关系', baseTargets[4].href, objectRelationUrl(BASE, OBJ));
eq('第六格指向生命周期', baseTargets[5].href, lifecycleConfigUrl(BASE, LIFE));
eq('第七格指向工作流列表', baseTargets[6].href, workflowListUrl(BASE));
eq('第七格是浮层内二级视图（不落平台列表页）', baseTargets[6].subview === 'workflows', true);

const extra = [{ kind: 'fields', title: '对象字段', subtitle: '预留的扩展位', href: `${BASE}/admin/config/x`, accent: '#d97706' }];
const withExtra = buildDebugTargets(BASE, object, lifecycle, extra);
eq('额外候选被追加（不是替换）', withExtra.length, 8);
eq('额外候选保留自己的地址', withExtra[7].href, `${BASE}/admin/config/x`);

const noLife = buildDebugTargets(BASE, object, null);
eq('没有生命周期时该格仍占位', noLife.length, 7);
eq('没有生命周期时该格不可跳', noLife[5].href === null, true);
eq('置灰格带原因', noLife[5].disabledReason === '该对象未启用生命周期', true);

console.log('F. 业务菜单候选');
const oneMenu = [{ id: 'm-1', name: '变更控制单', path: '/web/view?mid=m-1' }];
const withOne = buildDebugTargets(BASE, object, lifecycle, [], oneMenu);
eq('有菜单时多一格', withOne.length, 8);
eq('最后一格是业务菜单', withOne[7].kind, 'menu');
eq('单个菜单直接指业务页', withOne[7].href, `${BASE}/web/view?mid=m-1`);
const twoMenus = [oneMenu[0], { id: 'm-2', name: '变更台账', path: '/web/view?mid=m-2' }];
const withTwo = buildDebugTargets(BASE, object, lifecycle, [], twoMenus);
eq('多个菜单不直接跳（先展开列表）', withTwo[7].href, null);
eq('多个菜单标记 menus 二级视图', withTwo[7].subview, 'menus');
eq('多个菜单副标题给数量', withTwo[7].subtitle, '2 个入口');
eq('没有菜单时不占格', buildDebugTargets(BASE, object, lifecycle, [], []).length, 7);

console.log('G. 视图设置候选（2026-12-11）');
eq('视图编辑页形状', viewManagementUrl(BASE, 'v-1'), `${BASE}/admin/config/view-management/edit?id=v-1&__edit=2`);
eq('视图 id 里的 & 被编码', viewManagementUrl(BASE, 'a&b=c'), `${BASE}/admin/config/view-management/edit?id=a%26b%3Dc&__edit=2`);
const boundView = buildDebugTargets(BASE, object, lifecycle, [], [], {
  id: 'v-1',
  name: '待我审批',
  bound: true,
  source: 'page',
});
eq('视图格指向该视图的编辑页', boundView[2].href, `${BASE}/admin/config/view-management/edit?id=v-1&__edit=2`);
eq('视图格标题是「视图设置」', boundView[2].title, '视图设置');
eq('副标题用视图名（一眼看出改的是哪张视图）', boundView[2].subtitle, '待我审批');
eq('页面来的视图说明点明「当前页面正在使用的」', /当前页面正在使用的表格视图/.test(boundView[2].hint ?? ''), true);
const menuView = buildDebugTargets(BASE, object, lifecycle, [], [], {
  id: 'v-2',
  name: '菜单视图',
  bound: true,
  source: 'menu',
});
eq('菜单来的视图说明点明「当前菜单绑定的」', /当前菜单绑定的表格视图/.test(menuView[2].hint ?? ''), true);
const fallbackView = buildDebugTargets(BASE, object, lifecycle, [], [], {
  id: 'v-0',
  name: '所有变更控制单',
  bound: false,
});
eq('回落视图也能直接进编辑页', fallbackView[2].href, `${BASE}/admin/config/view-management/edit?id=v-0&__edit=2`);
eq('回落视图的说明承认「没取到页面/菜单的视图」', /没取到页面\/菜单的视图/.test(fallbackView[2].hint ?? ''), true);
eq('没有视图 id 时落到视图列表页（不置灰）', baseTargets[2].href, `${BASE}/admin/config/view-management`);
eq('没有视图 id 时副标题说明是按对象查找', baseTargets[2].subtitle, '按对象查找');

console.log(bad === 0 ? '\nRESULT: OK' : `\nRESULT: FAIL（${bad} 项）`);
process.exit(bad === 0 ? 0 : 1);

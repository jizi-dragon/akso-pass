// 调试跳转真机判据
import { chromium } from 'playwright-core';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { stripComments } from './_lib/strip-comments.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIST = path.join(ROOT, 'dist');
const TMP = path.join(ROOT, 'tmp');

{
  const src = stripComments(
    fs.readFileSync(path.join(ROOT, 'packages', 'extension', 'src', 'content', 'debug-overlay.ts'), 'utf8'),
  );
  const usesKernel = /import \{[^}]*\bbuildItemGrid\b[^}]*\bGRID_SLOTS\b[^}]*\} from '\.\.\/ui\/wheel\/item-grid'/.test(src);
  const callsKernel = /buildItemGrid\(\{/.test(src);
  const sharesFoot = /footStart:\s*foot/.test(src);
  const noHandShell = !/ag-head/.test(src) && !/class="ag-cell/.test(src);
  if (usesKernel && callsKernel && sharesFoot && noHandShell) {
    console.log('  ✓ 调试浮层复用 buildItemGrid（5×4 定尺网格与另外三个浮层同一口径）');
  } else {
    console.log('  ✗ 调试浮层又变成自绘外壳了（应调用 buildItemGrid / 使用 GRID_SLOTS / footStart）');
    process.exitCode = 1;
    process.exit(1);
  }
}

{
  const src = stripComments(
    fs.readFileSync(path.join(ROOT, 'packages', 'extension', 'src', 'background', 'service-worker.ts'), 'utf8'),
  );
  const bound = /parallelSession\.open\(accountId, true, \{ targetUrl: target\.href, stageCredentials: false \}\)/.test(src);
  const owner = /parallelSession\.boundAccountOf\(tabId\)/.test(src) && /parallelSession\.boundHostOf\(tabId\)/.test(src);
  const fallback = /debug\.open 以账号身份打开失败，退回普通新页签/.test(src);
  if (bound && owner && fallback) {
    console.log('  ✓ 跳转走账号绑定（含取不到账号时的可解释回退）');
  } else {
    console.log('  ✗ debug.open 的账号绑定链路缺失或退化');
    process.exitCode = 1;
    process.exit(1);
  }
}

function findPwChromium() {
  const mp = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright');
  let dirs;
  try {
    dirs = fs.readdirSync(mp).filter((d) => /^chromium/i.test(d)).sort().reverse();
  } catch {
    return null;
  }
  for (const d of dirs) {
    for (const sub of ['chrome-win64', 'chrome-win']) {
      const p = path.join(mp, d, sub, 'chrome.exe');
      if (fs.existsSync(p)) return p;
    }
  }
  return null;
}

function extensionIdFromKey(keyB64) {
  const der = Buffer.from(keyB64, 'base64');
  const hash = createHash('sha256').update(der).digest('hex');
  return [...hash.slice(0, 32)].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');
}

const TESTDIST = path.join(TMP, 'verify-debugjump-dist');
fs.rmSync(TESTDIST, { recursive: true, force: true });
fs.cpSync(DIST, TESTDIST, { recursive: true });
const mf = JSON.parse(fs.readFileSync(path.join(TESTDIST, 'manifest.json'), 'utf8'));
mf.host_permissions = ['*://*/*'];
fs.writeFileSync(path.join(TESTDIST, 'manifest.json'), JSON.stringify(mf, null, 2));

const OBJ = '3a1934a8-738a-dd93-dfb0-de2669ba0a11';
const LIFE = '3a1934a8-738a-f302-f044-e3dd70e30e6a';
const VIEW_BOUND = '11111111-1111-4111-8111-111111111111';
const VIEW_DEFAULT = '22222222-2222-4222-8222-222222222222';
// 页面实际在用的那张视图：与菜单行不同 —— 2026-12-11 真机就是这个形状（菜单给错、页面给对）
const VIEW_PAGE = '33333333-3333-4333-8333-333333333333';
// 列表布局 id：**故意与视图 id 不同** —— 谁把它当视图 id 用，A/B 两节立刻红
const LIST_LAYOUT_ID = '44444444-4444-4444-8444-444444444444';
const VIEW_NAMES = { [VIEW_BOUND]: '待我审批', [VIEW_DEFAULT]: '所有变更控制单', [VIEW_PAGE]: '本月待办' };
const TOKEN = 'tok-debugjump';
const calls = { menu: 0, form: 0, workflows: 0, wfBasic: 0, allObjects: 0, views: 0, menuList: 0, viewList: 0, viewGet: 0, formBodies: [] };

function html(body, token) {
  return `<!doctype html><meta charset="utf-8"><title>probe</title>
${token ? `<script>sessionStorage.setItem('__auth_token__', ${JSON.stringify(token)});</script>` : ''}
<p>${body}</p>`;
}

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/api/platform/Menu/GetUserMenuPermission') {
    calls.menu++;
    const ref = req.headers.referer ?? '';
    const noMenu = ref.includes('noform=1');

    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({
      code: 0,
      data: noMenu
        ? []
        : [{
            menuId: 'm-1',
            name: '变更控制单',
            code: 'dc_menu__c',
            objectId: OBJ,
            // 保留 listLayoutId：解析器不该再拿它当视图 id（判据在 A 节）
            listLayoutId: LIST_LAYOUT_ID,
            linkurl: `/web/view?mid=m-1&bid=${OBJ}`,
          }],
    }));
    return;
  }
  if (u.pathname === '/api/platform/Menu/GetMenuList') {
    calls.menuList++;
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({
      code: 0,
      // 全量菜单表：带 code 与 parentMenuId（「菜单设置」定位要靠它还原名称路径）
      data: [
        { id: 'g-1', name: '供应商管理', parentMenuId: '' },
        { id: 'm-1', name: '变更控制单', code: 'dc_menu__c', parentMenuId: 'g-1', objectId: OBJ, listLayoutId: LIST_LAYOUT_ID, layoutId: 'layout-1' },
      ],
    }));
    return;
  }
  // 菜单管理页：一棵 antd 形状的树（含**同名干扰行**：另一个父级下也叫「变更控制单」，Code 不同）。
  // 关着的父级不渲染子节点（与真实 antd 一致：未展开的子树根本不在 DOM 里）。
  if (u.pathname === '/admin/config/menu-mgmt') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><meta charset="utf-8"><title>menu</title>
<style>.ant-tree-treenode{display:block}.ant-tree-indent-unit{display:inline-block;width:16px}</style>
<div class="ant-tree" id="tree">
  <div class="ant-tree-treenode" data-name="质量管理" data-code="">
    <span class="ant-tree-indent"></span>
    <span class="ant-tree-switcher ant-tree-switcher_open"></span>
    <span class="ant-tree-node-content-wrapper" title="质量管理"><span class="ant-tree-title"><div class="flex"><div>质量管理</div></div></span></span>
  </div>
  <div class="ant-tree-treenode" data-name="变更控制单" data-code="other__c">
    <span class="ant-tree-indent"><span class="ant-tree-indent-unit"></span></span>
    <span class="ant-tree-switcher ant-tree-switcher-noop"></span>
    <span class="ant-tree-node-content-wrapper" title="变更控制单"><span class="ant-tree-title"><div class="flex"><div>变更控制单</div></div></span></span>
  </div>
  <div class="ant-tree-treenode" data-name="供应商管理" data-code="">
    <span class="ant-tree-indent"></span>
    <span class="ant-tree-switcher ant-tree-switcher_close"></span>
    <span class="ant-tree-node-content-wrapper" title="供应商管理"><span class="ant-tree-title"><div class="flex"><div>供应商管理</div></div></span></span>
  </div>
</div>
<div id="panel"></div>
<script>
  const kids = {
    供应商管理: [{ n: '变更控制单', c: 'dc_menu__c' }],
    质量管理: [{ n: '变更控制单', c: 'other__c' }],
  };
  const tree = document.getElementById('tree');
  const mk = (name, code, depth) => {
    const row = document.createElement('div');
    row.className = 'ant-tree-treenode';
    row.dataset.name = name;
    row.dataset.code = code;
    row.innerHTML =
      '<span class="ant-tree-indent">' + '<span class="ant-tree-indent-unit"></span>'.repeat(depth) + '</span>'
      + '<span class="ant-tree-switcher ant-tree-switcher-noop"></span>'
      + '<span class="ant-tree-node-content-wrapper" title="' + name + '">'
      + '<span class="ant-tree-title"><div class="flex"><div>' + name + '</div></div></span></span>';
    row.querySelector('.ant-tree-node-content-wrapper').addEventListener('click', () => {
      tree.querySelectorAll('.ant-tree-node-selected').forEach((el) => el.classList.remove('ant-tree-node-selected'));
      tree.querySelectorAll('.ant-tree-treenode-selected').forEach((el) => el.classList.remove('ant-tree-treenode-selected'));
      row.classList.add('ant-tree-treenode-selected');
      row.querySelector('.ant-tree-node-content-wrapper').classList.add('ant-tree-node-selected');
      document.getElementById('panel').textContent = 'Code: ' + code;
    });
    return row;
  };
  tree.querySelectorAll('.ant-tree-switcher_close').forEach((sw) => {
    sw.addEventListener('click', () => {
      const row = sw.closest('.ant-tree-treenode');
      const name = row.dataset.name;
      sw.classList.remove('ant-tree-switcher_close');
      sw.classList.add('ant-tree-switcher_open');
      let after = row;
      for (const k of kids[name] || []) {
        const child = mk(k.n, k.c, 1);
        after.after(child);
        after = child;
      }
    });
  });
</script>`);
    return;
  }
  // 视图 = UserView（≠ Listlayout）。菜单的视图列表：nodflt=1 时给两张都没有默认标记
  if (u.pathname === '/api/platform/UserView/GetViewList') {
    calls.viewList++;
    const ref = req.headers.referer ?? '';
    const two = ref.includes('nodflt=1');
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({
      code: 0,
      data: two
        ? [
            { id: VIEW_DEFAULT, name: '所有变更控制单', code: 'demo__c_all__ak', objectId: OBJ },
            { id: VIEW_BOUND, name: '待我审批', code: 'demo__c_pending__ak', objectId: OBJ, isDefault: true },
          ]
        : [{ id: VIEW_BOUND, name: '待我审批', code: 'demo__c_pending__ak', objectId: OBJ, isDefault: true }],
    }));
    return;
  }
  // 视图详情：页面按 id 取视图（也是「页面正在用哪张」的硬证据）
  if (u.pathname === '/api/platform/UserView/GetView') {
    calls.viewGet++;
    const id = u.searchParams.get('id') ?? '';
    const found = VIEW_NAMES[id];
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({
      code: 0,
      data: found ? { id, name: found, code: 'demo__c_view__ak' } : null,
    }));
    return;
  }
  if (u.pathname === '/api/platform/Listlayout/List') {
    calls.views++;
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({
      code: 0,
      data: [
        { id: VIEW_DEFAULT, name: '所有变更控制单', code: 'demo__c_table__ak', source: 3 },
        { id: VIEW_BOUND, name: '待我审批', code: 'demo__c_pending__ak', source: 3 },
        { id: VIEW_PAGE, name: '本月待办', code: 'demo__c_month__ak', source: 3 },
      ],
    }));
    return;
  }
  if (u.pathname === '/api/platform/Layout/GetFormInstance') {
    calls.form++;
    if ((req.headers.referer ?? '').includes('noform=1')) {
      req.resume();
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ code: 500, message: 'no form instance' }));
      return;
    }
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      calls.formBodies.push(body);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        code: 0,
        data: {
          basicObject: { id: OBJ, code: 'demo__c', name: '演示对象', lifeCycleId: LIFE, enableLifeCycle: true },
          lifecycle: { id: LIFE, name: '演示生命周期' },
          echo: body.length,
        },
      }));
    });
    return;
  }
  if (u.pathname === '/api/platform/Workflow/GetWorkflowBasic') {
    calls.wfBasic++;
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({
      code: 0,
      data: { objectId: OBJ, lifecycleId: LIFE, name: '流程A', code: 'FLOW_A__c', status: 20 },
    }));
    return;
  }
  if (u.pathname === '/api/platform/BasicObject/AllEnableObjects') {
    calls.allObjects++;
    const noObjects = (req.headers.referer ?? '').includes('noobjects=1');
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ code: 0, data: noObjects ? [] : [{ id: OBJ, code: 'demo__c', name: '演示对象', lifeCycleId: LIFE }] }));
    return;
  }
  if (u.pathname === '/api/platform/Workflow/GetObjectWorkflowList') {
    calls.workflows++;
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({
      code: 0,
      data: [
        { id: 'wf-1', name: '变更审批流程', code: 'DC_FLOW__c', status: 20, newVersionWorkflowConfigId: 'cfg-1', lifecycleStatusIds: null },
        { id: 'wf-2', name: '变更关闭流程', code: 'DC_CLOSE__c', status: 20, newVersionWorkflowConfigId: 'cfg-2', lifecycleStatusIds: null },
        { id: 'wf-3', name: '已停用的旧流程', code: 'OLD__c', status: 30, newVersionWorkflowConfigId: 'cfg-3', lifecycleStatusIds: null },
        { id: 'wf-4', name: '还没启用', code: 'DRAFT__c', status: 10, newVersionWorkflowConfigId: 'cfg-4', lifecycleStatusIds: null },
      ],
    }));
    return;
  }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  if (u.pathname === '/web/notoken') {
    res.end(html('no token', ''));
  } else if (u.pathname === '/web/plain') {
    res.end(html('plain', TOKEN));
  } else if (u.searchParams.get('pageview') === '1') {
    // 模拟真实业务页：渲染列表时按视图 id 取一次视图（资源计时里会留下 UserView/GetView?id=…）
    res.end(
      `${html('view', TOKEN)}<script>fetch('/api/platform/UserView/GetView?id=${VIEW_PAGE}')</script>`,
    );
  } else {
    res.end(html('view', TOKEN));
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}`;

const results = [];
const check = (name, ok, extra = '') => {
  results.push(ok);
  console.log(`${name}: ${ok ? '✔' : '✖'}${extra ? ' ' + extra : ''}`);
};

const profile = path.join(TMP, 'verify-debugjump-profile');
fs.rmSync(profile, { recursive: true, force: true });
const exe = findPwChromium();
if (!exe) {
  console.error('找不到 Playwright Chromium');
  process.exit(2);
}
const ctx = await chromium.launchPersistentContext(profile, {
  executablePath: exe,
  headless: true,
  args: [
    `--disable-extensions-except=${TESTDIST}`,
    `--load-extension=${TESTDIST}`,
    '--no-first-run',
    '--no-proxy-server',
  ],
});

try {
  const ext = await ctx.newPage();
  await ext.goto(`chrome-extension://${extensionIdFromKey(mf.key)}/ui/parallel/parallel.html`);
  await ext.waitForTimeout(300);

  const resolveFor = async (page) => {
    const tabId = await ext.evaluate(async (prefix) => {
      const tabs = await chrome.tabs.query({});
      return tabs.find((t) => (t.url ?? '').startsWith(prefix))?.id ?? null;
    }, page.url());
    if (typeof tabId !== 'number') {
      return { ok: false, error: '找不到页签' };
    }
    const r = await ext.evaluate(
      async (id) => chrome.runtime.sendMessage({ kind: 'debug.resolve', tabId: id }),
      tabId,
    );
    return r?.result ?? { ok: false, error: '后台无响应' };
  };

  /* A. 只有 mid：走菜单反查 */
  const p1 = await ctx.newPage();
  await p1.goto(`${BASE}/web/view?mid=m-1`);
  await p1.waitForTimeout(600);
  const a = await resolveFor(p1);
  check('A 只有 mid 时能解析出对象', a.ok && a.data?.object?.id === OBJ, JSON.stringify(a).slice(0, 200));
  check('A 菜单接口被调用', calls.menu >= 1, `menu=${calls.menu}`);
  check('A 生命周期拿到', a.data?.lifecycle?.id === LIFE && a.data?.lifecycle?.name === '演示生命周期');
  const targetOf = (kind) => a.data?.targets?.find((t) => t.kind === kind);
  check(
    'A 对象配置地址',
    targetOf('object')?.href === `${BASE}/admin/config/basic-objects/edit/base?id=${OBJ}&__edit=2`,
    targetOf('object')?.href ?? '',
  );
  check(
    'A 列表布局地址',
    targetOf('listLayout')?.href === `${BASE}/admin/config/basic-objects/edit/list-layout?id=${OBJ}`,
    targetOf('listLayout')?.href ?? '',
  );
  check(
    'A 表单布局地址',
    targetOf('formLayout')?.href === `${BASE}/admin/config/form-layout/list?bid=${OBJ}`,
    targetOf('formLayout')?.href ?? '',
  );
  check(
    'A 对象关系地址',
    targetOf('relation')?.href === `${BASE}/admin/config/basic-objects/edit/relation?id=${OBJ}`,
    targetOf('relation')?.href ?? '',
  );
  check(
    'A 生命周期地址',
    targetOf('lifecycle')?.href === `${BASE}/admin/config/lifecycle/${LIFE}?__edit=2`,
    targetOf('lifecycle')?.href ?? '',
  );
  check('A 工作流列表地址', targetOf('workflow')?.href === `${BASE}/admin/config/workflow`, targetOf('workflow')?.href ?? '');
  check(
    'A 视图设置指向菜单的 UserView（不是列表布局、不是列表页）',
    targetOf('view')?.href === `${BASE}/admin/config/view-management/edit?id=${VIEW_BOUND}&__edit=2`
      && targetOf('view')?.subtitle === '待我审批',
    `${targetOf('view')?.href ?? ''} / ${targetOf('view')?.subtitle ?? ''}`,
  );
  check(
    'A 视图来源标记为「菜单」',
    a.data?.view?.id === VIEW_BOUND && a.data?.view?.bound === true && a.data?.view?.source === 'menu',
    JSON.stringify(a.data?.view ?? null),
  );
  check(
    'A 视图只走 UserView，不拿 Listlayout 当视图',
    calls.viewList === 1 && calls.views === 0,
    `viewList=${calls.viewList} listlayout=${calls.views}`,
  );
  check('A 业务菜单回到业务页', targetOf('menu')?.href === `${BASE}/web/view?mid=m-1&bid=${OBJ}`, targetOf('menu')?.href ?? '');
  check('A 菜单名透传', a.data?.menus?.[0]?.name === '变更控制单', JSON.stringify(a.data?.menus ?? []));
  check(
    'A 候选是数据数组（顺序 + 每格自带标题/说明）',
    a.data?.targets?.length === 9 &&
      a.data.targets.map((t) => t.kind).join(',') === 'object,listLayout,view,formLayout,relation,lifecycle,workflow,menu,menuSettings' &&
      a.data.targets.every((t) => t.title && typeof t.accent === 'string'),
    JSON.stringify(a.data?.targets ?? []).slice(0, 160),
  );
  check('A 对象名与 code 透传', a.data?.object?.name === '演示对象' && a.data?.object?.code === 'demo__c');

  await p1.bringToFront();
  await p1.keyboard.press('Alt+2');
  await p1.waitForTimeout(1200);
  const overlay = await p1.evaluate(() => {
    const host = document.getElementById('ql-debug-overlay-host');
    const sr = host?.shadowRoot;
    const cells = Array.from(sr?.querySelectorAll('.dbg-cell') ?? []);
    return {
      host: !!host,
      title: sr?.querySelector('.ag-box')?.textContent ?? '',
      kinds: cells.map((c) => c.dataset.kind ?? ''),
      names: cells.map((c) => c.querySelector('.ag-name')?.textContent ?? ''),
      hint: !!sr?.querySelector('.hint'),
    };
  });
  check('E Alt+2 能打开调试浮层', overlay.host);
  check('E 浮层里显示对象名', /演示对象/.test(overlay.title), overlay.title);
  check(
    'E 候选矩阵由数据渲染（9 格，顺序与后台 targets 一致）',
    overlay.kinds.join(',') === 'object,listLayout,view,formLayout,relation,lifecycle,workflow,menu,menuSettings' &&
      overlay.names.join(',') === '对象配置,列表布局,视图设置,表单布局,对象关系,对象生命周期,工作流,业务菜单,菜单设置' &&
      overlay.hint,
    `${overlay.kinds.join(',')} / ${overlay.names.join(',')}`,
  );
  const clickCell = (key) =>
    p1.evaluate((k) => {
      const sr = document.getElementById('ql-debug-overlay-host')?.shadowRoot;
      const cell = Array.from(sr?.querySelectorAll('.ag-cell') ?? []).find((c) => (c.dataset.itemKey ?? '') === k);
      cell?.click();
      return !!cell;
    }, key);
  check('F 找到工作流格', await clickCell('workflow'));
  await p1.waitForTimeout(900);
  check('F 点面板内不会把浮层关掉（shadow 点击不误关）', await p1.evaluate(() => !!document.getElementById('ql-debug-overlay-host')));
  const wfView = await p1.evaluate(() => {
    const sr = document.getElementById('ql-debug-overlay-host')?.shadowRoot;
    const cells = Array.from(sr?.querySelectorAll('.ag-cell') ?? []);
    return {
      keys: cells.map((c) => c.dataset.itemKey ?? ''),
      names: cells.map((c) => c.querySelector('.ag-name')?.textContent ?? ''),
      meta: sr?.querySelector('.ag-meta')?.textContent ?? '',
      tip: sr?.querySelector('.ag-tip')?.textContent ?? '',
    };
  });
  check('F 只列启用中的工作流（2 个；停用 30 / 未启用 10 被过滤）', wfView.keys.join(',') === 'wf-1,wf-2', JSON.stringify(wfView));
  check('F 顶部计数如实', /启用 2 个/.test(wfView.meta), wfView.meta);
  check('F 页脚提示切到编辑器', /编辑器/.test(wfView.tip), wfView.tip);
  check('F 工作流接口只调一次', calls.workflows === 1, `workflows=${calls.workflows}`);

  const newPage = ctx.waitForEvent('page', { timeout: 6000 }).catch(() => null);
  await clickCell('wf-1');
  const popup = await newPage;
  check('G 点击工作流打开新页签', !!popup, popup?.url() ?? '');
  check('G 编辑器地址用 config id', /\/admin\/config\/workflow\/edit\?__edit=2&id=cfg-1/.test(popup?.url() ?? ''), popup?.url() ?? '');
  await popup?.bringToFront().catch(() => undefined);
  await p1.waitForTimeout(300);
  check(
    'G 原页切到 hidden 后调试浮层自动关闭（不留在原页）',
    await p1.evaluate(() => !document.getElementById('ql-debug-overlay-host')),
  );
  await popup?.close().catch(() => {});

  await p1.bringToFront();
  await p1.keyboard.press('Escape');
  await p1.waitForTimeout(300);
  const closed = await p1.evaluate(() => !document.getElementById('ql-debug-overlay-host'));
  check('E Esc 关闭浮层', closed);

  const menuBefore = calls.menu;
  const p2 = await ctx.newPage();
  await p2.goto(`${BASE}/web/view?bid=${OBJ}`);
  await p2.waitForTimeout(600);
  const b = await resolveFor(p2);
  check('B 带 bid 时直接解析', b.ok && b.data?.object?.id === OBJ);
  check('B 每页只取一次菜单权限表', calls.menu - menuBefore === 1, `menu ${menuBefore}→${calls.menu}`);
  check(
    'B 没有 mid 时不给视图 id（视图设置落到「视图」列表页，不猜列表布局）',
    b.ok && b.data?.view === null,
    JSON.stringify(b.data?.view ?? null),
  );

  /* V. 菜单的 UserView 有多张：取带默认标记的那张（不取第一张） */
  const pv = await ctx.newPage();
  await pv.goto(`${BASE}/web/view?mid=m-1&nodflt=1`);
  await pv.waitForTimeout(600);
  const v = await resolveFor(pv);
  check(
    'V 菜单多张视图时取带默认标记的那张',
    v.ok && v.data?.view?.id === VIEW_BOUND && v.data?.view?.source === 'menu',
    JSON.stringify(v.data?.view ?? null),
  );

  /* W. 页面自己用的视图 ≠ 菜单行：以页面为准（2026-12-11 真机反例） */
  const pw = await ctx.newPage();
  await pw.goto(`${BASE}/web/view?mid=m-1&pageview=1`);
  await pw.waitForFunction(
    () => performance.getEntriesByType('resource').some((e) => e.name.includes('UserView/GetView')),
    null,
    { timeout: 5000 },
  ).catch(() => {});
  const viewListBeforeW = calls.viewList;
  const w = await resolveFor(pw);
  check(
    'W 页面正在用的视图优先于菜单视图列表（菜单给错也能打开）',
    w.ok && w.data?.view?.id === VIEW_PAGE && w.data?.view?.name === '本月待办',
    JSON.stringify(w.data?.view ?? null),
  );
  check('W 视图来源标记为「页面」', w.ok && w.data?.view?.source === 'page', JSON.stringify(w.data?.view ?? null));
  check(
    'W 视图格指向页面在用的那张视图',
    w.data?.targets?.find((t) => t.kind === 'view')?.href ===
      `${BASE}/admin/config/view-management/edit?id=${VIEW_PAGE}&__edit=2`,
    w.data?.targets?.find((t) => t.kind === 'view')?.href ?? '',
  );
  check(
    'W 页面已给视图时不再问菜单的视图列表',
    calls.viewList - viewListBeforeW === 0,
    `viewList ${viewListBeforeW}→${calls.viewList}`,
  );

  /* C. 有 token、没有对象上下文 */
  const p3 = await ctx.newPage();
  await p3.goto(`${BASE}/web/plain`);
  await p3.waitForTimeout(500);
  const c = await resolveFor(p3);
  check('C 没有 bid/mid 时明确报错', !c.ok && /业务对象上下文/.test(c.error ?? ''), c.error ?? '');

  /* D. 没有 token */
  const p4 = await ctx.newPage();
  await p4.goto(`${BASE}/web/notoken`);
  await p4.waitForTimeout(500);
  const d = await resolveFor(p4);
  check('D 未登录时明确报错', !d.ok && /未登录/.test(d.error ?? ''), d.error ?? '');

  const p5 = await ctx.newPage();
  await p5.goto(`${BASE}/admin/config/basic-objects/edit/base?id=${OBJ}`);
  await p5.waitForTimeout(500);
  const h = await resolveFor(p5);
  check('H 对象配置页能反查', h.ok && h.data?.object?.id === OBJ, JSON.stringify(h).slice(0, 200));
  check(
    'H 管理端 ?id= 不会被当成 instanceId 传给 GetFormInstance',
    (() => {
      const body = calls.formBodies[calls.formBodies.length - 1] ?? '';
      try { return JSON.parse(body).instanceId === ''; } catch { return false; }
    })(),
    calls.formBodies[calls.formBodies.length - 1] ?? '(no body)',
  );
  check('H 反查后仍有业务菜单', h.ok && h.data?.menus?.[0]?.name === '变更控制单', JSON.stringify(h.data?.menus ?? []));

  await p5.goto(`${BASE}/admin/config/basic-objects/edit/relation?id=${OBJ}`);
  await p5.waitForTimeout(500);
  const h2 = await resolveFor(p5);
  check('H2 对象关系页能反查', h2.ok && h2.data?.object?.id === OBJ, JSON.stringify(h2).slice(0, 160));

  await p5.goto(`${BASE}/admin/config/basic-objects/edit/base?id=${OBJ}&noform=1`);
  await p5.waitForTimeout(500);
  const k = await resolveFor(p5);
  const kTargets = k.ok ? k.data?.targets ?? [] : [];
  check('K 表单实例失败仍能解析出对象 id', k.ok && k.data?.object?.id === OBJ, JSON.stringify(k).slice(0, 160));
  check('K 没有菜单就不出业务菜单格', k.ok && kTargets.every((t) => t.kind !== 'menu'), kTargets.map((t) => t.kind).join(','));
  check(
    'K 生命周期从启用对象表兜底出来（不置灰）',
    k.ok && kTargets.find((t) => t.kind === 'lifecycle')?.href !== null && kTargets.length === 7,
    `${kTargets.length} 格 / ${kTargets.map((t) => t.kind).join(',')}`,
  );

  await p5.goto(`${BASE}/admin/config/basic-objects/edit/base?id=${OBJ}&noform=1&noobjects=1`);
  await p5.waitForTimeout(500);
  const k2 = await resolveFor(p5);
  const k2Targets = k2.ok ? k2.data?.targets ?? [] : [];
  check(
    'K2 两处都拿不到时生命周期置灰、不整次报错',
    k2.ok && k2Targets.find((t) => t.kind === 'lifecycle')?.href === null && k2Targets.length === 7,
    `${k2Targets.length} 格 / ${k2Targets.map((t) => t.kind).join(',')}`,
  );

  const allBefore = calls.allObjects;
  const p6 = await ctx.newPage();
  await p6.goto(`${BASE}/admin/config/lifecycle/${LIFE}?__edit=2`);
  await p6.waitForTimeout(500);
  const i = await resolveFor(p6);
  check('I 生命周期页能反查对象', i.ok && i.data?.object?.id === OBJ, JSON.stringify(i).slice(0, 200));
  check('I 生命周期页确实扫了对象表', calls.allObjects > allBefore, `allObjects ${allBefore}→${calls.allObjects}`);

  const p7 = await ctx.newPage();
  await p7.goto(`${BASE}/admin/config/workflow/edit?__edit=2&id=cfg-1`);
  await p7.waitForTimeout(500);
  const j = await resolveFor(p7);
  check('J 工作流编辑页能反查对象', j.ok && j.data?.object?.id === OBJ, JSON.stringify(j).slice(0, 200));
  check('J 用 GetWorkflowBasic 换 config id', calls.wfBasic >= 1, `wfBasic=${calls.wfBasic}`);
  /* M. 菜单设置：hash 带「名称路径」→ 菜单管理页自己展开并选中（端到端，判据是"点中且 Code 对"） */
  const msTarget = targetOf('menuSettings');
  const msUrl = msTarget?.href ?? '';
  const msPayload = decodeURIComponent(msUrl.split('#akso-menu=')[1] ?? '');
  check('M 菜单设置格带定位载荷', !!msTarget && msUrl.includes('/admin/config/menu-mgmt?__edit=2#akso-menu='), msUrl.slice(0, 110));
  check(
    'M 载荷是名称路径（父级 + 叶子），不是只有叶子名',
    msPayload.includes('供应商管理') && msPayload.includes('变更控制单'),
    msPayload,
  );

  const pm = await ctx.newPage();
  await pm.goto(msUrl);
  await pm.waitForTimeout(2600);
  const picked = await pm.evaluate(() => {
    const sel = document.querySelector('.ant-tree-treenode.ant-tree-treenode-selected');
    return {
      name: sel?.getAttribute('data-name') ?? '',
      code: sel?.getAttribute('data-code') ?? '',
      panel: document.getElementById('panel')?.textContent ?? '',
      toast: document.querySelector('#akso-menu-locator-toast')?.shadowRoot?.textContent ?? '',
      selectedCount: document.querySelectorAll('.ant-tree-node-selected').length,
    };
  });
  check(
    'M 自动展开父级并点中目标行（不是同名干扰行）',
    picked.name === '变更控制单' && picked.code === 'dc_menu__c',
    JSON.stringify(picked).slice(0, 180),
  );
  check('M 选中后右侧详情就是它（Code 对得上）', picked.panel.includes('dc_menu__c'), picked.panel);
  check('M 只选中一行', picked.selectedCount === 1, `selected=${picked.selectedCount}`);
  check('M 提示条报告已定位', picked.toast.includes('已定位并选中'), picked.toast.slice(-30).trim());

} finally {
  await ctx.close();
  server.close();
  fs.rmSync(TESTDIST, { recursive: true, force: true });
}

console.log(`=== ${results.filter(Boolean).length}/${results.length} 通过 ===`);
process.exit(results.every(Boolean) ? 0 : 1);

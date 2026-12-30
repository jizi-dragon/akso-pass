// 网格轮盘回归判据
import { readdirSync, existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { stripComments } from './_lib/strip-comments.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIST = path.join(ROOT, 'dist');
const SRC = path.join(ROOT, 'packages/extension/src');

let bad = 0;
const ok = (m) => console.log(`  ✓ ${m}`);
const fail = (m) => { console.log(`  ✗ ${m}`); bad++; };

console.log('=== 前提 ===');
if (!existsSync(path.join(DIST, 'manifest.json'))) {
  console.error('  ✗ 缺少 dist/manifest.json —— 请先 `npm run build`');
  process.exit(2);
}
ok('dist/manifest.json 存在（跑前必须 npm run build）');

console.log('\n=== ① 源码：无硬截断、无环形残留 ===');
const code = (rel) => stripComments(readFileSync(path.join(SRC, rel), 'utf8'));
const gridSrc = code('ui/wheel/grid-core.ts');
const itemSrc = code('ui/wheel/item-grid.ts');
const coreSrc = code('ui/wheel/wheel-core.ts');

if (/\.slice\(0,\s*(?:GRID_SLOTS|WHEEL_MAX|10)\s*\)/.test(gridSrc + itemSrc)) {
  fail('网格里仍在对项目列表做 slice(0, N) —— 那就是"静默丢项"');
} else {
  ok('网格不对项目列表做 slice（不截断）');
}
if (/WHEEL_MAX|buildSectorWheel|buildRingWheel/.test(coreSrc + gridSrc + itemSrc)) {
  fail('wheel-core/grid-core/item-grid 里仍有旧渲染器的名字');
} else {
  ok('环形渲染器（buildSectorWheel / buildRingWheel）已全部删除');
}
for (const [name, re] of [
  ['polar(', /\bpolar\s*\(/],
  ['radialText(', /\bradialText\s*\(/],
  ['sectorPath(', /\bsectorPath\s*\(/],
]) {
  // 查几何原语是否残留
  const hits = readdirSync(path.join(SRC, 'ui/wheel'))
    .filter((f) => f.endsWith('.ts'))
    .filter((f) => re.test(stripComments(readFileSync(path.join(SRC, 'ui/wheel', f), 'utf8'))));
  if (hits.length) {
    fail(`径向原语 ${name} 仍在 ${hits.join(', ')} —— 已无使用者，应删除`);
  } else {
    ok(`径向原语 ${name} 已清除`);
  }
}

console.log('\n=== ①-b 数字键已移除；Esc 在任意焦点下关闭 ===');
const keyOverlays = [
  ['content/wheel-overlay.ts', '账号浮层'],
  ['content/status-overlay.ts', '状态浮层'],
  ['content/favorites-overlay.ts', '常用页浮层'],
  ['ui/wheel/wheel.ts', '独立小窗'],
];
for (const [rel, label] of keyOverlays) {
  const src = code(rel);
  if (/Number\(e\.key\)|e\.key === '0'/.test(src)) {
    fail(`${label}（${rel}）仍有数字键分支`);
  } else {
    ok(`${label}：无数字键分支`);
  }
  if (!/(?:e\.key === 'Escape'|e\.key !== 'Escape')/.test(src)) {
    fail(`${label}（${rel}）没有明确优先处理 Esc 的写法`);
  } else {
    ok(`${label}：Esc 优先处理，输入框聚焦也能关`);
  }
}
if (/ag-key|数字键/.test(itemSrc + readFileSync(path.join(SRC, 'ui/wheel/grid-style.ts'), 'utf8'))) {
  fail('item-grid / grid-style 里仍有数字键角标或文案残留');
} else {
  ok('角标与「按数字键」文案已清除');
}

console.log('\n=== ② 样式：唯一源，且构建产物与它逐字节一致 ===');
const styleSrc = readFileSync(path.join(SRC, 'ui/wheel/grid-style.ts'), 'utf8');
const generated = readFileSync(path.join(SRC, 'ui/wheel/acct-grid.css'), 'utf8');
const inDist = readFileSync(path.join(DIST, 'ui/wheel/acct-grid.css'), 'utf8');

// 取出 ACCT_GRID_CSS 模板串
const m = /export const ACCT_GRID_CSS = `([\s\S]*?)`;\r?\n/.exec(styleSrc);
if (!m) {
  fail('grid-style.ts 里找不到 ACCT_GRID_CSS 模板串');
} else if (m[1].replace(/\r\n/g, '\n') !== generated.replace(/\r\n/g, '\n')) {
  fail('生成的 src/ui/wheel/acct-grid.css 与 grid-style.ts 的常量不一致 —— 跑一次 npm run build');
} else {
  ok('acct-grid.css == grid-style.ts 的 ACCT_GRID_CSS（唯一源，逐字节一致）');
}
if (inDist === generated) {
  ok('dist/ui/wheel/acct-grid.css 与源一致（小窗 <link> 拿到的就是这份）');
} else {
  fail('dist 里的 acct-grid.css 与源不一致 —— 没构建或构建漏拷');
}

// 三个浮层必须**引用共用常量**，而不是各抄一份 CSS
const overlays = ['wheel-overlay.ts', 'status-overlay.ts', 'favorites-overlay.ts'];
for (const f of overlays) {
  const t = readFileSync(path.join(SRC, 'content', f), 'utf8');
  if (!/style\.textContent\s*=\s*ACCT_GRID_CSS\s*\+\s*OVERLAY_CHROME_CSS/.test(t)) {
    fail(`${f} 没有用共用常量注入样式 —— Shadow DOM 拿不到 <link>，会变成没样式且不报错`);
  } else if (/\.ag-grid\s*\{/.test(t)) {
    fail(`${f} 里又出现了一份内联 .ag-grid —— 样式源又分叉了`);
  } else {
    ok(`${f} 引用共用常量（无第二份样式）`);
  }
}

console.log('\n=== ③ 滚轮意图：空页与边界都必须能切页（纯函数）===');
{
  const { build } = await import(pathToFileURL(path.join(ROOT, 'node_modules/esbuild/lib/main.js')).href);
  const outfile = path.join(ROOT, 'tmp', 'item-grid-under-test.mjs');
  await build({
    entryPoints: [path.join(SRC, 'ui/wheel/item-grid.ts')],
    outfile, bundle: true, format: 'esm', platform: 'node', target: 'node20', logLevel: 'silent',
  });
  const mod = await import(pathToFileURL(outfile).href);

  // 造一个假 grid 对象
  const fake = (scrollHeight, clientHeight, scrollTop) => ({ scrollHeight, clientHeight, scrollTop });

  const cases = [
    ['空页（内容 0、可视 300）', 1, fake(0, 300, 0), 'page'],
    ['不足一屏（200 / 300）', 1, fake(200, 300, 0), 'page'],
    ['可滚且在中段（向下）', 1, fake(600, 300, 100), 'scroll'],
    ['可滚且在中段（向上）', -1, fake(600, 300, 100), 'scroll'],
    ['已滚到底（向下）⇒ 该切页', 1, fake(600, 300, 300), 'page'],
    ['已滚到顶（向上）⇒ 该切页', -1, fake(600, 300, 0), 'page'],
    ['没有 grid 元素', 1, null, 'page'],
  ];
  let mismatched = 0;
  for (const [label, dir, g, want] of cases) {
    const got = mod.wheelIntent(dir, g);
    if (got !== want) {
      fail(`${label}：期望 ${want}，实际 ${got}`);
      mismatched++;
    }
  }
  if (!mismatched) {
    ok(`${cases.length} 个边界用例全部正确（**空页能切、边界能切**）`);
  }
  if (mod.wheelIntent(1, fake(0, 300, 0)) === 'page' && mod.wheelIntent(-1, fake(0, 300, 0)) === 'page') {
    ok('空页双向都能切页（事故场景：切到空盒子后滚轮失效 —— 已修）');
  } else {
    fail('空页仍会被判成 scroll ⇒ 用户会被困在空页里（正是本次要修的缺陷）');
  }
}

console.log('\n=== ③-b Alt+Q 键位：A/D 只在项目内循环盒子，W/S 循环项目 ===');
{
  const { build } = await import(pathToFileURL(path.join(ROOT, 'node_modules/esbuild/lib/main.js')).href);
  const outfile = path.join(ROOT, 'tmp', 'wheel-core-under-test.mjs');
  await build({
    entryPoints: [path.join(SRC, 'ui/wheel/wheel-core.ts')],
    outfile, bundle: true, format: 'esm', platform: 'node', target: 'node20', logLevel: 'silent',
  });
  const mod = await import(pathToFileURL(outfile).href);
  const boxes = [
    ['甲1', 'p1', '项目甲'], ['甲2', 'p1', '项目甲'], ['甲3', 'p1', '项目甲'],
    ['乙1', 'p2', '项目乙'], ['乙2', 'p2', '项目乙'],
    ['丙1', 'p3', '项目丙'],
  ].map(([name, projectId, projectName]) => ({ name, projectId, projectName, disabled: false }));
  const ring = mod.buildWheelRing({
    boxes,
    accounts: boxes.map((box, i) => ({
      id: `a${i}`, tabName: box.name, username: 'u', color: '#1e6fff', box: box.name,
    })),
    defaultBox: '默认盒子',
  });
  const shape = ring.groups.map((g) => [g.projectId, g.start, g.count]).map((x) => x.join(':')).join(',');
  if (shape === 'p1:0:3,p2:3:2,p3:5:1') ok('测试环：3 个项目共 6 个盒子（3 / 2 / 1）');
  else fail(`项目分组形状异常：${shape}`);

  const projCases = [
    ['项目内第 1 盒按 S → 下一个项目首盒', 1, 1, 3],
    ['项目内第 1 盒按 W → 上一项目（loop）', 0, -1, 5],
    ['最后项目按 S → 回到第一个项目（loop）', 5, 1, 0],
    ['第一个项目按 W → 回到最后项目（loop）', 0, -1, 5],
  ];
  let projBad = 0;
  for (const [label, from, delta, want] of projCases) {
    const got = mod.switchProjectIndex(ring, from, delta);
    if (got !== want) { fail(`${label}：期望 ${want}，实际 ${got}`); projBad++; }
  }
  if (!projBad) ok('W/S 切换项目首尾相接（loop）且落在项目首盒');

  const boxCases = [
    ['甲1 按 D → 甲2', 0, 1, 1],
    ['甲2 按 D → 甲3', 1, 1, 2],
    ['甲3 按 D → 甲1（项目内 loop）', 2, 1, 0],
    ['甲1 按 A → 甲3（项目内反向 loop）', 0, -1, 2],
    ['乙2 按 D → 乙1（不进入丙项目）', 4, 1, 3],
    ['乙1 按 A → 乙2（不回退到甲项目）', 3, -1, 4],
    ['仅有 1 个盒子的丙按 D/A → 原地', 5, 1, 5],
    ['仅有 1 个盒子的丙反向 → 原地', 5, -1, 5],
  ];
  let boxBad = 0;
  for (const [label, from, delta, want] of boxCases) {
    const got = mod.switchBoxIndex(ring, from, delta);
    if (got !== want) { fail(`${label}：期望 ${want}，实际 ${got}`); boxBad++; }
  }
  const singleUsesSame = mod.switchBoxIndex(ring, 5, -1) === 5 && mod.switchBoxIndex(ring, 5, 1) === 5;
  if (!boxBad && singleUsesSame) ok('A/D 只在当前项目内循环；单盒项目与项目边界都不越界');

  const keyCases = [
    ['a', 'box-prev'], ['A', 'box-prev'], ['d', 'box-next'], ['D', 'box-next'],
    ['w', 'project-prev'], ['W', 'project-prev'], ['s', 'project-next'], ['S', 'project-next'],
    ['q', null], ['e', null], ['Escape', null], ['ArrowLeft', null], ['', null],
  ];
  let keyBad = 0;
  for (const [key, want] of keyCases) {
    const got = mod.wheelKeyAction(key);
    if (got !== want) { fail(`按键 ${JSON.stringify(key)}：期望 ${want}，实际 ${got}`); keyBad++; }
  }
  if (!keyBad) ok('A/D/W/S 大小写均生效；旧 Q/E 与其他键不再触发切页');

  const wheelSrc = code('ui/wheel/wheel.ts');
  const overlaySrc = code('content/wheel-overlay.ts');
  for (const [src, label] of [[wheelSrc, '独立小窗'], [overlaySrc, '页内浮层']]) {
    const usesActions = /wheelKeyAction\(e\.key\)/.test(src)
      && /action === 'project-prev'/.test(src) && /action === 'project-next'/.test(src)
      && /action === 'box-prev'/.test(src) && /goBox\(/.test(src);
    const oldKeysGone = !/key\s*===\s*'q'|key\s*!==\s*'q'|key\s*===\s*'e'|key\s*!==\s*'e'/.test(src);
    if (usesActions && oldKeysGone) ok(`${label}：键盘事件接到 A/D/W/S 动作，旧 Q/E 分支已移除`);
    else fail(`${label}：键盘接线不完整（actions=${usesActions}，oldKeysGone=${oldKeysGone}）`);
  }
  if (!/['"]q['"]|['"]e['"]/.test(wheelSrc + overlaySrc)) ok('快捷轮盘源码不再保留 Q/E 键位字面量');
  else fail('快捷轮盘源码仍有 Q/E 键位字面量');
  if (/<kbd>A<\/kbd> <kbd>D<\/kbd>[^']*项目内切换盒子/.test(overlaySrc) && /<kbd>W<\/kbd> <kbd>S<\/kbd>[^']*切换项目/.test(overlaySrc)) {
    ok('页内浮层提示已改为 A/D 项目内切盒、W/S 切项目');
  } else {
    fail('页内浮层提示未同步 A/D 切盒、W/S 切项目');
  }
  const gridHint = gridSrc.match(/hint\.append\(([\s\S]*?)\);/)?.[1] ?? '';
  if (/kbdD[^]*?项目内切盒[^]*?kbdS[^]*?切换项目/.test(gridHint)) {
    ok('独立小窗提示已改为 A/D 项目内切盒、W/S 切项目');
  } else {
    fail('独立小窗提示未同步 A/D 切盒、W/S 切项目');
  }
}

// 找 Chromium 可执行文件
function findChromium() {
  const base = path.join(process.env.LOCALAPPDATA ?? '', 'ms-playwright');
  if (!existsSync(base)) return null;
  const dirs = readdirSync(base).filter((d) => d.startsWith('chromium-')).sort();
  for (const d of dirs.reverse()) {
    const exe = path.join(base, d, 'chrome-win64', 'chrome.exe');
    if (existsSync(exe)) return exe;
  }
  return null;
}
const exe = findChromium();
if (!exe) {
  console.log('\n  ⚠ 找不到 playwright 的 Chromium，跳过运行期断言');
} else {
console.log('\n=== ③-c Alt+Q 起始盒：站点绑定 → 所属项目 → 全局 ===');
{
  const { build } = await import(pathToFileURL(path.join(ROOT, 'node_modules/esbuild/lib/main.js')).href);
  const outfile = path.join(ROOT, 'tmp', 'wheel-context-under-test.mjs');
  await build({
    entryPoints: [path.join(SRC, 'background/core/wheel-context.ts')],
    outfile, bundle: true, format: 'esm', platform: 'node', target: 'node20', logLevel: 'silent',
  });
  const { pickWheelPreferredBox } = await import(pathToFileURL(outfile).href);
  const sites = [
    { id: 's1', host: 'a.example.com', projectId: 'p1' },
    { id: 's2', host: 'b.example.com', projectId: 'p2' },
    { id: 's3', host: 'c.example.com', projectId: '' },
    { id: 's4', host: 'd.example.com', projectId: 'p4' },
    { id: 's5', host: 'f.example.com', projectId: 'p7' },
    { id: 's6', host: 'g.example.com', projectId: '' },
    { id: 's7', host: 'h.example.com', projectId: 'p9' },
  ];
  const boxes = [
    { name: '甲禁用绑定', projectId: 'p1', siteId: 's1', disabled: true, count: 3 },
    { name: '甲空绑定', projectId: 'p1', siteId: 's1', disabled: false, count: 0 },
    { name: '甲项目首盒', projectId: 'p1', siteId: '', disabled: false, count: 1 },
    { name: '甲专属绑定', projectId: 'p1', siteId: 's1', disabled: false, count: 2 },
    { name: '乙禁用项目盒', projectId: 'p2', siteId: '', disabled: true, count: 2 },
    { name: '乙空绑定', projectId: 'p2', siteId: 's2', disabled: false, count: 0 },
    { name: '乙项目首盒', projectId: 'p2', siteId: '', disabled: false, count: 1 },
    { name: '丙专属绑定', projectId: 'p9', siteId: 's3', disabled: false, count: 1 },
    { name: '丁禁用绑定', projectId: 'p4', siteId: 's4', disabled: true, count: 2 },
    { name: '丁空绑定', projectId: 'p4', siteId: 's4', disabled: false, count: 0 },
    { name: '丁项目首盒', projectId: 'p4', siteId: '', disabled: false, count: 1 },
    { name: '己禁用盒', projectId: 'p7', siteId: '', disabled: true, count: 3 },
    { name: '己空盒', projectId: 'p7', siteId: '', disabled: false, count: 0 },
    { name: '辛绑定一', projectId: 'p9', siteId: 's7', disabled: false, count: 1 },
    { name: '辛绑定二', projectId: 'p9', siteId: 's7', disabled: false, count: 1 },
    { name: '全局首盒', projectId: 'p6', siteId: '', disabled: false, count: 1 },
  ];
  const cases = [
    ['站点绑定的可用盒优先于项目首盒（带端口仍匹配）', 'a.example.com:8443', '甲专属绑定', true],
    ['禁用/空绑定盒跳过，落到所属项目首个可用盒', 'b.example.com', '乙项目首盒', true],
    ['绑定盒跨项目仍优先于项目盒', 'c.example.com', '丙专属绑定', true],
    ['绑定盒全部禁用/为空时跳到项目首个可用盒', 'd.example.com', '丁项目首盒', true],
    ['无匹配站点回退全局（由轮盘第 0 页兜底）', 'e.example.com', '', false],
    ['子域不模糊匹配', 'sub.a.example.com', '', false],
    ['所属项目没有可用盒时回退全局', 'f.example.com', '', false],
    ['站点不属于任何项目时不误选项目盒', 'g.example.com', '', false],
    ['同一站点多个绑定盒按全局盒子顺序取首个', 'h.example.com', '辛绑定一', true],
    ['空 host 不匹配任何站点', '', '', false],
  ];
  let badContext = 0;
  for (const [label, host, wantBox, wantMatched] of cases) {
    const got = pickWheelPreferredBox(host, sites, boxes);
    if (got.preferredBox !== wantBox || got.matched !== wantMatched) {
      fail(`${label}：期望 ${JSON.stringify(wantBox)}/${wantMatched}，实际 ${JSON.stringify(got)}`);
      badContext++;
    }
  }
  if (!badContext) ok(`${cases.length} 个三级匹配边界用例全部正确（站点绑定优先、禁用/空盒跳过、项目与全局回退）`);
  const swSrc = code('background/service-worker.ts');
  if (/pickWheelPreferredBox\(host, state\.sites, state\.boxes\)/.test(swSrc)) {
    ok('Service Worker 的 wheelContextFor 已接入统一的起始盒匹配函数');
  } else {
    fail('Service Worker 未接入 pickWheelPreferredBox —— 纯函数再对也无法影响 Alt+Q');
  }
}

console.log('\n=== ④ 运行期：计数（不丢项）+ 定尺几何 ===');
  const { chromium } = await import(pathToFileURL(path.join(ROOT, 'node_modules/playwright-core/index.mjs')).href);
  const { build } = await import(pathToFileURL(path.join(ROOT, 'node_modules/esbuild/lib/main.js')).href);
  const browser = await chromium.launch({ executablePath: exe, headless: true });
  const page = await browser.newPage({ viewport: { width: 704, height: 720 } });

  //   ⇒ "可滚动"那条判据恒为假红（第一版就栽在这）。
  await page.setContent('<!doctype html><html><head></head><body></body></html>');
  await page.addStyleTag({ content: generated });

  const outfile = path.join(ROOT, 'tmp', 'grid-under-test.mjs');
  await build({
    entryPoints: [path.join(SRC, 'ui/wheel/grid-core.ts')],
    outfile, bundle: true, format: 'esm', platform: 'browser', target: 'chrome110', logLevel: 'silent',
  });
  const bundle = readFileSync(outfile, 'utf8');

  const result = await page.evaluate(async ({ bundleSrc }) => {
    const url = URL.createObjectURL(new Blob([bundleSrc], { type: 'text/javascript' }));
    const mod = await import(url);
    URL.revokeObjectURL(url);

    const render = (N, squeeze) => {
      const accounts = Array.from({ length: N }, (_, i) => ({
        id: `a${i}`, tabName: `账号${i + 1}`, username: `user${i + 1}`,
        color: '#1e6fff', box: '通桥',
        tabIds: i % 3 === 0 ? [1] : [], hasToken: i % 3 === 0,
      }));
      const root = document.createElement('div');
      document.body.append(root);
      mod.buildAccountGrid(root, {
        pages: [{ label: '通桥', accounts }], pageIndex: 0, onPage: () => {}, onPick: () => {},
      });
      const grid = root.querySelector('.ag-grid');
      if (squeeze && grid) grid.style.maxHeight = '180px';
      //   ⇒ 视口坐标当然不同（第一版就是这么假红的）。
      const first = grid?.querySelector('.ag-cell');
      const r = first?.getBoundingClientRect();
      const g = grid?.getBoundingClientRect();
      return {
        cells: root.querySelectorAll('.ag-cell').length,
        slots: root.querySelectorAll('.ag-slot').length,
        names: [...root.querySelectorAll('.ag-name')].map((e) => e.textContent),
        rotated: [...root.querySelectorAll('.ag-name')].filter((e) => {
          const t = getComputedStyle(e).transform;
          return t && t !== 'none';
        }).length,
        keys: root.querySelectorAll('.ag-key').length,
        meta: root.querySelector('.ag-meta')?.textContent ?? '',
        rows: grid ? getComputedStyle(grid).gridTemplateRows.split(' ').length : 0,
        canScroll: grid ? grid.scrollHeight > grid.clientHeight : null,
        geo: r && g ? [Math.round(r.width), Math.round(r.height), Math.round(r.top - g.top)] : null,
      };
    };

    const base = render(18, false);
    const small = render(8, false);
    const full = render(20, false);
    const many = render(26, true);
    return {
      ...base,
      smallSlots: small.slots, smallGeo: small.geo,
      fullCells: full.cells, fullSlots: full.slots, fullRows: full.rows,
      manyCells: many.cells, manyLastName: many.names[many.names.length - 1], canScroll: many.canScroll,
    };
  }, { bundleSrc: bundle });

  console.log(`     18 个 → ${result.cells} 格 + ${result.slots} 占位，${result.rows} 行；首格 ${JSON.stringify(result.geo)}`);
  console.log(`      8 个 → 占位 ${result.smallSlots}，首格 ${JSON.stringify(result.smallGeo)}`);
  console.log(`     20 个 → ${result.fullCells} 格 + ${result.fullSlots} 占位`);
  console.log(`     26 个 → ${result.manyCells} 格，可滚动 ${result.canScroll}`);

  if (result.cells === 18 && result.names[17] === '账号18') ok('18 项全部渲染（第 18 个在 DOM 里）');
  else fail(`18 项只渲染了 ${result.cells} 个`);
  if (result.keys === 0) ok('数字键角标已移除（0 个）');
  else fail(`仍有 ${result.keys} 个数字键角标，应为 0`);
  if (result.rotated === 0) ok('文字零旋转（径向倾斜已消失）');
  else fail(`仍有 ${result.rotated} 个带旋转`);
  if (result.manyCells === 26 && result.manyLastName === '账号26' && result.canScroll) {
    ok('26 项全部进 DOM 且可滚动（绝不截断）');
  } else {
    fail(`26 项：cells=${result.manyCells} 末位=${result.manyLastName} 可滚动=${result.canScroll}`);
  }
  if (result.rows === 4 && result.fullRows === 4) ok('行数恒为 4（5 列 × 4 行）');
  else fail(`行数不是 4（${result.rows}/${result.fullRows}）`);
  if (result.cells + result.slots === 20 && result.fullSlots === 0) ok('槽位恒为 20；满 20 时无占位格');
  else fail(`槽位不是 20（${result.cells}+${result.slots}；满页占位 ${result.fullSlots}）`);
  if (JSON.stringify(result.geo) === JSON.stringify(result.smallGeo)) {
    ok('8 与 18 项的首格几何逐项相同（换页不重排）');
  } else {
    fail(`首格几何随项目数变了：${JSON.stringify(result.geo)} vs ${JSON.stringify(result.smallGeo)}`);
  }
  if (/^\d+\/20 个 · 在线 \d+/.test(result.meta)) ok(`标题栏容量口径正确（${result.meta}）`);
  else fail(`标题栏容量口径不对：「${result.meta}」`);

  // 真机验空页滚轮换页
  const wheeled = await page.evaluate(async ({ bundleSrc }) => {
    const url = URL.createObjectURL(new Blob([bundleSrc], { type: 'text/javascript' }));
    const mod = await import(url);
    URL.revokeObjectURL(url);
    const mk = (n, box) => Array.from({ length: n }, (_, i) => ({
      id: `${box}-${i}`, tabName: `${box}${i + 1}`, username: 'u', color: '#1e6fff', box, tabIds: [], hasToken: false,
    }));
    const root = document.createElement('div');
    document.body.append(root);
    let pages_ = [
      { label: '通桥', accounts: mk(8, 'T') },
      { label: '空盒子', accounts: [] },     // ★ 事故场景：空页
      { label: '内网', accounts: mk(3, 'N') },
    ];
    let idx = 0;
    const paint = () => mod.buildAccountGrid(root, {
      pages: pages_, pageIndex: idx, onPage: (d) => { idx = (idx + d + pages_.length) % pages_.length; paint(); }, onPick: () => {},
    });
    paint();
    const wrap = root.querySelector('.ag-wrap');
    const fire = (deltaY) => wrap.dispatchEvent(new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true }));
    fire(120);
    const afterFirst = root.querySelector('.ag-box')?.textContent;
    fire(120);
    const afterSecond = root.querySelector('.ag-box')?.textContent;
    fire(-120);
    const afterBack = root.querySelector('.ag-box')?.textContent;
    return { afterFirst, afterSecond, afterBack };
  }, { bundleSrc: bundle });

  console.log(`     真机滚轮：通桥 → ${wheeled.afterFirst} → ${wheeled.afterSecond} →（上滚）${wheeled.afterBack}`);
  if (wheeled.afterFirst === '空盒子' && wheeled.afterSecond === '内网') {
    ok('★ 从空盒子能继续滚走（事故场景已修：不再被困在空页）');
  } else {
    fail(`空页滚轮仍失效：第二滚后停在「${wheeled.afterSecond}」`);
  }
  if (wheeled.afterBack === '空盒子') {
    ok('空页反向也能滚回（双向都不死角）');
  } else {
    fail(`空页反向滚轮异常：停在「${wheeled.afterBack}」`);
  }

  await browser.close();
}

console.log(`\n${bad === 0 ? 'RESULT: OK' : `RESULT: ${bad} 处不符`}`);
process.exit(bad === 0 ? 0 : 1);

// 盒子管理判据
import { chromium } from 'playwright-core';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIST = path.join(ROOT, 'dist');
const LIVE = process.env.AKSO_BOX_LIVE === '1';

function findPwChromium() {
  const mp = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright');
  const dirs = fs.readdirSync(mp).filter((d) => /^chromium/i.test(d)).sort().reverse();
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

let bad = 0;
const ok = (m) => console.log(`  OK   ${m}`);
const fail = (m) => { console.log(`  FAIL ${m}`); bad += 1; };
const skip = (m) => console.log(`  SKIP ${m}`);

const manifest = JSON.parse(fs.readFileSync(path.join(DIST, 'manifest.json'), 'utf8'));
const extId = extensionIdFromKey(manifest.key);
const profile = path.join(ROOT, 'tmp', 'ui-boxmgmt-profile');
try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* */ }

const ctx = await chromium.launchPersistentContext(profile, {
  executablePath: findPwChromium(),
  headless: true,
  args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`, '--no-first-run', '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-features=CalculateNativeWinOcclusion,IntensiveWakeUpThrottling', '--disable-gpu', '--disable-background-networking', '--disable-component-update', '--disable-sync', '--mute-audio', '--disable-default-apps'],
});
const page = await ctx.newPage();
await page.goto(`chrome-extension://${extId}/ui/parallel/parallel.html`);
await page.waitForFunction(() => document.querySelectorAll('#box-chips .chip').length > 0, null, { timeout: 5000 }).catch(() => {});

console.log('=== 结构段 ① 芯片上不再有任何行内操作 ===');
const chips = await page.evaluate(() => ({
  acts: document.querySelectorAll('#box-chips .chip-act').length,
  add: document.querySelectorAll('#box-chips .chip-add').length,
  names: [...document.querySelectorAll('#box-chips .chip span:first-child')].map((s) => s.textContent),
}));
console.log(`     芯片: ${chips.names.join(' | ')}`);
if (chips.acts === 0) ok('芯片上没有 .chip-act（改名/禁用/删除三个行内操作已搬走）');
else fail(`芯片上还有 ${chips.acts} 个 .chip-act —— 用户要求撤掉`);
if (chips.add === 0) ok('芯片上没有「＋ 新建盒子」（已搬进台账）');
else fail('芯片上还有 .chip-add');
if (chips.names.length > 0 && !chips.names.includes('全部')) ok('芯片只列实际盒子，不再有「全部盒子」');
else fail(`盒子芯片应是有具体盒子且不含「全部」，实际为 ${chips.names.join(' | ')}`);

console.log('\n=== 结构段 ② 「盒子管理」面板与表单在，且点得开 ===');
const panel = await page.evaluate(() => ({
  tab: Boolean(document.querySelector('.tabs .tab[data-tab="boxes"]')),
  pane: Boolean(document.getElementById('pane-boxes')),
  form: Boolean(document.getElementById('box-form')),
  name: Boolean(document.getElementById('b-name')),
  site: Boolean(document.getElementById('b-site')),
  list: Boolean(document.getElementById('box-list')),
  tabs: [...document.querySelectorAll('.tabs .tab')].map((t) => t.dataset.tab),
}));
console.log(`     页签: ${panel.tabs.join(' | ')}`);
for (const k of ['tab', 'pane', 'form', 'name', 'site', 'list']) {
  if (panel[k]) ok(`存在：${k}`);
  else fail(`缺：${k}`);
}
await page.evaluate(() => document.querySelector('.tabs .tab[data-tab="boxes"]')?.click());
await page.waitForFunction(() => document.querySelector('.tabs .tab.is-active')?.dataset.tab === 'boxes' && document.getElementById('pane-boxes')?.hidden !== true, null, { timeout: 3000 }).catch(() => {});
const shown = await page.evaluate(() => {
  const p = document.getElementById('pane-boxes');
  return { hidden: p?.hidden === true, activeTab: document.querySelector('.tabs .tab.is-active')?.dataset.tab };
});
if (!shown.hidden && shown.activeTab === 'boxes') ok('点页签能切到「盒子管理」（面板真的显示出来）');
else fail(`页签切不过去：hidden=${shown.hidden} activeTab=${shown.activeTab}`);

console.log('\n=== 结构段 ③ 离线（无云端会话）时不给操作按钮 ===');
const offline = await page.evaluate(() => {
  const rows = [...document.querySelectorAll('#box-list li')];
  return {
    rows: rows.length,
    buttons: rows.reduce((n, r) => n + r.querySelectorAll('.site-actions button').length, 0),
    text: rows.map((r) => r.textContent.trim()).join(' / ').slice(0, 140),
  };
});
console.log(`     台账行=${offline.rows}  按钮=${offline.buttons}`);
console.log(`     文本=${offline.text}`);
if (offline.buttons === 0) ok('没有操作按钮 —— 每个操作都要打到云端，离线时给了也点不动');
else fail(`离线时画出了 ${offline.buttons} 个按钮（点了必然失败，而那不是用户的错）`);

console.log('\n=== 结构段 ④ 关联站点是**选择列表**，不是让用户记序号 ===');
const picker = await page.evaluate(() => ({
  modal: Boolean(document.getElementById('site-modal')),
  list: Boolean(document.getElementById('site-modal-list')),
  inputs: document.querySelectorAll('#site-modal input').length,
}));
if (picker.modal) ok('存在 #site-modal 弹层');
else fail('缺 #site-modal —— 关联站点没有选择列表');
if (picker.list) ok('存在 #site-modal-list 列表容器');
else fail('缺 #site-modal-list');
if (picker.inputs === 0) ok('选择弹层里没有输入框（用户不必手输序号/站点）');
else fail(`选择弹层里有 ${picker.inputs} 个输入框 ⇒ 仍然要求用户输入`);
const built = fs.readFileSync(path.join(DIST, 'ui', 'parallel', 'parallel.js'), 'utf8');
if (built.includes('bindSitePicker') && !built.includes('输入序号')) {
  ok('构建产物走 bindSitePicker，旧「输入序号」文案已清');
} else {
  fail('构建产物里仍找不到 bindSitePicker，或还残留「输入序号」文案');
}
if (built.includes('site-card-danger') && built.includes('deleteBoxAccounts')) {
  ok('删除按钮在卡片底部危险操作行，带「同时删除盒内账号」勾选');
} else {
  fail('构建产物缺底部删除行 / 级联删除勾选');
}

console.log('\n=== 结构段 ⑤ 切页（hidden）关闭瞬时弹层 ===');
const dismissed = await page.evaluate(() => {
  const box = document.getElementById('box-modal');
  const site = document.getElementById('site-modal');
  box?.classList.remove('hidden');
  site?.classList.remove('hidden');
  const descriptor = Object.getOwnPropertyDescriptor(document, 'visibilityState');
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => 'hidden',
  });
  document.dispatchEvent(new Event('visibilitychange'));
  const hidden = {
    box: box?.classList.contains('hidden') ?? false,
    site: site?.classList.contains('hidden') ?? false,
  };
  if (descriptor) {
    Object.defineProperty(document, 'visibilityState', descriptor);
  } else {
    delete document.visibilityState;
  }
  return hidden;
}, null);
if (dismissed.box && dismissed.site) {
  ok('box/site 弹层在 visibilitychange(hidden) 后关闭');
} else {
  fail(`切页后弹层未关闭：${JSON.stringify(dismissed)}`);
}

// 动态弹窗接线形状判据
const parallelBuilt = fs.readFileSync(path.join(DIST, 'ui', 'parallel', 'parallel.js'), 'utf8');
if (parallelBuilt.includes('accountEditorClosers') && parallelBuilt.includes('dismissTransientSurfaces')) {
  ok('平行管理页保留了账号编辑弹窗的切页 closer 接线');
} else {
  fail('平行管理页缺少 accountEditorClosers / dismissTransientSurfaces');
}
const overlayFiles = ['status-overlay.ts', 'debug-overlay.ts', 'wheel-overlay.ts', 'favorites-overlay.ts'];
const missingOverlayHooks = overlayFiles.filter((f) => {
  const src = fs.readFileSync(path.join(ROOT, 'packages', 'extension', 'src', 'content', f), 'utf8');
  return !src.includes('visibilitychange') || !src.includes('onVisibilityChange');
});
if (missingOverlayHooks.length === 0) {
  ok('四个内容浮层都挂了 visibilitychange 关闭');
} else {
  fail(`缺少 visibilitychange 关闭：${missingOverlayHooks.join(', ')}`);
}

console.log('\n=== 流程段：建盒 / 禁用 / 改名 / 删除（走真实云端） ===');
const state = await page.evaluate(() => chrome.runtime.sendMessage({ kind: 'cloud.state' }).catch(() => null));
const authorized = Boolean(state?.result?.ok && state.result.data?.authorized);
if (!LIVE) {
  skip('未开启 —— 它会改**用户真实的云端账号库**（建盒/删盒），所以默认不跑');
  skip("要跑：$env:AKSO_BOX_LIVE='1'; node tools/verify/verify-boxmgmt.mjs");
} else if (!authorized) {
  skip('没有云端会话（先在管理页点「重新登录」）');
} else {
  const stamp = `验证盒${Date.now() % 100000}`;
  const ledger = () => page.evaluate(() => [...document.querySelectorAll('#box-list li')].map((r) => ({
    name: r.querySelector('.site-card-name')?.textContent ?? '',
    actions: [...r.querySelectorAll('.site-actions button')].map((b) => b.textContent),
    fixed: r.querySelector('.site-actions .muted')?.textContent ?? '',
  })));
  const clickRow = (name, label) => page.evaluate(({ n, l }) => {
    const row = [...document.querySelectorAll('#box-list li')]
      .find((r) => r.querySelector('.site-card-name')?.textContent === n);
    [...(row?.querySelectorAll('button') ?? [])].find((b) => b.textContent === l)?.click();
  }, { n: name, l: label });

  //      而且不受遮罩/可见性影响。
  await page.evaluate((n) => {
    const input = document.getElementById('b-name');
    input.value = n;
    document.getElementById('box-form').requestSubmit();
  }, stamp);
  await page.waitForTimeout(1600);
  let rows = await ledger();
  const mine = rows.find((r) => r.name === stamp);
  if (mine) ok(`新建的盒子出现在台账里：「${stamp}」操作=[${mine.actions.join(',')}]`);
  else fail(`新建的盒子没出现在台账里：${JSON.stringify(rows)}`);

  // ② 默认盒那一行必须**只有**「固定」、没有任何按钮
  const def = rows.find((r) => r.fixed === '固定');
  if (def && def.actions.length === 0) ok('默认盒那一行没有任何操作按钮（只有「固定」标记）');
  else fail(`默认盒那一行的操作=${JSON.stringify(def?.actions)} —— 它不该有可点的按钮`);

  if (mine) {
    // ③ 禁用 → 按钮变「启用」、芯片变灰（两处口径必须一致）
    await clickRow(stamp, '禁用');
    await page.waitForTimeout(1700);
    rows = await ledger();
    const after = rows.find((r) => r.name === stamp);
    if (after?.actions.includes('启用')) ok('禁用后按钮变成「启用」（状态来自云端）');
    else fail(`禁用后按钮=${JSON.stringify(after?.actions)}`);
    const chipOff = await page.evaluate((n) => {
      const c = [...document.querySelectorAll('#box-chips .chip')].find((x) => x.querySelector('span')?.textContent === n);
      return c ? c.classList.contains('chip-off') : null;
    }, stamp);
    if (chipOff) ok('芯片同步变灰（chip-off）—— 台账与芯片读的是同一份云端状态');
    else fail('芯片没有跟着变灰 —— 两处口径不一致');

    // ④ 改名（dialog 里填新名）
    const renamed = `${stamp}改`;
    page.once('dialog', (d) => d.accept(renamed));
    await clickRow(stamp, '改名');
    await page.waitForTimeout(1700);
    rows = await ledger();
    if (rows.some((r) => r.name === renamed)) ok(`改名成功：「${stamp}」→「${renamed}」`);
    else fail(`改名后台账里没有「${renamed}」`);

    // ⑤ 删除（空盒 ⇒ 没有勾选框，只有一次 confirm）
    page.once('dialog', (d) => d.accept());
    await clickRow(renamed, '删除');
    await clickRow(renamed, '删除盒子');
    await page.waitForTimeout(1700);
    rows = await ledger();
    if (!rows.some((r) => r.name === renamed || r.name === stamp)) ok('删除成功（台账里已消失）');
    else fail('删了但台账里还在');
  }
}

await ctx.close();
console.log(bad === 0 ? '\nRESULT: OK' : `\nRESULT: ${bad} 处不符`);
process.exit(bad === 0 ? 0 : 1);

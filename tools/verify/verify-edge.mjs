// Edge 兼容性判据
import { createHash } from 'node:crypto';
import fs, { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { chromium } from 'playwright-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIST = path.join(root, 'dist');
const SRC = path.join(root, 'packages', 'extension', 'src');
const PROFILE = path.join(root, 'tmp', 'edge-verify');

const results = [];
function check(label, ok, detail = '') {
  results.push(ok);
  console.log(`  ${ok ? 'OK  ' : 'FAIL'} ${label}${detail ? `  ${detail}` : ''}`);
}

// Edge 快捷键页地址
const EDGE_SHORTCUTS_PAGE = 'edge://extensions/shortcuts';

function findEdge() {
  if (process.env.EDGE_PATH) {
    return existsSync(process.env.EDGE_PATH) ? process.env.EDGE_PATH : null;
  }
  const candidates = [
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    path.join(os.homedir(), 'AppData', 'Local', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
  ];
  return candidates.find((p) => existsSync(p)) ?? null;
}

// 从 key 算扩展 id
function extensionIdFromKey(keyB64) {
  const der = Buffer.from(keyB64, 'base64');
  const hash = createHash('sha256').update(der).digest('hex');
  return [...hash.slice(0, 32)].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');
}

// 查硬编码扩展页地址
function staticHardcodedHits() {
  const hits = [];
  const walk = (dir) => {
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        walk(p);
      } else if (/\.(ts|html)$/.test(ent.name)) {
        const rel = path.relative(root, p).split(path.sep).join('/');
        readFileSync(p, 'utf8').split(/\r?\n/).forEach((ln, i) => {
          const t = ln.trim();
          if (!t || t.startsWith('//') || t.startsWith('*') || t.startsWith('/*') || t.startsWith('<!--')) return;
          if (t.includes('chrome://extensions')) hits.push(`${rel}:${i + 1}`);
        });
      }
    }
  };
  walk(path.join(SRC, 'ui'));
  return hits;
}

console.log('=== 前提 ===');
check('dist/manifest.json 存在（跑前必须 npm run build）', existsSync(path.join(DIST, 'manifest.json')));
if (!existsSync(path.join(DIST, 'manifest.json'))) process.exit(1);

const manifest = JSON.parse(readFileSync(path.join(DIST, 'manifest.json'), 'utf8'));
const extId = extensionIdFromKey(manifest.key);
check('能从 manifest.key 算出扩展 ID', /^[a-p]{32}$/.test(extId), extId);

const edgePath = findEdge();
if (!edgePath) {
  console.log('  SKIP 本机没有 Edge（可用 $env:EDGE_PATH 指定）⇒ 只跑静态判据，动态部分整段跳过');
  const hitsS = staticHardcodedHits();
  check('UI 渲染字符串里没有硬编码 chrome://extensions（静态）', hitsS.length === 0,
    hitsS.length ? hitsS.join(' ') : '0 处');
  const passedS = results.filter(Boolean).length;
  console.log(`\n=== 汇总：${passedS}/${results.length} 通过（跳过动态部分）===`);
  process.exit(passedS === results.length ? 0 : 1);
}
check('找到 Edge 可执行文件', true, edgePath);

console.log('\n=== ① 提示文案的来源是 browser-env（静态）===');
const hits = staticHardcodedHits();
check('UI 渲染字符串里没有硬编码 chrome://extensions（Edge 无此协议）', hits.length === 0,
  hits.length ? hits.join(' ') : '0 处');

const parallelSrc = readFileSync(path.join(SRC, 'ui', 'parallel', 'parallel.ts'), 'utf8');
const translateSrc = readFileSync(path.join(SRC, 'ui', 'translate', 'translate.ts'), 'utf8');
const callCount = (src, name) => [...src.matchAll(new RegExp(`${name}\\(`, 'g'))].length;
check('parallel.ts 三处提示都改走 extensionsPageText()',
  callCount(parallelSrc, 'extensionsPageText') >= 3,
  `${callCount(parallelSrc, 'extensionsPageText')} 处调用`);
check('translate.ts 的改键链接走 shortcutsPageUrl()/shortcutsPageText()',
  callCount(translateSrc, 'shortcutsPageUrl') >= 1 && callCount(translateSrc, 'shortcutsPageText') >= 1,
  `${callCount(translateSrc, 'shortcutsPageUrl')} + ${callCount(translateSrc, 'shortcutsPageText')} 处`);
const loginEntries = parallelSrc.match(
  /for \(const btn of \[cloudLoginBtn, loginMaskBtn, authReloginBtn\]\) \{([\s\S]*?)\n\}/,
);
check('账号中心三个登录入口统一打开个人中心邮箱登录',
  !!loginEntries && /window\.location\.href = '\.\.\/profile\/profile\.html'/.test(loginEntries[1]),
  loginEntries ? '已去除设备授权/多弹窗入口' : '找不到登录入口绑定');
const accountPanelSrc = readFileSync(path.join(SRC, 'ui', 'profile', 'account-panel.ts'), 'utf8');
const submitLogin = accountPanelSrc.match(/async function submitLogin\(event: SubmitEvent\): Promise<void> \{([\s\S]*?)\n\}/);
check('邮箱登录点击只发 cloud.account.login，不在登录链里申请站点权限',
  !!submitLogin && /kind: 'cloud\.account\.login'/.test(submitLogin[1])
    && !/permissions\.request/.test(submitLogin[1]) && !/openDevicePanel/.test(submitLogin[1]),
  submitLogin ? '' : '找不到 submitLogin');

// ---------------- 真起 Edge
rmSync(PROFILE, { recursive: true, force: true });
mkdirSync(PROFILE, { recursive: true });

// 本地测试页服务
const server = http.createServer((_req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end('<!doctype html><html><body>edge-probe</body></html>');
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const localUrl = `http://127.0.0.1:${server.address().port}/edge-probe`;

const ctx = await chromium.launchPersistentContext(PROFILE, {
  executablePath: edgePath,
  headless: true,
  args: [
    `--disable-extensions-except=${DIST}`,
    `--load-extension=${DIST}`,
    '--no-first-run', '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-features=CalculateNativeWinOcclusion,IntensiveWakeUpThrottling', '--disable-gpu', '--disable-background-networking', '--disable-component-update', '--disable-sync', '--mute-audio', '--disable-default-apps',
    '--no-default-browser-check',
  ],
});

const hardErrors = [];
ctx.on('page', (p) => {
  p.on('pageerror', (e) => hardErrors.push(`${p.url()} :: pageerror :: ${e.message}`));
  p.on('console', (m) => {
    if (m.type() === 'error') hardErrors.push(`${p.url()} :: console.error :: ${m.text()}`);
  });
});

try {
  // ---------------- ② 扩展真的被装载
  console.log('\n=== ② Edge 里扩展被装载 ===');
  const page = await ctx.newPage();
  const resp = await page.goto(`chrome-extension://${extId}/ui/popup/popup.html`,
    { waitUntil: 'domcontentloaded' }).catch((e) => ({ error: String(e) }));
  check('能打开 chrome-extension://<id>/ui/popup/popup.html', !resp?.error,
    resp?.error ? resp.error.slice(0, 90) : '');
  if (resp?.error) throw new Error('扩展没装上 ⇒ 后面都验不了');
  await page.waitForTimeout(400);

  console.log('\n=== ③ SW 活着 + 诊断带上浏览器家族 ===');
  const diag = await page.evaluate(async () => {
    try {
      const r = await chrome.runtime.sendMessage({ kind: 'ql.diag' });
      return { ok: true, data: r?.result?.data ?? null };
    } catch (e) {
      return { ok: false, err: String(e) };
    }
  });
  check('SW 对 `ql.diag` 有应答', diag.ok === true,
    diag.ok ? `logs=${Array.isArray(diag.data?.logs) ? diag.data.logs.length : 'n/a'}` : diag.err.slice(0, 90));
  const b = diag.data?.browser ?? {};
  check('诊断里 browser.family === "edge"', b.family === 'edge', String(b.family));
  check('browser.version 是主版本级的数字串（Edg/ 令牌只剩主版本）',
    /^\d+\./.test(String(b.version)), String(b.version));
  check('browser.tag 形如 edge/<version>', String(b.tag).startsWith('edge/'), String(b.tag));
  check('诊断里带完整 ua（家族判据的原始证据）',
    typeof diag.data?.ua === 'string' && diag.data.ua.includes('Edg/'),
    String(diag.data?.ua ?? '').slice(0, 60));

  console.log('\n=== ④ 自有页面能开且无未捕获错误 ===');
  const OWN_PAGES = [
    'ui/onboarding/onboarding.html',
    'ui/popup/popup.html',
    'ui/parallel/parallel.html',
    'ui/profile/profile.html',
    'ui/shot/shot.html',
    'ui/translate/translate.html',
    'ui/wheel/wheel.html',
  ];
  const htmlOnDisk = readdirSync(path.join(SRC, 'ui'), { recursive: true })
    .map(String).filter((f) => f.endsWith('.html'))
    .map((f) => `ui/${f.split(path.sep).join('/')}`).sort();
  const listed = [...OWN_PAGES].sort();
  check('自有页面清单与源码里的 html 一一对应',
    htmlOnDisk.length === listed.length && htmlOnDisk.every((f, i) => f === listed[i]),
    `源码 ${htmlOnDisk.length} 个`);
  for (const p of OWN_PAGES) {
    const pg = await ctx.newPage();
    const errs = [];
    pg.on('pageerror', (e) => errs.push(e.message));
    await pg.goto(`chrome-extension://${extId}/${p}`, { waitUntil: 'domcontentloaded' });
    await pg.waitForTimeout(300);
    check(`${p} 能开且无未捕获错误`, errs.length === 0, errs.slice(0, 1).join(' ').slice(0, 80));
    await pg.close();
  }

  console.log('\n=== ⑤ 界面文案按家族给（端到端：不看源码，看渲染结果）===');
  const tp = await ctx.newPage();
  await tp.goto(`chrome-extension://${extId}/ui/translate/translate.html`, { waitUntil: 'domcontentloaded' });
  await tp.waitForTimeout(500);
  const linkText = await tp.evaluate(() => document.getElementById('shortcut-link')?.textContent ?? '');
  check(`改写键链接文案 === ${EDGE_SHORTCUTS_PAGE}`, linkText === EDGE_SHORTCUTS_PAGE, `「${linkText}」`);
  await tp.close();

  // ---------------- ⑥ 命令键位
  console.log('\n=== ⑥ 五个命令都在且带键位 ===');
  const cmds = await page.evaluate(async () => (await chrome.commands.getAll()).map((c) => `${c.name}=${c.shortcut ?? ''}`));
  // manifest commands 键集合
  const declared = Object.keys(manifest.commands ?? {});
  check('manifest 声明了 5 个命令', declared.length === 5, declared.join(' '));
  const unlisted = declared.filter((n) => !cmds.some((s) => s.startsWith(`${n}=`)));
  check('这 5 个命令 `getAll()` 都报了出来', unlisted.length === 0,
    unlisted.length ? `缺 ${unlisted.join(',')}` : `${cmds.length} 条（含 _execute_action）`);
  const bound = ['quick-wheel', 'quick-status', 'quick-favorites', 'translate-input'];
  const missing = bound.filter((n) => !cmds.some((s) => s.startsWith(`${n}=`) && !s.endsWith('=')));
  check('4 个带默认键位的命令都拿到了快捷键（Edge 没吞掉默认值）', missing.length === 0,
    missing.length ? `缺 ${missing.join(',')}` : cmds.filter((s) => !s.endsWith('=')).join(' '));

  console.log('\n=== ⑦ 未同意隐私告知时 MAIN world 的隔离层不注入（默认关闭）===');
  const site = await ctx.newPage();
  await site.goto(localUrl, { waitUntil: 'domcontentloaded' });
  await site.waitForTimeout(900);
  const shield = await site.evaluate(() => {
    const w = window;
    return { installed: w.__QL_SHIELD_INSTALLED__ === true };
  });
  check('未同意且未授权站点时，普通网页不出现 `window.__QL_SHIELD_INSTALLED__`', shield.installed === false);
  const freshRegs = await page.evaluate(async () => (await chrome.scripting.getRegisteredContentScripts()).length);
  check('新装 profile 在同意前没有动态注册的页面脚本', freshRegs === 0, `已注册 ${freshRegs} 组`);
  await site.close();

  console.log('\n=== ⑧ DNR 会话规则能装能撤（按 tabIds 隔离的原语）===');
  const dnr = await page.evaluate(async () => {
    const id = 777123;
    try {
      await chrome.declarativeNetRequest.updateSessionRules({
        addRules: [{
          id, priority: 1,
          action: { type: 'modifyHeaders', requestHeaders: [{ header: 'Cookie', operation: 'remove' }] },
          condition: { resourceTypes: ['main_frame'], requestDomains: ['example.com'], tabIds: [999999] },
        }],
      });
      const added = (await chrome.declarativeNetRequest.getSessionRules()).some((r) => r.id === id);
      await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [id] });
      const removed = !(await chrome.declarativeNetRequest.getSessionRules()).some((r) => r.id === id);
      return { added, removed };
    } catch (e) {
      return { err: String(e) };
    }
  });
  check('addSessionRules 生效（getSessionRules 能看到）', dnr.added === true, dnr.err ?? '');
  check('removeSessionRules 生效（撤得干净）', dnr.removed === true, dnr.err ?? '');

  console.log('\n=== ⑨ windows.create({type:"popup"}) —— 轮盘兜底路径 ===');
  const popup = await page.evaluate(async () => {
    try {
      const w = await chrome.windows.create({
        url: chrome.runtime.getURL('ui/wheel/wheel.html'),
        type: 'popup', width: 1180, height: 760, focused: false,
      });
      await new Promise((r) => setTimeout(r, 800));
      const tabs = w?.id != null ? await chrome.tabs.query({ windowId: w.id }) : [];
      const out = { type: w?.type ?? null, urls: tabs.map((t) => t.url ?? ''), id: w?.id ?? null };
      if (w?.id != null) await chrome.windows.remove(w.id).catch(() => {});
      return out;
    } catch (e) {
      return { err: String(e) };
    }
  });
  check('Edge 能开 type=popup 的小窗', popup.type === 'popup', popup.err ?? '');
  check('小窗里装的是轮盘页（兜底路径真的能唤起）',
    (popup.urls ?? []).some((u) => u.includes('/ui/wheel/wheel.html')),
    (popup.urls ?? []).join(' ').slice(0, 90));

  // ---------------- ⑩ 装载期没有致命错误
  console.log('\n=== ⑩ 全程没有未捕获错误 ===');
  const unexpected = hardErrors
    .filter((e) => !/Could not establish connection|Receiving end does not exist|net::ERR_|ERR_BLOCKED/i.test(e))
    .filter((e) => !/ui\/wheel\/wheel\.html/i.test(e));
  check('没有未捕获错误', unexpected.length === 0, unexpected.slice(0, 2).join(' | ').slice(0, 160));
  for (const e of unexpected.slice(0, 5)) console.log(`      ${e.slice(0, 130)}`);
} finally {
  await ctx.close();
  server.close();
  rmSync(PROFILE, { recursive: true, force: true });
}

const passed = results.filter(Boolean).length;
console.log(`\n=== 汇总：${passed}/${results.length} 通过 ===`);
if (passed !== results.length) {
  results.forEach((ok, i) => { if (!ok) console.log(`  第 ${i + 1} 项失败`); });
  process.exit(1);
}
console.log('RESULT: OK');

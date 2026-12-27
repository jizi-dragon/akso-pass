// 翻译焦点判据
import { prepareSignedInPass } from './_lib/browser-fixture.mjs';
import http from 'node:http';

const fails = [];
function check(name, ok, detail) {
  if (ok) {
    console.log(`  OK   ${name}`);
  } else {
    console.log(`  FAIL ${name}${detail ? ` —— ${detail}` : ''}`);
    fails.push(name);
  }
}

const PAGE_AUTO = `<!doctype html><meta charset="utf-8"><title>auto</title>
<body style="padding:40px;font:16px sans-serif">
<input id="auto" value="你好世界" style="width:320px;height:34px">
<script>document.getElementById('auto').focus();</script>`;

const PAGE_SHADOW = `<!doctype html><meta charset="utf-8"><title>shadow</title>
<body style="padding:40px;font:16px sans-serif">
<div id="host"></div>
<script>
  const root = document.getElementById('host').attachShadow({mode:'open'});
  root.innerHTML = '<input value="你好世界" style="width:320px;height:34px">';
</script>`;

const PAGE_PLAIN = `<!doctype html><meta charset="utf-8"><title>plain</title>
<body style="padding:40px;font:16px sans-serif">
<input id="plain" value="你好世界" style="width:320px;height:34px">
<button id="btn" style="margin-left:12px">按钮</button>`;

const HTML = { '/auto': PAGE_AUTO, '/shadow': PAGE_SHADOW, '/plain': PAGE_PLAIN };
const server = http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(HTML[req.url ?? ''] ?? PAGE_PLAIN);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}`;

const fixture = await prepareSignedInPass({
  name: 'translate-focus',
  hostPermissions: ['*://127.0.0.1/*', 'https://www.dragonrain.top/*'],
  args: ['--disable-features=Translate'],
});
const { context: ctx, cloud } = fixture;
// 翻译是用户显式开启的能力：默认关闭且不注入内容脚本，先走真实设置键开启再测焦点行为。
await fixture.page.evaluate(() => chrome.storage.sync.set({
  translate_enabled: true,
  floating_icon_enabled: true,
  icon_fill_enabled: false,
}));
await fixture.page.waitForTimeout(800);
await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });

const iconState = (page) => page.evaluate(() => {
  const el = document.getElementById('ql_translate_icon');
  if (!el) return { exists: false };
  return { exists: true, display: getComputedStyle(el).display };
});
const readClip = (page) => page.evaluate(async () => {
  try { return await navigator.clipboard.readText(); } catch { return '__READ_ERR__'; }
});
const primeClip = (page, text) => page.evaluate(async (t) => {
  await navigator.clipboard.writeText(t);
}, text);

try {
  {
    const page = await ctx.newPage();
    await page.goto(`${BASE}/auto`);
    await page.waitForTimeout(1200);
    const st = await iconState(page);
    check('自动聚焦页出现图标', st.exists && st.display !== 'none', JSON.stringify(st));

    await primeClip(page, '__sentinel__');
    await page.keyboard.press('Control+x');
    await page.waitForTimeout(2500);
    const clip = await readClip(page);
    const value = await page.evaluate(() => document.getElementById('auto').value);
    check('自动聚焦页 Ctrl+X 写入译文', clip === 'hello_world', `clip=${clip}`);
    check('自动聚焦页原输入未被改动', value === '你好世界', `value=${value}`);
    await page.close();
  }

  // ② shadow DOM 里的输入框
  {
    const page = await ctx.newPage();
    await page.goto(`${BASE}/shadow`);
    await page.waitForTimeout(900);
    await page.evaluate(() => document.querySelector('#host').shadowRoot.querySelector('input').focus());
    await page.waitForTimeout(500);
    const st = await iconState(page);
    check('shadow 输入框出现图标', st.exists && st.display !== 'none', JSON.stringify(st));

    await primeClip(page, '__sentinel__');
    await page.keyboard.press('Control+x');
    await page.waitForTimeout(2500);
    const clip = await readClip(page);
    const value = await page.evaluate(() => document.querySelector('#host').shadowRoot.querySelector('input').value);
    check('shadow 输入框 Ctrl+X 写入译文', clip === 'hello_world', `clip=${clip}`);
    check('shadow 输入框内容未被剪走', value === '你好世界', `value=${value}`);
    await page.close();
  }

  // ③ 焦点离开输入框后，Ctrl+X 不许再翻译上一个框
  {
    const page = await ctx.newPage();
    await page.goto(`${BASE}/plain`);
    await page.waitForTimeout(900);
    await page.click('#plain');
    await page.waitForTimeout(300);
    await page.click('#btn');
    await page.waitForTimeout(400);
    await primeClip(page, '__sentinel__');
    await page.keyboard.press('Control+x');
    await page.waitForTimeout(1800);
    const clip = await readClip(page);
    check('焦点不在输入框时不接管 Ctrl+X', clip === '__sentinel__', `clip=${clip}`);
    await page.close();
  }

  // ④ 普通输入框回归
  {
    const page = await ctx.newPage();
    await page.goto(`${BASE}/plain`);
    await page.waitForTimeout(900);
    await page.click('#plain');
    await page.waitForTimeout(400);
    const st = await iconState(page);
    check('普通输入框图标仍在（回归）', st.exists && st.display !== 'none', JSON.stringify(st));
    await page.close();
  }
} finally {
  await ctx.close().catch(() => undefined);
  await cloud.close();
  server.close();
}

console.log('');
if (fails.length) {
  console.log(`FAILED ${fails.length} 项：${fails.join(' / ')}`);
  process.exit(1);
}
console.log('全部通过');

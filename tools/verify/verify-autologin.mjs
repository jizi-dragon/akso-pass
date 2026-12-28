// 自动登录自愈式提交
import { prepareSignedInPass } from './_lib/browser-fixture.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (fn, timeoutMs = 15000, intervalMs = 100) => {
  const t0 = Date.now();
  for (;;) {
    let v;
    try { v = await fn(); } catch { v = null; }
    if (v) return v;
    if (Date.now() - t0 >= timeoutMs) return null;
    await sleep(intervalMs);
  }
};
const results = [];
const check = (name, ok, extra = '') => { results.push(ok); console.log(`${name}: ${ok ? '✔' : '✖'}${extra ? ' ' + extra : ''}`); };

const { context: ctx, page, cloud } = await prepareSignedInPass({ name: 'autologin' });
const consoleLogs = [];
const hookLogs = (p) => {
  p.on('console', (m) => { const t = m.text(); if (t.includes('[ql-auto]') || m.type() === 'error') consoleLogs.push(`[${m.type()}] ${t.slice(0, 160)}`); });
  p.on('pageerror', (e) => consoleLogs.push(`[pageerror] ${String(e).slice(0, 200)}`));
};
hookLogs(page);
ctx.on('page', hookLogs);
await page.waitForTimeout(250);

const waitExamplePage = async (before = new Set()) => {
  const t0 = Date.now();
  for (;;) {
    const p = [...ctx.pages()].filter((x) => !before.has(x) && x.url().startsWith('https://example.com')).pop();
    if (p) return p;
    if (Date.now() - t0 > 15000) break;
    await sleep(100);
  }
  throw new Error('example.com 页签未出现');
};
// 刚打开账号页签时内容脚本可能做一次晚绑定自愈 reload；等页面既 ready 又安静下来再注入，避免执行上下文被导航销毁
const waitSeeded = async (tab) => {
  let lastNav = Date.now();
  const onNav = (frame) => { if (frame === tab.mainFrame()) lastNav = Date.now(); };
  tab.on('framenavigated', onNav);
  try {
    return await waitFor(async () => {
      try {
        const ready = await tab.evaluate(() => document.readyState === 'complete' && document.querySelector('#fixture-root') !== null && localStorage.getItem('__ql_cookies__') !== null);
        return ready && Date.now() - lastNav >= 700;
      } catch { return false; }
    }, 8000, 80);
  } finally { tab.off('framenavigated', onNav); }
};

// 两个场景使用各自账号页签；先并行准备好两个页签，再并行等待各自的自愈/让位窗口。
const acc = (await page.evaluate(() => chrome.runtime.sendMessage({ kind: 'par.create', siteHost: 'example.com', tabName: 'A1', username: 'alice', password: 'pw123', open: false }))).result.data;
const acc2 = (await page.evaluate(() => chrome.runtime.sendMessage({ kind: 'par.create', siteHost: 'example.com', tabName: 'B1', username: 'auto-user', password: 'auto-pass', open: false }))).result.data;
const beforeA = new Set(ctx.pages());
await page.evaluate((id) => chrome.runtime.sendMessage({ kind: 'par.open', id }), acc.id);
const tab1 = await waitExamplePage(beforeA);
const beforeB = new Set(ctx.pages());
await page.evaluate((id) => chrome.runtime.sendMessage({ kind: 'par.open', id }), acc2.id);
const tab2 = await waitExamplePage(beforeB);
await Promise.all([waitSeeded(tab1), waitSeeded(tab2)]);

const checksA = [];
const checksB = [];
const push = (list, name, ok, extra = '') => list.push([name, ok, extra]);

const scenarioA = (async () => {
  await tab1.evaluate(() => {
    document.body.innerHTML = `
      <form onsubmit="return false">
        <input placeholder="请输入用户名" type="text" />
        <iframe srcdoc='<input type="password" placeholder="密码" />'></iframe>
        <input type="checkbox" id="privacyChecked" />
        <button type="button">登 录</button>
      </form>`;
    document.body.dataset.loginClicked = '0';
    document.body.dataset.clickSeen = '0';
    document.querySelector('button').addEventListener('click', () => {
      document.body.dataset.clickSeen = String(Number(document.body.dataset.clickSeen) + 1);
    }, { capture: true });
    setTimeout(() => {
      document.querySelector('button').addEventListener('click', () => {
        const u = document.querySelector('input[type=text]').value;
        const p = document.querySelector('iframe').contentDocument.querySelector('input[type=password]').value;
        document.body.dataset.loginClicked = String(Number(document.body.dataset.loginClicked) + 1);
        document.body.dataset.submittedU = u;
        document.body.dataset.submittedP = p;
      });
    }, 1500);
  });
  const t0 = Date.now();
  let clicked = '0';
  const series = [];
  for (let i = 0; i < 70; i++) {
    clicked = await tab1.evaluate(() => `${document.body.dataset.loginClicked}/${document.body.dataset.clickSeen}`);
    series.push(`t+${Math.round((Date.now() - t0) / 1000)}s:${clicked}`);
    if (Number(clicked.split('/')[0]) > 0) break;
    await sleep(100);
  }
  console.log(`  A 点击序列: ${series.join(' ')}`);
  const submittedU = await tab1.evaluate(() => document.body.dataset.submittedU ?? '');
  const submittedP = await tab1.evaluate(() => document.body.dataset.submittedP ?? '');
  const elapsed = Date.now() - t0;
  const [handlerHits, clickSeen] = clicked.split('/');
  push(checksA, 'A0 点击事件确实派发到按钮', Number(clickSeen) >= 1, `clickSeen=${clickSeen}`);
  push(checksA, 'A1 首次点击无反应后自愈重试成功（handler 迟到仍提交）', Number(handlerHits) >= 1, `handler命中=${handlerHits} 耗时=${Math.round(elapsed / 1000)}s`);
  push(checksA, 'A2 提交时表单值完整（回填防御重渲染清值）', submittedU === 'alice' && submittedP === 'pw123', `u=${submittedU} p=${submittedP}`);
  push(checksA, 'A3 未连点轰炸（重试≤4 次）', Number(clickSeen) <= 4, `点击=${clickSeen}次`);
})();

/* 场景B：自动流程运行中用户手动键入→立即让位，不覆盖用户输入 */
const scenarioB = (async () => {
  await tab2.evaluate(() => {
    document.body.innerHTML = `
      <form onsubmit="return false">
        <input placeholder="请输入用户名" type="text" />
        <iframe srcdoc='<input type="password" placeholder="密码" />'></iframe>
        <input type="checkbox" id="privacyChecked" />
        <button type="button">登 录</button>
      </form>`;
  });
  await waitFor(async () => (await tab2.evaluate(() => document.querySelector('input[type=text]')?.value ?? '')) === 'auto-user', 5000, 80); // 等自动填表实际发生
  await tab2.focus('input[type=text]');
  await tab2.keyboard.type('my-own-name', { delay: 40 }); // trusted 输入 → userTouched
  await sleep(2000);
  const afterUser = await tab2.evaluate(() => document.querySelector('input[type=text]').value);
  push(checksB, 'B1 用户手动键入后自动流程让位（用户输入保留，不被自动值覆盖）', afterUser.includes('my-own-name'), `值=${afterUser}`);
})();

await Promise.all([scenarioA, scenarioB]);
for (const [name, ok, extra] of [...checksA, ...checksB]) check(name, ok, extra);

await ctx.close();
await cloud.close();
console.log(`页面错误/警告: ${consoleLogs.length ? JSON.stringify(consoleLogs.slice(0, 60), null, 1) : '无'}`);
console.log(`=== ${results.filter(Boolean).length}/${results.length} 通过 ===`);

// 亲子继承验证

/** 亲子继承（opener 继承）功能验证（v3.9.6） */
import { prepareSignedInPass } from './_lib/browser-fixture.mjs';

const { context: ctx, page, cloud } = await prepareSignedInPass({ name: 'adopt' });
await page.waitForTimeout(800);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (fn, timeoutMs = 6000, intervalMs = 80) => {
  const t0 = Date.now();
  for (;;) {
    let v;
    try { v = await fn(); } catch { v = null; }
    if (v) return v;
    if (Date.now() - t0 >= timeoutMs) return null;
    await sleep(intervalMs);
  }
};
const evaluateRetry = async (p, fn, arg, tries = 5) => {
  let lastErr;
  for (let i = 0; i < tries; i += 1) {
    try {
      return await p.evaluate(fn, arg);
    } catch (e) {
      lastErr = e;
      if (!/Execution context was destroyed|Cannot find context|navigation/i.test(String(e)) || i === tries - 1) throw e;
      await p.waitForLoadState('domcontentloaded', { timeout: 3000 }).catch(() => {});
      await sleep(100);
    }
  }
  throw lastErr;
};
const diag = () => page.evaluate(() => chrome.runtime.sendMessage({ kind: 'ql.diag' }));
const bindingsOf = async () => (await diag())?.result?.data?.parallel?.bindings ?? [];

const r = await page.evaluate(() => chrome.runtime.sendMessage({ kind: 'par.create', siteHost: 'example.com', tabName: '账号A', username: 'ua', password: 'p', open: true }));
if (!r?.result?.ok) { console.log('建号失败:', JSON.stringify(r)); process.exit(1); }
const accountId = r.result.data.id;
let bs0 = [];
await waitFor(async () => {
  bs0 = await bindingsOf();
  return bs0.some((b) => b.accountId === accountId && b.t);
}, 6000, 80);
const tabA = bs0.find((b) => b.accountId === accountId)?.t;
console.log(`账号=${accountId} 绑定页签 tabA=${tabA}`);

/* O1:A的页签内window.open同站弹窗→自动继承 */
const tabAPage = ctx.pages().find((p) => p.url().includes('example.com'));
if (!tabAPage) { console.log('未找到 A 页签 Page'); process.exit(1); }
/** 用真实点击赋予用户手势，避免后台页连续 window.open 被浏览器节流/拦截。 */
const openFromTab = async (fromPage, url) => {
  await evaluateRetry(fromPage, (target) => {
    document.getElementById('__verify_adopt_open')?.remove();
    const btn = document.createElement('button');
    btn.id = '__verify_adopt_open';
    btn.textContent = 'open';
    btn.addEventListener('click', () => { window.open(target); }, { once: true });
    document.body.append(btn);
  }, url);
  // 第一次弹窗会把焦点带到新页签；后台页签上的程序化点击可能不被视为用户手势。
  // 每次点击前先切回发起页，保证 window.open 有真实的激活上下文。
  await fromPage.bringToFront();
  const pagePromise = ctx.waitForEvent('page', { timeout: 20000 });
  await fromPage.locator('#__verify_adopt_open').click();
  const opened = await pagePromise;
  await opened.waitForLoadState('domcontentloaded').catch(() => {});
  return opened;
};
const popup1 = await openFromTab(tabAPage, 'https://example.com/?popup=1');
await waitFor(async () => {
  return (await bindingsOf()).filter((b) => b.accountId === accountId).length >= 2;
}, 5000, 80);
const popup1TabId = await page.evaluate(async () => (await chrome.tabs.query({ url: '*://example.com/*' })).map((t) => t.id));
const bs1 = await bindingsOf();
const inherited = bs1.filter((b) => popup1TabId.includes(b.t));
console.log(`O1 同站弹窗 tabId=${JSON.stringify(popup1TabId)} 继承记录=${JSON.stringify(inherited)}`);
console.log(`O1 同站弹窗继承A: ${inherited.some((b) => b.accountId === accountId) ? '✔' : '✖'}`);

/* O2: 异域未授权弹窗 → 护栏解绑 */
const popup2 = await openFromTab(tabAPage, 'https://example.org/foreign');
await sleep(1000);
const popup2TabId = await page.evaluate(async () => (await chrome.tabs.query({ url: '*://example.org/*' })).map((t) => t.id));
const bs2 = await bindingsOf();
const leaked = bs2.filter((b) => popup2TabId.includes(b.t));
console.log(`O2 异域弹窗 tabId=${JSON.stringify(popup2TabId)} 绑定残留=${JSON.stringify(leaked)}`);
console.log(`O2 异域未授权弹窗被护栏解绑: ${popup2TabId.length && !leaked.length ? '✔' : '✖'}`);

/* O3: 手动新建页签（无 opener）→ 不继承 */
const manualTabId = await page.evaluate(() => new Promise((res) => chrome.tabs.create({ url: 'https://example.com/manual', active: false }, (t) => res(t.id))));
await sleep(1200);
const bs3 = await bindingsOf();
console.log(`O3 手动页签 tab=${manualTabId} 绑定=${JSON.stringify(bs3.filter((b) => b.t === manualTabId))}`);
console.log(`O3 手动页签不继承: ${!bs3.some((b) => b.t === manualTabId) ? '✔' : '✖'}`);

/* O4: A 原页签仍绑定 */
console.log(`O4 原页签保持绑定: ${bs3.some((b) => b.t === tabA && b.accountId === accountId) ? '✔' : '✖'}`);

console.log(`O5 弹窗 URL: ${popup1.url()}`);
const seedRes = await page.evaluate(async ({ tabId, accountId }) => {
  try {
    await chrome.tabs.sendMessage(tabId, { type: 'ql:bridgeDown', payload: { op: 'bind', accountId, tabId, host: 'example.com', seed: { __auth_token__: 'TESTTOKEN-ABC123' } } });
    return { ok: true };
  } catch (e) {
    return { err: String(e).slice(0, 80) };
  }
}, { tabId: popup1TabId[1], accountId });
console.log(`O5 bridgeDown: ${JSON.stringify(seedRes)}`);
await waitFor(async () => (await popup1.evaluate(() => localStorage.getItem('__auth_token__'))) === 'TESTTOKEN-ABC123', 2000, 80);
// 读裸键（应重定向）
const bareRead = await popup1.evaluate(() => localStorage.getItem('__auth_token__'));
console.log(`O5 裸键读(SPA 视角)=${JSON.stringify(bareRead)}`);
console.log(`O5 种子管道端到端: ${bareRead === 'TESTTOKEN-ABC123' ? '✔' : '✖'}`);

await ctx.close();
await cloud.close();

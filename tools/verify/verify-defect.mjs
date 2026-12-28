// v3.10.4 缺陷验证
import { prepareSignedInPass } from './_lib/browser-fixture.mjs';

const b64url = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
const JWT_A = `h.${b64url({ uid: 1, username: 'alice' })}.sA`;
const JWT_A_ROT = `h.${b64url({ uid: 1, username: 'alice', exp: 999999 })}.sA2`; // 轮换：稳定载荷相同
const JWT_C = `h.${b64url({ uid: 3, username: 'carol' })}.sC`; // 异账号
const USER_A = JSON.stringify({ username: 'alice', uid: 1 });
const USER_B = JSON.stringify({ username: 'bob', uid: 2 });

const { context: ctx, page, cloud } = await prepareSignedInPass({ name: 'defect' });
await page.waitForTimeout(250);
const diag = async () => (await page.evaluate(() => chrome.runtime.sendMessage({ kind: 'ql.diag' })))?.result?.data?.parallel;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const evalRetry = async (tab, fn, arg, timeoutMs = 6000) => {
  const t0 = Date.now();
  for (;;) {
    try { return await tab.evaluate(fn, arg); } catch (e) {
      if (Date.now() - t0 >= timeoutMs) throw e;
      await sleep(80);
    }
  }
};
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
const results = [];
const check = (name, ok, extra = '') => { results.push(ok); console.log(`${name}: ${ok ? '✔' : '✖'}${extra ? ' ' + extra : ''}`); };

// 在账号绑定出现之前就打开的原始页签：后续原生登录 B 用它，避免被任何账号收编。
const rawB = await ctx.newPage();
await rawB.goto('https://example.com/raw-login-b', { waitUntil: 'domcontentloaded' });

/* 1. 快捷登录账号 A（绑定页签 tab1）→ 模拟登录完成 */
const acc = (await page.evaluate(() => chrome.runtime.sendMessage({ kind: 'par.create', siteHost: 'example.com', tabName: 'A1', username: 'a1', password: 'p', open: false }))).result.data;
await page.evaluate((id) => chrome.runtime.sendMessage({ kind: 'par.open', id }), acc.id);
const tab1 = await waitFor(() => ctx.pages().find((p) => p !== rawB && p.url().startsWith('https://example.com')), 8000, 80);
await waitFor(() => tab1.evaluate(() => localStorage.getItem('__ql_cookies__') !== null), 8000, 80);
await evalRetry(tab1, ([t, u]) => { localStorage.setItem('__auth_token__', t); localStorage.setItem('__auth_user__', u); }, [JWT_A, USER_A]);
await waitFor(async () => { const d = await diag(); return d?.tokens?.some((x) => x.id === acc.id && x.hasToken); }, 4000, 80);

// 平台新开子页签应继承
const [tab2] = await Promise.all([
  ctx.waitForEvent('page'),
  evalRetry(tab1, () => window.open('https://example.com/', '_blank')),
]);
await tab2.waitForLoadState('domcontentloaded').catch(() => undefined);
await waitFor(async () => (await diag())?.bindings?.length === 2, 5000, 80);
check('S1 平台弹窗子页签保持继承（配置弹窗场景不受影响）', (await diag()).bindings.length === 2);

// 继承页签落到登录路径时，先重灌种子并保留绑定；同一页签最多宽限 2 次。
// 第三次会解绑并 reload；若 opener 仍有绑定，reload 的 hello 会按兜底候选重新收编，
// 所以对外可见结果仍是绑定（不能只看“最终未绑定”来断言宽限次数）。
for (let attempt = 1; attempt <= 2; attempt++) {
  await tab2.goto(`https://example.com/login?grace=${attempt}`, { waitUntil: 'domcontentloaded' }).catch(() => undefined);
  await waitFor(() => tab2.evaluate(() => !!localStorage.getItem('__auth_token__')), 4000, 80);
  await sleep(120);
  const grace = await diag();
  check(`S2a 继承页签落登录页第 ${attempt} 次：在宽限内保留绑定并重灌种子`, grace.bindings.length === 2, `bindings=${JSON.stringify(grace.bindings.map((b) => b.t))}`);
}
await tab2.goto('https://example.com/login?grace=3', { waitUntil: 'domcontentloaded' }).catch(() => undefined);
// 第三次 onNavigation → unbind + reload；仍有绑定的 opener 可触发 hello 兜底收编
await waitFor(() => tab2.evaluate(() => performance.getEntriesByType('navigation')[0]?.type === 'reload'), 5000, 60);
await waitFor(async () => (await diag())?.bindings?.length === 2, 5000, 80);
const d3 = await diag();
check('S2 超出宽限后仍能恢复绑定（解绑后由 hello 兜底收编）', d3.bindings.length === 2 && d3.bindings.some((b) => b.t === d3.bindings[0].t) && d3.bindings.some((b) => b.t !== d3.bindings[0].t), `bindings=${JSON.stringify(d3.bindings.map((b) => b.t))}`);

/* 4. 在未绑定的原始页签正常登录 B：原生写入，不得影响 A 的绑定命名空间与快照 */
await evalRetry(rawB, ([t, u]) => { try { localStorage.setItem('__auth_token__', t); localStorage.setItem('__auth_user__', u); } catch { /* */ } }, [JWT_A, USER_B]); // B 原生登录写真实存储
await sleep(400);
const d4 = await diag();
const tok4 = (d4.tokens ?? []).find((x) => x.id === acc.id);
const ns4 = await tab1.evaluate(() => ({ t: localStorage.getItem('__auth_token__'), u: localStorage.getItem('__auth_user__') }));
check('D1 B 的原生登录不触碰 A 的命名空间（user 无 bob）', !(ns4.u ?? '').includes('bob'));
check('D2 A 的快照 token 未被 B 污染', tok4?.hasToken === true);

await evalRetry(tab1, (t) => localStorage.setItem('__auth_token__', t), JWT_A_ROT);
// 等后台真的把轮换后的 token 落进快照，再断言绑定未被误判为叛逃；否则高负载下
// storage 事件还没处理完就读 diag，会拿到“尚未轮换”的旧状态。
const rotated = await waitFor(async () => {
  const stored = await page.evaluate(() => chrome.storage.session.get('ql:parTokens'));
  return stored?.['ql:parTokens']?.[acc.id]?.token === JWT_A_ROT ? true : null;
}, 10000, 60);
const d5 = await diag();
check('D3 同账号 token 轮换正常更新（不误判叛逃）', !!rotated && d5.bindings.length === 2 && d5.bindings.some((b) => b.t === d3.bindings[0].t));

await evalRetry(tab1, (t) => localStorage.setItem('__auth_token__', t), JWT_C);
await waitFor(async () => (await diag())?.bindings?.length === 1, 10000, 80);
await sleep(100);
const d6 = await diag();
const tok6 = (d6.tokens ?? []).find((x) => x.id === acc.id);
check('S3 绑定页签内异账号登录 → 仅该页签叛逃解绑', d6.bindings.length === 1 && !d6.bindings.some((b) => b.t === d3.bindings[0].t), `bindings=${JSON.stringify(d6.bindings.map((b) => b.t))}`);
check('D4 快照 token 未被异账号污染（护栏保留）', tok6?.hasToken === true);

/* 7. 关光页签重开 A：打开即愈 */
await page.evaluate((id) => chrome.runtime.sendMessage({ kind: 'par.open', id }), acc.id);
const tabR = await waitFor(async () => {
  const pages = ctx.pages().filter((p) => p !== rawB && p.url().startsWith('https://example.com'));
  if (pages.length < 2) return null;
  const p = pages.pop();
  const ok = await p.evaluate(() => localStorage.getItem('__ql_cookies__') !== null).catch(() => false);
  return ok ? p : null;
}, 6000, 80);
const reopenedUser = tabR ? await tabR.evaluate(() => localStorage.getItem('__auth_user__')).catch(() => 'ERR') : 'ERR';
check('D5 重开 A 无残留用户身份（打开即愈）', reopenedUser === null || reopenedUser.includes('alice'), `user=${JSON.stringify(reopenedUser)}`);

await ctx.close();
await cloud.close();
console.log(`=== ${results.filter(Boolean).length}/${results.length} 通过 ===`);
process.exitCode = results.every(Boolean) ? 0 : 1;


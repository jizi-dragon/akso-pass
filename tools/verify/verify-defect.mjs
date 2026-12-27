// v3.10.4 缺陷验证
import { prepareSignedInPass } from './_lib/browser-fixture.mjs';

const b64url = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
const JWT_A = `h.${b64url({ uid: 1, username: 'alice' })}.sA`;
const JWT_A_ROT = `h.${b64url({ uid: 1, username: 'alice', exp: 999999 })}.sA2`; // 轮换：稳定载荷相同
const JWT_C = `h.${b64url({ uid: 3, username: 'carol' })}.sC`; // 异账号
const USER_A = JSON.stringify({ username: 'alice', uid: 1 });
const USER_B = JSON.stringify({ username: 'bob', uid: 2 });

const { context: ctx, page, cloud } = await prepareSignedInPass({ name: 'defect' });
await page.waitForTimeout(800);
const diag = async () => (await page.evaluate(() => chrome.runtime.sendMessage({ kind: 'ql.diag' })))?.result?.data?.parallel;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, extra = '') => { results.push(ok); console.log(`${name}: ${ok ? '✔' : '✖'}${extra ? ' ' + extra : ''}`); };

/* 1. 快捷登录账号 A（绑定页签 tab1）→ 模拟登录完成 */
const acc = (await page.evaluate(() => chrome.runtime.sendMessage({ kind: 'par.create', siteHost: 'example.com', tabName: 'A1', username: 'a1', password: 'p', open: false }))).result.data;
await page.evaluate((id) => chrome.runtime.sendMessage({ kind: 'par.open', id }), acc.id);
await sleep(1500);
const tab1 = ctx.pages().find((p) => p.url().startsWith('https://example.com'));
for (let i = 0; i < 15; i++) {
  const seeded = await tab1.evaluate(() => localStorage.getItem('__ql_cookies__')).catch(() => null);
  if (seeded !== null) break;
  await sleep(400);
}
await tab1.evaluate(([t, u]) => { localStorage.setItem('__auth_token__', t); localStorage.setItem('__auth_user__', u); }, [JWT_A, USER_A]);
await sleep(1200);

// 平台新开子页签应继承
const [tab2] = await Promise.all([
  ctx.waitForEvent('page'),
  tab1.evaluate(() => window.open('https://example.com/', '_blank')),
]);
await tab2.waitForLoadState('domcontentloaded').catch(() => undefined);
await sleep(1800);
check('S1 平台弹窗子页签保持继承（配置弹窗场景不受影响）', (await diag()).bindings.length === 2);

// 继承页签落到登录路径时，先重灌种子并保留绑定；同一页签最多宽限 2 次。
// 第三次会解绑并 reload；若 opener 仍有绑定，reload 的 hello 会按兜底候选重新收编，
// 所以对外可见结果仍是绑定（不能只看“最终未绑定”来断言宽限次数）。
for (let attempt = 1; attempt <= 2; attempt++) {
  await tab2.goto(`https://example.com/login?grace=${attempt}`, { waitUntil: 'domcontentloaded' }).catch(() => undefined);
  await sleep(1800);
  const grace = await diag();
  check(`S2a 继承页签落登录页第 ${attempt} 次：在宽限内保留绑定并重灌种子`, grace.bindings.length === 2, `bindings=${JSON.stringify(grace.bindings.map((b) => b.t))}`);
}
await tab2.goto('https://example.com/login?grace=3', { waitUntil: 'domcontentloaded' }).catch(() => undefined);
await sleep(2500); // 第三次 onNavigation → unbind + reload；仍有绑定的 opener 可触发 hello 兜底收编
const d3 = await diag();
check('S2 超出宽限后仍能恢复绑定（解绑后由 hello 兜底收编）', d3.bindings.length === 2 && d3.bindings.some((b) => b.t === d3.bindings[0].t) && d3.bindings.some((b) => b.t !== d3.bindings[0].t), `bindings=${JSON.stringify(d3.bindings.map((b) => b.t))}`);

/* 4. 用户在该（现为原始）页签正常登录 B：原生写入 */
let rawMode = false;
for (let i = 0; i < 15; i++) {
  const bare = await tab2.evaluate(() => localStorage.length === 0 || !localStorage.getItem('__auth_user__')).catch(() => false);
  if (bare) { rawMode = true; break; }
  await sleep(400);
}
await tab2.evaluate(([t, u]) => { try { localStorage.setItem('__auth_token__', t); localStorage.setItem('__auth_user__', u); } catch { /* */ } }, [JWT_A, USER_B]); // B 原生登录写真实存储
await sleep(800);
const d4 = await diag();
const tok4 = (d4.tokens ?? []).find((x) => x.id === acc.id);
const ns4 = await tab1.evaluate(() => ({ t: localStorage.getItem('__auth_token__'), u: localStorage.getItem('__auth_user__') }));
check('D1 B 的原生登录不触碰 A 的命名空间（user 无 bob）', !(ns4.u ?? '').includes('bob'));
check('D2 A 的快照 token 未被 B 污染', tok4?.hasToken === true);

await tab1.evaluate((t) => localStorage.setItem('__auth_token__', t), JWT_A_ROT);
await sleep(1200);
const d5 = await diag();
check('D3 同账号 token 轮换正常更新（不误判叛逃）', d5.bindings.length === 2 && d5.bindings.some((b) => b.t === d3.bindings[0].t));

await tab1.evaluate((t) => localStorage.setItem('__auth_token__', t), JWT_C);
await sleep(2500);
const d6 = await diag();
const tok6 = (d6.tokens ?? []).find((x) => x.id === acc.id);
check('S3 绑定页签内异账号登录 → 仅该页签叛逃解绑', d6.bindings.length === 1 && !d6.bindings.some((b) => b.t === d3.bindings[0].t), `bindings=${JSON.stringify(d6.bindings.map((b) => b.t))}`);
check('D4 快照 token 未被异账号污染（护栏保留）', tok6?.hasToken === true);

/* 7. 关光页签重开 A：打开即愈 */
await page.evaluate((id) => chrome.runtime.sendMessage({ kind: 'par.open', id }), acc.id);
await sleep(2200);
const tabR = ctx.pages().filter((p) => p.url().startsWith('https://example.com')).pop();
const reopenedUser = await tabR.evaluate(() => localStorage.getItem('__auth_user__')).catch(() => 'ERR');
check('D5 重开 A 无残留用户身份（打开即愈）', reopenedUser === null || reopenedUser.includes('alice'), `user=${JSON.stringify(reopenedUser)}`);

await ctx.close();
await cloud.close();
console.log(`=== ${results.filter(Boolean).length}/${results.length} 通过 ===`);
process.exitCode = results.every(Boolean) ? 0 : 1;

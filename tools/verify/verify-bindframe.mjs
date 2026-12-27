// 跨域 iframe 不泄漏凭据：真实登录夹具 + 动态注册的页内桥。
import http from 'node:http';
import { prepareSignedInPass } from './_lib/browser-fixture.mjs';

// 顶层站点令牌
const TOP_TOKEN = 'tok-bindframe-TOP';
const hits = { top: 0, frame: 0 };
const server = http.createServer((req, res) => {
  if (req.url === '/frame') {
    hits.frame++;
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><meta charset="utf-8"><title>frame</title>
<script>
window.__downs = 0;
window.addEventListener('message', (e) => {
  if (e.source === window && e.data && e.data.src === 'QL_BRIDGE_TO_PAGE') window.__downs++;
});
</script>
<p>third-party frame</p>`);
    return;
  }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  hits.top++;
  res.end(`<!doctype html><meta charset="utf-8"><title>top</title>
<iframe id="f" src="http://127.0.0.1:${server.address().port}/frame" width="320" height="120"></iframe>
<p>account site</p>`);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const PORT = server.address().port;
const TOP_URL = `http://localhost:${PORT}/`;

const results = [];
const check = (name, ok, extra = '') => {
  results.push(ok);
  console.log(`${name}: ${ok ? '✔' : '✖'}${extra ? ' ' + extra : ''}`);
};

const fixture = await prepareSignedInPass({
  name: 'bindframe', profileName: 'verify-bindframe-profile',
  hostPermissions: ['*://example.com/*', '*://localhost/*', '*://127.0.0.1/*', 'https://www.dragonrain.top/*'],
});
const ctx = fixture.context;
const ext = fixture.page;
const cloud = fixture.cloud;

try {
  const created = await ext.evaluate((siteHost) => chrome.runtime.sendMessage({
    kind: 'par.create', siteHost, tabName: 'bindframe', username: 'bind-user', password: 'pw-test', open: false, scheme: 'http',
  }), `localhost:${PORT}`);
  if (!created?.result?.ok) throw new Error(`建账号失败: ${JSON.stringify(created?.result)}`);
  const opened = await ext.evaluate((id) => chrome.runtime.sendMessage({ kind: 'par.open', id }), created.result.data.id);
  if (!opened?.result?.ok) throw new Error(`打开账号失败: ${JSON.stringify(opened?.result)}`);
  let site;
  for (let i = 0; i < 40; i++) {
    site = ctx.pages().find((p) => p.url().startsWith(TOP_URL));
    if (site) break;
    await ext.waitForTimeout(250);
  }
  if (!site) throw new Error('站点页未加载');
  await site.waitForLoadState('load');
  await site.waitForTimeout(700); // document_start 的两个壳都装好

  const tabId = await ext.evaluate(async (url) => {
    const tabs = await chrome.tabs.query({});
    return tabs.find((t) => (t.url ?? '').startsWith(url))?.id ?? null;
  }, `http://localhost:${PORT}/`);
  check('前置：找到账号站点所在页签', typeof tabId === 'number', `tabId=${tabId}`);

  // 模拟 bind 广播给所有 frame
  const sendBind = () => ext.evaluate(async ({ id, token }) => {
    await chrome.tabs.sendMessage(id, {
      type: 'ql:bridgeDown',
      payload: {
        op: 'bind',
        accountId: 'acc-bindframe',
        tabId: id,
        host: 'localhost',
        seed: { __auth_token__: token, __auth_user__: '{"username":"bindframe"}' },
        bag: { sid: 'SID-BINDFRAME', theme: 'dark' },
      },
    });
  }, { id: tabId, token: TOP_TOKEN });
  const frameHitsBeforeBind = hits.frame;
  await sendBind();
  await site.waitForTimeout(900);
  await sendBind();
  await site.waitForTimeout(700);

  // 读顶层逻辑键
  const top = await site.evaluate(() => ({
    token: localStorage.getItem('__auth_token__'),
    cookie: document.cookie,
  }));
  check('顶层（= 站点 host）拿到种子 token', top.token === TOP_TOKEN);
  check('顶层拿到 Cookie 袋（sid）', /(?:^|;\s*)sid=SID-BINDFRAME(?:;|$)/.test(top.cookie), top.cookie);

  const frame = site.frames().find((f) => f.url().includes('127.0.0.1'));
  check('前置：跨域 iframe 已加载', Boolean(frame), frame?.url() ?? '');
  const third = await frame.evaluate(() => ({
    keys: Object.keys(localStorage).filter((k) => k.startsWith('__ql_ns_')),
    cookie: document.cookie,
    downs: window.__downs,
  }));
  check('跨域 iframe 确实收到了下行 bind（不是没投递）', third.downs >= 1, `downs=${third.downs}`);
  check('跨域 iframe 的 localStorage 没有任何账号命名空间键', third.keys.length === 0, JSON.stringify(third.keys));
  check('跨域 iframe 的 document.cookie 为空（袋未落进第三方 origin）', third.cookie === '', third.cookie);
  check('跨域 iframe 未被 bind 触发刷新（host 校验在迟到路径之前就拒了）', hits.frame === frameHitsBeforeBind, `before=${frameHitsBeforeBind} after=${hits.frame}`);
} finally {
  await ctx.close();
  await cloud.close();
  server.close();
}

console.log(`=== ${results.filter(Boolean).length}/${results.length} 通过 ===`);
process.exit(results.every(Boolean) ? 0 : 1);

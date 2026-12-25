// 云端登录持久化与敏感数据隔离（4.9.4）——静态判据 + 真跑 cloud-store / privacy-consent 逻辑。
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { stripComments } from './_lib/strip-comments.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SRC = path.join(ROOT, 'packages', 'extension', 'src');
const OUT = path.join(ROOT, 'tmp', 'verify-cloud-auth');
const results = [];
const check = (label, ok, detail = '') => {
  results.push(ok);
  console.log(`  ${ok ? '✔' : '✖'} ${label}${detail ? ' — ' + detail : ''}`);
};
const code = (rel) => {
  const p = path.join(SRC, rel);
  return fs.existsSync(p) ? stripComments(fs.readFileSync(p, 'utf8')) : '';
};
const need = (rel) => {
  const p = path.join(ROOT, rel);
  return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
};

function memoryArea(initial = {}) {
  const data = { ...initial };
  return {
    __data: data,
    async get(key) {
      if (key === null || key === undefined) return { ...data };
      if (typeof key === 'string') return Object.prototype.hasOwnProperty.call(data, key) ? { [key]: data[key] } : {};
      const out = {};
      for (const [k, def] of Object.entries(key)) out[k] = Object.prototype.hasOwnProperty.call(data, k) ? data[k] : def;
      return out;
    },
    async set(obj) {
      Object.assign(data, obj);
    },
    async remove(keys) {
      for (const k of (Array.isArray(keys) ? keys : [keys])) delete data[k];
    },
  };
}

const local = memoryArea();
const session = memoryArea();
globalThis.chrome = {
  storage: { local, session },
  permissions: { contains: async () => true },
};
const require = createRequire(import.meta.url);

fs.mkdirSync(OUT, { recursive: true });
const storeOut = path.join(OUT, 'store.cjs');
const consentOut = path.join(OUT, 'consent.cjs');
await build({
  entryPoints: [path.join(SRC, 'background', 'core', 'cloud-store.ts')],
  outfile: storeOut, bundle: true, platform: 'node', format: 'cjs', logLevel: 'silent',
});
await build({
  entryPoints: [path.join(SRC, 'shared', 'privacy-consent.ts')],
  outfile: consentOut, bundle: true, platform: 'node', format: 'cjs', logLevel: 'silent',
});

function resetAreas(initLocal = {}, initSession = {}) {
  for (const area of [local, session]) {
    for (const key of Object.keys(area.__data)) delete area.__data[key];
  }
  Object.assign(local.__data, initLocal);
  Object.assign(session.__data, initSession);
}
function freshStore() {
  delete require.cache[storeOut];
  return require(storeOut);
}
function freshConsent() {
  delete require.cache[consentOut];
  return require(consentOut);
}

const KEY = 'ql:cloudAuth';
const auth = {
  baseUrl: 'https://cloud.example.test/',
  email: 'user@example.test',
  displayName: '测试用户',
  token: ' tok-abc ',
  fernetKey: 'fernet-test-key',
};

resetAreas();
let store = freshStore();
await store.setCloudAuth(auth);
check('setCloudAuth 把云端令牌写入本机 storage.local', local.__data[KEY]?.token === ' tok-abc ' && local.__data[KEY]?.fernetKey === 'fernet-test-key');
check('setCloudAuth 不再把 cloudAuth 写入 session', !(KEY in session.__data));

store = freshStore(); // 模拟 Service Worker / 浏览器重启后重新加载模块
const persisted = await store.getCloudAuth();
check('重新加载模块后仍能从 local 读回云端登录（关闭重开保持登录）', persisted?.token === 'tok-abc' && persisted?.email === 'user@example.test');
check('读取时归一化 baseUrl 并保留 fernetKey', persisted?.baseUrl === 'https://cloud.example.test' && persisted?.fernetKey === 'fernet-test-key');

resetAreas({}, { [KEY]: auth });
store = freshStore();
const migrated = await store.getCloudAuth();
check('4.9.1–4.9.3 留在 session 的旧令牌在同一浏览器会话内升级时自动迁回 local', migrated?.token === 'tok-abc' && local.__data[KEY]?.token === ' tok-abc ');
check('迁移后删除 session 旧副本，避免两个存储各留一份', !(KEY in session.__data));

resetAreas({ [KEY]: { ...auth, token: 'local-new' } }, { [KEY]: { ...auth, token: 'session-old' } });
store = freshStore();
const preferred = await store.getCloudAuth();
check('local 与 session 同时存在时以 local 为准，不会被旧会话覆盖', preferred?.token === 'local-new');

resetAreas({ [KEY]: auth }, { [KEY]: auth });
store = freshStore();
await store.setCloudAuth(null);
check('setCloudAuth(null) 把 local 写成 null 并移除 session 副本', local.__data[KEY] === null && !(KEY in session.__data));
check('登出后 getCloudAuth 返回 null', (await store.getCloudAuth()) === null);

resetAreas();
store = freshStore();
await store.setCloudAuth(auth);
globalThis.fetch = async () => new Response(JSON.stringify({ error: 'unauthorized' }), {
  status: 401, headers: { 'Content-Type': 'application/json' },
});
let error401 = '';
try { await store.cloudRequest('/api/accounts'); } catch (e) { error401 = e instanceof Error ? e.message : String(e); }
check('云端 401 明确报登录过期', /登录已过期/.test(error401), error401);
check('云端 401 会清除 local 中的 cloudAuth（失效令牌不长期残留）', local.__data[KEY] === null && (await store.getCloudAuth()) === null);

resetAreas();
store = freshStore();
await store.setCloudAuth(auth);
globalThis.fetch = async () => new Response(JSON.stringify({ detail: { code: 'bad_password' }, error: '密码错误' }), {
  status: 403, headers: { 'Content-Type': 'application/json' },
});
let errorBad = '';
try { await store.cloudRequest('/api/projects/x', { method: 'DELETE' }); } catch (e) { errorBad = e instanceof Error ? e.message : String(e); }
check('403 bad_password 只报业务错误，不清云端登录', /HTTP 403/.test(errorBad) && (await store.getCloudAuth())?.token === 'tok-abc');

globalThis.fetch = async () => new Response(JSON.stringify({ error: 'forbidden' }), {
  status: 403, headers: { 'Content-Type': 'application/json' },
});
try { await store.cloudRequest('/api/accounts'); } catch { /* 预期失败 */ }
check('非 bad_password 的 403 会清除云端登录', local.__data[KEY] === null && (await store.getCloudAuth()) === null);

resetAreas(
  {
    [KEY]: auth,
    'ql:siteSchemes': [{ host: 'a.example.test', scheme: 'https' }],
    'ql:usageStats': { quickLogin: 1 },
    'ql:privacyConsent': { accepted: true, policyVersion: '2026-12-25', acceptedAt: 1 },
    'ql:llmSettings': { api_key: 'sk-local', model: 'deepseek-flash' },
    'ql:llmKeyMemory': { configuredAt: 123 },
  },
  {
    'ql:translateHistory': [{ original: 'a', translated: 'b' }],
    [KEY]: auth,
    'ql:parTokens': [['acct', { token: 't' }]],
    'sb:pendingAutoLogins:7': { password: 'secret' },
  },
);
const consent = freshConsent();
await consent.clearMemorySecrets(session, local);
check('撤回同意/清凭据会删除 local 的 cloudAuth', !(KEY in local.__data));
check('清凭据会删除 local 的 DeepSeek Key，同时清 session 的翻译历史、平台 token 与待登录临时凭据',
  !('ql:llmSettings' in local.__data) && !('ql:translateHistory' in session.__data) && !('ql:parTokens' in session.__data) && !('sb:pendingAutoLogins:7' in session.__data));
check('清凭据不动 local 站点授权、统计与隐私同意记录（不误删用户配置）',
  Array.isArray(local.__data['ql:siteSchemes']) && !!local.__data['ql:usageStats'] && local.__data['ql:privacyConsent']?.accepted === true);
check('撤回同意同时清掉旧版 DeepSeek 提醒标记（不留失效提示）', !('ql:llmKeyMemory' in local.__data));

const pv = freshConsent();
check('隐私政策版本已升为 2026-12-25（旧同意需重新确认）', pv.PRIVACY_POLICY_VERSION === '2026-12-25');
resetAreas({ 'ql:privacyConsent': { accepted: true, policyVersion: '2026-12-23', acceptedAt: 123 } });
check('2026-12-23 的旧隐私同意不再视为当前有效', (await pv.hasCurrentPrivacyConsent(local)) === false);
await pv.acceptPrivacyConsent(local);
check('重新同意后记录新版本，当前同意有效', (await pv.hasCurrentPrivacyConsent(local)) === true && local.__data['ql:privacyConsent'].policyVersion === '2026-12-25');

const cloudCode = code('background/core/cloud-store.ts');
const llmCode = code('shared/llm-settings.ts');
const histCode = code('shared/translate-history.ts');
const parCode = code('background/core/parallel-session.ts');
const autoCode = code('background/core/auto-login-cache.ts');
check('cloudAuth 的写入目标是 storage.local（静态双证）',
  /chrome\.storage\.local\.set\(\{ \[LOCAL_KEYS\.cloudAuth\]: auth \}\)/.test(cloudCode)
  && /let auth = stored\[LOCAL_KEYS\.cloudAuth\]/.test(cloudCode));
check('DeepSeek 设置默认存储改为 chrome.storage.local（本机持久、不参与同步）', /chrome\.storage\.StorageArea = chrome\.storage\.local/.test(llmCode));
check('翻译历史默认存储仍是 chrome.storage.session', /chrome\.storage\.session\)\s*:\s*Promise/.test(histCode));
check('平台 token 与页签绑定仍读写 chrome.storage.session',
  /chrome\.storage\.session\.get\(SESSION_KEYS\.parTabBindings\)/.test(parCode)
  && /chrome\.storage\.session\.get\(SESSION_KEYS\.parTokens\)/.test(parCode)
  && /chrome\.storage\.session\.set\(\{ \[SESSION_KEYS\.parTokens\]/.test(parCode));
check('待自动填写临时凭据仍只用 chrome.storage.session（或内存），不写 local', autoCode.includes('chrome.storage.session') && !autoCode.includes('chrome.storage.local'));
check('源代码与文档不再把云端令牌描述为「仅本次会话/关闭浏览器需重新登录」',
  !/云端授权令牌.{0,80}(只保存在本次浏览器会话|仅保存在本次浏览器会话内存)/.test(cloudCode + need('README.md') + need('docs/USER-MANUAL.md') + need('docs/SECURITY.md'))
  && need('packages/extension/src/ui/onboarding/onboarding.html').includes('授权令牌保存在本机扩展存储'));
const privacyPage = need('../akso-cloud/web/privacy-akso-pass.html');
check('隐私政策页同步到 2026-12-25，写清云端令牌与 DeepSeek Key 本机持久化',
  privacyPage.includes('datetime="2026-12-25"')
  && privacyPage.includes('授权令牌保存在本机扩展存储')
  && privacyPage.includes('<strong>DeepSeek API Key：</strong>您自行配置的 API Key 保存在本机扩展存储')
  && !privacyPage.includes('授权令牌仅保存在扩展的本次浏览器会话内存中')
  && !privacyPage.includes('DeepSeek API Key 只保存在扩展的本次浏览器会话'));

const passed = results.filter(Boolean).length;
console.log(`\n=== 汇总：${passed}/${results.length} 通过 ===`);
if (passed !== results.length) process.exit(1);
console.log('RESULT: OK');

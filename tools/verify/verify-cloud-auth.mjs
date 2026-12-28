// 云端登录持久化与敏感数据隔离（4.9.4）——静态判据 + 真跑 cloud-store 逻辑；隐私协议已整体移除。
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
await build({
  entryPoints: [path.join(SRC, 'background', 'core', 'cloud-store.ts')],
  outfile: storeOut, bundle: true, platform: 'node', format: 'cjs', logLevel: 'silent',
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
const privacySrc = [
  code('background/content-scripts.ts'),
  code('background/service-worker.ts'),
  code('ui/translate/translate.ts'),
  code('content/translate.ts'),
  code('shared/translate-settings.ts'),
].join('\n');
const docsText = [
  need('README.md'),
  need('docs/INSTALL.md'),
  need('docs/USER-MANUAL.md'),
  need('docs/SECURITY.md'),
].join('\n');
check('源代码与文档不再把云端令牌描述为「仅本次会话/关闭浏览器需重新登录」',
  !/云端授权令牌.{0,80}(只保存在本次浏览器会话|仅保存在本次浏览器会话内存)/.test(cloudCode + need('README.md') + need('docs/USER-MANUAL.md') + need('docs/SECURITY.md')));
check('隐私协议/同意流程已从源码彻底移除（模块、引导页、门禁与 storage 键均不存在）',
  !fs.existsSync(path.join(SRC, 'shared', 'privacy-consent.ts'))
  && !fs.existsSync(path.join(SRC, 'ui', 'onboarding'))
  && !/privacyConsent|privacy-consent|PRIVACY_CONSENT|hasCurrentPrivacyConsent|ui\/onboarding|onboarding\.html/.test(privacySrc));
check('用户文档不再包含隐私告知/隐私政策/同意流程（该流程已废除）',
  !/隐私告知|隐私政策|同意隐私|撤回同意|privacy\/akso-pass|privacy-akso-pass/.test(docsText));
check('akso-cloud 的隐私政策页与静态资源已下线',
  !fs.existsSync(path.join(ROOT, '..', 'akso-cloud', 'web', 'privacy-akso-pass.html'))
  && !fs.existsSync(path.join(ROOT, '..', 'akso-cloud', 'web', 'static')));

const passed = results.filter(Boolean).length;
console.log(`\n=== 汇总：${passed}/${results.length} 通过 ===`);
if (passed !== results.length) process.exit(1);
console.log('RESULT: OK');

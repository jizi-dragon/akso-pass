// DeepSeek Key 本机持久化（4.9.14）——存储/引擎语义（esbuild→CJS）+ 真 Chromium 页面回归。
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SRC = path.join(ROOT, 'packages', 'extension', 'src');
const DIST = path.join(ROOT, 'dist');
const TMP = path.join(ROOT, 'tmp');
const OUT = path.join(TMP, 'verify-llm-key');
const results = [];
const check = (label, ok, detail = '') => {
  results.push({ label, ok });
  console.log(`  ${ok ? '✔' : '✖'} ${label}${detail ? ' — ' + detail : ''}`);
};

function memoryArea() {
  const data = {};
  return {
    __data: data,
    async get(key) {
      if (key === null || key === undefined) return { ...data };
      if (typeof key === 'string') return Object.prototype.hasOwnProperty.call(data, key) ? { [key]: data[key] } : {};
      const out = {};
      for (const [k, def] of Object.entries(key)) out[k] = Object.prototype.hasOwnProperty.call(data, k) ? data[k] : def;
      return out;
    },
    async set(obj) { Object.assign(data, obj); },
    async remove(keys) {
      for (const k of (Array.isArray(keys) ? keys : [keys])) delete data[k];
    },
    reset(obj = {}) {
      for (const k of Object.keys(data)) delete data[k];
      Object.assign(data, obj);
    },
  };
}

console.log('=== ① 存储与引擎：Key 在 local，重启/回落都不依赖会话提醒 ===');
const local = memoryArea();
const session = memoryArea();
globalThis.chrome = { storage: { local, session } };
fs.mkdirSync(OUT, { recursive: true });
const enginesOut = path.join(OUT, 'engines.cjs');
const llmOut = path.join(OUT, 'llm-settings.cjs');
await build({
  entryPoints: [path.join(SRC, 'shared', 'engines.ts')],
  outfile: enginesOut,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  logLevel: 'silent',
});
await build({
  entryPoints: [path.join(SRC, 'shared', 'llm-settings.ts')],
  outfile: llmOut,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  logLevel: 'silent',
});
const require = createRequire(import.meta.url);
delete require.cache[enginesOut];
delete require.cache[llmOut];
const engines = require(enginesOut);
const llm = require(llmOut);
const MEM = 'ql:llmKeyMemory';
const LLM = 'ql:llmSettings';
const KEY = 'sk-verify-secret-1234567890';
let calls = [];
function mockFetch(mode) {
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    calls.push(u);
    if (u.includes('api.deepseek.com')) {
      if (mode === 'deepseek-401') {
        return new Response(JSON.stringify({ error: { message: 'invalid key' } }), {
          status: 401, headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ choices: [{ message: { content: 'Hello' } }] }), {
        status: 200, headers: { 'content-type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({
      web_trans: { 'web-translation': [{ trans: [{ value: '你好' }] }] },
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
}

local.reset();
session.reset();
mockFetch('free');
let r = await engines.translate('hello', 'zh-CN', 'en', 'auto');
check('从未配置：自动模式回落免费引擎，不再带“会话丢失”提醒',
  r.engine === 'youdao' && r.notice === undefined && !('notice' in r));

calls = [];
let explicit = '';
try { await engines.translate('hello', 'zh-CN', 'en', 'deepseek'); } catch (e) { explicit = e instanceof Error ? e.message : String(e); }
check('从未配置：显式 DeepSeek 统一报未配置，不再冒充“上次 Key 被清除”',
  explicit.includes('未配置 DeepSeek API Key') && explicit.includes('翻译面板') && !explicit.includes('上次配置'), explicit);
check('显式 DeepSeek 缺 Key 时不发任何翻译请求', calls.length === 0);

local.reset({ [LLM]: { api_key: KEY, model: 'deepseek-flash' } });
session.reset();
mockFetch('deepseek-ok');
r = await engines.translate('hello', 'zh-CN', 'en', 'auto');
check('本机有 Key：自动模式优先走 DeepSeek，结果不再带 notice',
  r.engine === 'deepseek' && r.text === 'Hello' && r.notice === undefined);

mockFetch('deepseek-401');
r = await engines.translate('hello', 'zh-CN', 'en', 'auto');
check('有 Key 但 DeepSeek 请求失败：自动模式仍回落免费引擎', r.engine === 'youdao' && r.notice === undefined);
check('旧的 DEEPSEEK_KEY_CLEARED_NOTICE 导出已移除', !('DEEPSEEK_KEY_CLEARED_NOTICE' in engines));

local.reset();
session.reset();
let settings = await llm.loadLlmSettings();
check('从未配置：读默认模型，不写 session',
  settings.api_key === '' && settings.model === 'deepseek-flash' && !(LLM in session.__data));

await llm.saveLlmSettings({ api_key: '  sk-local-persist-1234567890  ', model: 'deepseek-v4-pro' });
check('保存把规范化后的 Key/模型写入 local，且不写 session',
  local.__data[LLM]?.api_key === 'sk-local-persist-1234567890'
  && local.__data[LLM]?.model === 'deepseek-v4-pro'
  && !(LLM in session.__data));

delete require.cache[llmOut];
const llmReloaded = require(llmOut);
settings = await llmReloaded.loadLlmSettings();
check('重新加载模块后仍从 local 读回 Key/模型（模拟 SW 重启）',
  settings.api_key === 'sk-local-persist-1234567890' && settings.model === 'deepseek-v4-pro');

const sessionKey = 'sk-from-session-1234567890';
local.reset({ [MEM]: { configuredAt: 1700000000000 } });
session.reset({ [LLM]: { api_key: sessionKey, model: 'deepseek-v4-pro' } });
settings = await llmReloaded.loadLlmSettings();
check('4.9.7–4.9.13 遗留在 session 的 Key 同会话升级时迁回 local',
  settings.api_key === sessionKey && settings.model === 'deepseek-v4-pro'
  && local.__data[LLM]?.api_key === sessionKey && !(LLM in session.__data));
check('迁回同时清除旧会话副本与旧提醒标记', !(LLM in session.__data) && !(MEM in local.__data));

local.reset({ [LLM]: { api_key: 'sk-local-wins', model: 'deepseek-flash' } });
session.reset({ [LLM]: { api_key: 'sk-session-stale', model: 'deepseek-v4-pro' } });
settings = await llmReloaded.loadLlmSettings();
check('local 与 session 同时有设置时以 local 为准并清掉旧 session 副本',
  settings.api_key === 'sk-local-wins' && local.__data[LLM]?.api_key === 'sk-local-wins' && !(LLM in session.__data));

await llmReloaded.saveLlmSettings({ model: 'deepseek-v4-pro' });
check('只改模型（不传 Key）不会删掉已保存的 Key',
  local.__data[LLM]?.api_key === 'sk-local-wins' && local.__data[LLM]?.model === 'deepseek-v4-pro');

await llmReloaded.saveLlmSettings({ api_key: '' });
check('保存空 Key 才清掉 Key，同时保留当前模型',
  local.__data[LLM]?.api_key === '' && local.__data[LLM]?.model === 'deepseek-v4-pro' && !(LLM in session.__data));

console.log('\n=== ② 真 Chromium：翻译面板保存、持久化、普通保存与清除 ===');
const manifest = JSON.parse(fs.readFileSync(path.join(DIST, 'manifest.json'), 'utf8'));
const der = Buffer.from(manifest.key, 'base64');
const hash = createHash('sha256').update(der).digest('hex');
const extId = [...hash.slice(0, 32)].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');
const mp = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright');
let chromePath = null;
for (const dir of fs.existsSync(mp) ? fs.readdirSync(mp).filter((d) => /^chromium/i.test(d)).sort().reverse() : []) {
  for (const sub of ['chrome-win64', 'chrome-win']) {
    const p = path.join(mp, dir, sub, 'chrome.exe');
    if (!chromePath && fs.existsSync(p)) chromePath = p;
  }
}
check('找到 playwright Chromium 与构建产物', Boolean(chromePath) && fs.existsSync(path.join(DIST, 'manifest.json')));
if (!chromePath) process.exit(1);

const profile = fs.mkdtempSync(path.join(TMP, 'verify-llm-key-profile-'));
let ctx = null;
let page = null;
const launch = () => chromium.launchPersistentContext(profile, {
  executablePath: chromePath,
  headless: true,
  args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`, '--no-first-run', '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-features=CalculateNativeWinOcclusion,IntensiveWakeUpThrottling', '--disable-gpu', '--disable-background-networking', '--disable-component-update', '--disable-sync', '--mute-audio', '--disable-default-apps', '--no-default-browser-check'],
});
const CONSENT = { accepted: true, policyVersion: '2026-12-25', acceptedAt: 1 };
const translateUrl = `chrome-extension://${extId}/ui/translate/translate.html`;
try {
  ctx = await launch();
  const waitReady = async () => {
    // 模型下拉框在 await loadLlmOrDefault 之前就先渲染；引擎卡是读完 LLM 设置之后才渲染的。
    // 等引擎卡出现（再多等一拍让事件监听装好），才算 init 的异步读取已归位。
    await page.waitForFunction(
      () => document.querySelectorAll('#engine-list input[name="engine"]').length > 0,
      null,
      { timeout: 10000 },
    );
    await page.waitForTimeout(150);
  };
  const attach = async () => {
    page = await ctx.newPage();
    await page.goto(translateUrl);
    await page.waitForLoadState('domcontentloaded');
    await waitReady();
  };
  await attach();

  const reset = async (localData, sessionData) => {
    await page.evaluate(async ({ localData, sessionData }) => {
      await chrome.storage.local.clear();
      await chrome.storage.session.clear();
      if (Object.keys(localData).length) await chrome.storage.local.set(localData);
      if (Object.keys(sessionData).length) await chrome.storage.session.set(sessionData);
    }, { localData, sessionData });
  };
  const reload = async () => {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitReady();
  };
  const snap = () => page.evaluate(() => {
    const $ = (id) => document.getElementById(id);
    const banner = $('consent-banner');
    return {
      state: ($('llm-state')?.textContent ?? '').trim(),
      feedback: ($('deepseek-feedback')?.textContent ?? '').trim(),
      saveDisabled: Boolean($('deepseek-save')?.disabled),
      clearDisabled: Boolean($('deepseek-clear')?.disabled),
      placeholder: $('deepseek_key')?.placeholder ?? '',
      inputValue: $('deepseek_key')?.value ?? '',
      hasLostBanner: Boolean($('llm-lost-banner')),
      consentVisible: Boolean(banner) && !banner.classList.contains('hidden'),
      body: document.body?.innerText ?? '',
    };
  });
  const storage = () => page.evaluate(async () => ({
    local: await chrome.storage.local.get(null),
    session: await chrome.storage.session.get(null),
  }));

  // A. 从未配置：不显示丢失提醒或旧按钮，文案说明 Key 保存在本机
  await reset({ 'ql:privacyConsent': CONSENT }, {});
  await reload();
  check('高级设置默认折叠，不把配置说明堆在首屏',
    await page.evaluate(() => document.getElementById('adv')?.open === false));
  await page.evaluate(() => { const adv = document.getElementById('adv'); if (adv) adv.open = true; });
  let s = await snap();
  check('从未配置：显示“未配置”、无丢失提醒、保存/清除按钮均禁用',
    s.state === '未配置' && !s.hasLostBanner && s.saveDisabled && s.clearDisabled, JSON.stringify(s));
  check('页面文案改说 Key 保存在本机且更新/重启后仍保留，不再出现“Key 已丢失/重新填写 Key”',
    s.placeholder.includes('只保存在本机')
    && s.body.includes('更新或重新加载扩展、重启浏览器后仍保留')
    && !s.body.includes('Key 已丢失') && !s.body.includes('重新填写 Key'));

  // B. local 已有 Key：重新加载页面仍只回显脱敏值，本地清理旧提醒标记
  const persistedKey = 'sk-local-persist-1234567890';
  await reset({ 'ql:privacyConsent': CONSENT, [LLM]: { api_key: persistedKey, model: 'deepseek-flash' }, [MEM]: { configuredAt: 123 } }, {});
  await reload();
  s = await snap();
  let st = await storage();
  check('本机已保存的 Key：重新加载后显示“已配置”，输入框空、只回显脱敏值',
    s.state.startsWith('已配置 · sk-') && !s.state.includes(persistedKey) && s.inputValue === '' && !s.clearDisabled && s.saveDisabled, s.state);
  check('读取时清理旧提醒标记；Key 只在 local，不在 session',
    st.local[LLM]?.api_key === persistedKey && !(LLM in st.session) && !(MEM in st.local));

  // C. 真实关闭并重开浏览器：session 清空，local 的 Key 仍在
  await ctx.close();
  ctx = await launch();
  await attach();
  s = await snap();
  st = await storage();
  check('关闭浏览器后用同一档案重新打开：仍显示已配置，Key 仍在本机、session 已空',
    s.state.startsWith('已配置') && st.local[LLM]?.api_key === persistedKey && !(LLM in st.session) && !s.hasLostBanner);

  // D. 4.9.7–4.9.13 升级瞬间遗留的 session 设置同会话迁回 local
  // 不能在前一个翻译页还活着时往 session 塞值：旧页面的 storage.onChanged 会抢先迁走它，
  // 测试一 reload 又中断了那次迁移。先离开翻译页，再用 SW 写 storage（等同升级后首次打开翻译页）。
  const sessionLegacyKey = 'sk-from-session-1234567890';
  await page.goto('about:blank');
  let sw = ctx.serviceWorkers()[0];
  if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 5000 });
  await sw.evaluate(async ({ key, legacy, consent }) => {
    await chrome.storage.local.clear();
    await chrome.storage.session.clear();
    await chrome.storage.local.set({ 'ql:privacyConsent': consent });
    await chrome.storage.session.set({ [key]: legacy });
  }, { key: LLM, legacy: { api_key: sessionLegacyKey, model: 'deepseek-v4-pro' }, consent: CONSENT });
  await page.goto(translateUrl);
  await page.waitForLoadState('domcontentloaded');
  await waitReady();
  await page.waitForFunction(
    () => document.getElementById('llm-state')?.textContent?.includes('已配置') === true,
    null,
    { timeout: 3000 },
  ).catch(() => {});
  s = await snap();
  st = await storage();
  check('旧版只存 session 的 Key：升级后同会话自动迁回 local，并识别为已配置',
    st.local[LLM]?.api_key === sessionLegacyKey && st.local[LLM]?.model === 'deepseek-v4-pro'
    && !(LLM in st.session) && s.state.startsWith('已配置'),
    JSON.stringify({ local: !!st.local[LLM], localKey: st.local[LLM]?.api_key === sessionLegacyKey, sessionHas: LLM in st.session, state: s.state }));

  // E. 在翻译面板里保存新 Key 与模型
  const newKey = 'sk-new-local-9876543210';
  await page.evaluate(() => { document.getElementById('adv').open = true; });
  await page.locator('#deepseek_key').fill(newKey);
  s = await snap();
  check('输入新 Key 后“保存 Key”按钮启用', !s.saveDisabled);
  await page.locator('#deepseek_model').selectOption('deepseek-v4-pro');
  await page.locator('#deepseek-save').click();
  await page.waitForFunction(() => document.getElementById('deepseek-feedback')?.textContent?.includes('已保存到本机'));
  s = await snap();
  st = await storage();
  check('“保存 Key”写入本机 local（含模型），不再依赖会话',
    st.local[LLM]?.api_key === newKey && st.local[LLM]?.model === 'deepseek-v4-pro' && !(LLM in st.session));
  check('保存后提示说明更新/重启仍保留，输入框清空且状态只回显脱敏值',
    s.feedback.includes('更新、重新加载或重启浏览器后仍保留')
    && s.inputValue === '' && s.saveDisabled && s.state.startsWith('已配置') && !s.state.includes(newKey), s.feedback);

  // F. 再真实重启一次：验证“页面上保存”的 Key 也跨浏览器重启保留
  await ctx.close();
  ctx = await launch();
  await attach();
  s = await snap();
  st = await storage();
  check('UI 保存后关闭并重开浏览器：仍为已配置，local 的 Key/模型原样保留',
    s.state.startsWith('已配置') && st.local[LLM]?.api_key === newKey
    && st.local[LLM]?.model === 'deepseek-v4-pro' && !(LLM in st.session));

  // G. 普通“保存设置”不能因 Key 输入为空而删掉已保存的 Key
  await page.locator('#btn-save').click();
  await page.waitForFunction(() => document.getElementById('save-feedback')?.textContent?.includes('设置已保存'));
  st = await storage();
  check('空着 Key 输入框点普通“保存设置”不会删掉本机 Key/模型',
    st.local[LLM]?.api_key === newKey && st.local[LLM]?.model === 'deepseek-v4-pro' && !(LLM in st.session));

  // H. 主动清除 Key：本机为空，并且不会出现“已丢失”提醒
  await page.evaluate(() => { const adv = document.getElementById('adv'); if (adv) adv.open = true; });
  await page.locator('#deepseek-clear').click();
  await page.waitForFunction(() => document.getElementById('llm-state')?.textContent?.trim() === '未配置');
  s = await snap();
  st = await storage();
  check('主动清除 Key：local 的 api_key 清空、不显示丢失提醒、清除按钮禁用',
    (st.local[LLM]?.api_key ?? '') === '' && !s.hasLostBanner && s.clearDisabled && s.state === '未配置', s.feedback);
  check('主动清除后提示明确已清除本机保存的 DeepSeek Key', s.feedback.includes('已清除本机保存的 DeepSeek Key'));
  await reload();
  s = await snap();
  check('清除后重新加载仍为“未配置”，页面不会冒出旧提醒', s.state === '未配置' && !s.hasLostBanner && s.clearDisabled);

  // I. 隐私政策版本升级：既有同意继续有效，不再弹窗，本机 Key 不被误清
  await reset({
    'ql:privacyConsent': { accepted: true, policyVersion: '2026-12-23', acceptedAt: 1 },
    [LLM]: { api_key: persistedKey, model: 'deepseek-flash' },
  }, {});
  await reload();
  s = await snap();
  st = await storage();
  check('隐私政策版本升级不再次征求同意，且本机已保存的 Key 不被误清',
    !s.consentVisible && s.state.startsWith('已配置') && st.local[LLM]?.api_key === persistedKey);
} finally {
  if (ctx) await ctx.close().catch(() => {});
  fs.rmSync(profile, { recursive: true, force: true });
  delete globalThis.fetch;
}

const passed = results.filter((x) => x.ok).length;
console.log(`\n=== 汇总：${passed}/${results.length} 通过 ===`);
if (passed !== results.length) {
  console.log('失败项：' + results.filter((x) => !x.ok).map((x) => x.label).join(' | '));
  process.exit(1);
}
console.log('RESULT: OK');

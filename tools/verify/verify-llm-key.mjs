// DeepSeek Key 会话丢失提醒（4.9.7）——引擎回落语义（esbuild→CJS）+ 真 Chromium 页面回归。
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

console.log('=== ① 引擎层：丢失标记只影响“没有 Key”的回落 ===');
const local = memoryArea();
const session = memoryArea();
globalThis.chrome = { storage: { local, session } };
fs.mkdirSync(OUT, { recursive: true });
const enginesOut = path.join(OUT, 'engines.cjs');
await build({
  entryPoints: [path.join(SRC, 'shared', 'engines.ts')],
  outfile: enginesOut,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  logLevel: 'silent',
});
const require = createRequire(import.meta.url);
delete require.cache[enginesOut];
const engines = require(enginesOut);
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
check('从未配置：自动模式回落免费引擎但无丢失提醒', r.engine === 'youdao' && r.notice === undefined);

local.reset({ [MEM]: { configuredAt: 1700000000000 } });
session.reset();
mockFetch('free');
calls = [];
r = await engines.translate('hello', 'zh-CN', 'en', 'auto');
check('曾配置但本次会话无 Key：自动模式仍可用并附丢失提醒',
  r.engine === 'youdao' && r.notice === engines.DEEPSEEK_KEY_CLEARED_NOTICE, String(r.notice ?? ''));
check('该回落不调用 DeepSeek，只发免费引擎请求', calls.length === 1 && calls[0].includes('dict.youdao.com'));

calls = [];
let explicit = '';
try { await engines.translate('hello', 'zh-CN', 'en', 'deepseek'); } catch (e) { explicit = e instanceof Error ? e.message : String(e); }
check('显式 DeepSeek + 丢失标记：报错说清是上次 Key 被会话清除、以及如何恢复',
  explicit.includes('上次配置的 Key 已随本次会话清除') && explicit.includes('扩展更新') && explicit.includes('重新填写并保存'), explicit);
check('显式 DeepSeek 缺 Key 时不发任何翻译请求', calls.length === 0);

local.reset();
session.reset();
explicit = '';
try { await engines.translate('hello', 'zh-CN', 'en', 'deepseek'); } catch (e) { explicit = e instanceof Error ? e.message : String(e); }
check('从未配置：显式 DeepSeek 仍用原来的轻提示，不冒充“丢失”',
  explicit.includes('未配置 DeepSeek API Key') && !explicit.includes('上次配置'), explicit);

local.reset({ [MEM]: { configuredAt: 1700000000000 } });
session.reset({ [LLM]: { api_key: KEY, model: 'deepseek-flash' } });
mockFetch('deepseek-ok');
r = await engines.translate('hello', 'zh-CN', 'en', 'auto');
check('有 Key：自动模式仍优先 DeepSeek，不附任何丢失提醒', r.engine === 'deepseek' && r.text === 'Hello' && r.notice === undefined);

mockFetch('deepseek-401');
r = await engines.translate('hello', 'zh-CN', 'en', 'auto');
check('有 Key 但 DeepSeek 请求失败：回落免费引擎，不误报“Key 被清除”',
  r.engine === 'youdao' && r.notice === undefined);

console.log('\n=== ② 真 Chromium：翻译面板提醒、保存、忽略、清除 ===');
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
const ctx = await chromium.launchPersistentContext(profile, {
  executablePath: chromePath,
  headless: true,
  args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`, '--no-first-run', '--no-default-browser-check'],
});
const CONSENT = { accepted: true, policyVersion: '2026-12-23', acceptedAt: 1 };
let page;
try {
  page = await ctx.newPage();
  const url = `chrome-extension://${extId}/ui/translate/translate.html`;
  await page.goto(url);
  await page.waitForLoadState('domcontentloaded');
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
    await page.waitForFunction(() => (document.getElementById('llm-state')?.textContent ?? '').trim().length > 0);
  };
  const snap = () => page.evaluate(() => {
    const $ = (id) => document.getElementById(id);
    const banner = $('llm-lost-banner');
    return {
      state: ($('llm-state')?.textContent ?? '').trim(),
      detail: ($('llm-lost-detail')?.textContent ?? '').trim(),
      feedback: ($('deepseek-feedback')?.textContent ?? '').trim(),
      bannerVisible: Boolean(banner) && !banner.classList.contains('hidden'),
      saveDisabled: Boolean($('deepseek-save')?.disabled),
      clearDisabled: Boolean($('deepseek-clear')?.disabled),
      placeholder: $('deepseek_key')?.placeholder ?? '',
      inputValue: $('deepseek_key')?.value ?? '',
      advOpen: Boolean($('adv')?.open),
      activeId: document.activeElement?.id ?? '',
    };
  });
  const storage = () => page.evaluate(async () => ({
    local: await chrome.storage.local.get(null),
    session: await chrome.storage.session.get(null),
  }));

  // A. 从未配置：不打扰
  await reset({ 'ql:privacyConsent': CONSENT }, {});
  await reload();
  let s = await snap();
  check('从未配置：显示“未配置”、无丢失横幅、保存/清除按钮均禁用',
    s.state === '未配置' && !s.bannerVisible && s.saveDisabled && s.clearDisabled, JSON.stringify(s));

  // B. 旧版 local 明文 Key 升级：迁入 session + 只留下不含 Key 的本地标记
  const legacy = 'sk-legacy-secret-1234567890';
  await reset({ 'ql:privacyConsent': CONSENT, [LLM]: { api_key: legacy, model: 'deepseek-flash' } }, {});
  await reload();
  s = await snap();
  let st = await storage();
  check('升级旧 local Key：自动迁入 session 并识别为已配置', st.session[LLM]?.api_key === legacy && s.state.startsWith('已配置') && !s.bannerVisible, s.state);
  check('迁移后 local 不再有明文 Key，仅留 configuredAt 时间戳',
    !(LLM in st.local) && typeof st.local[MEM]?.configuredAt === 'number' && !JSON.stringify(st.local).includes(legacy));
  check('已配置状态只回显脱敏 Key，不把原文放回输入框', !s.state.includes(legacy) && s.inputValue === '', s.state);
  check('已配置时可用“清除 Key”，保存按钮在输入为空时不可点', !s.clearDisabled && s.saveDisabled);

  // C. 模拟升级/重载/关闭浏览器后 session 被清空
  await page.evaluate((key) => chrome.storage.session.remove(key), LLM);
  await page.waitForFunction(() => !document.getElementById('llm-lost-banner')?.classList.contains('hidden'), null, { timeout: 5000 });
  s = await snap();
  check('session 清空后不刷新也出现丢失横幅，状态改为“已丢失”',
    s.bannerVisible && s.state.includes('已丢失') && s.detail.includes('曾在') && s.detail.includes('扩展更新、重新加载或关闭浏览器后会清除'), s.detail);
  check('自动模式丢失提示说明会改用免费引擎', s.detail.includes('当前自动模式会改用免费引擎，不再调用 DeepSeek'), s.detail);
  st = await storage();
  check('丢失后本地只留提醒时间，local 仍无 Key 明文或 llmSettings',
    !(LLM in st.local) && typeof st.local[MEM]?.configuredAt === 'number' && !JSON.stringify(st.local).includes(legacy));

  // 切换显式引擎：提醒文案随选择更新
  await page.locator('input[name="engine"][value="deepseek"]').check();
  await page.waitForFunction(() => document.getElementById('llm-lost-detail')?.textContent?.includes('重新填写前无法翻译'));
  s = await snap();
  check('显式选择 DeepSeek 时提醒说明重新填写前无法翻译', s.detail.includes('当前选用的 DeepSeek 引擎在重新填写前无法翻译'));
  await page.locator('input[name="engine"][value="auto"]').check();

  // D. “重新填写 Key”：展开、聚焦、保存
  await page.evaluate(() => { document.getElementById('adv').open = false; });
  await page.locator('#llm-refill').click();
  s = await snap();
  check('点“重新填写 Key”展开高级设置并把焦点放进输入框', s.advOpen && s.activeId === 'deepseek_key', JSON.stringify({ open: s.advOpen, active: s.activeId }));
  const newKey = 'sk-new-secret-9876543210';
  await page.locator('#deepseek_key').fill(newKey);
  s = await snap();
  check('输入新 Key 后“保存 Key”按钮启用', !s.saveDisabled);
  await page.locator('#deepseek_model').selectOption('deepseek-v4-pro');
  await page.locator('#deepseek-save').click();
  await page.waitForFunction(() => document.getElementById('llm-state')?.textContent?.trim().startsWith('已配置'));
  await page.waitForFunction(() => document.getElementById('deepseek-feedback')?.textContent?.includes('已保存到本次会话内存'));
  s = await snap();
  st = await storage();
  check('点“保存 Key”写入本次 session（含模型），文案说明会随更新/关浏览器清除',
    st.session[LLM]?.api_key === newKey && st.session[LLM]?.model === 'deepseek-v4-pro'
    && s.feedback.includes('更新或关闭浏览器后需要重新填写'), s.feedback);
  check('保存后横幅消失、输入框清空、状态只回显脱敏值',
    !s.bannerVisible && s.inputValue === '' && s.saveDisabled && s.state.startsWith('已配置') && !s.state.includes(newKey), s.state);
  check('保存后 local 仍绝不含 Key 明文，仅更新提醒时间戳',
    !(LLM in st.local) && typeof st.local[MEM]?.configuredAt === 'number' && !JSON.stringify(st.local).includes(newKey));

  // E. 普通“保存设置”不能因 Key 输入为空而删掉已配置的 Key 或提醒标记
  const beforeSave = st.local[MEM].configuredAt;
  await page.locator('#btn-save').click();
  await page.waitForFunction(() => document.getElementById('save-feedback')?.textContent?.includes('设置已保存'));
  st = await storage();
  check('空着 Key 输入框点普通“保存设置”不会删掉 session Key、也不会误删提醒标记',
    st.session[LLM]?.api_key === newKey && st.local[MEM]?.configuredAt === beforeSave);

  // F. “暂不恢复”：删除提醒，不再打扰
  await page.evaluate((key) => chrome.storage.session.remove(key), LLM);
  await page.waitForFunction(() => !document.getElementById('llm-lost-banner')?.classList.contains('hidden'));
  await page.locator('#llm-dismiss').click();
  await page.waitForFunction(() => document.getElementById('llm-state')?.textContent?.trim() === '未配置');
  s = await snap();
  st = await storage();
  check('点“暂不恢复”后横幅收起、状态回“未配置”，删除本地提醒标记',
    !s.bannerVisible && s.state === '未配置' && !(MEM in st.local) && s.feedback.includes('已关闭提醒'), s.feedback);

  // G. 用户主动清除 Key：立即清标记，不能马上反过来说“丢失”
  await reset({ 'ql:privacyConsent': CONSENT, [MEM]: { configuredAt: Date.now() } },
    { [LLM]: { api_key: KEY, model: 'deepseek-flash' } });
  await reload();
  await page.locator('#deepseek-clear').click();
  await page.waitForFunction(() => document.getElementById('llm-state')?.textContent?.trim() === '未配置');
  s = await snap();
  st = await storage();
  check('主动清除 Key：session Key 清空、本地标记删除、不显示丢失横幅',
    !s.bannerVisible && !st.session[LLM]?.api_key && !(MEM in st.local) && s.clearDisabled, s.feedback);
  check('主动清除后提示说清已清除本机保存的 Key', s.feedback.includes('已清除本机保存的 DeepSeek Key'), s.feedback);
} finally {
  await ctx.close().catch(() => {});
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

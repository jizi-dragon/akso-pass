// 浏览器验证共用入口：Chromium 定位、扩展副本、隔离 profile 与真实登录装配。
import { chromium } from 'playwright-core';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { connectMockCloud, loginFixture, MockCloud } from './cloud-fixture.mjs';

export { MockCloud, loginFixture };
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const TMP = path.join(ROOT, 'tmp');
export const DIST = path.join(ROOT, 'dist');
const PRIVACY_POLICY_VERSION = /PRIVACY_POLICY_VERSION\s*=\s*'([^']+)'/.exec(
  fs.readFileSync(path.join(ROOT, 'packages', 'extension', 'src', 'shared', 'privacy-consent.ts'), 'utf8'),
)?.[1] ?? '';

async function acceptPrivacyAndSync(page) {
  if (!PRIVACY_POLICY_VERSION) throw new Error('无法读取隐私政策版本');
  await page.evaluate(async (policyVersion) => {
    await chrome.storage.local.set({
      'ql:privacyConsent': { accepted: true, policyVersion, acceptedAt: Date.now() },
    });
  }, PRIVACY_POLICY_VERSION);
  // 先触发一次账号列表，写入只读快照；动态内容脚本按快照里的站点注册。
  await page.evaluate(() => chrome.runtime.sendMessage({ kind: 'par.list' }));
  await new Promise((resolve) => setTimeout(resolve, 800));
}

export function findPwChromium() {
  const mp = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright');
  if (!fs.existsSync(mp)) return null;
  for (const dir of fs.readdirSync(mp).filter((d) => /^chromium/i.test(d)).sort().reverse()) {
    for (const sub of ['chrome-win64', 'chrome-win']) {
      const candidate = path.join(mp, dir, sub, 'chrome.exe');
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  return null;
}

export function extensionIdFromKey(keyB64) {
  const hash = createHash('sha256').update(Buffer.from(keyB64, 'base64')).digest('hex');
  return [...hash.slice(0, 32)].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');
}

/** 不直接改 dist（否则前一个脚本会污染后一个）。每次验证使用自己的临时副本。 */
// 使用具体站点授权，让后台按真实隐私同意流程注册内容脚本；
// 不用全站通配，避免依赖只读账号快照的异步写入时序。
export const FIXTURE_HOST_PERMISSIONS = ['*://example.com/*', '*://127.0.0.1/*', 'https://www.dragonrain.top/*'];

export function prepareExtensionCopy(name, { hostPermissions = FIXTURE_HOST_PERMISSIONS, manifestPatch = {} } = {}) {
  const dir = path.join(TMP, `verify-ext-${name}`);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(TMP, { recursive: true });
  fs.cpSync(DIST, dir, { recursive: true });
  const manifestPath = path.join(dir, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  manifest.host_permissions = [...hostPermissions];
  Object.assign(manifest, manifestPatch);
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  return { dir, manifest, extId: extensionIdFromKey(manifest.key) };
}

export async function launchExtensionContext(profileDir, extensionDir, { args = [] } = {}) {
  const exe = findPwChromium();
  if (!exe) throw new Error('找不到 Playwright Chromium');
  fs.rmSync(profileDir, { recursive: true, force: true });
  const context = await chromium.launchPersistentContext(profileDir, {
    executablePath: exe, headless: true,
    args: [
      `--disable-extensions-except=${extensionDir}`,
      `--load-extension=${extensionDir}`,
      '--no-first-run',
      '--disable-popup-blocking',
      ...args,
    ],
  });
  return context;
}

export async function openExtensionPage(context, extId, relative = 'ui/parallel/parallel.html') {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extId}/${relative}`);
  return page;
}

/** 开启一次与生产同形的登录，供只需要已登录云会话的账号/填表脚本复用。 */
export async function prepareSignedInPass({ name, profileName = name, cloudOptions, pagePath = 'ui/parallel/parallel.html', hostPermissions, args } = {}) {
  const ext = prepareExtensionCopy(name, hostPermissions ? { hostPermissions } : {});
  const cloud = new MockCloud(cloudOptions);
  const profile = path.join(TMP, `verify-profile-${profileName}`);
  const context = await launchExtensionContext(profile, ext.dir, { args });
  // 测试站点用确定性的本地响应，不依赖公网连通性、跳转或页面内容。
  await context.route('https://example.com/**', (route) => route.fulfill({
    status: 200,
    contentType: 'text/html; charset=utf-8',
    body: '<!doctype html><html><head><title>Example Fixture</title></head><body><div id="fixture-root"></div></body></html>',
  }));
  await connectMockCloud(context, cloud);
  const page = await openExtensionPage(context, ext.extId, pagePath);
  await loginFixture(page, cloud);
  await acceptPrivacyAndSync(page);
  return { ext, cloud, profile, context, page };
}

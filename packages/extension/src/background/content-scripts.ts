// 按用户逐站点授权动态注册内容脚本：商店版 manifest 不声明 host 内容脚本。

import { getLogger } from '../shared/log';
import { PRIVACY_CONSENT_KEY, hasCurrentPrivacyConsent } from '../shared/privacy-consent';
import { loadTranslationSettings } from '../shared/translate-settings';

const log = getLogger('content-scripts');

const IDS = [
  'akso-shield-bridge',
  'akso-shield-main',
  'akso-debug-hotkey',
  'akso-menu-locator',
  'akso-title-hook',
  'akso-auto-login',
  'akso-translate',
];

const CLOUD_HOSTS = new Set(['www.dragonrain.top', 'api.deepseek.com']);

/** 只取用户为站点申请的权限；云 API 与旧版全站通配授权绝不用于注入。 */
export async function grantedSiteOrigins(): Promise<string[]> {
  try {
    const all = await chrome.permissions.getAll();
    const out: string[] = [];
    for (const origin of all.origins ?? []) {
      if (!origin || origin === '<all_urls>' || origin === '*://*/*') continue;
      const normalized = origin.replace(/^(\*|https?):\/\//, 'https://');
      try {
        const url = new URL(normalized.replace(/\*$/, ''));
        if (!url.hostname || url.hostname.includes('*') || CLOUD_HOSTS.has(url.hostname)) continue;
        if (url.pathname !== '/' || url.search || url.hash) continue;
        out.push(origin);
      } catch {
        // 非标准 pattern 不注册
      }
    }
    return [...new Set(out)];
  } catch (e) {
    log.warn('读取站点授权失败：%s', e instanceof Error ? e.message : String(e));
    return [];
  }
}

let syncChain: Promise<void> = Promise.resolve();

/** 撤销旧版的全站通配授权；之后只允许用户手势逐站点申请。 */
export async function revokeLegacyBroadGrant(): Promise<void> {
  try {
    const all = await chrome.permissions.getAll();
    // 只在确实还留着旧版全站通配授权时才移除。Chrome 的 permissions.remove 会用通配
    // pattern 匹配所有更窄的 origin，若不分青红皂白地 remove('*://*/*')，升级时会连
    // manifest 里必须保留的云端 host_permissions 和用户已逐站点授予的权限一起删掉；
    // 随之触发的 onRemoved 会让动态注册的脚本全部消失（Alt+Q 只剩 activeTab 轮盘，
    // 新页面里的自动填表脚本无法注入）。
    const broad = (all.origins ?? []).filter((origin) => origin === '*://*/*' || origin === '<all_urls>');
    for (const origin of broad) {
      await chrome.permissions.remove({ origins: [origin] }).catch(() => false);
    }
  } catch {
    // 读取权限失败时不动任何授权，避免误撤必需权限。
  }
}

async function applyRegistration(): Promise<void> {
  const consent = await hasCurrentPrivacyConsent();
  const origins = consent ? await grantedSiteOrigins() : [];
  try {
    const existing = await chrome.scripting.getRegisteredContentScripts({ ids: IDS });
    if (existing.length > 0) {
      await chrome.scripting.unregisterContentScripts({ ids: existing.map((item) => item.id) });
    }
    if (origins.length === 0) return;

    const settings = await loadTranslationSettings();
    const scripts: chrome.scripting.RegisteredContentScript[] = [
      { id: IDS[0], matches: origins, js: ['content/shield-bridge.js'], runAt: 'document_start', allFrames: true },
      { id: IDS[1], matches: origins, js: ['content/shield-main.js'], runAt: 'document_start', allFrames: true, world: 'MAIN' },
      { id: IDS[2], matches: origins, js: ['content/debug-hotkey.js'], runAt: 'document_start', allFrames: true },
      { id: IDS[3], matches: origins.map((origin) => `${origin.replace(/\*$/, '')}admin/config/menu-mgmt*`), js: ['content/menu-locator.js'], runAt: 'document_idle' },
      { id: IDS[4], matches: origins, js: ['content/title-hook.js'], runAt: 'document_idle', allFrames: true },
      { id: IDS[5], matches: origins, js: ['content/auto-login.js'], runAt: 'document_idle', allFrames: true },
    ];
    if (settings.translate_enabled) {
      scripts.push({ id: IDS[6], matches: origins, js: ['content/translate.js'], css: ['content/translate.css'], runAt: 'document_idle', allFrames: true });
    }
    await chrome.scripting.registerContentScripts(scripts);
  } catch (e) {
    log.warn('同步动态内容脚本失败：%s', e instanceof Error ? e.message : String(e));
  }
}

/** 串行化注册，避免权限/设置/同意状态连续变化时旧调用覆盖新状态。 */
export function syncRegisteredContentScripts(): Promise<void> {
  syncChain = syncChain.then(applyRegistration, applyRegistration).catch(() => undefined);
  return syncChain;
}

export function initContentScriptSync(): void {
  chrome.permissions.onAdded.addListener(() => void syncRegisteredContentScripts());
  chrome.permissions.onRemoved.addListener(() => void syncRegisteredContentScripts());
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' && changes.translate_enabled) {
      void syncRegisteredContentScripts();
    }
    if (area === 'local' && changes[PRIVACY_CONSENT_KEY]) {
      void syncRegisteredContentScripts();
    }
  });
  void syncRegisteredContentScripts();
}

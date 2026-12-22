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
  for (const origin of ['*://*/*', '<all_urls>']) {
    try {
      await chrome.permissions.remove({ origins: [origin] });
    } catch {
      // 从未授予或清单未声明该 pattern 时 remove 会返回 false 或报错，分别处理不影响另一个
    }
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

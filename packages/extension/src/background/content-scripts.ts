// 按用户统一授权 / 逐站点授权动态注册内容脚本：商店版 manifest 不声明 host 内容脚本。

import { getLogger } from '../shared/log';
import { PRIVACY_CONSENT_KEY, hasCurrentPrivacyConsent } from '../shared/privacy-consent';
import { ALL_SITES_ORIGIN, hostPermissionPattern } from '../shared/site-origin';
import type { ParallelAccount } from '../shared/types';
import { loadTranslationSettings } from '../shared/translate-settings';
import { db } from '../storage/db';
import { CACHE_META_KEY } from './core/account-cache';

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

/** 把权限里的具体站点 origin 收敛成可用于 scripting.matches 的 pattern；不是站点 pattern 返回 null。 */
function siteOriginFromPattern(origin: string): string | null {
  if (!origin) return null;
  const normalized = origin.replace(/^(\*|https?):\/\//, 'https://');
  try {
    const url = new URL(normalized.replace(/\*$/, ''));
    if (!url.hostname || url.hostname.includes('*') || CLOUD_HOSTS.has(url.hostname)) return null;
    if (url.pathname !== '/' || url.search || url.hash) return null;
    return origin;
  } catch {
    return null;
  }
}

/** 只从本地账号快照取「已添加账号」的站点：统一授权后也只对这些站点注入，不碰全站。 */
async function configuredSiteOrigins(): Promise<string[]> {
  try {
    const rows = (await db.accounts.list()) as Array<Pick<ParallelAccount, 'siteHost'>>;
    const out: string[] = [];
    for (const row of rows) {
      if (!row || typeof row.siteHost !== 'string' || !row.siteHost.trim()) continue;
      const origin = siteOriginFromPattern(hostPermissionPattern(row.siteHost));
      if (origin) out.push(origin);
    }
    return [...new Set(out)];
  } catch (e) {
    log.warn('读取已添加账号的站点失败：%s', e instanceof Error ? e.message : String(e));
    return [];
  }
}

/**
 * 可用站点范围：
 * - 用户点过「一键授权所有站点」→ 仅取已添加账号的站点（全站通配只代表授权范围，不直接注入全站）；
 * - 否则只取用户逐站授予的具体站点权限。
 * 云 API 与浏览器保留 host 始终排除。
 */
export async function grantedSiteOrigins(): Promise<string[]> {
  try {
    const all = await chrome.permissions.getAll();
    const out: string[] = [];
    let allSites = false;
    for (const origin of all.origins ?? []) {
      if (!origin) continue;
      if (origin === ALL_SITES_ORIGIN || origin === '<all_urls>') {
        allSites = true;
        continue;
      }
      const site = siteOriginFromPattern(origin);
      if (site) out.push(site);
    }
    if (allSites) out.push(...(await configuredSiteOrigins()));
    return [...new Set(out)];
  } catch (e) {
    log.warn('读取站点授权失败：%s', e instanceof Error ? e.message : String(e));
    return [];
  }
}

let syncChain: Promise<void> = Promise.resolve();

async function applyRegistration(): Promise<void> {
  const consent = await hasCurrentPrivacyConsent();
  const origins = consent ? await grantedSiteOrigins() : [];
  try {
    const existing = await chrome.scripting.getRegisteredContentScripts({ ids: IDS });
    if (origins.length === 0) {
      if (existing.length > 0) await chrome.scripting.unregisterContentScripts({ ids: existing.map((item) => item.id) });
      return;
    }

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
    // 先就地更新/补注册，再移除不再需要的脚本：避免“先全部注销再注册”的空窗里
    // 新页面错过 document_start 注入（隔离平面整页缺位）。
    const existingIds = new Set(existing.map((item) => item.id));
    const toUpdate = scripts.filter((item) => existingIds.has(item.id));
    const toRegister = scripts.filter((item) => !existingIds.has(item.id));
    const wanted = new Set(scripts.map((item) => item.id));
    const toRemove = existing.filter((item) => !wanted.has(item.id)).map((item) => item.id);
    if (toUpdate.length > 0) await chrome.scripting.updateContentScripts(toUpdate);
    if (toRegister.length > 0) await chrome.scripting.registerContentScripts(toRegister);
    if (toRemove.length > 0) await chrome.scripting.unregisterContentScripts({ ids: toRemove });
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
    // 新增/删除账号或站点后，快照里的账号集合变了；全站授权下要跟着更新注入站点。
    if (area === 'local' && changes[CACHE_META_KEY]) {
      void syncRegisteredContentScripts();
    }
  });
  void syncRegisteredContentScripts();
}

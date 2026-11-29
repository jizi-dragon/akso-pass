// 站点授权与方案判定

import { LOCAL_KEYS } from '../../shared/constants';
import { getLogger } from '../../shared/log';
import type { SiteGrant } from '../../shared/types';

// 本模块 logger
const log = getLogger('site-auth');

function siteKey(host: string): string {
  return host.toLowerCase();
}

async function readGrants(): Promise<SiteGrant[]> {
  const stored = await chrome.storage.local.get(LOCAL_KEYS.siteGrants);
  return (stored[LOCAL_KEYS.siteGrants] as SiteGrant[] | undefined) ?? [];
}

// 授权痕迹读取入口
export const siteAuth = {
  async list(): Promise<SiteGrant[]> {
    return readGrants();
  },
};

export type Scheme = 'http' | 'https';

const SCHEME_HINTS_KEY = LOCAL_KEYS.siteSchemes;

// 取站点 scheme hint
export async function getSchemeHint(host: string): Promise<Scheme | undefined> {
  const stored = await chrome.storage.local.get(SCHEME_HINTS_KEY);
  const map = (stored[SCHEME_HINTS_KEY] as Record<string, Scheme> | undefined) ?? {};
  return map[siteKey(host)];
}

export async function setSchemeHint(host: string, scheme: Scheme): Promise<void> {
  const stored = await chrome.storage.local.get(SCHEME_HINTS_KEY);
  const map = (stored[SCHEME_HINTS_KEY] as Record<string, Scheme> | undefined) ?? {};
  map[siteKey(host)] = scheme;
  await chrome.storage.local.set({ [SCHEME_HINTS_KEY]: map });
}

// 从用户输入解析 host 与 scheme
export function parseSiteInput(raw: string): { host: string; scheme?: Scheme } {
  const trimmed = raw.trim();
  const m = trimmed.match(/^(https?):\/\/([^/]+)(\/.*)?$/i);
  if (m) {
    return { host: m[2].toLowerCase(), scheme: m[1].toLowerCase() as Scheme };
  }
  return { host: trimmed.replace(/\/.*$/, '').toLowerCase() };
}

const PROBE_TIMEOUT_MS = 3000;

async function probeOnce(url: string): Promise<boolean> {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), PROBE_TIMEOUT_MS);
    // 探测可达性：HEAD 优先退 GET
    const res = await fetch(url, { method: 'HEAD', signal: ctrl.signal, credentials: 'omit' }).catch(() =>
      fetch(url, { method: 'GET', signal: ctrl.signal, credentials: 'omit' }),
    ).finally(() => clearTimeout(timer));
    void res;
    return true;
  } catch {
    return false;
  }
}

// 探测站点可用协议（https 优先）
export async function probeScheme(host: string): Promise<Scheme> {
  const hint = await getSchemeHint(host);
  if (hint) {
    log.debug('probeScheme(%s) → %s（命中已存 hint，未探测）', host, hint);
    return hint;
  }
  if (await probeOnce(`https://${host}/favicon.ico`)) {
    log.debug('probeScheme(%s) → https（网络探测得出）', host);
    return 'https';
  }
  if (await probeOnce(`http://${host}/favicon.ico`)) {
    log.debug('probeScheme(%s) → http（https 不可达，回落到 http）', host);
    return 'http';
  }
  //
  //     用户看到的只有"页签打开后是一片错误页"，没有别的信号。
  log.warn('probeScheme(%s) 两个探测都失败（https 与 http 的 favicon 都不通）⇒ '
    + '按安全偏好回落 https，靠「打开失败自学习」纠正', host);
  return 'https';
}

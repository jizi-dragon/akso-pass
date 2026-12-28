// 隐私告知与同意：在用户明确同意前，扩展不启用可选内容脚本与联网翻译。
// 同意一次即长期有效；后续协议更新不再要求重复同意，只在页面展示最新版本供查看。

export const PRIVACY_CONSENT_KEY = 'ql:privacyConsent';
export const PRIVACY_POLICY_VERSION = '2026-12-25';
export const PRIVACY_POLICY_URL = 'https://www.dragonrain.top/privacy/akso-pass';

export interface PrivacyConsent {
  accepted: boolean;
  policyVersion: string;
  acceptedAt: number;
}

export const PRIVACY_CONSENT_DEFAULT: PrivacyConsent = {
  accepted: false,
  policyVersion: PRIVACY_POLICY_VERSION,
  acceptedAt: 0,
};

export function normalizePrivacyConsent(raw: unknown): PrivacyConsent {
  const value = (raw ?? {}) as Partial<Record<keyof PrivacyConsent, unknown>>;
  const acceptedAt = typeof value.acceptedAt === 'number' && Number.isFinite(value.acceptedAt)
    ? value.acceptedAt
    : 0;
  return {
    accepted: value.accepted === true && acceptedAt > 0,
    policyVersion: typeof value.policyVersion === 'string' ? value.policyVersion : '',
    acceptedAt,
  };
}

export async function loadPrivacyConsent(
  area: chrome.storage.StorageArea = chrome.storage.local,
): Promise<PrivacyConsent> {
  try {
    const stored = await area.get(PRIVACY_CONSENT_KEY);
    return normalizePrivacyConsent(stored[PRIVACY_CONSENT_KEY]);
  } catch {
    return { ...PRIVACY_CONSENT_DEFAULT };
  }
}

export async function hasCurrentPrivacyConsent(
  area: chrome.storage.StorageArea = chrome.storage.local,
): Promise<boolean> {
  const consent = await loadPrivacyConsent(area);
  // policyVersion 只记录同意时的协议版本，不再作为是否已同意的门槛。
  return consent.accepted;
}

export async function acceptPrivacyConsent(
  area: chrome.storage.StorageArea = chrome.storage.local,
): Promise<PrivacyConsent> {
  const next: PrivacyConsent = {
    accepted: true,
    policyVersion: PRIVACY_POLICY_VERSION,
    acceptedAt: Date.now(),
  };
  await area.set({ [PRIVACY_CONSENT_KEY]: next });
  return next;
}

export async function revokePrivacyConsent(
  area: chrome.storage.StorageArea = chrome.storage.local,
): Promise<PrivacyConsent> {
  const current = await loadPrivacyConsent(area);
  const next: PrivacyConsent = { ...current, accepted: false };
  await area.set({ [PRIVACY_CONSENT_KEY]: next });
  return next;
}

/** 清空可选的敏感数据、会话数据与已登录的云端令牌（不动站点授权、账号元数据或截图）。 */
export async function clearMemorySecrets(
  sessionArea: chrome.storage.StorageArea = chrome.storage.session,
  localArea: chrome.storage.StorageArea = chrome.storage.local,
): Promise<void> {
  const keys = ['ql:llmSettings', 'ql:translateHistory', 'ql:cloudAuth', 'ql:parTokens'];
  try {
    await sessionArea.remove(keys);
    const all = await sessionArea.get(null);
    const pendingKeys = Object.keys(all).filter((key) => key.startsWith('sb:pendingAutoLogins:'));
    if (pendingKeys.length > 0) await sessionArea.remove(pendingKeys);
  } catch {
    // 浏览器版本不支持 session 已由读取侧兜底
  }
  await localArea.remove(['ql:llmSettings', 'ql:translateHistory', 'ql:cloudAuth', 'ql:llmKeyMemory']);
}

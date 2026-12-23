// 隐私告知与同意页：只有用户主动点击同意后才保存同意并动态启用站点内容脚本。
import { EXT_VERSION } from '../../shared/constants';
import { acceptPrivacyConsent, hasCurrentPrivacyConsent, loadPrivacyConsent, PRIVACY_CONSENT_KEY, PRIVACY_POLICY_URL, revokePrivacyConsent, clearMemorySecrets } from '../../shared/privacy-consent';

function byId<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`隐私引导页缺少元素 #${id}`);
  return node as T;
}

const version = byId('version');
const policyLink = byId<HTMLAnchorElement>('policy-link');
const check = byId<HTMLInputElement>('agree-check');
const agreeBtn = byId<HTMLButtonElement>('agree-btn');
const declineBtn = byId<HTMLButtonElement>('decline-btn');
const firstConsent = byId('first-consent');
const acceptedPanel = byId('accepted-panel');
const acceptedAt = byId('accepted-at');
const revokeBtn = byId<HTMLButtonElement>('revoke-btn');
const feedback = byId('ob-feedback');

version.textContent = `v${EXT_VERSION}`;
policyLink.href = PRIVACY_POLICY_URL;

function fmt(at: number): string {
  try {
    return new Date(at).toLocaleString('zh-CN');
  } catch {
    return '—';
  }
}

async function render(): Promise<void> {
  const consent = await loadPrivacyConsent();
  const current = consent.accepted && (await hasCurrentPrivacyConsent());
  acceptedPanel.classList.toggle('hidden', !current);
  firstConsent.classList.toggle('hidden', current);
  if (current) acceptedAt.textContent = fmt(consent.acceptedAt);
  if (!current) {
    check.checked = false;
    agreeBtn.disabled = true;
  }
}

check.addEventListener('change', () => {
  agreeBtn.disabled = !check.checked;
});

agreeBtn.addEventListener('click', () => {
  void (async () => {
    if (!check.checked) return;
    agreeBtn.disabled = true;
    try {
      await acceptPrivacyConsent();
      feedback.textContent = '已同意：正在按您的站点授权启用页面脚本。';
      await render();
    } catch (e) {
      feedback.textContent = `保存同意状态失败：${e instanceof Error ? e.message : String(e)}`;
      agreeBtn.disabled = false;
    }
  })();
});

declineBtn.addEventListener('click', () => {
  feedback.textContent = '未同意：不会启用站点页面脚本、翻译或联网测试。您可以随时重新打开本页。';
  window.setTimeout(() => window.close(), 1200);
});

revokeBtn.addEventListener('click', () => {
  if (!window.confirm('撤回同意后将停用页面脚本与翻译，并清除云端登录令牌、翻译历史与 DeepSeek Key 等本机敏感数据。继续？')) return;
  void (async () => {
    revokeBtn.disabled = true;
    try {
      await revokePrivacyConsent();
      await clearMemorySecrets();
      feedback.textContent = '已撤回同意：页面脚本与翻译已停用，本机敏感数据已清除。';
      await render();
    } catch (e) {
      feedback.textContent = `撤回失败：${e instanceof Error ? e.message : String(e)}`;
    } finally {
      revokeBtn.disabled = false;
    }
  })();
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes[PRIVACY_CONSENT_KEY]) void render();
});

void render();

// 个人中心里的云端账号区：未登录只显示登录卡，已登录才显示资料编辑与账号安全。
// 所有云端请求都由 background 的 cloud.account.* 消息完成；本文件不接触令牌。
import { LOCAL_KEYS } from '../../shared/constants';
import type {
  CloudAccountProfile,
  CloudDingTalkBindState,
  CloudRegisterCodeResult,
} from '../../shared/messages';
import { ALL_SITES_ORIGIN } from '../../shared/site-origin';
import { send } from '../send';
import { PROFILE_AUTH_VIEW_EVENT } from './admin-panel';

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`缺少元素 #${id}`);
  return node as T;
}

const noticeEl = el('pf-account-notice');
const loadingEl = el('pf-auth-loading');
const authErrorEl = el('pf-auth-error');
const authErrorTextEl = el('pf-auth-error-text');
const authRetryBtn = el<HTMLButtonElement>('pf-auth-retry');
const guestEl = el('pf-guest');
const memberEl = el('pf-member');
const authTitleEl = el('pf-auth-title');
const tabLoginBtn = el<HTMLButtonElement>('pf-tab-login');
const tabRegisterBtn = el<HTMLButtonElement>('pf-tab-register');
const loginPanel = el<HTMLFormElement>('pf-login-panel');
const registerPanel = el<HTMLFormElement>('pf-register-panel');
const loginEmailInput = el<HTMLInputElement>('pf-login-email');
const loginPasswordInput = el<HTMLInputElement>('pf-login-password');
const loginEmailError = el('pf-login-email-error');
const loginPasswordError = el('pf-login-password-error');
const loginSubmitBtn = el<HTMLButtonElement>('pf-login-submit');
const forgotBtn = el<HTMLButtonElement>('pf-forgot-btn');
const loginFeedback = el('pf-login-feedback');
const loginPasswordMode = el('pf-login-password-mode');
const loginDivider = el('pf-login-divider');
const loginAlt = el('pf-login-alt');
const dingtalkLoginBtn = el<HTMLButtonElement>('pf-dingtalk-login');
const dingtalkLoginPanel = el('pf-dingtalk-login-panel');
const dingtalkQr = el('pf-dingtalk-qr');
const dingtalkLoginFeedback = el('pf-dingtalk-login-feedback');
const dingtalkRefreshBtn = el<HTMLButtonElement>('pf-dingtalk-refresh');
const dingtalkBackBtn = el<HTMLButtonElement>('pf-dingtalk-back');
const resetPanel = el<HTMLFormElement>('pf-reset-panel');
const resetEmailInput = el<HTMLInputElement>('pf-reset-email');
const resetCodeInput = el<HTMLInputElement>('pf-reset-code');
const resetPasswordInput = el<HTMLInputElement>('pf-reset-password');
const resetConfirmInput = el<HTMLInputElement>('pf-reset-confirm');
const resetEmailError = el('pf-reset-email-error');
const resetCodeError = el('pf-reset-code-error');
const resetPasswordError = el('pf-reset-password-error');
const resetConfirmError = el('pf-reset-confirm-error');
const resetCodeHint = el('pf-reset-code-hint');
const resetSendCodeBtn = el<HTMLButtonElement>('pf-reset-send-code');
const resetVerifyBtn = el<HTMLButtonElement>('pf-reset-verify');
const resetPasswordStep = el('pf-reset-password-step');
const resetSubmitBtn = el<HTMLButtonElement>('pf-reset-submit');
const resetFeedback = el('pf-reset-feedback');
const resetBackBtn = el<HTMLButtonElement>('pf-reset-back');
const registerEmailInput = el<HTMLInputElement>('pf-register-email');
const registerCodeInput = el<HTMLInputElement>('pf-register-code');
const registerPasswordInput = el<HTMLInputElement>('pf-register-password');
const registerConfirmInput = el<HTMLInputElement>('pf-register-confirm');
const registerEmailError = el('pf-register-email-error');
const registerCodeError = el('pf-register-code-error');
const registerPasswordError = el('pf-register-password-error');
const registerConfirmError = el('pf-register-confirm-error');
const registerCodeHint = el('pf-register-code-hint');
const sendCodeBtn = el<HTMLButtonElement>('pf-send-code');
const registerSubmitBtn = el<HTMLButtonElement>('pf-register-submit');
const registerFeedback = el('pf-register-feedback');
const memberNameEl = el('pf-name');
const memberEmailEl = el('pf-email');
const memberAvatarImg = el<HTMLImageElement>('pf-member-avatar-img');
const memberInitialEl = el('pf-member-initial');
const logoutBtn = el<HTMLButtonElement>('pf-logout-btn');
const siteAccessEl = el('pf-site-access');
const siteAccessGrantBtn = el<HTMLButtonElement>('pf-site-access-grant');
const siteAccessLaterBtn = el<HTMLButtonElement>('pf-site-access-later');
const siteAccessFeedback = el('pf-site-access-feedback');
const tabProfileBtn = el<HTMLButtonElement>('pf-tab-profile');
const tabSecurityBtn = el<HTMLButtonElement>('pf-tab-security');
const profilePanel = el<HTMLFormElement>('pf-profile-panel');
const securityPanel = el<HTMLFormElement>('pf-security-panel');
const editAvatarImg = el<HTMLImageElement>('pf-edit-avatar-img');
const editInitialEl = el('pf-edit-initial');
const avatarChooseBtn = el<HTMLButtonElement>('pf-avatar-choose');
const avatarRemoveBtn = el<HTMLButtonElement>('pf-avatar-remove');
const avatarHintEl = el('pf-avatar-hint');
const avatarInput = el<HTMLInputElement>('pf-avatar-input');
const avatarErrorEl = el('pf-avatar-error');
const displayNameInput = el<HTMLInputElement>('pf-display-name');
const nameCountEl = el('pf-name-count');
const displayNameErrorEl = el('pf-display-name-error');
const readonlyEmailInput = el<HTMLInputElement>('pf-readonly-email');
const dingtalkStateEl = el('pf-dingtalk-state');
const dingtalkBindBtn = el<HTMLButtonElement>('pf-dingtalk-bind');
const dingtalkUnbindBtn = el<HTMLButtonElement>('pf-dingtalk-unbind');
const dingtalkActivateBox = el('pf-dingtalk-activate');
const dingtalkActivateBtn = el<HTMLButtonElement>('pf-dingtalk-activate-btn');
const dingtalkBindFeedback = el('pf-dingtalk-bind-feedback');
const profileFeedbackEl = el('pf-profile-feedback');
const profileResetBtn = el<HTMLButtonElement>('pf-profile-reset');
const profileSaveBtn = el<HTMLButtonElement>('pf-profile-save');
const oldPasswordInput = el<HTMLInputElement>('pf-old-password');
const newPasswordInput = el<HTMLInputElement>('pf-new-password');
const confirmPasswordInput = el<HTMLInputElement>('pf-confirm-password');
const oldPasswordError = el('pf-old-password-error');
const newPasswordError = el('pf-new-password-error');
const confirmPasswordError = el('pf-confirm-password-error');
const passwordFeedbackEl = el('pf-password-feedback');
const passwordSubmitBtn = el<HTMLButtonElement>('pf-password-submit');
const authOnlyEls = [...document.querySelectorAll<HTMLElement>('[data-auth-only]')];
const accountsEl = el('pf-accounts');
const sitesEl = el('pf-sites');
const boxesEl = el('pf-boxes');
const onlineEl = el('pf-online');
const logoutModal = el('pf-logout-modal');
const logoutCloseBtn = el<HTMLButtonElement>('pf-logout-close');
const logoutCancelBtn = el<HTMLButtonElement>('pf-logout-cancel');
const logoutConfirmBtn = el<HTMLButtonElement>('pf-logout-confirm');

const DEFAULT_AVATAR_MAX_BYTES = 5 * 1024 * 1024;
const PROFILE_TIMEOUT_MS = 30_000;
const passwordToggles = [...document.querySelectorAll<HTMLButtonElement>('.pf-input-toggle')];

type AuthView = 'loading' | 'error' | 'guest' | 'member';
type AuthMode = 'login' | 'register' | 'reset';
type MemberTab = 'profile' | 'security';
type FeedbackKind = 'ok' | 'error' | 'info';

let view: AuthView = 'loading';
let accountNotice = '';
let profile: CloudAccountProfile | null = null;
let savedProfile: CloudAccountProfile | null = null;
let avatarChange: string | null | undefined = undefined;
let identitySeq = 0;
let authBusy = false;
let profileBusy = false;
let passwordBusy = false;
let logoutBusy = false;
let siteAccessBusy = false;
let siteAccessDismissed = false;
let siteAccessSeq = 0;
let sendingCode = false;
let codeSentOnce = false;
let codeSentFor = '';
let codeCountdownUntil = 0;
let codeTimer: number | null = null;
let resetSendingCode = false;
let resetCodeSentOnce = false;
let resetCodeSentFor = '';
let resetCountdownUntil = 0;
let resetCodeTimer: number | null = null;
let resetVerifying = false;
let resetVerified = false;
let resetVerifiedEmail = '';
let resetVerifiedCode = '';
let resetVerifySeq = 0;
let lastFocusBeforeModal: HTMLElement | null = null;

/* 钉钉扫码登录状态 */
let dingTalkLoginProbed = false;
let dingTalkQrOpen = false;
let dingTalkQrSeq = 0;
let dingTalkQrTimer: number | null = null;
let dingTalkQrState = '';
let dingTalkQrFrame: HTMLIFrameElement | null = null;
let dingTalkLoginEnabled = false;

/* 钉钉绑定状态 */
let dingTalk: CloudDingTalkBindState | null = null;
let dingTalkBusy = false;
let dingTalkWaiting = false;
let dingTalkPollTimer: number | null = null;

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

function emailFormatError(raw: string): string {
  const value = raw.trim();
  if (!value) return '请输入邮箱。';
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? '' : '请输入有效的邮箱地址。';
}

function companyEmailError(raw: string): string {
  const formatError = emailFormatError(raw);
  if (formatError) return formatError;
  const domain = normalizeEmail(raw).split('@').pop() ?? '';
  return domain === 'aksoinfo.com' ? '' : '仅支持 @aksoinfo.com 公司邮箱找回密码。';
}

function firstChar(value: string): string {
  const trimmed = value.trim();
  return trimmed ? Array.from(trimmed)[0]!.toUpperCase() : '云';
}

function formatAvatarLimit(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  if (Number.isInteger(mb)) return `${mb} MB`;
  const kb = Math.round(bytes / 1024);
  return kb >= 1024 ? `${mb.toFixed(1)} MB` : `${kb} KB`;
}

function showAccountNotice(text: string): void {
  accountNotice = text.trim();
  noticeEl.textContent = accountNotice;
  noticeEl.hidden = !accountNotice;
}

function setFieldError(input: HTMLInputElement, box: HTMLElement, message: string): void {
  box.textContent = message;
  box.hidden = !message;
  if (message) input.setAttribute('aria-invalid', 'true');
  else input.removeAttribute('aria-invalid');
}

function setFeedback(box: HTMLElement, message: string, kind: FeedbackKind): void {
  box.textContent = message;
  box.classList.toggle('is-error', kind === 'error');
  box.classList.toggle('is-ok', kind === 'ok');
  box.hidden = !message;
}

function setAuthView(next: AuthView): void {
  view = next;
  loadingEl.hidden = next !== 'loading';
  authErrorEl.hidden = next !== 'error';
  guestEl.hidden = next !== 'guest';
  memberEl.hidden = next !== 'member';
  for (const section of authOnlyEls) section.hidden = next !== 'member';
  window.dispatchEvent(new CustomEvent(PROFILE_AUTH_VIEW_EVENT, { detail: next }));
}

function resetSiteAccessPrompt(): void {
  siteAccessSeq += 1;
  siteAccessBusy = false;
  siteAccessDismissed = false;
  siteAccessEl.hidden = true;
  siteAccessGrantBtn.disabled = false;
  siteAccessLaterBtn.disabled = false;
  siteAccessGrantBtn.textContent = '一键授权所有站点';
  setFeedback(siteAccessFeedback, '', 'info');
}

function resetSiteAccessButtons(): void {
  siteAccessGrantBtn.disabled = false;
  siteAccessLaterBtn.disabled = false;
  siteAccessGrantBtn.textContent = '一键授权所有站点';
}

async function refreshSiteAccessPrompt(): Promise<void> {
  const seq = ++siteAccessSeq;
  if (view !== 'member') {
    siteAccessEl.hidden = true;
    return;
  }
  if (siteAccessDismissed) {
    siteAccessEl.hidden = true;
    return;
  }
  let granted = false;
  let checked = true;
  try {
    granted = await chrome.permissions.contains({ origins: [ALL_SITES_ORIGIN] });
  } catch {
    checked = false;
  }
  if (seq !== siteAccessSeq || view !== 'member') return;
  if (granted) {
    siteAccessEl.hidden = true;
    return;
  }
  siteAccessEl.hidden = checked && siteAccessDismissed;
  if (!checked) {
    setFeedback(siteAccessFeedback, '无法确认当前授权状态，可点击下方按钮继续授权。', 'error');
  } else if (siteAccessFeedback.classList.contains('is-error')) {
    setFeedback(siteAccessFeedback, '', 'info');
  }
}

async function requestAllSiteAccess(): Promise<void> {
  if (siteAccessBusy || view !== 'member') return;
  siteAccessBusy = true;
  siteAccessGrantBtn.disabled = true;
  siteAccessLaterBtn.disabled = true;
  siteAccessGrantBtn.textContent = '等待授权确认…';
  setFeedback(siteAccessFeedback, '请在浏览器弹窗中点击「允许」。授权后会自动启用快捷登录与自动填表。', 'info');
  let granted = false;
  try {
    const pending = chrome.permissions.request({ origins: [ALL_SITES_ORIGIN] });
    granted = await pending;
  } catch (error) {
    siteAccessBusy = false;
    if (view === 'member') {
      resetSiteAccessButtons();
      setFeedback(siteAccessFeedback, `申请授权失败：${errorMessage(error, '浏览器未允许。')}`, 'error');
    }
    return;
  }
  if (view !== 'member') {
    siteAccessBusy = false;
    return;
  }
  if (!granted) {
    siteAccessBusy = false;
    resetSiteAccessButtons();
    setFeedback(siteAccessFeedback, '未获得授权。可重新点击授权，或在轮盘选择账号时按站点授权。', 'error');
    return;
  }
  siteAccessDismissed = false;
  siteAccessSeq += 1;
  siteAccessEl.hidden = true;
  siteAccessGrantBtn.textContent = '正在启用自动填表…';
  setFeedback(siteAccessFeedback, '', 'info');
  try {
    const res = await send({ kind: 'par.grantChanged' });
    if (res.kind !== 'par.grantChanged' || !res.result.ok) {
      const message = res && res.kind === 'par.grantChanged' && !res.result.ok ? res.result.error : '后台没有确认同步。';
      throw new Error(message);
    }
    showAccountNotice('已完成全站授权，快捷登录与自动填表已启用。');
  } catch (error) {
    if (view === 'member') {
      siteAccessEl.hidden = false;
      setFeedback(siteAccessFeedback, `已获得授权，但自动填表启用失败：${errorMessage(error, '后台未应答。')} 请点击按钮重试。`, 'error');
    }
  } finally {
    siteAccessBusy = false;
    if (view === 'member') resetSiteAccessButtons();
  }
}

function resetPasswordVisibility(): void {
  for (const btn of passwordToggles) {
    const input = document.getElementById(btn.dataset.target ?? '') as HTMLInputElement | null;
    if (input) input.type = 'password';
    btn.textContent = '显示';
    btn.setAttribute('aria-label', '显示密码');
    btn.setAttribute('aria-pressed', 'false');
  }
}

function clearLoginFeedback(): void {
  setFeedback(loginFeedback, '', 'error');
}

function clearRegisterFeedback(): void {
  setFeedback(registerFeedback, '', 'error');
}

function clearResetFeedback(): void {
  setFeedback(resetFeedback, '', 'error');
}

function setAuthMode(next: AuthMode): void {
  const isLogin = next === 'login';
  const isRegister = next === 'register';
  const isReset = next === 'reset';
  tabLoginBtn.classList.toggle('is-active', isLogin);
  tabRegisterBtn.classList.toggle('is-active', isRegister);
  tabLoginBtn.setAttribute('aria-selected', isLogin ? 'true' : 'false');
  tabRegisterBtn.setAttribute('aria-selected', isRegister ? 'true' : 'false');
  loginPanel.hidden = !isLogin;
  registerPanel.hidden = !isRegister;
  resetPanel.hidden = !isReset;
  if (dingTalkQrOpen) setDingTalkQrVisible(false);
  authTitleEl.textContent = isLogin ? '登录 Akso Cloud' : isRegister ? '注册 Akso Cloud' : '重置 Akso Cloud 密码';
  clearLoginFeedback();
  clearRegisterFeedback();
  clearResetFeedback();
  if (!isReset) resetResetVerification();
}

function setMemberTab(next: MemberTab): void {
  const isProfile = next === 'profile';
  tabProfileBtn.classList.toggle('is-active', isProfile);
  tabSecurityBtn.classList.toggle('is-active', !isProfile);
  tabProfileBtn.setAttribute('aria-selected', isProfile ? 'true' : 'false');
  tabSecurityBtn.setAttribute('aria-selected', isProfile ? 'false' : 'true');
  profilePanel.hidden = !isProfile;
  securityPanel.hidden = isProfile;
}

/* ============================== 未登录：登录 / 注册 ============================== */

function stopCodeCountdown(): void {
  if (codeTimer !== null) {
    window.clearInterval(codeTimer);
    codeTimer = null;
  }
  codeCountdownUntil = 0;
}

function resetCodeFlow(clearHint = true): void {
  stopCodeCountdown();
  sendingCode = false;
  codeSentOnce = false;
  codeSentFor = '';
  if (clearHint) {
    registerCodeHint.hidden = true;
    registerCodeHint.textContent = '';
  }
  updateSendCodeButton();
}

function updateSendCodeButton(): void {
  if (sendingCode) {
    sendCodeBtn.disabled = true;
    sendCodeBtn.textContent = '发送中…';
    return;
  }
  const active = codeSentOnce &&
    Date.now() < codeCountdownUntil &&
    normalizeEmail(registerEmailInput.value) === codeSentFor;
  if (active) {
    sendCodeBtn.disabled = true;
    sendCodeBtn.textContent = `重新发送 ${Math.max(1, Math.ceil((codeCountdownUntil - Date.now()) / 1000))}s`;
    if (codeTimer === null) {
      codeTimer = window.setInterval(() => {
        updateSendCodeButton();
        if (Date.now() >= codeCountdownUntil && codeTimer !== null) {
          window.clearInterval(codeTimer);
          codeTimer = null;
        }
      }, 250);
    }
    return;
  }
  if (codeTimer !== null) {
    window.clearInterval(codeTimer);
    codeTimer = null;
  }
  sendCodeBtn.disabled = false;
  sendCodeBtn.textContent = codeSentOnce ? '重新发送' : '获取验证码';
}

function resetLoginFields(): void {
  loginEmailInput.value = '';
  loginPasswordInput.value = '';
  setFieldError(loginEmailInput, loginEmailError, '');
  setFieldError(loginPasswordInput, loginPasswordError, '');
  clearLoginFeedback();
}

function resetRegisterFields(): void {
  registerEmailInput.value = '';
  registerCodeInput.value = '';
  registerPasswordInput.value = '';
  registerConfirmInput.value = '';
  setFieldError(registerEmailInput, registerEmailError, '');
  setFieldError(registerCodeInput, registerCodeError, '');
  setFieldError(registerPasswordInput, registerPasswordError, '');
  setFieldError(registerConfirmInput, registerConfirmError, '');
  clearRegisterFeedback();
  resetCodeFlow();
}

function resetGuestFields(): void {
  resetLoginFields();
  resetRegisterFields();
  resetResetFields();
  resetPasswordVisibility();
  if (dingTalkQrOpen) setDingTalkQrVisible(false);
}

function validateLogin(): HTMLInputElement | null {
  const emailErr = emailFormatError(loginEmailInput.value);
  const passwordErr = loginPasswordInput.value ? '' : '请输入密码。';
  setFieldError(loginEmailInput, loginEmailError, emailErr);
  setFieldError(loginPasswordInput, loginPasswordError, passwordErr);
  return emailErr ? loginEmailInput : passwordErr ? loginPasswordInput : null;
}

async function loadScale(): Promise<void> {
  try {
    const [listRes, siteRes, boxRes] = await Promise.all([
      send({ kind: 'par.list' }),
      send({ kind: 'par.sites' }),
      send({ kind: 'par.boxes' }),
    ]);
    if (listRes?.kind === 'par.list' && listRes.result.ok) {
      const accounts = listRes.result.data ?? [];
      accountsEl.textContent = String(accounts.length);
      const hosts = new Set(accounts.map((a) => a.siteHost).filter(Boolean));
      if (!(siteRes?.kind === 'par.sites' && siteRes.result.ok)) {
        sitesEl.textContent = String(hosts.size);
      }
      const online = accounts.reduce((sum, a) => sum + (a.tabIds?.length ?? 0), 0);
      onlineEl.textContent = String(online);
    } else {
      accountsEl.textContent = '—';
      onlineEl.textContent = '—';
    }
    sitesEl.textContent = siteRes?.kind === 'par.sites' && siteRes.result.ok
      ? String(siteRes.result.data?.length ?? 0)
      : '—';
    boxesEl.textContent = boxRes?.kind === 'par.boxes' && boxRes.result.ok
      ? String(boxRes.result.data?.boxes.length ?? 0)
      : '—';
  } catch {
    accountsEl.textContent = '—';
    sitesEl.textContent = '—';
    boxesEl.textContent = '—';
    onlineEl.textContent = '—';
  }
}

function resetScale(): void {
  for (const node of [accountsEl, sitesEl, boxesEl, onlineEl]) node.textContent = '—';
}

async function submitLogin(event: SubmitEvent): Promise<void> {
  event.preventDefault();
  if (authBusy) return;
  clearLoginFeedback();
  const invalid = validateLogin();
  if (invalid) {
    invalid.focus();
    return;
  }
  authBusy = true;
  loginSubmitBtn.disabled = true;
  loginSubmitBtn.textContent = '登录中…';
  try {
    const res = await send({
      kind: 'cloud.account.login',
      email: normalizeEmail(loginEmailInput.value),
      password: loginPasswordInput.value,
    });
    if (res.kind !== 'cloud.account.login' || !res.result.ok) {
      const message = res && res.kind === 'cloud.account.login' && !res.result.ok
        ? res.result.error
        : '后台没有响应，请刷新页面后重试。';
      throw new Error(message);
    }
    loginPasswordInput.value = '';
    resetRegisterFields();
    await finishSignIn();
  } catch (error) {
    setFeedback(loginFeedback, errorMessage(error, '登录失败，请稍后重试。'), 'error');
    loginPasswordInput.focus();
  } finally {
    authBusy = false;
    loginSubmitBtn.disabled = false;
    loginSubmitBtn.textContent = '登录';
  }
}

async function finishSignIn(): Promise<void> {
  const syncRes = await send({ kind: 'cloud.sync' });
  resetGuestFields();
  siteAccessDismissed = false;
  await reloadAuth(true);
  if (syncRes?.kind === 'cloud.sync' && !syncRes.result.ok) {
    showAccountNotice(`已登录，但账号库同步失败：${syncRes.result.error}`);
  }
}

/* ============================== 未登录：钉钉扫码登录 ============================== */

function renderDingTalkQrMessage(message: string): void {
  dingTalkQrFrame = null;
  const p = document.createElement('p');
  p.className = 'pf-dt-loading';
  p.textContent = message;
  dingtalkQr.replaceChildren(p);
}

function setDingTalkQrVisible(open: boolean): void {
  dingTalkQrOpen = open;
  loginPasswordMode.hidden = open;
  loginDivider.hidden = open || !dingTalkLoginEnabled;
  loginAlt.hidden = open || !dingTalkLoginEnabled;
  dingtalkLoginPanel.hidden = !open;
  if (dingTalkQrTimer !== null) {
    window.clearTimeout(dingTalkQrTimer);
    dingTalkQrTimer = null;
  }
  if (open) {
    dingtalkRefreshBtn.disabled = false;
    dingtalkBackBtn.disabled = false;
    setFeedback(dingtalkLoginFeedback, '', 'error');
    return;
  }
  dingTalkQrSeq += 1;
  dingTalkQrState = '';
  dingTalkQrFrame = null;
  dingtalkQr.replaceChildren();
  setFeedback(dingtalkLoginFeedback, '', 'error');
  dingtalkRefreshBtn.disabled = false;
  dingtalkBackBtn.disabled = false;
}

async function probeDingTalkLogin(): Promise<void> {
  if (dingTalkLoginProbed) return;
  try {
    const res = await send({ kind: 'cloud.account.dingtalkConfig' });
    if (view !== 'guest' || res.kind !== 'cloud.account.dingtalkConfig' || !res.result.ok) return;
    dingTalkLoginProbed = true;
    const enabled = res.result.data.enabled === true;
    dingTalkLoginEnabled = enabled;
    dingtalkLoginBtn.hidden = !enabled;
    loginDivider.hidden = !enabled;
    loginAlt.hidden = !enabled;
    if (!enabled && dingTalkQrOpen) {
      setDingTalkQrVisible(false);
      setFeedback(loginFeedback, '钉钉扫码登录当前未启用。', 'error');
    }
  } catch {
    // 探测失败不阻塞邮箱密码登录；下次进入未登录页时再试。
  }
}

async function loadDingTalkQr(): Promise<void> {
  if (!dingTalkQrOpen || authBusy) return;
  const seq = ++dingTalkQrSeq;
  if (dingTalkQrTimer !== null) {
    window.clearTimeout(dingTalkQrTimer);
    dingTalkQrTimer = null;
  }
  dingTalkQrState = '';
  setFeedback(dingtalkLoginFeedback, '', 'error');
  renderDingTalkQrMessage('正在加载二维码…');
  dingtalkRefreshBtn.disabled = true;
  try {
    const res = await send({ kind: 'cloud.account.dingtalkConfig' });
    if (seq !== dingTalkQrSeq || !dingTalkQrOpen) return;
    if (res.kind !== 'cloud.account.dingtalkConfig' || !res.result.ok) {
      const message = res && res.kind === 'cloud.account.dingtalkConfig' && !res.result.ok
        ? res.result.error
        : '后台没有响应，请刷新页面后重试。';
      throw new Error(message);
    }
    const config = res.result.data;
    if (!config.enabled) {
      dingTalkLoginProbed = true;
      dingTalkLoginEnabled = false;
      dingtalkLoginBtn.hidden = true;
      setDingTalkQrVisible(false);
      setFeedback(loginFeedback, '钉钉扫码登录当前未启用。', 'error');
      return;
    }
    let frameUrl: URL;
    try {
      frameUrl = new URL(config.iframeUrl);
    } catch {
      throw new Error('钉钉登录地址异常，已停止加载。');
    }
    if (frameUrl.protocol !== 'https:' || frameUrl.hostname !== 'login.dingtalk.com') {
      throw new Error('钉钉登录地址异常，已停止加载。');
    }
    const iframe = document.createElement('iframe');
    iframe.className = 'pf-dt-frame';
    iframe.title = '钉钉扫码登录';
    iframe.width = '300';
    iframe.height = '300';
    iframe.setAttribute('scrolling', 'no');
    iframe.setAttribute('frameborder', '0');
    iframe.setAttribute('referrerpolicy', 'no-referrer');
    iframe.src = frameUrl.href;
    dingtalkQr.replaceChildren(iframe);
    dingTalkQrFrame = iframe;
    dingTalkQrState = config.state;
    const ttl = Math.max(1, Number(config.stateExpiresInSeconds) || 600);
    dingTalkQrTimer = window.setTimeout(() => {
      if (seq !== dingTalkQrSeq || !dingTalkQrOpen) return;
      dingTalkQrTimer = null;
      dingTalkQrState = '';
      renderDingTalkQrMessage('二维码已过期，请点击「刷新二维码」。');
      setFeedback(dingtalkLoginFeedback, '二维码已过期，请点击「刷新二维码」重新获取。', 'error');
    }, ttl * 1000);
  } catch (error) {
    if (seq !== dingTalkQrSeq || !dingTalkQrOpen) return;
    dingTalkQrState = '';
    renderDingTalkQrMessage('二维码加载失败，请点击「刷新二维码」重试。');
    setFeedback(dingtalkLoginFeedback, errorMessage(error, '加载钉钉二维码失败，请稍后重试。'), 'error');
  } finally {
    if (seq === dingTalkQrSeq) dingtalkRefreshBtn.disabled = false;
  }
}

async function completeDingTalkLogin(authCode: string, state: string): Promise<void> {
  if (authBusy) return;
  authBusy = true;
  dingtalkRefreshBtn.disabled = true;
  dingtalkBackBtn.disabled = true;
  setFeedback(dingtalkLoginFeedback, '正在登录…', 'info');
  try {
    const res = await send({ kind: 'cloud.account.dingtalkLogin', authCode, state });
    if (res.kind !== 'cloud.account.dingtalkLogin' || !res.result.ok) {
      const message = res && res.kind === 'cloud.account.dingtalkLogin' && !res.result.ok
        ? res.result.error
        : '后台没有响应，请刷新页面后重试。';
      throw new Error(message);
    }
    if (dingTalkQrOpen) setDingTalkQrVisible(false);
    resetRegisterFields();
    await finishSignIn();
  } catch (error) {
    if (dingTalkQrOpen) {
      setFeedback(dingtalkLoginFeedback, errorMessage(error, '钉钉扫码登录失败，请刷新二维码重试。'), 'error');
    }
  } finally {
    authBusy = false;
    dingtalkRefreshBtn.disabled = false;
    dingtalkBackBtn.disabled = false;
  }
}

function onDingTalkFrameMessage(event: MessageEvent): void {
  if (!dingTalkQrOpen || !dingTalkQrFrame || event.source !== dingTalkQrFrame.contentWindow) return;
  if (event.origin !== 'https://login.dingtalk.com') return;
  const data = event.data as unknown;
  if (!data || typeof data !== 'object') return;
  const payload = data as Record<string, unknown>;
  if (payload.success !== true) {
    const message = typeof payload.errorMsg === 'string' ? payload.errorMsg.trim() : '';
    if (message) setFeedback(dingtalkLoginFeedback, message, 'error');
    return;
  }
  const redirectUrl = typeof payload.redirectUrl === 'string' ? payload.redirectUrl : '';
  let code = '';
  let state = '';
  try {
    const url = new URL(redirectUrl);
    code = (url.searchParams.get('authCode') || url.searchParams.get('code') || '').trim();
    state = (url.searchParams.get('state') || '').trim();
  } catch {
    // 下面统一提示缺少授权信息。
  }
  if (!code || !state) {
    setFeedback(dingtalkLoginFeedback, '钉钉没有返回完整的授权信息，请刷新二维码重试。', 'error');
    return;
  }
  if (!dingTalkQrState || state !== dingTalkQrState) {
    setFeedback(dingtalkLoginFeedback, '钉钉授权校验失败，请刷新二维码重试。', 'error');
    return;
  }
  void completeDingTalkLogin(code, state);
}

async function requestRegisterCode(): Promise<void> {
  if (sendingCode) return;
  clearRegisterFeedback();
  const emailErr = emailFormatError(registerEmailInput.value);
  setFieldError(registerEmailInput, registerEmailError, emailErr);
  if (emailErr) {
    registerEmailInput.focus();
    return;
  }
  const email = normalizeEmail(registerEmailInput.value);
  sendingCode = true;
  updateSendCodeButton();
  let got: CloudRegisterCodeResult | null = null;
  try {
    const res = await send({ kind: 'cloud.account.registerCode', email });
    if (res.kind !== 'cloud.account.registerCode' || !res.result.ok) {
      const message = res && res.kind === 'cloud.account.registerCode' && !res.result.ok
        ? res.result.error
        : '后台没有响应，请刷新页面后重试。';
      throw new Error(message);
    }
    got = res.result.data;
  } catch (error) {
    setFeedback(registerFeedback, errorMessage(error, '验证码发送失败，请稍后重试。'), 'error');
  } finally {
    sendingCode = false;
  }
  if (got) {
    codeSentOnce = true;
    codeSentFor = email;
    codeCountdownUntil = Date.now() + Math.max(1, got.resendAfterSeconds) * 1000;
    const secs = Math.max(1, got.expiresInSeconds);
    const validFor = secs % 60 === 0 ? `${secs / 60} 分钟内有效` : `${secs} 秒内有效`;
    registerCodeHint.textContent = `验证码已发送至 ${got.sentTo || email}，${validFor}。`;
    registerCodeHint.classList.remove('is-error');
    registerCodeHint.classList.add('is-ok');
    registerCodeHint.hidden = false;
    setFieldError(registerEmailInput, registerEmailError, '');
    setFieldError(registerCodeInput, registerCodeError, '');
    registerCodeInput.focus();
  }
  updateSendCodeButton();
}

function validateRegistration(): HTMLInputElement | null {
  let first: HTMLInputElement | null = null;
  const fail = (input: HTMLInputElement, box: HTMLElement, message: string): void => {
    setFieldError(input, box, message);
    if (!first && message) first = input;
  };
  fail(registerEmailInput, registerEmailError, emailFormatError(registerEmailInput.value));
  const code = registerCodeInput.value.trim();
  fail(
    registerCodeInput,
    registerCodeError,
    !code ? '请先获取并填写邮箱验证码。' : !/^\d{6}$/.test(code) ? '请输入 6 位数字验证码。' : '',
  );
  const password = registerPasswordInput.value;
  fail(
    registerPasswordInput,
    registerPasswordError,
    !password
      ? '请设置密码。'
      : password.length < 8
        ? '密码至少 8 位。'
        : password.length > 128
          ? '密码不能超过 128 位。'
          : '',
  );
  const confirm = registerConfirmInput.value;
  fail(
    registerConfirmInput,
    registerConfirmError,
    !confirm ? '请再次输入密码。' : confirm !== password ? '两次输入的密码不一致。' : '',
  );
  return first;
}

async function submitRegister(event: SubmitEvent): Promise<void> {
  event.preventDefault();
  if (authBusy) return;
  clearRegisterFeedback();
  const invalid = validateRegistration();
  if (invalid) {
    invalid.focus();
    return;
  }
  authBusy = true;
  registerSubmitBtn.disabled = true;
  registerSubmitBtn.textContent = '正在创建账号…';
  try {
    const res = await send({
      kind: 'cloud.account.register',
      email: normalizeEmail(registerEmailInput.value),
      password: registerPasswordInput.value,
      code: registerCodeInput.value.trim(),
    });
    if (res.kind !== 'cloud.account.register' || !res.result.ok) {
      const message = res && res.kind === 'cloud.account.register' && !res.result.ok
        ? res.result.error
        : '后台没有响应，请刷新页面后重试。';
      if (message.includes('验证码')) {
        setFieldError(registerCodeInput, registerCodeError, message);
        registerCodeInput.focus();
        return;
      }
      if (message.includes('邮箱')) {
        setFieldError(registerEmailInput, registerEmailError, message);
        registerEmailInput.focus();
        return;
      }
      if (message.includes('密码')) {
        setFieldError(registerPasswordInput, registerPasswordError, message);
        registerPasswordInput.focus();
        return;
      }
      throw new Error(message);
    }
    resetRegisterFields();
    resetLoginFields();
    await finishSignIn();
  } catch (error) {
    setFeedback(registerFeedback, errorMessage(error, '注册失败，请稍后重试。'), 'error');
  } finally {
    authBusy = false;
    registerSubmitBtn.disabled = false;
    registerSubmitBtn.textContent = '注册并登录';
  }
}

/* ============================== 未登录：邮箱验证码重置密码 ============================== */

function stopResetCodeCountdown(): void {
  if (resetCodeTimer !== null) {
    window.clearInterval(resetCodeTimer);
    resetCodeTimer = null;
  }
  resetCountdownUntil = 0;
}

function resetResetCodeFlow(clearHint = true): void {
  stopResetCodeCountdown();
  resetResetVerification();
  resetSendingCode = false;
  resetCodeSentOnce = false;
  resetCodeSentFor = '';
  if (clearHint) {
    resetCodeHint.hidden = true;
    resetCodeHint.textContent = '';
  }
  updateResetSendCodeButton();
}

function resetResetVerification(): void {
  resetVerifySeq += 1;
  resetVerifying = false;
  resetVerified = false;
  resetVerifiedEmail = '';
  resetVerifiedCode = '';
  resetPasswordStep.hidden = true;
  resetPasswordInput.value = '';
  resetConfirmInput.value = '';
  setFieldError(resetPasswordInput, resetPasswordError, '');
  setFieldError(resetConfirmInput, resetConfirmError, '');
  resetVerifyBtn.disabled = false;
  resetVerifyBtn.textContent = '验证验证码';
  resetSubmitBtn.disabled = false;
  resetSubmitBtn.textContent = '重置密码';
}

function updateResetSendCodeButton(): void {
  if (resetSendingCode) {
    resetSendCodeBtn.disabled = true;
    resetSendCodeBtn.textContent = '发送中…';
    return;
  }
  const active = resetCodeSentOnce &&
    Date.now() < resetCountdownUntil &&
    normalizeEmail(resetEmailInput.value) === resetCodeSentFor;
  if (active) {
    resetSendCodeBtn.disabled = true;
    resetSendCodeBtn.textContent = `重新发送 ${Math.max(1, Math.ceil((resetCountdownUntil - Date.now()) / 1000))}s`;
    if (resetCodeTimer === null) {
      resetCodeTimer = window.setInterval(() => {
        updateResetSendCodeButton();
        if (Date.now() >= resetCountdownUntil && resetCodeTimer !== null) {
          window.clearInterval(resetCodeTimer);
          resetCodeTimer = null;
        }
      }, 250);
    }
    return;
  }
  if (resetCodeTimer !== null) {
    window.clearInterval(resetCodeTimer);
    resetCodeTimer = null;
  }
  resetSendCodeBtn.disabled = false;
  resetSendCodeBtn.textContent = resetCodeSentOnce ? '重新发送' : '获取验证码';
}

function resetResetFields(): void {
  resetEmailInput.value = '';
  resetCodeInput.value = '';
  resetPasswordInput.value = '';
  resetConfirmInput.value = '';
  setFieldError(resetEmailInput, resetEmailError, '');
  setFieldError(resetCodeInput, resetCodeError, '');
  setFieldError(resetPasswordInput, resetPasswordError, '');
  setFieldError(resetConfirmInput, resetConfirmError, '');
  clearResetFeedback();
  resetResetCodeFlow();
}

async function requestResetCode(): Promise<void> {
  if (resetSendingCode || authBusy) return;
  clearResetFeedback();
  const emailErr = companyEmailError(resetEmailInput.value);
  setFieldError(resetEmailInput, resetEmailError, emailErr);
  if (emailErr) {
    resetEmailInput.focus();
    return;
  }
  const email = normalizeEmail(resetEmailInput.value);
  resetResetVerification();
  resetSendingCode = true;
  updateResetSendCodeButton();
  let got: CloudRegisterCodeResult | null = null;
  try {
    const res = await send({ kind: 'cloud.account.resetCode', email });
    if (res.kind !== 'cloud.account.resetCode' || !res.result.ok) {
      const message = res && res.kind === 'cloud.account.resetCode' && !res.result.ok
        ? res.result.error
        : '后台没有响应，请刷新页面后重试。';
      if (message.includes('邮箱')) {
        setFieldError(resetEmailInput, resetEmailError, message);
        resetEmailInput.focus();
        return;
      }
      throw new Error(message);
    }
    got = res.result.data;
  } catch (error) {
    setFeedback(resetFeedback, errorMessage(error, '重置验证码发送失败，请稍后重试。'), 'error');
  } finally {
    resetSendingCode = false;
  }
  if (got) {
    resetCodeSentOnce = true;
    resetCodeSentFor = email;
    resetCountdownUntil = Date.now() + Math.max(1, got.resendAfterSeconds) * 1000;
    const secs = Math.max(1, got.expiresInSeconds);
    const validFor = secs % 60 === 0 ? `${secs / 60} 分钟内有效` : `${secs} 秒内有效`;
    resetCodeHint.textContent = `若该邮箱已注册，验证码会发送至 ${got.sentTo || email}，${validFor}。`;
    resetCodeHint.hidden = false;
    setFieldError(resetEmailInput, resetEmailError, '');
    setFieldError(resetCodeInput, resetCodeError, '');
    resetCodeInput.focus();
  }
  updateResetSendCodeButton();
}

async function verifyResetCode(): Promise<void> {
  if (resetVerifying || authBusy) return;
  clearResetFeedback();
  setFieldError(resetEmailInput, resetEmailError, '');
  setFieldError(resetCodeInput, resetCodeError, '');
  const emailErr = companyEmailError(resetEmailInput.value);
  if (emailErr) {
    setFieldError(resetEmailInput, resetEmailError, emailErr);
    resetEmailInput.focus();
    return;
  }
  const code = resetCodeInput.value.trim();
  if (!code) {
    setFieldError(resetCodeInput, resetCodeError, '请先获取并填写邮箱验证码。');
    resetCodeInput.focus();
    return;
  }
  if (!/^\d{6}$/.test(code)) {
    setFieldError(resetCodeInput, resetCodeError, '请输入 6 位数字验证码。');
    resetCodeInput.focus();
    return;
  }
  const email = normalizeEmail(resetEmailInput.value);
  const seq = ++resetVerifySeq;
  resetVerifying = true;
  resetVerifyBtn.disabled = true;
  resetVerifyBtn.textContent = '正在验证…';
  try {
    const res = await send({ kind: 'cloud.account.verifyResetCode', email, code });
    if (seq !== resetVerifySeq) return;
    if (res.kind !== 'cloud.account.verifyResetCode' || !res.result.ok) {
      const message = res && res.kind === 'cloud.account.verifyResetCode' && !res.result.ok
        ? res.result.error
        : '后台没有响应，请刷新页面后重试。';
      if (message.includes('邮箱')) {
        setFieldError(resetEmailInput, resetEmailError, message);
        resetEmailInput.focus();
        return;
      }
      if (message.includes('验证码')) {
        setFieldError(resetCodeInput, resetCodeError, message);
        resetCodeInput.focus();
        return;
      }
      throw new Error(message);
    }
    resetVerified = true;
    resetVerifiedEmail = email;
    resetVerifiedCode = code;
    resetPasswordStep.hidden = false;
    resetVerifyBtn.disabled = true;
    resetVerifyBtn.textContent = '已验证 ✓';
    resetPasswordInput.focus();
  } catch (error) {
    if (seq === resetVerifySeq) {
      setFeedback(resetFeedback, errorMessage(error, '验证码校验失败，请稍后重试。'), 'error');
    }
  } finally {
    if (seq === resetVerifySeq) {
      resetVerifying = false;
      if (!resetVerified) {
        resetVerifyBtn.disabled = false;
        resetVerifyBtn.textContent = '验证验证码';
      }
    }
  }
}

function validatePasswordReset(): HTMLInputElement | null {
  let first: HTMLInputElement | null = null;
  const fail = (input: HTMLInputElement, box: HTMLElement, message: string): void => {
    setFieldError(input, box, message);
    if (!first && message) first = input;
  };
  fail(resetEmailInput, resetEmailError, companyEmailError(resetEmailInput.value));
  const code = resetCodeInput.value.trim();
  fail(
    resetCodeInput,
    resetCodeError,
    !code ? '请先获取并填写邮箱验证码。' : !/^\d{6}$/.test(code) ? '请输入 6 位数字验证码。' : '',
  );
  const password = resetPasswordInput.value;
  fail(
    resetPasswordInput,
    resetPasswordError,
    !password
      ? '请输入新密码。'
      : password.length < 8
        ? '密码至少 8 位。'
        : password.length > 128
          ? '密码不能超过 128 位。'
          : '',
  );
  const confirm = resetConfirmInput.value;
  fail(
    resetConfirmInput,
    resetConfirmError,
    !confirm ? '请再次输入新密码。' : confirm !== password ? '两次输入的密码不一致。' : '',
  );
  return first;
}

async function submitPasswordReset(event: SubmitEvent): Promise<void> {
  event.preventDefault();
  if (authBusy) return;
  clearResetFeedback();
  if (
    !resetVerified ||
    resetVerifiedEmail !== normalizeEmail(resetEmailInput.value) ||
    resetVerifiedCode !== resetCodeInput.value.trim()
  ) {
    setFeedback(resetFeedback, '请先完成邮箱验证码校验。', 'error');
    resetCodeInput.focus();
    return;
  }
  const invalid = validatePasswordReset();
  if (invalid) {
    invalid.focus();
    return;
  }
  const email = normalizeEmail(resetEmailInput.value);
  authBusy = true;
  resetSubmitBtn.disabled = true;
  resetSubmitBtn.textContent = '正在重置密码…';
  try {
    const res = await send({
      kind: 'cloud.account.resetPassword',
      email,
      code: resetCodeInput.value.trim(),
      newPassword: resetPasswordInput.value,
    });
    if (res.kind !== 'cloud.account.resetPassword' || !res.result.ok) {
      const message = res && res.kind === 'cloud.account.resetPassword' && !res.result.ok
        ? res.result.error
        : '后台没有响应，请刷新页面后重试。';
      if (message.includes('验证码')) {
        resetResetVerification();
        setFieldError(resetCodeInput, resetCodeError, message);
        resetCodeInput.focus();
        return;
      }
      if (message.includes('邮箱')) {
        setFieldError(resetEmailInput, resetEmailError, message);
        resetEmailInput.focus();
        return;
      }
      if (message.includes('密码')) {
        setFieldError(resetPasswordInput, resetPasswordError, message);
        resetPasswordInput.focus();
        return;
      }
      throw new Error(message);
    }
    resetResetFields();
    resetLoginFields();
    setAuthMode('login');
    loginEmailInput.value = email;
    setFeedback(loginFeedback, '密码已重置，请使用新密码登录。', 'ok');
    loginPasswordInput.focus();
  } catch (error) {
    setFeedback(resetFeedback, errorMessage(error, '重置密码失败，请稍后重试。'), 'error');
  } finally {
    authBusy = false;
    resetSubmitBtn.disabled = false;
    resetSubmitBtn.textContent = '重置密码';
  }
}

/* ============================== 已登录：身份与资料 ============================== */

function setAvatarImage(
  img: HTMLImageElement,
  initialEl: HTMLElement,
  url: string,
  name: string,
): void {
  initialEl.textContent = firstChar(name);
  if (url) {
    img.src = url;
    img.hidden = false;
    initialEl.hidden = true;
  } else {
    img.removeAttribute('src');
    img.hidden = true;
    initialEl.hidden = false;
  }
}

function currentPreviewAvatar(): string {
  if (!savedProfile) return '';
  if (avatarChange === undefined) return savedProfile.avatar;
  return avatarChange === null ? '' : avatarChange;
}

function renderEditAvatar(): void {
  if (!savedProfile) return;
  setAvatarImage(
    editAvatarImg,
    editInitialEl,
    currentPreviewAvatar(),
    displayNameInput.value || savedProfile.displayName || savedProfile.email,
  );
  avatarRemoveBtn.disabled = profileBusy || !currentPreviewAvatar();
}

function isProfileDirty(): boolean {
  if (!savedProfile) return false;
  return avatarChange !== undefined || displayNameInput.value !== savedProfile.displayName;
}

function updateProfileDirty(): void {
  const dirty = isProfileDirty();
  profileSaveBtn.disabled = !dirty || profileBusy;
  profileResetBtn.disabled = !dirty || profileBusy;
  avatarChooseBtn.disabled = profileBusy;
  avatarRemoveBtn.disabled = profileBusy || !currentPreviewAvatar();
  nameCountEl.textContent = `${displayNameInput.value.length}/60`;
}

function applySummary(next: CloudAccountProfile): void {
  const display = next.displayName.trim() || next.email;
  memberNameEl.textContent = display;
  memberEmailEl.textContent = next.email;
  memberEmailEl.title = next.email;
  setAvatarImage(memberAvatarImg, memberInitialEl, next.avatar, display);
}

function applyProfileForm(next: CloudAccountProfile): void {
  savedProfile = next;
  avatarChange = undefined;
  displayNameInput.value = next.displayName;
  readonlyEmailInput.value = next.email;
  avatarHintEl.textContent = `PNG / JPEG / WebP，最大 ${formatAvatarLimit(next.maxAvatarBytes || DEFAULT_AVATAR_MAX_BYTES)}。`;
  setFieldError(avatarInput, avatarErrorEl, '');
  setFieldError(displayNameInput, displayNameErrorEl, '');
  setFeedback(profileFeedbackEl, '', 'ok');
  renderEditAvatar();
  updateProfileDirty();
}

function resetSecurityForm(): void {
  oldPasswordInput.value = '';
  newPasswordInput.value = '';
  confirmPasswordInput.value = '';
  setFieldError(oldPasswordInput, oldPasswordError, '');
  setFieldError(newPasswordInput, newPasswordError, '');
  setFieldError(confirmPasswordInput, confirmPasswordError, '');
  setFeedback(passwordFeedbackEl, '', 'ok');
  resetPasswordVisibility();
}

/* ============================== 已登录：钉钉绑定 ============================== */

function stopDingTalkPolling(): void {
  if (dingTalkPollTimer !== null) {
    window.clearTimeout(dingTalkPollTimer);
    dingTalkPollTimer = null;
  }
  dingTalkWaiting = false;
}

function maskedUnionId(value: string): string {
  const text = value.trim();
  if (!text) return '';
  if (text.length <= 8) return `${text.slice(0, 2)}…${text.slice(-2)}`;
  return `${text.slice(0, 4)}…${text.slice(-4)}`;
}

function renderDingTalk(): void {
  dingtalkBindBtn.hidden = true;
  dingtalkUnbindBtn.hidden = true;
  dingtalkActivateBox.hidden = true;
  const busy = dingTalkBusy || dingTalkWaiting;
  dingtalkBindBtn.disabled = busy;
  dingtalkUnbindBtn.disabled = busy;
  dingtalkActivateBtn.disabled = busy;
  if (!dingTalk) {
    dingtalkStateEl.textContent = dingTalkWaiting ? '等待钉钉授权完成…' : '正在读取钉钉绑定状态…';
    return;
  }
  if (!dingTalk.enabled) {
    dingtalkStateEl.textContent = '当前云端未启用钉钉功能。';
    return;
  }
  if (!dingTalk.bound) {
    if (dingTalkWaiting) {
      dingtalkStateEl.textContent = '等待钉钉授权完成…请在打开的钉钉授权页里完成授权。';
      return;
    }
    dingtalkStateEl.textContent = '未绑定钉钉';
    dingtalkBindBtn.hidden = false;
    return;
  }
  if (dingTalkWaiting) {
    dingtalkStateEl.textContent = '等待钉钉授权完成…';
    return;
  }
  const masked = maskedUnionId(dingTalk.unionId);
  const suffix = masked ? `（${masked}）` : '';
  if (dingTalk.activated) {
    dingtalkStateEl.textContent = `已绑定钉钉${suffix}，通知已激活。`;
  } else {
    dingtalkStateEl.textContent = `已绑定钉钉${suffix}，通知尚未激活。`;
    dingtalkActivateBox.hidden = false;
  }
  dingtalkUnbindBtn.hidden = false;
}

async function ackDingTalkBindQuietly(): Promise<void> {
  try {
    await send({ kind: 'cloud.account.dingtalkBindAck' });
  } catch {
    // 确认消费失败只会多显示一次上次的绑定结果。
  }
}

function scheduleDingTalkPoll(): void {
  if (dingTalkPollTimer !== null) window.clearTimeout(dingTalkPollTimer);
  dingTalkPollTimer = window.setTimeout(() => {
    dingTalkPollTimer = null;
    void pollDingTalkBind();
  }, 1500);
}

async function pollDingTalkBind(): Promise<void> {
  if (!dingTalkWaiting || view !== 'member') return;
  let res: Awaited<ReturnType<typeof send>>;
  try {
    res = await send({ kind: 'cloud.account.dingtalkBindStatus' });
  } catch (error) {
    if (!dingTalkWaiting || view !== 'member') return;
    dingTalkWaiting = false;
    renderDingTalk();
    setFeedback(dingtalkBindFeedback, `无法查询钉钉绑定状态：${errorMessage(error, '后台未应答。')}`, 'error');
    return;
  }
  if (!dingTalkWaiting || view !== 'member') return;
  if (res.kind !== 'cloud.account.dingtalkBindStatus' || !res.result.ok) {
    dingTalkWaiting = false;
    renderDingTalk();
    const message = res && res.kind === 'cloud.account.dingtalkBindStatus' && !res.result.ok
      ? res.result.error
      : '后台没有响应，请刷新页面后重试。';
    setFeedback(dingtalkBindFeedback, `无法查询钉钉绑定状态：${message}`, 'error');
    return;
  }
  const status = res.result.data.status;
  if (status === 'waiting' || status === 'working') {
    scheduleDingTalkPoll();
    return;
  }
  dingTalkWaiting = false;
  if (status === 'done') {
    if (res.result.data.dingtalk) dingTalk = res.result.data.dingtalk;
    renderDingTalk();
    setFeedback(dingtalkBindFeedback, dingTalk?.bound ? '钉钉绑定成功。' : '钉钉授权已完成，正在刷新资料…', 'ok');
    if (!dingTalk?.bound) void hydrateFromCloud(identitySeq);
    await ackDingTalkBindQuietly();
    return;
  }
  if (status === 'error') {
    renderDingTalk();
    setFeedback(dingtalkBindFeedback, res.result.data.error || '钉钉绑定失败，请重新尝试。', 'error');
    await ackDingTalkBindQuietly();
    return;
  }
  renderDingTalk();
}

async function resumeDingTalkBind(): Promise<void> {
  if (view !== 'member' || dingTalkWaiting) return;
  try {
    const res = await send({ kind: 'cloud.account.dingtalkBindStatus' });
    if (view !== 'member' || dingTalkWaiting) return;
    if (res.kind !== 'cloud.account.dingtalkBindStatus' || !res.result.ok) return;
    const status = res.result.data.status;
    if (status === 'waiting' || status === 'working') {
      dingTalkWaiting = true;
      renderDingTalk();
      scheduleDingTalkPoll();
    } else if (status === 'done') {
      if (res.result.data.dingtalk) dingTalk = res.result.data.dingtalk;
      renderDingTalk();
      setFeedback(dingtalkBindFeedback, dingTalk?.bound ? '钉钉绑定成功。' : '钉钉授权已完成，正在刷新资料…', 'ok');
      if (!dingTalk?.bound) void hydrateFromCloud(identitySeq);
      await ackDingTalkBindQuietly();
    } else if (status === 'error') {
      renderDingTalk();
      setFeedback(dingtalkBindFeedback, res.result.data.error || '钉钉绑定失败，请重新尝试。', 'error');
      await ackDingTalkBindQuietly();
    }
  } catch {
    // 状态恢复失败不阻塞资料页，用户仍可重新点击绑定。
  }
}

async function startDingTalkBindFlow(): Promise<void> {
  if (dingTalkBusy || dingTalkWaiting || !dingTalk?.enabled || dingTalk.bound) return;
  dingTalkBusy = true;
  renderDingTalk();
  setFeedback(dingtalkBindFeedback, '正在打开钉钉授权页…', 'info');
  let started = false;
  try {
    const res = await send({ kind: 'cloud.account.dingtalkBindStart' });
    if (res.kind !== 'cloud.account.dingtalkBindStart' || !res.result.ok) {
      const message = res && res.kind === 'cloud.account.dingtalkBindStart' && !res.result.ok
        ? res.result.error
        : '后台没有响应，请刷新页面后重试。';
      throw new Error(message);
    }
    if (view === 'member') {
      dingTalkWaiting = true;
      started = true;
    }
  } catch (error) {
    dingTalkBusy = false;
    if (view === 'member') {
      renderDingTalk();
      setFeedback(dingtalkBindFeedback, errorMessage(error, '发起钉钉绑定失败，请稍后重试。'), 'error');
    }
    return;
  }
  dingTalkBusy = false;
  if (!started) return;
  renderDingTalk();
  setFeedback(
    dingtalkBindFeedback,
    '已打开钉钉授权页，请在新标签页中完成授权。完成后会自动返回这里。',
    'info',
  );
  scheduleDingTalkPoll();
}

async function unbindDingTalkFlow(): Promise<void> {
  if (dingTalkBusy || dingTalkWaiting || !dingTalk?.bound) return;
  if (!window.confirm('解除钉钉绑定后，就不能再用钉钉扫码登录这个账号了（邮箱密码仍可用）。')) return;
  dingTalkBusy = true;
  renderDingTalk();
  setFeedback(dingtalkBindFeedback, '正在解除钉钉绑定…', 'info');
  try {
    const res = await send({ kind: 'cloud.account.dingtalkUnbind' });
    if (res.kind !== 'cloud.account.dingtalkUnbind' || !res.result.ok) {
      const message = res && res.kind === 'cloud.account.dingtalkUnbind' && !res.result.ok
        ? res.result.error
        : '后台没有响应，请刷新页面后重试。';
      throw new Error(message);
    }
    if (view === 'member') {
      dingTalk = res.result.data;
      setFeedback(dingtalkBindFeedback, '已解除钉钉绑定。', 'ok');
    }
  } catch (error) {
    if (view === 'member') {
      setFeedback(dingtalkBindFeedback, errorMessage(error, '解除钉钉绑定失败，请稍后重试。'), 'error');
    }
  } finally {
    dingTalkBusy = false;
    if (view === 'member') renderDingTalk();
  }
}

async function activateDingTalkFlow(): Promise<void> {
  if (dingTalkBusy || dingTalkWaiting || !dingTalk?.bound) return;
  dingTalkBusy = true;
  renderDingTalk();
  setFeedback(dingtalkBindFeedback, '正在确认钉钉通知激活…', 'info');
  try {
    const res = await send({ kind: 'cloud.account.dingtalkActivate' });
    if (res.kind !== 'cloud.account.dingtalkActivate' || !res.result.ok) {
      const message = res && res.kind === 'cloud.account.dingtalkActivate' && !res.result.ok
        ? res.result.error
        : '后台没有响应，请刷新页面后重试。';
      throw new Error(message);
    }
    if (view === 'member') {
      dingTalk = res.result.data;
      setFeedback(dingtalkBindFeedback, '钉钉通知已激活。', 'ok');
    }
  } catch (error) {
    if (view === 'member') {
      setFeedback(dingtalkBindFeedback, errorMessage(error, '激活钉钉通知失败，请稍后重试。'), 'error');
    }
  } finally {
    dingTalkBusy = false;
    if (view === 'member') renderDingTalk();
  }
}

function enterMemberView(next: CloudAccountProfile, loadCounts: boolean): void {
  profile = next;
  stopDingTalkPolling();
  dingTalkBusy = false;
  dingTalk = null;
  setFeedback(dingtalkBindFeedback, '', 'info');
  setAuthView('member');
  setMemberTab('profile');
  applySummary(next);
  applyProfileForm(next);
  resetSecurityForm();
  renderDingTalk();
  if (loadCounts) void loadScale();
  void resumeDingTalkBind();
  void refreshSiteAccessPrompt();
}

function enterGuestView(resetFields: boolean): void {
  profile = null;
  savedProfile = null;
  avatarChange = undefined;
  stopDingTalkPolling();
  dingTalkBusy = false;
  dingTalk = null;
  setFeedback(dingtalkBindFeedback, '', 'info');
  resetSiteAccessPrompt();
  setAuthView('guest');
  resetScale();
  if (resetFields) resetGuestFields();
  setAuthMode('login');
  void probeDingTalkLogin();
}

async function hydrateFromCloud(seq: number): Promise<void> {
  const res = await send({ kind: 'cloud.account.profile' });
  if (seq !== identitySeq || view !== 'member' || !profile) return;
  if (res.kind === 'cloud.account.profile' && res.result.ok) {
    const fresh = res.result.data;
    if (fresh.dingtalk) {
      dingTalk = fresh.dingtalk;
      renderDingTalk();
    }
    if (!profileBusy && !isProfileDirty()) {
      profile = fresh;
      applySummary(fresh);
      applyProfileForm(fresh);
    } else if (!profileBusy) {
      profile = { ...fresh, displayName: profile.displayName, avatar: profile.avatar };
    }
    return;
  }
  const message = res && res.kind === 'cloud.account.profile' && !res.result.ok
    ? res.result.error
    : '云端没有应答。';
  if (!accountNotice) showAccountNotice(`暂时无法刷新云端资料：${message}`);
}

async function reloadAuth(silent = false): Promise<void> {
  const seq = ++identitySeq;
  const previousView = view;
  showAccountNotice('');
  if (!silent) setAuthView('loading');
  let res: Awaited<ReturnType<typeof send>>;
  try {
    res = await send({ kind: 'cloud.state' });
  } catch (error) {
    if (seq !== identitySeq) return;
    authErrorTextEl.textContent = `取不到云端登录状态：${errorMessage(error, '后台未应答。')}`;
    setAuthView('error');
    return;
  }
  if (seq !== identitySeq) return;
  if (!res || res.kind !== 'cloud.state' || !res.result.ok) {
    authErrorTextEl.textContent = res && res.kind === 'cloud.state' && !res.result.ok
      ? `取不到云端登录状态：${res.result.error}`
      : '取不到云端登录状态：后台未应答。';
    setAuthView('error');
    return;
  }
  const data = res.result.data;
  if (!data.authorized) {
    enterGuestView(previousView === 'member');
    return;
  }
  enterMemberView({
    email: data.email,
    displayName: data.displayName,
    avatar: data.avatar,
    maxAvatarBytes: DEFAULT_AVATAR_MAX_BYTES,
  }, true);
  void hydrateFromCloud(seq);
}

function validateProfile(): HTMLInputElement | null {
  const value = displayNameInput.value.trim();
  const err = !value ? '显示名不能为空。' : Array.from(value).length > 60 ? '显示名不能超过 60 个字符。' : '';
  setFieldError(displayNameInput, displayNameErrorEl, err);
  return err ? displayNameInput : null;
}

async function saveProfile(event: SubmitEvent): Promise<void> {
  event.preventDefault();
  if (profileBusy || !savedProfile || !isProfileDirty()) return;
  setFieldError(avatarInput, avatarErrorEl, '');
  setFeedback(profileFeedbackEl, '', 'ok');
  const invalid = validateProfile();
  if (invalid) {
    invalid.focus();
    return;
  }
  profileBusy = true;
  profileSaveBtn.disabled = true;
  profileSaveBtn.textContent = '保存中…';
  try {
    const res = await send({
      kind: 'cloud.account.saveProfile',
      displayName: displayNameInput.value.trim(),
      ...(avatarChange === undefined ? {} : { avatar: avatarChange }),
    }, PROFILE_TIMEOUT_MS);
    if (res.kind !== 'cloud.account.saveProfile' || !res.result.ok) {
      const message = res && res.kind === 'cloud.account.saveProfile' && !res.result.ok
        ? res.result.error
        : '后台没有响应，请刷新页面后重试。';
      throw new Error(message);
    }
    profile = res.result.data;
    if (profile.dingtalk) {
      dingTalk = profile.dingtalk;
      renderDingTalk();
    }
    applySummary(profile);
    applyProfileForm(profile);
    setFeedback(profileFeedbackEl, '已保存', 'ok');
  } catch (error) {
    const message = errorMessage(error, '保存资料失败，请稍后重试。');
    if (message.includes('显示名')) {
      setFieldError(displayNameInput, displayNameErrorEl, message);
      displayNameInput.focus();
    } else if (message.includes('头像')) {
      setFieldError(avatarInput, avatarErrorEl, message);
    } else {
      setFeedback(profileFeedbackEl, message, 'error');
    }
  } finally {
    profileBusy = false;
    profileSaveBtn.textContent = '保存修改';
    updateProfileDirty();
  }
}

function restoreProfileForm(): void {
  if (!savedProfile) return;
  avatarChange = undefined;
  displayNameInput.value = savedProfile.displayName;
  setFieldError(displayNameInput, displayNameErrorEl, '');
  setFieldError(avatarInput, avatarErrorEl, '');
  setFeedback(profileFeedbackEl, '', 'ok');
  renderEditAvatar();
  updateProfileDirty();
}

function setAvatarError(message: string): void {
  avatarErrorEl.textContent = message;
  avatarErrorEl.hidden = !message;
}

async function chooseAvatarFile(): Promise<void> {
  const file = avatarInput.files?.[0];
  avatarInput.value = '';
  if (!file || !savedProfile) return;
  setFeedback(profileFeedbackEl, '', 'ok');
  const types = ['image/png', 'image/jpeg', 'image/webp'];
  if (!types.includes(file.type)) {
    setAvatarError('头像格式不支持，只支持 PNG / JPEG / WebP。');
    return;
  }
  const maxBytes = savedProfile.maxAvatarBytes || DEFAULT_AVATAR_MAX_BYTES;
  if (file.size > maxBytes) {
    setAvatarError(`头像太大，最大 ${formatAvatarLimit(maxBytes)}。`);
    return;
  }
  try {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
      reader.onerror = () => reject(new Error('读取头像失败，请重新选择。'));
      reader.readAsDataURL(file);
    });
    if (!dataUrl || !/^data:image\/(?:png|jpeg|webp);base64,/i.test(dataUrl)) {
      throw new Error('头像格式不支持，只支持 PNG / JPEG / WebP。');
    }
    if (!savedProfile) return;
    setAvatarError('');
    avatarChange = dataUrl;
    renderEditAvatar();
    updateProfileDirty();
    setFeedback(profileFeedbackEl, '有未保存的更改', 'ok');
  } catch (error) {
    setAvatarError(errorMessage(error, '读取头像失败，请重新选择。'));
  }
}

function removeAvatar(): void {
  if (!savedProfile) return;
  avatarChange = savedProfile.avatar ? null : undefined;
  if (avatarChange === null) setFeedback(profileFeedbackEl, '有未保存的更改', 'ok');
  renderEditAvatar();
  updateProfileDirty();
}

/* ============================== 已登录：账号安全 ============================== */

function validatePasswordChange(): HTMLInputElement | null {
  let first: HTMLInputElement | null = null;
  const fail = (input: HTMLInputElement, box: HTMLElement, message: string): void => {
    setFieldError(input, box, message);
    if (!first && message) first = input;
  };
  fail(oldPasswordInput, oldPasswordError, oldPasswordInput.value ? '' : '请输入原密码。');
  const next = newPasswordInput.value;
  fail(
    newPasswordInput,
    newPasswordError,
    !next
      ? '请设置新密码。'
      : next.length < 8
        ? '新密码至少 8 位。'
        : next.length > 128
          ? '新密码不能超过 128 位。'
          : '',
  );
  const confirm = confirmPasswordInput.value;
  fail(
    confirmPasswordInput,
    confirmPasswordError,
    !confirm ? '请再次输入新密码。' : confirm !== next ? '两次输入的新密码不一致。' : '',
  );
  return first;
}

async function submitPasswordChange(event: SubmitEvent): Promise<void> {
  event.preventDefault();
  if (passwordBusy) return;
  setFeedback(passwordFeedbackEl, '', 'ok');
  const invalid = validatePasswordChange();
  if (invalid) {
    invalid.focus();
    return;
  }
  passwordBusy = true;
  passwordSubmitBtn.disabled = true;
  passwordSubmitBtn.textContent = '更新中…';
  try {
    const res = await send({
      kind: 'cloud.account.password',
      oldPassword: oldPasswordInput.value,
      newPassword: newPasswordInput.value,
    });
    if (res.kind !== 'cloud.account.password' || !res.result.ok) {
      const message = res && res.kind === 'cloud.account.password' && !res.result.ok
        ? res.result.error
        : '后台没有响应，请刷新页面后重试。';
      throw new Error(message);
    }
    resetSecurityForm();
    setFeedback(passwordFeedbackEl, '密码已更新', 'ok');
  } catch (error) {
    const message = errorMessage(error, '密码更新失败，请稍后重试。');
    if (message.includes('原密码')) {
      setFieldError(oldPasswordInput, oldPasswordError, message);
      oldPasswordInput.focus();
    } else {
      setFeedback(passwordFeedbackEl, message, 'error');
    }
  } finally {
    passwordBusy = false;
    passwordSubmitBtn.disabled = false;
    passwordSubmitBtn.textContent = '更新密码';
  }
}

/* ============================== 退出登录 ============================== */

function openLogoutModal(): void {
  if (view !== 'member' || logoutBusy) return;
  lastFocusBeforeModal = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  logoutModal.hidden = false;
  document.body.classList.add('pf-modal-open');
  logoutCancelBtn.focus();
}

function closeLogoutModal(restoreFocus = true): void {
  if (logoutBusy) return;
  logoutModal.hidden = true;
  document.body.classList.remove('pf-modal-open');
  if (restoreFocus) lastFocusBeforeModal?.focus();
  lastFocusBeforeModal = null;
}

function trapLogoutFocus(event: KeyboardEvent): void {
  if (logoutModal.hidden) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    closeLogoutModal();
    return;
  }
  if (event.key !== 'Tab') return;
  const focusable = [logoutCloseBtn, logoutCancelBtn, logoutConfirmBtn].filter((b) => !b.disabled);
  if (!focusable.length) return;
  const first = focusable[0]!;
  const last = focusable[focusable.length - 1]!;
  const active = document.activeElement;
  if (event.shiftKey && (active === first || !logoutModal.contains(active))) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && (active === last || !logoutModal.contains(active))) {
    event.preventDefault();
    first.focus();
  }
}

async function confirmLogout(): Promise<void> {
  if (logoutBusy) return;
  logoutBusy = true;
  logoutConfirmBtn.disabled = true;
  logoutCancelBtn.disabled = true;
  logoutCloseBtn.disabled = true;
  logoutConfirmBtn.textContent = '退出中…';
  let result: { revoked: boolean; warning?: string } | null = null;
  let failure = '';
  try {
    const res = await send({ kind: 'cloud.account.logout' });
    if (res.kind !== 'cloud.account.logout' || !res.result.ok) {
      failure = res && res.kind === 'cloud.account.logout' && !res.result.ok
        ? res.result.error
        : '后台没有响应，请刷新页面后重试。';
    } else {
      result = res.result.data;
    }
  } catch (error) {
    failure = errorMessage(error, '退出失败，请稍后重试。');
  }
  logoutBusy = false;
  logoutModal.hidden = true;
  document.body.classList.remove('pf-modal-open');
  lastFocusBeforeModal = null;
  logoutConfirmBtn.disabled = false;
  logoutCancelBtn.disabled = false;
  logoutCloseBtn.disabled = false;
  logoutConfirmBtn.textContent = '退出登录';
  if (!result) {
    showAccountNotice(`退出失败：${failure}`);
    return;
  }
  resetGuestFields();
  resetSecurityForm();
  await reloadAuth(true);
  if (!result.revoked) {
    showAccountNotice(`本机登录状态已清除，但云端会话吊销未确认：${result.warning || '云端没有应答'} 请检查网络；再次登录即可恢复使用。`);
  }
}

/* ============================== 事件绑定 ============================== */

function bindEvents(): void {
  tabLoginBtn.addEventListener('click', () => setAuthMode('login'));
  tabRegisterBtn.addEventListener('click', () => setAuthMode('register'));
  tabProfileBtn.addEventListener('click', () => setMemberTab('profile'));
  tabSecurityBtn.addEventListener('click', () => setMemberTab('security'));
  authRetryBtn.addEventListener('click', () => void reloadAuth());
  loginPanel.addEventListener('submit', (event) => void submitLogin(event));
  registerPanel.addEventListener('submit', (event) => void submitRegister(event));
  resetPanel.addEventListener('submit', (event) => {
    if (!resetVerified) {
      event.preventDefault();
      void verifyResetCode();
      return;
    }
    void submitPasswordReset(event);
  });
  profilePanel.addEventListener('submit', (event) => void saveProfile(event));
  securityPanel.addEventListener('submit', (event) => void submitPasswordChange(event));
  sendCodeBtn.addEventListener('click', () => void requestRegisterCode());
  resetSendCodeBtn.addEventListener('click', () => void requestResetCode());
  resetVerifyBtn.addEventListener('click', () => void verifyResetCode());
  forgotBtn.addEventListener('click', () => {
    const email = normalizeEmail(loginEmailInput.value);
    if (email && !resetEmailInput.value) resetEmailInput.value = email;
    resetResetVerification();
    setAuthMode('reset');
    resetEmailInput.focus();
  });
  resetBackBtn.addEventListener('click', () => setAuthMode('login'));
  dingtalkLoginBtn.addEventListener('click', () => {
    if (authBusy || dingTalkQrOpen) return;
    setDingTalkQrVisible(true);
    void loadDingTalkQr();
  });
  dingtalkRefreshBtn.addEventListener('click', () => void loadDingTalkQr());
  dingtalkBackBtn.addEventListener('click', () => setAuthMode('login'));
  dingtalkBindBtn.addEventListener('click', () => void startDingTalkBindFlow());
  dingtalkUnbindBtn.addEventListener('click', () => void unbindDingTalkFlow());
  dingtalkActivateBtn.addEventListener('click', () => void activateDingTalkFlow());
  window.addEventListener('message', onDingTalkFrameMessage);

  for (const btn of passwordToggles) {
    btn.addEventListener('click', () => {
      const input = document.getElementById(btn.dataset.target ?? '') as HTMLInputElement | null;
      if (!input) return;
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.textContent = show ? '隐藏' : '显示';
      btn.setAttribute('aria-label', show ? '隐藏密码' : '显示密码');
      btn.setAttribute('aria-pressed', show ? 'true' : 'false');
    });
  }

  loginEmailInput.addEventListener('input', () => {
    setFieldError(loginEmailInput, loginEmailError, '');
    clearLoginFeedback();
  });
  loginPasswordInput.addEventListener('input', () => {
    setFieldError(loginPasswordInput, loginPasswordError, '');
    clearLoginFeedback();
  });
  registerEmailInput.addEventListener('input', () => {
    setFieldError(registerEmailInput, registerEmailError, '');
    clearRegisterFeedback();
    if (
      codeSentOnce &&
      normalizeEmail(registerEmailInput.value) !== codeSentFor
    ) {
      resetCodeFlow();
      setFieldError(registerCodeInput, registerCodeError, '');
    }
  });
  registerCodeInput.addEventListener('input', () => {
    const digits = registerCodeInput.value.replace(/\D/g, '').slice(0, 6);
    if (registerCodeInput.value !== digits) registerCodeInput.value = digits;
    setFieldError(registerCodeInput, registerCodeError, '');
    clearRegisterFeedback();
  });
  registerPasswordInput.addEventListener('input', () => {
    setFieldError(registerPasswordInput, registerPasswordError, '');
    clearRegisterFeedback();
  });
  registerConfirmInput.addEventListener('input', () => {
    setFieldError(registerConfirmInput, registerConfirmError, '');
    clearRegisterFeedback();
  });
  resetEmailInput.addEventListener('input', () => {
    setFieldError(resetEmailInput, resetEmailError, '');
    clearResetFeedback();
    if (resetCodeSentOnce && normalizeEmail(resetEmailInput.value) !== resetCodeSentFor) {
      resetResetCodeFlow();
      setFieldError(resetCodeInput, resetCodeError, '');
    }
  });
  resetCodeInput.addEventListener('input', () => {
    const digits = resetCodeInput.value.replace(/\D/g, '').slice(0, 6);
    if (resetCodeInput.value !== digits) resetCodeInput.value = digits;
    if (resetVerified) resetResetVerification();
    setFieldError(resetCodeInput, resetCodeError, '');
    clearResetFeedback();
  });
  resetPasswordInput.addEventListener('input', () => {
    setFieldError(resetPasswordInput, resetPasswordError, '');
    clearResetFeedback();
  });
  resetConfirmInput.addEventListener('input', () => {
    setFieldError(resetConfirmInput, resetConfirmError, '');
    clearResetFeedback();
  });

  displayNameInput.addEventListener('input', () => {
    setFieldError(displayNameInput, displayNameErrorEl, '');
    updateProfileDirty();
    if (isProfileDirty()) setFeedback(profileFeedbackEl, '有未保存的更改', 'ok');
    else {
      setFeedback(profileFeedbackEl, '', 'ok');
      renderEditAvatar();
    }
  });
  avatarChooseBtn.addEventListener('click', () => avatarInput.click());
  avatarInput.addEventListener('change', () => void chooseAvatarFile());
  avatarRemoveBtn.addEventListener('click', removeAvatar);
  profileResetBtn.addEventListener('click', restoreProfileForm);

  oldPasswordInput.addEventListener('input', () => {
    setFieldError(oldPasswordInput, oldPasswordError, '');
    setFeedback(passwordFeedbackEl, '', 'ok');
  });
  newPasswordInput.addEventListener('input', () => {
    setFieldError(newPasswordInput, newPasswordError, '');
    setFeedback(passwordFeedbackEl, '', 'ok');
  });
  confirmPasswordInput.addEventListener('input', () => {
    setFieldError(confirmPasswordInput, confirmPasswordError, '');
    setFeedback(passwordFeedbackEl, '', 'ok');
  });

  logoutBtn.addEventListener('click', openLogoutModal);
  siteAccessGrantBtn.addEventListener('click', () => void requestAllSiteAccess());
  siteAccessLaterBtn.addEventListener('click', () => {
    if (siteAccessBusy) return;
    siteAccessDismissed = true;
    siteAccessSeq += 1;
    siteAccessEl.hidden = true;
  });
  chrome.permissions.onAdded.addListener(() => {
    if (view === 'member') void refreshSiteAccessPrompt();
  });
  chrome.permissions.onRemoved.addListener(() => {
    if (view === 'member') void refreshSiteAccessPrompt();
  });
  logoutCloseBtn.addEventListener('click', () => closeLogoutModal());
  logoutCancelBtn.addEventListener('click', () => closeLogoutModal());
  logoutConfirmBtn.addEventListener('click', () => void confirmLogout());
  logoutModal.addEventListener('click', (event) => {
    if (event.target === logoutModal) closeLogoutModal();
  });
  document.addEventListener('keydown', trapLogoutFocus);

  for (const img of [memberAvatarImg, editAvatarImg]) {
    img.addEventListener('error', () => {
      img.hidden = true;
      const initial = img === memberAvatarImg ? memberInitialEl : editInitialEl;
      initial.hidden = false;
    });
  }

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local' || !changes[LOCAL_KEYS.cloudAuth]) return;
    if (authBusy || profileBusy || passwordBusy || logoutBusy) return;
    void reloadAuth(true);
  });
}

export interface AccountPanelHandle {
  refresh(): Promise<void>;
  isSignedIn(): boolean;
}

export function initAccountPanel(): AccountPanelHandle {
  bindEvents();
  void reloadAuth();
  return {
    refresh: () => reloadAuth(true),
    isSignedIn: () => view === 'member',
  };
}

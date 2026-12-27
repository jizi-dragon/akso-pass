// 个人中心里的管理员控制台：所有管理请求都由 background 代发，页面不接触云端令牌。
import { send } from '../send';

export const PROFILE_AUTH_VIEW_EVENT = 'pf-auth-view-change';

type AdminSection = 'users' | 'mail' | 'announcements' | 'feedback' | 'audit';
type AdminMethod = 'GET' | 'POST' | 'PATCH' | 'DELETE';
type FeedbackKind = 'info' | 'ok' | 'error';

interface AdminStats {
  users: number;
  activeUsers: number;
  disabledUsers: number;
  sessions: number;
  sites: number;
  accounts: number;
  boxes: number;
  dbBytes: number;
}

interface AdminUser {
  id: string;
  email: string;
  displayName: string;
  hasDisplayName: boolean;
  status: string;
  role: string;
  sites: number;
  accounts: number;
  sessions: number;
  createdAt: number;
  updatedAt: number;
}

interface AdminUsersResponse {
  count: number;
  now: number;
  users: AdminUser[];
}

interface MailEntry {
  email: string;
  sentAt: number;
  usedAt: number | null;
  attempts: number;
  expired: boolean;
}

interface MailLogResponse {
  count: number;
  retentionDays: number;
  entries: MailEntry[];
}

interface Announcement {
  id: string;
  weekStart: string;
  project: string;
  version: string;
  title: string;
  summary: string;
  items: string[];
  link: string;
  notifyStatus: string;
  notifyError?: string | null;
  publishedAt: number;
}

interface AnnouncementListResponse {
  count: number;
  entries: Announcement[];
}

interface AnnouncementReply {
  entry: Announcement;
  notify: { status: string; sent?: number; failed?: number; error?: string };
}

interface FeedbackEntry {
  id: string;
  body: string;
  status: string;
  createdAt: number;
  imageIds?: string[];
  user?: { id?: string; email?: string; displayName?: string };
  dingtalk?: { bound?: boolean; userId?: string; unionId?: string; activated?: boolean };
}

interface FeedbackListResponse {
  count: number;
  entries: FeedbackEntry[];
}

interface AuditEntry {
  actor: string;
  action: string;
  target: string;
  detail: string;
  ip: string;
  at: number;
}

interface AuditListResponse {
  audit: AuditEntry[];
  count: number;
}

interface AdminModalHandle {
  body: HTMLElement;
  close: () => void;
}

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`缺少元素 #${id}`);
  return node as T;
}

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (char) => HTML_ESCAPES[char] ?? char);
}

function errorText(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim()) return error.message;
  if (typeof error === 'string' && error.trim()) return error;
  return fallback;
}

function formatTime(value: unknown): string {
  const ms = Number(value);
  if (!Number.isFinite(ms) || ms <= 0) return '—';
  return new Date(ms).toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function formatBytes(value: unknown): string {
  const bytes = Math.max(0, Number(value) || 0);
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function setFeedback(box: HTMLElement, message: string, kind: FeedbackKind): void {
  box.textContent = message;
  box.classList.toggle('is-ok', kind === 'ok');
  box.classList.toggle('is-error', kind === 'error');
  box.hidden = !message;
}

function setButtonBusy(button: HTMLButtonElement, busy: boolean, normalText: string, busyText = ''): void {
  button.disabled = busy;
  button.textContent = busy ? busyText || normalText : normalText;
}

const navAdmin = el<HTMLAnchorElement>('pf-nav-admin');
const navProfile = el<HTMLAnchorElement>('pf-nav-profile');
const pageTitle = el<HTMLElement>('pf-page-title');
const memberTabs = el<HTMLElement>('pf-subtabs');
const tabProfileBtn = el<HTMLButtonElement>('pf-tab-profile');
const tabSecurityBtn = el<HTMLButtonElement>('pf-tab-security');
const adminPanel = el<HTMLElement>('pf-admin-panel');
const profilePanel = el<HTMLElement>('pf-profile-panel');
const securityPanel = el<HTMLElement>('pf-security-panel');
const refreshBtn = el<HTMLButtonElement>('pf-admin-refresh');
const noticeEl = el<HTMLElement>('pf-admin-notice');
const statsEl = el<HTMLElement>('pf-admin-stats');
const usersDescEl = el<HTMLElement>('pf-admin-users-desc');
const userSearchInput = el<HTMLInputElement>('pf-admin-user-search');
const userStatusSelect = el<HTMLSelectElement>('pf-admin-user-status');
const newUserBtn = el<HTMLButtonElement>('pf-admin-new-user');
const userRowsEl = el<HTMLTableSectionElement>('pf-admin-user-rows');
const usersEmptyEl = el<HTMLElement>('pf-admin-users-empty');
const mailDescEl = el<HTMLElement>('pf-admin-mail-desc');
const mailToInput = el<HTMLInputElement>('pf-admin-mail-to');
const mailTestBtn = el<HTMLButtonElement>('pf-admin-mail-test');
const mailFeedbackEl = el<HTMLElement>('pf-admin-mail-feedback');
const mailRowsEl = el<HTMLTableSectionElement>('pf-admin-mail-rows');
const mailEmptyEl = el<HTMLElement>('pf-admin-mail-empty');
const annForm = el<HTMLFormElement>('pf-admin-ann-form');
const annWeekInput = el<HTMLInputElement>('pf-admin-ann-week');
const annProjectSelect = el<HTMLSelectElement>('pf-admin-ann-project');
const annVersionInput = el<HTMLInputElement>('pf-admin-ann-version');
const annTitleInput = el<HTMLInputElement>('pf-admin-ann-title');
const annSummaryInput = el<HTMLTextAreaElement>('pf-admin-ann-summary');
const annItemsInput = el<HTMLTextAreaElement>('pf-admin-ann-items');
const annLinkInput = el<HTMLInputElement>('pf-admin-ann-link');
const annFeedbackEl = el<HTMLElement>('pf-admin-ann-feedback');
const annSubmitBtn = el<HTMLButtonElement>('pf-admin-ann-submit');
const annRowsEl = el<HTMLTableSectionElement>('pf-admin-ann-rows');
const annEmptyEl = el<HTMLElement>('pf-admin-ann-empty');
const feedbackListEl = el<HTMLElement>('pf-admin-feedback-list');
const auditRowsEl = el<HTMLTableSectionElement>('pf-admin-audit-rows');
const auditEmptyEl = el<HTMLElement>('pf-admin-audit-empty');
const sectionButtons = [...document.querySelectorAll<HTMLButtonElement>('.pf-admin-navbtn[data-admin-section]')];
const sectionEls: Record<AdminSection, HTMLElement> = {
  users: el<HTMLElement>('pf-admin-users'),
  mail: el<HTMLElement>('pf-admin-mail'),
  announcements: el<HTMLElement>('pf-admin-announcements'),
  feedback: el<HTMLElement>('pf-admin-feedback'),
  audit: el<HTMLElement>('pf-admin-audit'),
};

let adminAccessGeneration = 0;
let isAdminSession = false;
let currentSection: AdminSection = 'users';
let allUsers: AdminUser[] = [];
let feedbackEntries: FeedbackEntry[] = [];
let usersGeneration = 0;
let mailGeneration = 0;
let announcementsGeneration = 0;
let feedbackGeneration = 0;
let auditGeneration = 0;
let userMutationBusy = false;
let mailBusy = false;
let annSubmitting = false;
let activeModal: AdminModalHandle | null = null;
let modalSerial = 0;

async function adminRequest<T>(method: AdminMethod, path: string, body?: unknown): Promise<T> {
  const reply = await send({
    kind: 'cloud.admin.request',
    method,
    path,
    ...(body === undefined ? {} : { body }),
  });
  if (reply.kind !== 'cloud.admin.request') throw new Error('后台没有应答。');
  if (!reply.result.ok) throw new Error(reply.result.error || '管理端请求失败，请稍后重试。');
  return reply.result.data as T;
}

async function adminFeedbackImage(imageId: string): Promise<string> {
  const reply = await send({ kind: 'cloud.admin.feedbackImage', imageId });
  if (reply.kind !== 'cloud.admin.feedbackImage') throw new Error('后台没有应答。');
  if (!reply.result.ok) throw new Error(reply.result.error || '图片加载失败。');
  return reply.result.data.dataUrl;
}

function showNotice(message: string, kind: FeedbackKind = 'info'): void {
  setFeedback(noticeEl, message, kind);
}

function openAdminModal(title: string, description: string, onClose?: () => void): AdminModalHandle {
  activeModal?.close();
  const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const root = document.createElement('div');
  root.className = 'pf-modal-backdrop pf-admin-modal-backdrop';
  const modal = document.createElement('div');
  modal.className = 'pf-modal pf-admin-modal';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  const titleId = `pf-admin-dialog-title-${++modalSerial}`;
  modal.setAttribute('aria-labelledby', titleId);
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'pf-modal-close';
  closeBtn.setAttribute('aria-label', '关闭');
  closeBtn.textContent = '×';
  const heading = document.createElement('h3');
  heading.id = titleId;
  heading.textContent = title;
  modal.append(closeBtn, heading);
  if (description) {
    const desc = document.createElement('p');
    desc.className = 'pf-admin-dialog-desc';
    desc.textContent = description;
    modal.append(desc);
  }
  const body = document.createElement('div');
  modal.append(body);
  root.append(modal);
  document.body.append(root);

  const onKeydown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') close();
  };
  const handle: AdminModalHandle = {
    body,
    close: () => {
      if (!root.isConnected) return;
      root.remove();
      document.removeEventListener('keydown', onKeydown);
      if (activeModal === handle) activeModal = null;
      onClose?.();
      if (previousFocus?.isConnected) previousFocus.focus();
    },
  };
  closeBtn.addEventListener('click', handle.close);
  root.addEventListener('mousedown', (event) => {
    if (event.target === root) handle.close();
  });
  document.addEventListener('keydown', onKeydown);
  activeModal = handle;
  window.setTimeout(() => {
    modal.querySelector<HTMLElement>('input, select, textarea, button:not(.pf-modal-close)')?.focus();
  }, 0);
  return handle;
}

function dialogErrorBox(): HTMLElement {
  const box = document.createElement('p');
  box.className = 'pf-form-status pf-admin-dialog-error';
  box.setAttribute('role', 'alert');
  box.hidden = true;
  return box;
}

function showCredentialDialog(title: string, description: string, account: string, password: string, note: string): void {
  let passwordEl: HTMLElement | null = null;
  const dialog = openAdminModal(title, description, () => {
    if (passwordEl) passwordEl.textContent = '';
  });
  dialog.body.innerHTML = `
    <div class="pf-admin-secret"><span>登录邮箱</span><strong>${escapeHtml(account)}</strong></div>
    <div class="pf-admin-secret"><span>登录密码 · 只显示这一次</span><strong class="is-password" data-role="password">${escapeHtml(password)}</strong></div>
    ${note ? `<p class="pf-admin-dialog-note">${escapeHtml(note)}</p>` : ''}
    <p class="pf-form-status" data-role="copy-feedback" role="status" aria-live="polite" hidden></p>
    <div class="pf-admin-dialog-actions">
      <button class="pf-btn" type="button" data-role="copy">复制账号与密码</button>
      <button class="pf-btn pf-btn-primary" type="button" data-role="done">我已记下</button>
    </div>`;
  passwordEl = dialog.body.querySelector<HTMLElement>('[data-role="password"]');
  const copyBtn = dialog.body.querySelector<HTMLButtonElement>('[data-role="copy"]');
  const doneBtn = dialog.body.querySelector<HTMLButtonElement>('[data-role="done"]');
  const feedback = dialog.body.querySelector<HTMLElement>('[data-role="copy-feedback"]');
  const finish = (): void => {
    dialog.close();
  };
  copyBtn?.addEventListener('click', () => {
    void navigator.clipboard.writeText(`${account}\n${password}`).then(() => {
      if (copyBtn.isConnected) {
        copyBtn.textContent = '已复制';
        copyBtn.disabled = true;
      }
      if (feedback) setFeedback(feedback, '已复制到剪贴板。', 'ok');
    }).catch(() => {
      if (feedback) setFeedback(feedback, '复制失败，请手动选择密码并复制。', 'error');
    });
  });
  doneBtn?.addEventListener('click', finish);
}

function renderStats(stats: AdminStats): void {
  statsEl.innerHTML = `
    <div class="pf-admin-stat"><span class="pf-admin-stat-value">${escapeHtml(stats.users)}</span><span class="pf-admin-stat-label">用户 · 正常 ${escapeHtml(stats.activeUsers)} / 停用 ${escapeHtml(stats.disabledUsers)}</span></div>
    <div class="pf-admin-stat"><span class="pf-admin-stat-value">${escapeHtml(stats.sessions)}</span><span class="pf-admin-stat-label">活跃会话 · 跨所有设备</span></div>
    <div class="pf-admin-stat"><span class="pf-admin-stat-value">${escapeHtml(stats.sites)} / ${escapeHtml(stats.accounts)} / ${escapeHtml(stats.boxes)}</span><span class="pf-admin-stat-label">站点 / 账号 / 盒子</span></div>
    <div class="pf-admin-stat"><span class="pf-admin-stat-value">${escapeHtml(formatBytes(stats.dbBytes))}</span><span class="pf-admin-stat-label">数据库占用</span></div>`;
}

function renderUsers(): void {
  const query = userSearchInput.value.trim().toLowerCase();
  const status = userStatusSelect.value;
  const visible = allUsers.filter((user) => {
    if (status !== 'all' && user.status !== status) return false;
    if (!query) return true;
    return `${user.displayName} ${user.email}`.toLowerCase().includes(query);
  });
  usersEmptyEl.hidden = visible.length > 0;
  userRowsEl.innerHTML = visible.map((user) => {
    const active = user.status === 'active';
    const admin = user.role === 'admin';
    return `<tr>
      <td><div class="pf-admin-user"><strong>${escapeHtml(user.displayName)}</strong><span class="pf-admin-sub">${escapeHtml(user.email)}</span><span class="pf-admin-sub">注册于 ${escapeHtml(formatTime(user.createdAt))}</span></div></td>
      <td>${escapeHtml(user.sites)}</td>
      <td>${escapeHtml(user.accounts)}</td>
      <td>${escapeHtml(user.sessions)}</td>
      <td><span class="pf-admin-badge ${admin ? 'is-brand' : ''}">${admin ? '管理员' : '普通用户'}</span></td>
      <td><span class="pf-admin-badge ${active ? 'is-ok' : 'is-danger'}">${active ? '正常' : '已停用'}</span></td>
      <td><div class="pf-admin-actions">
        <button class="pf-admin-link" type="button" data-user-action="reset" data-user-id="${escapeHtml(user.id)}">重置密码</button>
        <button class="pf-admin-link" type="button" data-user-action="status" data-user-id="${escapeHtml(user.id)}">${active ? '停用' : '启用'}</button>
        <button class="pf-admin-link" type="button" data-user-action="role" data-user-id="${escapeHtml(user.id)}">${admin ? '设为普通用户' : '设为管理员'}</button>
        <button class="pf-admin-link" type="button" data-user-action="revoke" data-user-id="${escapeHtml(user.id)}">踢下线</button>
        <button class="pf-admin-link is-danger" type="button" data-user-action="delete" data-user-id="${escapeHtml(user.id)}">删除</button>
      </div></td>
    </tr>`;
  }).join('');
}

async function loadUsers(): Promise<void> {
  const generation = ++usersGeneration;
  usersDescEl.textContent = '正在加载用户…';
  try {
    const [stats, data] = await Promise.all([
      adminRequest<AdminStats>('GET', '/api/admin/stats'),
      adminRequest<AdminUsersResponse>('GET', '/api/admin/users'),
    ]);
    if (generation !== usersGeneration || !isAdminSession) return;
    allUsers = Array.isArray(data.users) ? data.users : [];
    renderStats(stats);
    usersDescEl.textContent = `共 ${data.count ?? allUsers.length} 个用户，数据彼此隔离；停用后该用户无法登录，删除会连同站点、账号、盒子与会话一起移除。`;
    renderUsers();
  } catch (error) {
    if (generation !== usersGeneration || !isAdminSession) return;
    usersDescEl.textContent = '用户列表加载失败。';
    showNotice(errorText(error, '加载用户失败，请稍后重试。'), 'error');
  }
}

function openNewUserDialog(): void {
  const dialog = openAdminModal(
    '新建用户',
    '直接创建登录账号，不发送邮件。初始密码只显示一次，请通过安全方式转交。',
  );
  dialog.body.innerHTML = `<form novalidate>
    <label class="pf-admin-field"><span>登录邮箱</span><input name="email" type="email" placeholder="someone@company.com" autocomplete="off" required /></label>
    <label class="pf-admin-field"><span>初始密码</span><input name="password" type="text" placeholder="至少 8 位" autocomplete="off" required maxlength="128" /><span class="pf-field-hint">明文显示以便转交；服务端只保存密码哈希。</span></label>
    <label class="pf-admin-field"><span>显示名（可省）</span><input name="displayName" type="text" placeholder="留空则使用邮箱前缀" maxlength="60" autocomplete="off" /></label>
    <label class="pf-admin-field"><span>状态</span><select name="status"><option value="active">正常（可以立即登录）</option><option value="disabled">停用（先冻结账号）</option></select></label>
    <div data-role="error-box"></div>
    <div class="pf-admin-dialog-actions"><button class="pf-btn" type="button" data-role="cancel">取消</button><button class="pf-btn pf-btn-primary" type="submit">创建</button></div>
  </form>`;
  const form = dialog.body.querySelector('form')!;
  const emailInput = form.querySelector<HTMLInputElement>('input[name="email"]')!;
  const passwordInput = form.querySelector<HTMLInputElement>('input[name="password"]')!;
  const nameInput = form.querySelector<HTMLInputElement>('input[name="displayName"]')!;
  const statusSelect = form.querySelector<HTMLSelectElement>('select[name="status"]')!;
  const submitBtn = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  const cancelBtn = form.querySelector<HTMLButtonElement>('[data-role="cancel"]')!;
  const errorSlot = form.querySelector<HTMLElement>('[data-role="error-box"]')!;
  const errorBox = dialogErrorBox();
  errorSlot.replaceWith(errorBox);
  let busy = false;
  cancelBtn.addEventListener('click', dialog.close);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (busy) return;
    const email = emailInput.value.trim();
    const password = passwordInput.value;
    const displayName = nameInput.value.trim();
    if (!email) {
      setFeedback(errorBox, '请填写登录邮箱。', 'error');
      emailInput.focus();
      return;
    }
    if (password.length < 8 || password.length > 128) {
      setFeedback(errorBox, '初始密码长度需为 8–128 位。', 'error');
      passwordInput.focus();
      return;
    }
    busy = true;
    setFeedback(errorBox, '', 'error');
    setButtonBusy(submitBtn, true, '创建', '创建中…');
    void (async () => {
      try {
        const body: Record<string, unknown> = { email, password, status: statusSelect.value };
        if (displayName) body.displayName = displayName;
        await adminRequest('POST', '/api/admin/users', body);
        dialog.close();
        showCredentialDialog(
          '用户已创建',
          `已创建 ${email} 的账号。初始密码只在这里显示一次，关闭后无法再次查看。`,
          email,
          password,
          '请立即复制或当面转交。该账号可直接登录，无需邮箱验证。',
        );
        showNotice(`已创建用户 ${email}。`, 'ok');
        await loadUsers();
      } catch (error) {
        if (errorBox.isConnected) setFeedback(errorBox, errorText(error, '创建用户失败，请稍后重试。'), 'error');
      } finally {
        busy = false;
        if (submitBtn.isConnected) setButtonBusy(submitBtn, false, '创建');
      }
    })();
  });
}

function openResetPasswordDialog(user: AdminUser): void {
  const dialog = openAdminModal(
    '重置登录密码',
    `为 ${user.email} 设置新的 Akso Cloud 登录密码。留空会由服务端生成随机 12 位密码，提交后只显示一次。`,
  );
  dialog.body.innerHTML = `<form novalidate>
    <label class="pf-admin-field"><span>新密码（留空则自动生成）</span><input name="newPassword" type="text" placeholder="留空随机生成，或输入 8–128 位" autocomplete="new-password" maxlength="128" /><span class="pf-field-hint">重置后该用户<b>所有设备</b>的会话立即失效；已有平台账号数据不受影响。</span></label>
    <div data-role="error-box"></div>
    <div class="pf-admin-dialog-actions"><button class="pf-btn" type="button" data-role="cancel">取消</button><button class="pf-btn pf-btn-primary" type="submit">重置密码</button></div>
  </form>`;
  const form = dialog.body.querySelector('form')!;
  const passwordInput = form.querySelector<HTMLInputElement>('input[name="newPassword"]')!;
  const submitBtn = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  const cancelBtn = form.querySelector<HTMLButtonElement>('[data-role="cancel"]')!;
  const errorSlot = form.querySelector<HTMLElement>('[data-role="error-box"]')!;
  const errorBox = dialogErrorBox();
  errorSlot.replaceWith(errorBox);
  let busy = false;
  cancelBtn.addEventListener('click', dialog.close);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (busy) return;
    const newPassword = passwordInput.value;
    if (newPassword && (newPassword.length < 8 || newPassword.length > 128)) {
      setFeedback(errorBox, '新密码长度需为 8–128 位，留空则由服务端随机生成。', 'error');
      passwordInput.focus();
      return;
    }
    busy = true;
    setFeedback(errorBox, '', 'error');
    setButtonBusy(submitBtn, true, '重置密码', '重置中…');
    void (async () => {
      try {
        const result = await adminRequest<{ newPassword: string; generated: boolean }>(
          'POST',
          `/api/admin/users/${encodeURIComponent(user.id)}/password`,
          newPassword ? { newPassword } : {},
        );
        dialog.close();
        showCredentialDialog(
          '密码已重置',
          `已重置 ${user.email} 的登录密码。新密码只在这里显示一次，关闭后无法再次查看。`,
          user.email,
          result.newPassword,
          result.generated ? '已生成随机 12 位密码。该用户的所有设备会话已失效。' : '该用户的所有设备会话已失效。',
        );
        showNotice(`已重置 ${user.email} 的登录密码，该用户的所有会话已失效。`, 'ok');
        await loadUsers();
      } catch (error) {
        if (errorBox.isConnected) setFeedback(errorBox, errorText(error, '重置密码失败，请稍后重试。'), 'error');
      } finally {
        busy = false;
        if (submitBtn.isConnected) setButtonBusy(submitBtn, false, '重置密码');
      }
    })();
  });
}

function openDeleteDialog(user: AdminUser): void {
  const dialog = openAdminModal(
    '删除用户',
    `将永久删除 ${user.email} 的 Akso Cloud 账号、站点、账号与盒子数据，并移除所有会话。这不可撤销。`,
  );
  dialog.body.innerHTML = `<div class="pf-admin-dialog-note">他的平台密码由独立密钥保护；删除后这些平台密码将永久无法解密。</div>
    <form novalidate>
      <label class="pf-admin-field"><span>请输入该用户的完整邮箱以确认</span><input name="confirmEmail" type="text" placeholder="${escapeHtml(user.email)}" autocomplete="off" spellcheck="false" /></label>
      <div data-role="error-box"></div>
      <div class="pf-admin-dialog-actions"><button class="pf-btn" type="button" data-role="cancel">取消</button><button class="pf-btn pf-btn-danger" type="submit" disabled>彻底删除</button></div>
    </form>`;
  const form = dialog.body.querySelector('form')!;
  const confirmInput = form.querySelector<HTMLInputElement>('input[name="confirmEmail"]')!;
  const submitBtn = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  const cancelBtn = form.querySelector<HTMLButtonElement>('[data-role="cancel"]')!;
  const errorSlot = form.querySelector<HTMLElement>('[data-role="error-box"]')!;
  const errorBox = dialogErrorBox();
  errorSlot.replaceWith(errorBox);
  let busy = false;
  cancelBtn.addEventListener('click', dialog.close);
  confirmInput.addEventListener('input', () => {
    if (!busy) submitBtn.disabled = confirmInput.value.trim() !== user.email;
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (busy || confirmInput.value.trim() !== user.email) return;
    busy = true;
    setFeedback(errorBox, '', 'error');
    submitBtn.disabled = true;
    submitBtn.textContent = '删除中…';
    void (async () => {
      try {
        await adminRequest('DELETE', `/api/admin/users/${encodeURIComponent(user.id)}`);
        dialog.close();
        showNotice(`已删除用户 ${user.email}。`, 'ok');
        await loadUsers();
      } catch (error) {
        busy = false;
        if (submitBtn.isConnected) {
          submitBtn.textContent = '彻底删除';
          submitBtn.disabled = confirmInput.value.trim() !== user.email;
        }
        if (errorBox.isConnected) setFeedback(errorBox, errorText(error, '删除用户失败，请稍后重试。'), 'error');
      }
    })();
  });
}

async function mutateUser(work: () => Promise<string>): Promise<void> {
  if (userMutationBusy) return;
  userMutationBusy = true;
  showNotice('', 'info');
  try {
    const message = await work();
    showNotice(message, 'ok');
    await loadUsers();
  } catch (error) {
    showNotice(errorText(error, '操作失败，请稍后重试。'), 'error');
  } finally {
    userMutationBusy = false;
  }
}

function handleUserAction(user: AdminUser, action: string): void {
  if (action === 'reset') {
    openResetPasswordDialog(user);
    return;
  }
  if (action === 'delete') {
    openDeleteDialog(user);
    return;
  }
  if (userMutationBusy) return;
  if (action === 'status') {
    const next = user.status === 'active' ? 'disabled' : 'active';
    const message = next === 'disabled'
      ? `确定停用用户 ${user.email}？停用后该用户将无法登录，已有数据保留。`
      : `确定重新启用用户 ${user.email}？`;
    if (!window.confirm(message)) return;
    void mutateUser(async () => {
      await adminRequest('POST', `/api/admin/users/${encodeURIComponent(user.id)}/status`, { status: next });
      return next === 'disabled' ? `已停用用户 ${user.email}。` : `已启用用户 ${user.email}。`;
    });
    return;
  }
  if (action === 'role') {
    const next = user.role === 'admin' ? 'user' : 'admin';
    const message = next === 'admin'
      ? `确定将 ${user.email} 设为管理员？对方可在扩展的「管理台」维护云端。`
      : `确定将管理员 ${user.email} 设为普通用户？对方将无法进入管理台。`;
    if (!window.confirm(message)) return;
    void mutateUser(async () => {
      await adminRequest('POST', `/api/admin/users/${encodeURIComponent(user.id)}/role`, { role: next });
      return next === 'admin' ? `已将 ${user.email} 设为管理员。` : `已将 ${user.email} 设为普通用户。`;
    });
    return;
  }
  if (action === 'revoke') {
    if (!window.confirm(`确定让 ${user.email} 的所有设备立即下线？`)) return;
    void mutateUser(async () => {
      const result = await adminRequest<{ revoked: number }>(
        'POST',
        `/api/admin/users/${encodeURIComponent(user.id)}/revoke-sessions`,
      );
      return `已让 ${user.email} 的 ${result.revoked ?? 0} 个会话下线。`;
    });
  }
}

async function loadMail(): Promise<void> {
  const generation = ++mailGeneration;
  mailDescEl.textContent = '正在加载发信记录…';
  try {
    const data = await adminRequest<MailLogResponse>('GET', '/api/admin/mail-log?limit=200');
    if (generation !== mailGeneration || !isAdminSession) return;
    const entries = Array.isArray(data.entries) ? data.entries : [];
    mailDescEl.textContent = `最近 ${entries.length} 条验证码发信记录（保留 ${data.retentionDays ?? '—'} 天）。邮件正文请到发信邮箱查看，这里不显示验证码。`;
    mailRowsEl.innerHTML = entries.map((entry) => {
      const used = entry.usedAt !== null && entry.usedAt !== undefined;
      const statusLabel = used ? '已使用' : entry.expired ? '已过期' : '有效';
      const statusClass = used ? 'is-brand' : entry.expired ? '' : 'is-ok';
      return `<tr><td>${escapeHtml(entry.email)}</td><td>${escapeHtml(formatTime(entry.sentAt))}</td><td><span class="pf-admin-badge ${statusClass}">${statusLabel}</span></td><td>${escapeHtml(entry.attempts)}</td></tr>`;
    }).join('');
    mailEmptyEl.hidden = entries.length > 0;
  } catch (error) {
    if (generation !== mailGeneration || !isAdminSession) return;
    mailDescEl.textContent = '发信记录加载失败。';
    showNotice(errorText(error, '加载发信记录失败，请稍后重试。'), 'error');
  }
}

function notifyLabel(status: string): string {
  return {
    sent: '已发送',
    partial: '部分发送',
    failed: '发送失败',
    skipped: '未发送',
  }[status] ?? status;
}

function notifyClass(status: string): string {
  return status === 'sent' ? 'is-ok' : status === 'failed' ? 'is-danger' : status === 'partial' ? 'is-warn' : '';
}

async function loadAnnouncements(): Promise<void> {
  const generation = ++announcementsGeneration;
  try {
    const data = await adminRequest<AnnouncementListResponse>('GET', '/api/admin/announcements');
    if (generation !== announcementsGeneration || !isAdminSession) return;
    const entries = Array.isArray(data.entries) ? data.entries : [];
    annRowsEl.innerHTML = entries.map((entry) => `<tr>
      <td class="pf-admin-mono">${escapeHtml(entry.weekStart)}</td>
      <td>${escapeHtml(entry.project)}</td>
      <td class="pf-admin-mono">${escapeHtml(entry.version || '—')}</td>
      <td>${escapeHtml(entry.title)}</td>
      <td><span class="pf-admin-badge ${notifyClass(entry.notifyStatus)}">${escapeHtml(notifyLabel(entry.notifyStatus))}</span></td>
      <td>${escapeHtml(formatTime(entry.publishedAt))}</td>
    </tr>`).join('');
    annEmptyEl.hidden = entries.length > 0;
  } catch (error) {
    if (generation !== announcementsGeneration || !isAdminSession) return;
    showNotice(errorText(error, '加载更新公告失败，请稍后重试。'), 'error');
  }
}

function feedbackDingTalkText(entry: FeedbackEntry): string {
  if (!entry.dingtalk?.bound) return '钉钉：未绑定';
  const activated = entry.dingtalk.activated ? '已激活' : '未激活';
  const userId = entry.dingtalk.userId ? ` · ${entry.dingtalk.userId}` : '';
  return `钉钉：已绑定 · ${activated}${userId}`;
}

function renderFeedback(): void {
  if (!feedbackEntries.length) {
    feedbackListEl.innerHTML = '<p class="pf-admin-empty">还没有反馈。</p>';
    return;
  }
  feedbackListEl.innerHTML = feedbackEntries.map((entry) => {
    const imageIds = Array.isArray(entry.imageIds) ? entry.imageIds : [];
    const open = entry.status === 'open';
    const name = entry.user?.displayName || '未知用户';
    const email = entry.user?.email || '—';
    return `<article class="pf-admin-feedback-card">
      <div class="pf-admin-feedback-head">
        <div class="pf-admin-feedback-user"><strong>${escapeHtml(name)}</strong><span class="pf-admin-sub">${escapeHtml(email)}</span></div>
        <span class="pf-admin-badge ${open ? 'is-warn' : 'is-ok'}">${open ? '未解决' : '已解决'}</span>
      </div>
      <p class="pf-admin-feedback-body">${escapeHtml(entry.body)}</p>
      <p class="pf-admin-feedback-meta"><span>提交于 ${escapeHtml(formatTime(entry.createdAt))}</span><span>${escapeHtml(feedbackDingTalkText(entry))}</span></p>
      ${imageIds.length ? `<div class="pf-admin-feedback-images">${imageIds.map((id) => `<button class="pf-admin-feedback-image" type="button" data-feedback-image-id="${escapeHtml(id)}" aria-label="查看反馈图片"><img alt="反馈图片" hidden /></button>`).join('')}</div>` : ''}
      <div class="pf-admin-feedback-actions"><button class="pf-admin-link${open ? '' : ' is-danger'}" type="button" data-feedback-action="${escapeHtml(entry.id)}">${open ? '标记为已解决' : '重新打开'}</button></div>
    </article>`;
  }).join('');
}

async function hydrateFeedbackImages(generation: number): Promise<void> {
  const buttons = [...feedbackListEl.querySelectorAll<HTMLButtonElement>('[data-feedback-image-id]')];
  for (const button of buttons) {
    if (generation !== feedbackGeneration || !isAdminSession) return;
    const imageId = button.dataset.feedbackImageId;
    const img = button.querySelector('img');
    if (!imageId || !img) continue;
    try {
      const dataUrl = await adminFeedbackImage(imageId);
      if (generation !== feedbackGeneration || !button.isConnected) continue;
      img.src = dataUrl;
      img.hidden = false;
    } catch {
      if (generation === feedbackGeneration && button.isConnected) {
        const error = document.createElement('span');
        error.className = 'pf-admin-feedback-image-error';
        error.textContent = '图片不可用';
        button.replaceWith(error);
      }
    }
  }
}

async function loadFeedback(): Promise<void> {
  const generation = ++feedbackGeneration;
  feedbackListEl.innerHTML = '<p class="pf-admin-empty">正在加载反馈…</p>';
  try {
    const data = await adminRequest<FeedbackListResponse>('GET', '/api/admin/feedback');
    if (generation !== feedbackGeneration || !isAdminSession) return;
    feedbackEntries = Array.isArray(data.entries) ? data.entries : [];
    renderFeedback();
    void hydrateFeedbackImages(generation);
  } catch (error) {
    if (generation !== feedbackGeneration || !isAdminSession) return;
    feedbackEntries = [];
    feedbackListEl.innerHTML = '<p class="pf-admin-empty">问题反馈加载失败。</p>';
    showNotice(errorText(error, '加载问题反馈失败，请稍后重试。'), 'error');
  }
}

function openFeedbackImage(dataUrl: string): void {
  const dialog = openAdminModal('反馈图片', '');
  const preview = document.createElement('div');
  preview.className = 'pf-admin-image-preview';
  const image = document.createElement('img');
  image.alt = '反馈图片';
  image.src = dataUrl;
  preview.append(image);
  dialog.body.append(preview);
  const actions = document.createElement('div');
  actions.className = 'pf-admin-dialog-actions';
  const done = document.createElement('button');
  done.type = 'button';
  done.className = 'pf-btn';
  done.textContent = '关闭';
  done.addEventListener('click', dialog.close);
  actions.append(done);
  dialog.body.append(actions);
}

async function changeFeedbackStatus(entryId: string, button: HTMLButtonElement): Promise<void> {
  const entry = feedbackEntries.find((item) => item.id === entryId);
  if (!entry || button.disabled) return;
  const next = entry.status === 'open' ? 'resolved' : 'open';
  button.disabled = true;
  try {
    await adminRequest('POST', `/api/admin/feedback/${encodeURIComponent(entryId)}/status`, { status: next });
    showNotice(next === 'resolved' ? '反馈已标记为已解决。' : '反馈已重新打开。', 'ok');
    await loadFeedback();
  } catch (error) {
    if (button.isConnected) button.disabled = false;
    showNotice(errorText(error, '更新反馈状态失败，请稍后重试。'), 'error');
  }
}

async function loadAudit(): Promise<void> {
  const generation = ++auditGeneration;
  try {
    const data = await adminRequest<AuditListResponse>('GET', '/api/admin/audit?limit=100');
    if (generation !== auditGeneration || !isAdminSession) return;
    const entries = Array.isArray(data.audit) ? data.audit : [];
    auditRowsEl.innerHTML = entries.map((entry) => `<tr>
      <td>${escapeHtml(formatTime(entry.at))}</td>
      <td>${escapeHtml(entry.actor)}</td>
      <td class="pf-admin-mono">${escapeHtml(entry.action)}</td>
      <td class="pf-admin-mono">${escapeHtml(entry.target || '—')}</td>
      <td>${escapeHtml(entry.detail || '—')}</td>
    </tr>`).join('');
    auditEmptyEl.hidden = entries.length > 0;
  } catch (error) {
    if (generation !== auditGeneration || !isAdminSession) return;
    showNotice(errorText(error, '加载审计记录失败，请稍后重试。'), 'error');
  }
}

function syncSectionUi(): void {
  for (const button of sectionButtons) {
    const active = button.dataset.adminSection === currentSection;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-selected', active ? 'true' : 'false');
  }
  for (const key of Object.keys(sectionEls) as AdminSection[]) {
    sectionEls[key].hidden = key !== currentSection;
  }
}

function loadCurrentSection(): Promise<void> {
  switch (currentSection) {
    case 'users': return loadUsers();
    case 'mail': return loadMail();
    case 'announcements': return loadAnnouncements();
    case 'feedback': return loadFeedback();
    case 'audit': return loadAudit();
  }
}

function selectSection(next: AdminSection): void {
  if (!isAdminSession) return;
  currentSection = next;
  syncSectionUi();
  showNotice('');
  void loadCurrentSection();
}

function openAdminTab(): void {
  if (!isAdminSession || !adminPanel.hidden) return;
  navAdmin.classList.add('is-active');
  navAdmin.setAttribute('aria-current', 'page');
  navProfile.classList.remove('is-active');
  navProfile.removeAttribute('aria-current');
  tabProfileBtn.classList.remove('is-active');
  tabProfileBtn.setAttribute('aria-selected', 'false');
  tabSecurityBtn.classList.remove('is-active');
  tabSecurityBtn.setAttribute('aria-selected', 'false');
  memberTabs.hidden = true;
  profilePanel.hidden = true;
  securityPanel.hidden = true;
  adminPanel.hidden = false;
  pageTitle.textContent = '管理台';
  document.title = '管理台 · Akso Pass';
  showNotice('');
  void loadCurrentSection();
}

function leaveAdminTab(): void {
  if (adminPanel.hidden) return;
  adminPanel.hidden = true;
  memberTabs.hidden = false;
  navAdmin.classList.remove('is-active');
  navAdmin.removeAttribute('aria-current');
  navProfile.classList.add('is-active');
  navProfile.setAttribute('aria-current', 'page');
  pageTitle.textContent = '个人中心';
  document.title = '个人中心 · Akso Pass';
}

function resetAdminView(): void {
  adminAccessGeneration += 1;
  isAdminSession = false;
  usersGeneration += 1;
  mailGeneration += 1;
  announcementsGeneration += 1;
  feedbackGeneration += 1;
  auditGeneration += 1;
  activeModal?.close();
  navAdmin.hidden = true;
  navAdmin.classList.remove('is-active');
  navAdmin.removeAttribute('aria-current');
  navProfile.classList.add('is-active');
  navProfile.setAttribute('aria-current', 'page');
  memberTabs.hidden = false;
  pageTitle.textContent = '个人中心';
  document.title = '个人中心 · Akso Pass';
  adminPanel.hidden = true;
  allUsers = [];
  feedbackEntries = [];
  statsEl.innerHTML = '';
  userRowsEl.innerHTML = '';
  mailRowsEl.innerHTML = '';
  annRowsEl.innerHTML = '';
  feedbackListEl.innerHTML = '';
  auditRowsEl.innerHTML = '';
  usersEmptyEl.hidden = true;
  mailEmptyEl.hidden = true;
  annEmptyEl.hidden = true;
  auditEmptyEl.hidden = true;
  annForm.reset();
  mailToInput.value = '';
  userSearchInput.value = '';
  userStatusSelect.value = 'all';
  setFeedback(mailFeedbackEl, '', 'info');
  setFeedback(annFeedbackEl, '', 'info');
  showNotice('');
  currentSection = 'users';
  syncSectionUi();
}

async function checkAdminAccess(): Promise<void> {
  const generation = ++adminAccessGeneration;
  isAdminSession = false;
  navAdmin.hidden = true;
  adminPanel.hidden = true;
  try {
    const reply = await send({ kind: 'cloud.admin.access' });
    if (generation !== adminAccessGeneration) return;
    const allowed = reply.kind === 'cloud.admin.access' && reply.result.ok && reply.result.data.admin;
    if (!allowed) return;
    isAdminSession = true;
    navAdmin.hidden = false;
    if (new URLSearchParams(window.location.search).get('view') === 'admin') openAdminTab();
  } catch {
    // 无法确认管理员身份时保持入口隐藏；普通用户不需要看到额外报错。
  }
}

function bindEvents(): void {
  navAdmin.addEventListener('click', (event) => {
    event.preventDefault();
    openAdminTab();
  });
  tabProfileBtn.addEventListener('click', leaveAdminTab);
  tabSecurityBtn.addEventListener('click', leaveAdminTab);
  for (const button of sectionButtons) {
    button.addEventListener('click', () => {
      const next = button.dataset.adminSection;
      if (next === 'users' || next === 'mail' || next === 'announcements' || next === 'feedback' || next === 'audit') {
        selectSection(next);
      }
    });
  }
  refreshBtn.addEventListener('click', () => {
    if (!isAdminSession) return;
    showNotice('');
    void loadCurrentSection();
  });
  userSearchInput.addEventListener('input', renderUsers);
  userStatusSelect.addEventListener('change', renderUsers);
  userRowsEl.addEventListener('click', (event) => {
    const target = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-user-action]');
    if (!target) return;
    const user = allUsers.find((item) => item.id === target.dataset.userId);
    if (user) handleUserAction(user, target.dataset.userAction ?? '');
  });
  newUserBtn.addEventListener('click', openNewUserDialog);
  mailTestBtn.addEventListener('click', () => {
    if (mailBusy) return;
    mailBusy = true;
    setFeedback(mailFeedbackEl, '', 'info');
    mailTestBtn.disabled = true;
    mailTestBtn.textContent = '发送中…';
    const to = mailToInput.value.trim();
    void (async () => {
      try {
        const result = await adminRequest<{ sentTo: string; server: string }>(
          'POST',
          '/api/admin/mail-test',
          to ? { to } : {},
        );
        setFeedback(mailFeedbackEl, `测试邮件已发送至 ${result.sentTo}（${result.server}）。`, 'ok');
        mailToInput.value = '';
      } catch (error) {
        setFeedback(mailFeedbackEl, errorText(error, '发送测试邮件失败，请稍后重试。'), 'error');
      } finally {
        mailBusy = false;
        mailTestBtn.disabled = false;
        mailTestBtn.textContent = '发测试邮件';
      }
    })();
  });
  annForm.addEventListener('submit', (event) => {
    event.preventDefault();
    if (annSubmitting) return;
    const weekStart = annWeekInput.value.trim();
    const version = annVersionInput.value.trim();
    const title = annTitleInput.value.trim();
    const summary = annSummaryInput.value.trim();
    const items = annItemsInput.value.split(/\r?\n/).map((item) => item.trim()).filter(Boolean);
    const link = annLinkInput.value.trim();
    if (!weekStart) {
      setFeedback(annFeedbackEl, '请选择周起始日期（必须是周一）。', 'error');
      annWeekInput.focus();
      return;
    }
    if (title.length < 2) {
      setFeedback(annFeedbackEl, '请填写标题（至少 2 个字符）。', 'error');
      annTitleInput.focus();
      return;
    }
    if (items.length < 1 || items.length > 12) {
      setFeedback(annFeedbackEl, '更新内容需为 1–12 条，每行一条。', 'error');
      annItemsInput.focus();
      return;
    }
    if (link && !/^https?:\/\//i.test(link)) {
      setFeedback(annFeedbackEl, '链接需以 http:// 或 https:// 开头。', 'error');
      annLinkInput.focus();
      return;
    }
    annSubmitting = true;
    setFeedback(annFeedbackEl, '', 'info');
    annSubmitBtn.disabled = true;
    annSubmitBtn.textContent = '发布中…';
    void (async () => {
      try {
        const result = await adminRequest<AnnouncementReply>('POST', '/api/admin/announcements', {
          weekStart,
          project: annProjectSelect.value,
          version,
          title,
          summary,
          items,
          link,
        });
        const label = notifyLabel(result.notify?.status || result.entry?.notifyStatus || 'skipped');
        const notice = `已发布「${result.entry?.title || title}」，钉钉通知：${label}${result.notify?.error ? `（${result.notify.error}）` : ''}。`;
        setFeedback(annFeedbackEl, notice, 'ok');
        showNotice(notice, 'ok');
        annForm.reset();
        await loadAnnouncements();
      } catch (error) {
        setFeedback(annFeedbackEl, errorText(error, '发布公告失败，请稍后重试。'), 'error');
      } finally {
        annSubmitting = false;
        annSubmitBtn.disabled = false;
        annSubmitBtn.textContent = '发布并通知';
      }
    })();
  });
  feedbackListEl.addEventListener('click', (event) => {
    const target = event.target as HTMLElement;
    const imageButton = target.closest<HTMLButtonElement>('button[data-feedback-image-id]');
    if (imageButton) {
      const src = imageButton.querySelector('img')?.src;
      if (src) openFeedbackImage(src);
      return;
    }
    const actionButton = target.closest<HTMLButtonElement>('button[data-feedback-action]');
    if (actionButton) void changeFeedbackStatus(actionButton.dataset.feedbackAction ?? '', actionButton);
  });
  window.addEventListener(PROFILE_AUTH_VIEW_EVENT, (event) => {
    const detail = (event as CustomEvent<string>).detail;
    if (detail === 'member') {
      resetAdminView();
      void checkAdminAccess();
    } else {
      resetAdminView();
    }
  });
}

export function initAdminPanel(): void {
  bindEvents();
  syncSectionUi();
}

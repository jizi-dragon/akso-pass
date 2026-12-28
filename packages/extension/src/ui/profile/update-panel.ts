// 个人中心 · 软件更新：检查云端清单、下载已授权的短时 ZIP、校验并写入用户选择的扩展目录。
// 目录选择必须在点击手势中同步发起；下载、校验和写盘都在页面里完成，后台只负责清单、状态和短时 URL。
import { EXT_VERSION, LOCAL_KEYS } from '../../shared/constants';
import { extensionsPageText } from '../../shared/browser-env';
import {
  applyUpdateState,
  formatBytes,
  isNewerVersion,
  type UpdateRelease,
  type UpdateState,
} from '../../shared/update-logic';
import { verifyUpdatePackage } from '../../shared/update-package';
import { readZip } from '../../shared/zip';
import { send } from '../send';
import {
  applyUpdateFiles,
  assertDirectoryMatchesRuntime,
  ensureDirectoryPermission,
  forgetDirectory,
  listRuntimeFiles,
  loadRememberedDirectory,
  pickInstallDirectory,
  rememberDirectory,
} from './update-directory';

type Phase = 'loading' | 'idle' | 'picking' | 'checking' | 'downloading' | 'verifying' | 'writing' | 'ready' | 'reloading';
type ProgressStage = 'download' | 'verify' | 'write' | 'reload';
type FeedbackKind = '' | 'error' | 'ok';

const PROGRESS_STAGES: ProgressStage[] = ['download', 'verify', 'write', 'reload'];
const DOWNLOAD_PROGRESS_END = 0.70;
const VERIFY_PROGRESS_END = 0.82;

export interface UpdatePanelOptions {
  isSignedIn(): boolean;
}

export interface UpdatePanelHandle {
  refresh(): Promise<void>;
}

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`缺少元素 #${id}`);
  return node as T;
}

function pad(value: number, width = 2): string {
  return String(value).padStart(width, '0');
}

function fmtCheckedAt(timestamp: number): string {
  const date = new Date(timestamp);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function parsePublishedAt(value: string): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function truncateNotes(notes: string): string {
  const text = notes.trim();
  return text.length > 600 ? `${text.slice(0, 600)}…` : text;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function progressStageOf(phase: Phase): ProgressStage | null {
  if (phase === 'downloading') return 'download';
  if (phase === 'verifying') return 'verify';
  if (phase === 'writing') return 'write';
  if (phase === 'ready' || phase === 'reloading') return 'reload';
  return null;
}

function progressLabelOf(phase: Phase): string {
  if (phase === 'downloading') return '正在下载更新包';
  if (phase === 'verifying') return '正在校验更新包';
  if (phase === 'writing') return '正在写入更新文件';
  if (phase === 'ready') return '更新已写入，等待重新加载';
  if (phase === 'reloading') return '正在重新加载扩展';
  return '';
}

function progressPercent(progress: number): number {
  return Math.round(Math.max(0, Math.min(1, progress)) * 100);
}

/** 下载到内存中的 ZIP；读取流时汇报进度，并拒绝超过清单大小的响应。 */
async function downloadZip(
  url: string,
  expectedBytes: number,
  onProgress: (received: number) => void,
): Promise<Uint8Array> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 120_000);
  try {
    let response: Response;
    try {
      response = await fetch(url, { cache: 'no-store', signal: controller.signal });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw new Error('下载更新包超时，请重试');
      }
      throw new Error(`下载更新包失败：${errorMessage(error)}`);
    }
    if (!response.ok) throw new Error(`下载更新包失败（HTTP ${response.status}）`);

    const reader = response.body?.getReader();
    if (!reader) {
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.byteLength > expectedBytes) throw new Error('更新包大小与云端清单不符，已取消更新');
      onProgress(bytes.byteLength);
      return bytes;
    }

    const chunks: Uint8Array[] = [];
    let received = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      received += value.byteLength;
      if (received > expectedBytes) {
        await reader.cancel();
        throw new Error('更新包大小与云端清单不符，已取消更新');
      }
      chunks.push(value);
      onProgress(received);
    }
    const zip = new Uint8Array(received);
    let offset = 0;
    for (const chunk of chunks) {
      zip.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return zip;
  } finally {
    window.clearTimeout(timeout);
  }
}

export function initUpdatePanel(options: UpdatePanelOptions): UpdatePanelHandle {
  const currentEl = el('pf-update-current');
  const checkBtn = el<HTMLButtonElement>('pf-update-check');
  const statusEl = el('pf-update-status');
  const metaEl = el('pf-update-meta');
  const installBtn = el<HTMLButtonElement>('pf-update-install');
  const notesEl = el('pf-update-notes');
  const progressEl = el('pf-update-progress');
  const progressLabelEl = el('pf-update-progress-label');
  const progressPercentEl = el('pf-update-progress-percent');
  const progressBarEl = el('pf-update-bar');
  const barFillEl = el('pf-update-bar-fill');
  const progressStepEls = Array.from(
    el('pf-update-progress-steps').querySelectorAll<HTMLElement>('[data-update-step]'),
  );
  const progressTextEl = el('pf-update-progress-text');
  const feedbackEl = el('pf-update-feedback');
  const restartModal = el('pf-update-restart-modal');
  restartModal.setAttribute('aria-labelledby', 'pf-update-restart-title');
  restartModal.setAttribute('aria-describedby', 'pf-update-restart-desc');
  const restartCloseBtn = el<HTMLButtonElement>('pf-update-restart-close');
  const restartLaterBtn = el<HTMLButtonElement>('pf-update-restart-later');
  const restartConfirmBtn = el<HTMLButtonElement>('pf-update-restart-confirm');

  let state: UpdateState | null = null;
  let phase: Phase = 'loading';
  let progress = 0;
  let progressText = '';
  let feedback = '';
  let feedbackKind: FeedbackKind = '';
  let rememberedHandle: FileSystemDirectoryHandle | null = null;
  let restoringPermission = false;
  let handleEpoch = 0;
  let lastFocusBeforeRestartModal: HTMLElement | null = null;
  // 读取状态的请求和后台自动检查可能同时完成：以最后到达的 storage 变化为准，避免旧响应盖掉新版本。
  let stateRevision = 0;

  currentEl.textContent = `当前 v${EXT_VERSION}`;

  // 记住的目录句柄只负责“上次选了哪”；读写权限在点击「下载并更新」时申请/恢复（浏览器要求手势）。
  void loadRememberedDirectory().then((handle) => {
    if (!handle || handleEpoch !== 0) return;
    rememberedHandle = handle;
  }).catch(() => { /* 目录记忆不可用时每次重新选择即可 */ });

  function setFeedback(text: string, kind: FeedbackKind = ''): void {
    feedback = text;
    feedbackKind = kind;
  }

  function hasNewerRelease(release: UpdateRelease | null): release is UpdateRelease {
    return release !== null && isNewerVersion(release.version, EXT_VERSION);
  }

  function statusOf(release: UpdateRelease | null): string {
    if (phase === 'loading') return '正在读取更新状态…';
    if (phase === 'picking') return restoringPermission ? '正在恢复安装目录访问权限…' : '请选择 Akso Pass 安装文件夹';
    if (phase === 'checking') return '正在检查最新版本…';
    if (phase === 'downloading') return `正在下载 v${release?.version ?? ''}…`;
    if (phase === 'verifying') return '正在校验更新包…';
    if (phase === 'writing') return '正在写入更新文件…';
    if (phase === 'ready') return '更新已写入，等待重新加载';
    if (phase === 'reloading') return '更新已写入，正在重新加载扩展…';
    if (hasNewerRelease(release)) return `发现新版本 v${release.version}`;
    if (state?.error) return '检查更新失败';
    if (state?.checkedAt) return '当前已是最新版本';
    return '尚未检查更新';
  }

  function metaOf(release: UpdateRelease | null): string {
    if (phase === 'picking') {
      return restoringPermission
        ? '已记住上次的安装目录；若浏览器弹出确认，请选择「允许」（可选「始终允许」），无需重新选择目录。'
        : '在系统窗口里选择当前正在使用的解压目录（根目录里能看到 manifest.json）。';
    }
    if (phase === 'checking') return '正在连接 Akso Cloud 更新服务。';
    if (phase === 'downloading' && release) {
      return `新版本 v${release.version} · 安装包 ${formatBytes(release.zipBytes)} · 正在从 Akso Cloud 下载。`;
    }
    if (phase === 'verifying') return '正在核对 SHA-256、版本号与包内入口文件。';
    if (phase === 'writing') return '正在按安全顺序替换文件；最后才写入 manifest.json 与 background.js。';
    if (phase === 'ready' && release) {
      return `v${release.version} 已写入安装目录。重新加载扩展后，请刷新已打开的 Akso 业务页面。`;
    }
    if (phase === 'reloading') return '正在让浏览器重新加载扩展；账号与数据会保留。';
    if (!state) return '';
    if (hasNewerRelease(release)) {
      const parts = [`当前 v${EXT_VERSION}`, `新包 ${formatBytes(release.zipBytes)}`];
      const published = parsePublishedAt(release.publishedAt);
      if (published) parts.push(`发布于 ${published}`);
      if (state.error) parts.push(`上次检查失败：${state.error}`);
      return parts.join(' · ');
    }
    if (state.error) return state.error;
    if (state.checkedAt) return `当前 v${EXT_VERSION} · 检查于 ${fmtCheckedAt(state.checkedAt)}`;
    return '会自动定期检查，也可以现在手动检查。';
  }

  function render(): void {
    const release = state?.release ?? null;
    const newer = hasNewerRelease(release);
    const working = phase === 'picking' || phase === 'checking' || phase === 'downloading'
      || phase === 'verifying' || phase === 'writing' || phase === 'ready' || phase === 'reloading';
    const activeStage = progressStageOf(phase);

    statusEl.textContent = statusOf(release);
    metaEl.textContent = metaOf(release);

    checkBtn.disabled = phase === 'loading' || working;
    checkBtn.textContent = phase === 'checking'
      ? '检查中…'
      : state?.error && !newer && phase === 'idle' ? '重试检查' : '检查更新';

    installBtn.hidden = !newer;
    installBtn.disabled = phase !== 'idle' && phase !== 'ready';
    installBtn.textContent = phase === 'picking'
      ? (restoringPermission ? '恢复授权…' : '选择文件夹…')
      : phase === 'downloading'
        ? '下载中…'
        : phase === 'verifying'
          ? '校验中…'
          : phase === 'writing'
            ? '写入中…'
            : phase === 'ready'
              ? '重新加载扩展…'
              : phase === 'reloading'
                ? '正在重新加载…'
                : '下载并更新';

    notesEl.hidden = !(newer && release.notes.trim());
    notesEl.textContent = newer ? `更新说明：${truncateNotes(release.notes)}` : '';

    progressEl.hidden = activeStage === null;
    const percent = progressPercent(progress);
    const label = progressLabelOf(phase);
    progressLabelEl.textContent = label;
    progressPercentEl.textContent = `${percent}%`;
    progressBarEl.setAttribute('aria-valuenow', String(percent));
    progressBarEl.setAttribute('aria-valuetext', `${label}，${percent}%`);
    barFillEl.style.width = `${percent}%`;
    progressStepEls.forEach((stepEl, index) => {
      const activeIndex = activeStage ? PROGRESS_STAGES.indexOf(activeStage) : -1;
      const done = index < activeIndex;
      const active = index === activeIndex;
      stepEl.classList.toggle('is-done', done);
      stepEl.classList.toggle('is-active', active);
      if (active) stepEl.setAttribute('aria-current', 'step');
      else stepEl.removeAttribute('aria-current');
      const markEl = stepEl.querySelector<HTMLElement>('.pf-update-step-mark');
      if (markEl) markEl.textContent = done ? '✓' : String(index + 1);
    });
    progressTextEl.textContent = progressText;

    feedbackEl.hidden = !feedback;
    feedbackEl.textContent = feedback;
    feedbackEl.classList.toggle('is-error', feedbackKind === 'error');
    feedbackEl.classList.toggle('is-ok', feedbackKind === 'ok');
  }

  async function refresh(): Promise<void> {
    if (phase !== 'loading' && phase !== 'idle') return;
    const seenRevision = stateRevision;
    phase = 'loading';
    render();
    try {
      const response = await send({ kind: 'update.state' }, 20_000);
      if (response.kind !== 'update.state' || !response.result.ok) {
        const detail = response.kind === 'update.state' && !response.result.ok ? response.result.error : '';
        throw new Error(detail || '后台未返回更新状态');
      }
      if (stateRevision === seenRevision) state = response.result.data;
    } catch (error) {
      setFeedback(`读取更新状态失败：${errorMessage(error)}`, 'error');
    } finally {
      phase = 'idle';
      render();
    }
  }

  async function check(): Promise<void> {
    if (phase !== 'idle') return;
    phase = 'checking';
    setFeedback('');
    render();
    try {
      const response = await send({ kind: 'update.check', force: true }, 20_000);
      if (response.kind !== 'update.check' || !response.result.ok) {
        const detail = response.kind === 'update.check' && !response.result.ok ? response.result.error : '';
        throw new Error(detail || '后台未返回检查结果');
      }
      state = response.result.data;
      if (state.error) setFeedback(state.error, 'error');
    } catch (error) {
      setFeedback(`检查更新失败：${errorMessage(error)}`, 'error');
    } finally {
      phase = 'idle';
      render();
    }
  }

  function openRestartModal(): void {
    if (phase !== 'ready' || !restartModal.hidden) return;
    const focused = document.activeElement;
    lastFocusBeforeRestartModal = focused instanceof HTMLElement && focused !== document.body ? focused : installBtn;
    restartModal.hidden = false;
    document.body.classList.add('pf-modal-open');
    restartLaterBtn.focus();
  }

  function hideRestartModal(restoreFocus = true): void {
    if (restartModal.hidden) return;
    restartModal.hidden = true;
    document.body.classList.remove('pf-modal-open');
    if (restoreFocus) lastFocusBeforeRestartModal?.focus();
    lastFocusBeforeRestartModal = null;
  }

  function trapRestartFocus(event: KeyboardEvent): void {
    if (restartModal.hidden) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      hideRestartModal();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = [restartCloseBtn, restartLaterBtn, restartConfirmBtn].filter((button) => !button.disabled);
    if (!focusable.length) return;
    const first = focusable[0]!;
    const last = focusable[focusable.length - 1]!;
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !restartModal.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || !restartModal.contains(active))) {
      event.preventDefault();
      first.focus();
    }
  }

  function requestReload(): void {
    if (phase !== 'ready') return;
    hideRestartModal(false);
    phase = 'reloading';
    setFeedback('');
    progressText = '正在重新加载扩展，请稍候…';
    render();
    // 让“正在重新加载”的状态先绘制出来；随后由浏览器重载扩展，页面会随上下文一起刷新。
    window.setTimeout(() => {
      try {
        chrome.runtime.reload();
      } catch (error) {
        phase = 'ready';
        progressText = '更新文件已写入。重新加载扩展后，新版本才会生效。';
        setFeedback(
          `无法自动重新加载扩展：${errorMessage(error)}。请打开 ${extensionsPageText()}，在 Akso Pass 卡片上点击「重新加载」，然后刷新已打开的业务页面。`,
          'error',
        );
        render();
      }
    }, 350);
  }

  async function install(): Promise<void> {
    if (phase !== 'idle') return;
    const release = state?.release ?? null;
    if (!hasNewerRelease(release)) return;
    if (!options.isSignedIn()) {
      setFeedback('请先在上方登录 Akso Cloud 账号，再下载更新。', 'error');
      render();
      const email = document.getElementById('pf-login-email');
      email?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      email?.focus();
      return;
    }

    // 目录授权/选择必须在点击手势的同步调用链里最先发起；此前不能等任何网络请求。
    phase = 'picking';
    restoringPermission = false;
    setFeedback('');
    progress = 0;
    progressText = '';
    render();
    let handle: FileSystemDirectoryHandle | null = null;
    let reused = false;
    let permissionDeclined = false;
    try {
      if (rememberedHandle) {
        // 已记住目录：先在点击手势里恢复读写权限（浏览器可能弹出「允许/始终允许」确认）。
        // 允许后直接复用，不再弹目录选择器；拒绝或失败再回退到选择器。
        restoringPermission = true;
        render();
        const granted = await ensureDirectoryPermission(rememberedHandle, true);
        restoringPermission = false;
        if (granted) {
          handle = rememberedHandle;
          reused = true;
        } else {
          permissionDeclined = true;
        }
      }
      if (!handle) {
        render();
        handle = await pickInstallDirectory();
      }
    } catch (error) {
      restoringPermission = false;
      setFeedback(errorMessage(error), 'error');
      phase = 'idle';
      render();
      return;
    }
    if (!handle) {
      if (permissionDeclined) {
        setFeedback('已记住的安装目录没有获得读写权限，已取消更新。请重新点击「下载并更新」并在浏览器提示中允许，或重新选择目录。', 'error');
      }
      phase = 'idle';
      render();
      return;
    }

    try {
      if (!(await ensureDirectoryPermission(handle, true))) {
        throw new Error('没有所选文件夹的读写权限，无法更新。请重新选择 Akso Pass 的安装文件夹。');
      }
      try {
        await assertDirectoryMatchesRuntime(handle);
      } catch (error) {
        if (!reused) throw error;
        // 记住的目录已经被移走或换成了别的版本：作废这条记忆，让用户重新选当前目录。
        handleEpoch += 1;
        rememberedHandle = null;
        await forgetDirectory().catch(() => { /* 记忆库不可用不影响重新选择 */ });
        handle = await pickInstallDirectory();
        if (!handle) {
          phase = 'idle';
          render();
          return;
        }
        reused = false;
        if (!(await ensureDirectoryPermission(handle, true))) {
          throw new Error('没有所选文件夹的读写权限，无法更新。请重新选择 Akso Pass 的安装文件夹。');
        }
        await assertDirectoryMatchesRuntime(handle);
      }
      if (!reused) {
        handleEpoch += 1;
        rememberedHandle = handle;
        try {
          await rememberDirectory(handle);
        } catch {
          // 目录记忆只用于下次减少选择；失败不阻止本次更新。
        }
      }

      phase = 'downloading';
      progress = 0;
      progressText = '正在获取更新包下载地址…';
      render();
      // 云端清单可能在页面检查之后被重新发布；下载前强制回查，避免用旧大小/SHA 校验新 ZIP。
      const freshRes = await send({ kind: 'update.check', force: true }, 20_000);
      if (freshRes.kind !== 'update.check' || !freshRes.result.ok) {
        const detail = freshRes.kind === 'update.check' && !freshRes.result.ok ? freshRes.result.error : '';
        throw new Error(detail || '无法刷新云端更新清单，已取消更新');
      }
      const freshState = freshRes.result.data;
      stateRevision += 1;
      state = freshState;
      const freshRelease = freshState.release ?? null;
      if (!hasNewerRelease(freshRelease)) {
        phase = 'idle';
        progressText = '';
        setFeedback('当前已是最新版本，无需更新。', 'ok');
        render();
        return;
      }
      if (
        freshRelease.version !== release.version
        || freshRelease.zipSha256 !== release.zipSha256
        || freshRelease.zipBytes !== release.zipBytes
      ) {
        throw new Error('云端更新包已更新，已刷新版本信息，请再次点击「下载并更新」');
      }
      const infoRes = await send({ kind: 'update.resolveDownload' }, 20_000);
      if (infoRes.kind !== 'update.resolveDownload' || !infoRes.result.ok) {
        const detail = infoRes.kind === 'update.resolveDownload' && !infoRes.result.ok ? infoRes.result.error : '';
        throw new Error(detail || '后台未返回更新包下载地址');
      }
      const info = infoRes.result.data;
      if (info.version !== freshRelease.version || info.zipSha256 !== freshRelease.zipSha256 || info.zipBytes !== freshRelease.zipBytes) {
        throw new Error('更新包下载信息与云端清单不一致，已取消更新');
      }

      let lastPaint = 0;
      const zip = await downloadZip(info.url, freshRelease.zipBytes, (received) => {
        const fraction = Math.max(0, Math.min(1, received / freshRelease.zipBytes));
        progress = fraction * DOWNLOAD_PROGRESS_END;
        const now = performance.now();
        if (now - lastPaint >= 80 || received === freshRelease.zipBytes) {
          lastPaint = now;
          progressText = `正在下载 akso-pass-${freshRelease.version}.zip：${formatBytes(received)} / ${formatBytes(freshRelease.zipBytes)}`;
          render();
        }
      });

      phase = 'verifying';
      progress = DOWNLOAD_PROGRESS_END;
      progressText = '正在解包并读取更新包…';
      render();
      const files = await readZip(zip);
      progress = 0.76;
      progressText = `已解包 ${files.size} 个文件，正在核对 SHA-256 与入口文件…`;
      render();
      const verified = await verifyUpdatePackage(zip, files, freshRelease);
      const oldFiles = await listRuntimeFiles();
      progress = VERIFY_PROGRESS_END;
      progressText = '更新包校验通过，准备写入安装目录…';
      render();

      phase = 'writing';
      progressText = `正在写入 ${verified.files.size} 个文件…`;
      render();
      const applied = await applyUpdateFiles(handle, verified.files, oldFiles, (done, total) => {
        const fraction = total > 0 ? Math.max(0, Math.min(1, done / total)) : 1;
        progress = VERIFY_PROGRESS_END + (1 - VERIFY_PROGRESS_END) * fraction;
        progressText = `正在更新安装目录：${done} / ${total} 项`;
        render();
      });

      phase = 'ready';
      progress = 1;
      progressText = `已写入 ${applied.written} 个文件并清理 ${applied.removed} 个旧文件。请完成重新加载。`;
      setFeedback('');
      render();
      openRestartModal();
    } catch (error) {
      phase = 'idle';
      progressText = '';
      setFeedback(`更新未完成：${errorMessage(error)}`, 'error');
      render();
    }
  }

  checkBtn.addEventListener('click', () => { void check(); });
  installBtn.addEventListener('click', () => {
    if (phase === 'ready') openRestartModal();
    else void install();
  });
  restartCloseBtn.addEventListener('click', () => hideRestartModal());
  restartLaterBtn.addEventListener('click', () => hideRestartModal());
  restartConfirmBtn.addEventListener('click', () => requestReload());
  restartModal.addEventListener('click', (event) => {
    if (event.target === restartModal) hideRestartModal();
  });
  document.addEventListener('keydown', trapRestartFocus);

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local' || !changes[LOCAL_KEYS.updateState]) return;
    if (phase !== 'idle' && phase !== 'loading') return;
    stateRevision += 1;
    state = applyUpdateState(changes[LOCAL_KEYS.updateState].newValue, EXT_VERSION);
    render();
  });

  render();
  void refresh();
  return { refresh };
}

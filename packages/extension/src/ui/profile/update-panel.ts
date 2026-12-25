// 个人中心 · 软件更新：检查云端清单、下载已授权的短时 ZIP、校验并写入用户选择的扩展目录。
// 目录选择必须在点击手势中同步发起；下载、校验和写盘都在页面里完成，后台只负责清单、状态和短时 URL。
import { EXT_VERSION, LOCAL_KEYS } from '../../shared/constants';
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

type Phase = 'loading' | 'idle' | 'picking' | 'checking' | 'downloading' | 'verifying' | 'writing' | 'reloading';
type FeedbackKind = '' | 'error' | 'ok';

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
  const barFillEl = el('pf-update-bar-fill');
  const progressTextEl = el('pf-update-progress-text');
  const feedbackEl = el('pf-update-feedback');

  let state: UpdateState | null = null;
  let phase: Phase = 'loading';
  let progress = 0;
  let progressText = '';
  let feedback = '';
  let feedbackKind: FeedbackKind = '';
  let rememberedHandle: FileSystemDirectoryHandle | null = null;
  let rememberedReady = false;
  let handleEpoch = 0;
  // 读取状态的请求和后台自动检查可能同时完成：以最后到达的 storage 变化为准，避免旧响应盖掉新版本。
  let stateRevision = 0;

  currentEl.textContent = `当前 v${EXT_VERSION}`;

  // 只复用已明确授予读写权限的目录句柄；没授权就走文件选择器，不在点击后弹权限窗。
  void loadRememberedDirectory().then(async (handle) => {
    if (!handle || handleEpoch !== 0) return;
    const ready = await ensureDirectoryPermission(handle, false);
    if (handleEpoch !== 0) return;
    rememberedHandle = handle;
    rememberedReady = ready;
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
    if (phase === 'picking') return '请选择 Akso Pass 安装文件夹';
    if (phase === 'checking') return '正在检查最新版本…';
    if (phase === 'downloading') return `正在下载 v${release?.version ?? ''}…`;
    if (phase === 'verifying') return '正在校验更新包…';
    if (phase === 'writing') return '正在写入更新文件…';
    if (phase === 'reloading') return '更新已写入，正在重新加载扩展…';
    if (hasNewerRelease(release)) return `发现新版本 v${release.version}`;
    if (state?.error) return '检查更新失败';
    if (state?.checkedAt) return '当前已是最新版本';
    return '尚未检查更新';
  }

  function metaOf(release: UpdateRelease | null): string {
    if (phase === 'picking') return '在系统窗口里选择当前正在使用的解压目录（根目录里能看到 manifest.json）。';
    if (phase === 'checking') return '正在连接 Akso Cloud 更新服务。';
    if (phase === 'downloading' && release) {
      return `v${release.version} · 新包 ${formatBytes(release.zipBytes)} · 已完成 ${Math.round(progress * 100)}%`;
    }
    if (phase === 'verifying') return '正在核对 SHA-256、版本号与包内入口文件。';
    if (phase === 'writing') return '按安全顺序写入文件；最后才替换 manifest.json 与 background.js。';
    if (phase === 'reloading') return '扩展重新加载后，会自动切换到新版本。';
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
      || phase === 'verifying' || phase === 'writing' || phase === 'reloading';

    statusEl.textContent = statusOf(release);
    metaEl.textContent = metaOf(release);

    checkBtn.disabled = phase === 'loading' || working;
    checkBtn.textContent = phase === 'checking'
      ? '检查中…'
      : state?.error && !newer && phase === 'idle' ? '重试检查' : '检查更新';

    installBtn.hidden = !newer;
    installBtn.disabled = phase !== 'idle';
    installBtn.textContent = phase === 'picking'
      ? '选择文件夹…'
      : phase === 'downloading'
        ? '下载中…'
        : phase === 'verifying'
          ? '校验中…'
          : phase === 'writing'
            ? '写入中…'
            : phase === 'reloading'
              ? '正在重新加载…'
              : '下载并更新';

    notesEl.hidden = !(newer && release.notes.trim());
    notesEl.textContent = newer ? `更新说明：${truncateNotes(release.notes)}` : '';

    progressEl.hidden = !(phase === 'downloading' || phase === 'verifying' || phase === 'writing' || phase === 'reloading');
    barFillEl.style.width = `${Math.round(Math.max(0, Math.min(1, progress)) * 100)}%`;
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

    // 目录选择必须在点击手势的同步调用链里最先发起；此前不能等任何网络请求。
    phase = 'picking';
    setFeedback('');
    progress = 0;
    progressText = '';
    render();
    let handle: FileSystemDirectoryHandle | null;
    let reused = false;
    try {
      if (rememberedReady && rememberedHandle) {
        handle = rememberedHandle;
        reused = true;
      } else {
        handle = await pickInstallDirectory();
      }
    } catch (error) {
      setFeedback(errorMessage(error), 'error');
      phase = 'idle';
      render();
      return;
    }
    if (!handle) {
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
        rememberedReady = false;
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
        rememberedReady = true;
        try {
          await rememberDirectory(handle);
        } catch {
          // 目录记忆只用于下次减少选择；失败不阻止本次更新。
        }
      }

      phase = 'downloading';
      progress = 0;
      progressText = '正在准备下载…';
      render();
      const infoRes = await send({ kind: 'update.resolveDownload' }, 20_000);
      if (infoRes.kind !== 'update.resolveDownload' || !infoRes.result.ok) {
        const detail = infoRes.kind === 'update.resolveDownload' && !infoRes.result.ok ? infoRes.result.error : '';
        throw new Error(detail || '后台未返回更新包下载地址');
      }
      const info = infoRes.result.data;
      if (info.version !== release.version || info.zipSha256 !== release.zipSha256 || info.zipBytes !== release.zipBytes) {
        throw new Error('更新包下载信息与云端清单不一致，已取消更新');
      }

      let lastPaint = 0;
      const zip = await downloadZip(info.url, release.zipBytes, (received) => {
        progress = Math.max(0, Math.min(1, received / release.zipBytes));
        const now = performance.now();
        if (now - lastPaint >= 80 || received === release.zipBytes) {
          lastPaint = now;
          progressText = `正在下载 akso-pass-${release.version}.zip：${formatBytes(received)} / ${formatBytes(release.zipBytes)}`;
          render();
        }
      });

      phase = 'verifying';
      progress = 1;
      progressText = '正在校验更新包…';
      render();
      const files = await readZip(zip);
      const verified = await verifyUpdatePackage(zip, files, release);
      const oldFiles = await listRuntimeFiles();

      phase = 'writing';
      progressText = `正在写入 ${verified.files.size} 个文件…`;
      render();
      const applied = await applyUpdateFiles(handle, verified.files, oldFiles);

      phase = 'reloading';
      progress = 1;
      progressText = `已写入 ${applied.written} 个文件并清理 ${applied.removed} 个旧文件。正在重新加载扩展…`;
      setFeedback('');
      render();
      window.setTimeout(() => {
        try {
          chrome.runtime.reload();
        } catch (error) {
          phase = 'idle';
          setFeedback(`更新文件已写入，但自动重新加载失败：${errorMessage(error)}。请在扩展管理页手动点「重新加载」。`, 'error');
          render();
        }
      }, 600);
    } catch (error) {
      phase = 'idle';
      progressText = '';
      setFeedback(`更新未完成：${errorMessage(error)}`, 'error');
      render();
    }
  }

  checkBtn.addEventListener('click', () => { void check(); });
  installBtn.addEventListener('click', () => { void install(); });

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

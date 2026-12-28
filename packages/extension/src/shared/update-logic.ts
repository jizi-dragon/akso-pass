// 自更新纯逻辑：云端清单解析、版本比较与更新状态归一化。
// 不碰 chrome.*，验证脚本可以直接用假 fetch 驱动同一份代码。

export const CLOUD_ORIGIN = 'https://www.dragonrain.top';
export const UPDATE_FEED_URL = `${CLOUD_ORIGIN}/downloads/akso-pass/latest.json`;
export const UPDATE_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
export const UPDATE_ALARM = 'akso-pass-update-check';

export interface UpdateRelease {
  version: string;
  tag: string;
  name: string;
  releaseUrl: string;
  zipUrl: string;
  zipSha256: string;
  zipBytes: number;
  publishedAt: string;
  notes: string;
}

export interface UpdateState {
  /** 永远取当前运行版本，不信任持久化里的旧值。 */
  currentVersion: string;
  release: UpdateRelease | null;
  checkedAt: number | null;
  error: string | null;
}

interface Semver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
}

const SEMVER_RE = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/i;
const SHA256_RE = /^[a-f0-9]{64}$/i;

function parseSemver(raw: unknown): Semver | null {
  if (typeof raw !== 'string') return null;
  const match = SEMVER_RE.exec(raw.trim());
  if (!match) return null;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  if (![major, minor, patch].every(Number.isSafeInteger)) return null;
  return { major, minor, patch, prerelease: match[4] ? match[4].split('.') : [] };
}

export function normalizeVersion(raw: unknown): string | null {
  const parsed = parseSemver(raw);
  if (!parsed) return null;
  const base = `${parsed.major}.${parsed.minor}.${parsed.patch}`;
  return parsed.prerelease.length ? `${base}-${parsed.prerelease.join('.')}` : base;
}

export function compareVersions(a: string, b: string): number {
  const left = parseSemver(a);
  const right = parseSemver(b);
  if (!left || !right) {
    if (!left && !right) return 0;
    return left ? 1 : -1;
  }
  for (const key of ['major', 'minor', 'patch'] as const) {
    if (left[key] !== right[key]) return left[key] > right[key] ? 1 : -1;
  }
  if (!left.prerelease.length || !right.prerelease.length) {
    if (left.prerelease.length === right.prerelease.length) return 0;
    return left.prerelease.length ? -1 : 1;
  }
  const length = Math.max(left.prerelease.length, right.prerelease.length);
  for (let i = 0; i < length; i += 1) {
    const l = left.prerelease[i];
    const r = right.prerelease[i];
    if (l === undefined) return -1;
    if (r === undefined) return 1;
    if (l === r) continue;
    const ln = /^\d+$/.test(l);
    const rn = /^\d+$/.test(r);
    if (ln && rn) return Number(l) > Number(r) ? 1 : -1;
    if (ln !== rn) return ln ? -1 : 1;
    return l > r ? 1 : -1;
  }
  return 0;
}

export function isNewerVersion(latest: string | null | undefined, current: string): boolean {
  if (typeof latest !== 'string' || !parseSemver(latest) || !parseSemver(current)) return false;
  return compareVersions(latest, current) > 0;
}

function httpsUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const url = new URL(raw.trim());
    return url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

/** 4.10.3 起云端不再提供下载页；旧清单里仍指向 /download 的链接回退到更新包直链。 */
function usableReleaseUrl(raw: unknown, fallback: string): string {
  const url = httpsUrl(raw);
  if (!url) return fallback;
  const parsed = new URL(url);
  if (parsed.origin === CLOUD_ORIGIN && parsed.pathname.replace(/\/+$/, '') === '/download') return fallback;
  return url;
}

/** 云端清单既要能显示版本，也必须带齐可验证的更新包信息，否则不视为可安装更新。 */
export function parseReleasePayload(raw: unknown): UpdateRelease | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const value = raw as Record<string, unknown>;
  if (value.format !== undefined && value.format !== 'akso-pass-latest') return null;
  const version = normalizeVersion(value.version) ?? normalizeVersion(value.tag) ?? normalizeVersion(value.tag_name);
  if (!version) return null;
  const zipUrl = httpsUrl(value.zipUrl);
  if (!zipUrl || typeof value.zipSha256 !== 'string' || !SHA256_RE.test(value.zipSha256)) return null;
  if (typeof value.zipBytes !== 'number' || !Number.isSafeInteger(value.zipBytes) || value.zipBytes <= 0) return null;
  const releaseUrl = usableReleaseUrl(value.releaseUrl, usableReleaseUrl(value.html_url, zipUrl));
  return {
    version,
    tag: typeof value.tag === 'string' && value.tag ? value.tag : `v${version}`,
    name: typeof value.name === 'string' && value.name ? value.name : `Akso Pass ${version}`,
    releaseUrl,
    zipUrl,
    zipSha256: value.zipSha256.toLowerCase(),
    zipBytes: value.zipBytes,
    publishedAt: typeof value.publishedAt === 'string' ? value.publishedAt : '',
    notes: typeof value.notes === 'string' ? value.notes : '',
  };
}

export function emptyUpdateState(currentVersion: string): UpdateState {
  return { currentVersion, release: null, checkedAt: null, error: null };
}

/** storage 里的旧结构（含 4.9.17 的提醒状态）一律视为“尚未检查”，不能污染新状态。 */
export function applyUpdateState(raw: unknown, currentVersion: string): UpdateState {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return emptyUpdateState(currentVersion);
  const value = raw as Record<string, unknown>;
  const release = value.release && typeof value.release === 'object' ? parseReleasePayload(value.release) : null;
  const checkedAt = typeof value.checkedAt === 'number' && Number.isFinite(value.checkedAt) && value.checkedAt > 0
    ? value.checkedAt
    : null;
  const error = typeof value.error === 'string' && value.error ? value.error : null;
  return { currentVersion, release, checkedAt, error };
}

export function shouldAutoCheck(checkedAt: number | null, now: number): boolean {
  if (checkedAt === null) return true;
  if (checkedAt > now) return false;
  return now - checkedAt >= UPDATE_CHECK_INTERVAL_MS;
}

export function updateFileName(version: string): string {
  return `akso-pass-${normalizeVersion(version) ?? version}.zip`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as unknown as BufferSource);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

// 更新提醒的纯逻辑

export const UPDATE_REPO = 'jizi-dragon/akso-pass'
export const UPDATE_FEED_URL = 'https://www.dragonrain.top/downloads/akso-pass/latest.json'
export const UPDATE_RELEASES_URL = `https://github.com/${UPDATE_REPO}/releases/latest`

/** 两次自动检查之间的最小间隔（浏览器启动/定时器都会走这里）。 */
export const UPDATE_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000

export interface UpdateState {
  currentVersion: string
  latestVersion: string | null
  releaseUrl: string | null
  releaseName: string | null
  publishedAt: string | null
  /** 上次成功检查的时间（毫秒）；失败也更新，用于退避 */
  checkedAt: number | null
  /** 最近一次检查失败的原因（成功时清空） */
  error: string | null
  /** 用户点过"忽略此版本"的版本号：同一版本不再打扰 */
  dismissedVersion: string | null
}

export interface ReleaseInfo {
  version: string
  url: string
  name: string
  publishedAt: string | null
}

export function emptyUpdateState(currentVersion: string): UpdateState {
  return {
    currentVersion,
    latestVersion: null,
    releaseUrl: null,
    releaseName: null,
    publishedAt: null,
    checkedAt: null,
    error: null,
    dismissedVersion: null,
  }
}

// 把原始值归一成更新状态
export function applyUpdateDefaults(raw: unknown, currentVersion: string): UpdateState {
  const base = emptyUpdateState(currentVersion)
  if (raw === null || typeof raw !== 'object') return base
  const record = raw as Record<string, unknown>
  const str = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null)
  const num = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null)
  return {
    currentVersion,
    latestVersion: str(record.latestVersion),
    releaseUrl: str(record.releaseUrl),
    releaseName: str(record.releaseName),
    publishedAt: str(record.publishedAt),
    checkedAt: num(record.checkedAt),
    error: str(record.error),
    dismissedVersion: str(record.dismissedVersion),
  }
}

// 版本号归一（去 v/元数据）
export function normalizeVersion(raw: unknown): string {
  const text = typeof raw === 'string' ? raw.trim() : ''
  if (text === '') return ''
  return text.replace(/^v/i, '').split('+')[0]
}

function splitVersion(version: string): { parts: number[]; prerelease: string } {
  const [core, ...rest] = version.split('-')
  const parts = core.split('.').map((part) => {
    const value = Number.parseInt(part, 10)
    return Number.isFinite(value) ? value : 0
  })
  while (parts.length < 3) parts.push(0)
  return { parts: parts.slice(0, 3), prerelease: rest.join('-') }
}

// 比较两个版本号
export function compareVersions(a: string, b: string): number {
  const left = splitVersion(normalizeVersion(a))
  const right = splitVersion(normalizeVersion(b))
  for (let i = 0; i < 3; i += 1) {
    if (left.parts[i] !== right.parts[i]) return left.parts[i] - right.parts[i]
  }
  if (left.prerelease === right.prerelease) return 0
  if (left.prerelease === '') return 1
  if (right.prerelease === '') return -1
  return left.prerelease > right.prerelease ? 1 : -1
}

export function isNewerVersion(latest: string | null, current: string): boolean {
  if (latest === null || latest === '') return false
  const normalized = normalizeVersion(latest)
  if (!/^\d+\.\d+\.\d+/.test(normalized)) return false
  return compareVersions(normalized, current) > 0
}

// 只取 major.minor
function minorOf(version: string): string {
  const parts = normalizeVersion(version).split('.')
  return `${parts[0]}.${parts[1]}`
}

// 更新提醒只看 minor
export function isNewerMinorVersion(latest: string | null, current: string): boolean {
  if (latest === null || latest === '') return false
  const normalized = normalizeVersion(latest)
  if (!/^\d+\.\d+\.\d+/.test(normalized)) return false
  return compareVersions(minorOf(normalized), minorOf(current)) > 0
}

// 解析 latest.json 载荷
export function parseReleasePayload(payload: unknown): ReleaseInfo | null {
  if (payload === null || typeof payload !== 'object') return null
  const record = payload as Record<string, unknown>
  const rawVersion = typeof record.version === 'string'
    ? record.version
    : typeof record.tag === 'string'
      ? record.tag
      : typeof record.tag_name === 'string'
        ? record.tag_name
        : ''
  const version = normalizeVersion(rawVersion)
  if (!/^\d+\.\d+\.\d+/.test(version)) return null
  const rawUrl = typeof record.releaseUrl === 'string'
    ? record.releaseUrl
    : typeof record.html_url === 'string'
      ? record.html_url
      : ''
  const url = rawUrl !== '' ? rawUrl : UPDATE_RELEASES_URL
  const rawName = typeof record.name === 'string' ? record.name : ''
  const name = rawName !== '' ? rawName : `v${version}`
  const publishedAt = typeof record.publishedAt === 'string'
    ? record.publishedAt
    : typeof record.published_at === 'string'
      ? record.published_at
      : null
  return { version, url, name, publishedAt }
}

/** 是否应该提醒：有新版本，且用户没有忽略这个版本。 */
export function shouldPrompt(state: UpdateState): boolean {
  return isNewerMinorVersion(state.latestVersion, state.currentVersion)
    && state.dismissedVersion !== state.latestVersion
}

/** 自动检查是否已经够久（`force` 时忽略）。 */
export function shouldAutoCheck(state: UpdateState | null, now: number): boolean {
  if (state === null || state.checkedAt === null) return true
  return now - state.checkedAt >= UPDATE_CHECK_INTERVAL_MS
}

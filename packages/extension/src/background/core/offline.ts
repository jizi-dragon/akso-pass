// 离线错误类型

export class OfflineError extends Error {
  readonly code = 'offline';
  readonly isOfflineError = true;
  constructor(action: string) {
    super(`离线：${action}需要连接云端。当前显示的是上次同步的只读副本。`);
    this.name = 'OfflineError';
  }
}

// 判断是否离线错误（看标记字段）
export function isOfflineError(e: unknown): e is OfflineError {
  return Boolean(
    e && typeof e === 'object' && (e as { isOfflineError?: boolean }).isOfflineError === true,
  );
}

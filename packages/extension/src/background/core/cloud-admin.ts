// 管理台与个人中心的少量管理查询：只走已登录账号的后台请求，不向页面暴露云端令牌。

import { friendlyError } from './cloud-account';
import { cloudAccountDataUrl, cloudAccountRequest } from './cloud-store';

function recordOf(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export async function cloudAdminAccess(): Promise<{ admin: boolean }> {
  const raw = recordOf(await cloudAccountRequest<unknown>('/api/auth/me', { method: 'GET' }));
  return { admin: recordOf(raw.user).role === 'admin' };
}

export async function cloudAdminRequest(
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<unknown> {
  if (!path.startsWith('/api/admin/') || path.includes('..') || /[\\\s]/.test(path)) {
    throw new Error('不支持的管理端接口。');
  }
  try {
    return await cloudAccountRequest<unknown>(path, {
      method,
      ...(body === undefined ? {} : { body }),
    });
  } catch (error) {
    throw friendlyError(error, '管理端请求失败，请稍后重试。');
  }
}

export async function cloudAdminFeedbackImage(imageId: string): Promise<{ dataUrl: string }> {
  try {
    return await cloudAccountDataUrl(`/api/feedback/images/${encodeURIComponent(imageId)}`);
  } catch (error) {
    throw friendlyError(error, '图片加载失败，请稍后重试。');
  }
}

// 账号轮盘数据模型

import type { ParallelAccount, ParallelAccountStatus } from '../../shared/types';

export type WheelAccount = Pick<ParallelAccount, 'id' | 'tabName' | 'username' | 'color' | 'box'> &
  Partial<Pick<ParallelAccount, 'siteHost'>> &
  Partial<ParallelAccountStatus>;

/** 缺省盒子名（调用方可通过参数传入自定义名） */
export const DEFAULT_BOX = '默认盒子';

export function truncate(s: string, max: number): string {
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

// 按盒子分页
export function groupPagesByBox(
  accounts: WheelAccount[],
  defaultBoxName: string = DEFAULT_BOX,
): { label: string; accounts: WheelAccount[] }[] {
  const pages: { label: string; accounts: WheelAccount[] }[] = [];
  const byName = new Map<string, WheelAccount[]>();
  for (const a of accounts) {
    const name = a.box?.trim() || defaultBoxName;
    if (!byName.has(name)) {
      byName.set(name, []);
      pages.push({ label: name, accounts: byName.get(name)! });
    }
    byName.get(name)!.push(a);
  }
  return pages;
}

// 取当前站点优先的盒子
export async function fetchPreferredBox(host = ''): Promise<string> {
  // 优先盒子的 1.5s 上限
  const timeout = new Promise<string>((resolve) => {
    setTimeout(() => resolve(''), 1500);
  });
  try {
    const res = (await Promise.race([
      chrome.runtime.sendMessage({
        kind: 'par.wheelContext',
        ...(host ? { host } : {}),
      }),
      timeout,
    ])) as
      | { kind?: string; result?: { ok?: boolean; data?: { preferredBox?: string } } }
      | undefined;
    const data = res?.result?.ok ? res.result.data : undefined;
    return typeof data?.preferredBox === 'string' ? data.preferredBox : '';
  } catch {
    return '';
  }
}

// 把优先盒子落到页序号
export function applyPreferredPage(
  pages: { label: string; accounts: WheelAccount[] }[],
  preferred: string,
  defaultBoxName: string = DEFAULT_BOX,
): number {
  const want = preferred.trim();
  if (!want) {
    return -1;
  }
  const hit = pages.findIndex((p) => p.label === want);
  if (hit >= 0) {
    return hit;
  }
  if (want === defaultBoxName) {
    return -1;
  }
  pages.push({ label: want, accounts: [] });
  return pages.length - 1;
}

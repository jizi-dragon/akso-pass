import type { ParallelAccount, ParallelAccountStatus } from '../../shared/types';

export type WheelAccount = Pick<ParallelAccount, 'id' | 'tabName' | 'username' | 'color' | 'box'>
  & Partial<Pick<ParallelAccount, 'siteHost' | 'sortOrder'>>
  & Partial<ParallelAccountStatus>;

export interface WheelBoxMeta {
  name: string;
  disabled: boolean;
  projectId: string;
  projectName: string;
  sortOrder?: number;
}

export interface WheelStateInput {
  accounts: WheelAccount[];
  boxes: WheelBoxMeta[];
  defaultBox: string;
}

export interface WheelPage {
  label: string;
  accounts: WheelAccount[];
  projectId: string;
  projectName: string;
}

export interface WheelGroup {
  projectId: string;
  projectName: string;
  start: number;
  count: number;
}

export interface WheelRing {
  pages: WheelPage[];
  groups: WheelGroup[];
  defaultBox: string;
}

export const DEFAULT_BOX = '默认盒子';

export function truncate(s: string, max: number): string {
  return s.length > max ? s.slice(0, Math.max(1, max - 1)) + '…' : s;
}

export function buildWheelRing(input: WheelStateInput): WheelRing {
  const defaultBox = (input.defaultBox ?? '').trim() || DEFAULT_BOX;
  const byBox = new Map<string, WheelAccount[]>();
  for (const account of input.accounts ?? []) {
    if (!account || typeof account.id !== 'string') continue;
    const name = (account.box ?? '').trim() || defaultBox;
    const list = byBox.get(name);
    if (list) list.push(account);
    else byBox.set(name, [account]);
  }
  for (const list of byBox.values()) {
    list.sort((a, b) => (a.sortOrder ?? Number.MAX_SAFE_INTEGER) - (b.sortOrder ?? Number.MAX_SAFE_INTEGER));
  }

  const pages: WheelPage[] = [];
  const seen = new Set<string>();
  for (const box of input.boxes ?? []) {
    if (!box || typeof box.name !== 'string' || !box.name || seen.has(box.name)) continue;
    seen.add(box.name);
    if (box.disabled) continue;
    const accounts = byBox.get(box.name);
    if (!accounts || accounts.length === 0) continue;
    const projectId = box.projectId ?? '';
    pages.push({
      label: box.name,
      accounts,
      projectId,
      projectName: projectId ? (box.projectName || '未归属') : '未归属',
    });
  }
  for (const [name, accounts] of byBox) {
    if (seen.has(name) || accounts.length === 0) continue;
    pages.push({ label: name, accounts, projectId: '', projectName: '未归属' });
  }

  const groups: WheelGroup[] = [];
  for (const [index, page] of pages.entries()) {
    const last = groups[groups.length - 1];
    if (last && last.projectId === page.projectId) last.count += 1;
    else groups.push({ projectId: page.projectId, projectName: page.projectName, start: index, count: 1 });
  }
  return { pages, groups, defaultBox };
}

export function pageIndexOfBox(ring: WheelRing, name: string): number {
  if (!name) return -1;
  return ring.pages.findIndex((page) => page.label === name);
}

export function projectIndexOf(ring: WheelRing, pageIndex: number): number {
  return ring.groups.findIndex((group) => pageIndex >= group.start && pageIndex < group.start + group.count);
}

export function switchProjectIndex(ring: WheelRing, pageIndex: number, delta: number): number {
  if (ring.groups.length === 0) return 0;
  const current = projectIndexOf(ring, pageIndex);
  const at = current < 0 ? 0 : current;
  const next = (at + delta + ring.groups.length) % ring.groups.length;
  return ring.groups[next].start;
}

/** 只在当前项目内循环切盒；不会跨到相邻项目，单盒项目保持不变。 */
export function switchBoxIndex(ring: WheelRing, pageIndex: number, delta: number): number {
  const current = projectIndexOf(ring, pageIndex);
  if (current < 0) return pageIndex;
  const group = ring.groups[current];
  if (group.count <= 1) return pageIndex;
  const offset = pageIndex - group.start;
  return group.start + ((offset + delta) % group.count + group.count) % group.count;
}

export type WheelKeyAction = 'project-prev' | 'project-next' | 'box-prev' | 'box-next';

/** Alt+Q 轮盘按键：A/D 只在当前项目内循环盒子，W/S 循环项目。 */
export function wheelKeyAction(key: string): WheelKeyAction | null {
  switch (key.toLowerCase()) {
    case 'a': return 'box-prev';
    case 'd': return 'box-next';
    case 'w': return 'project-prev';
    case 's': return 'project-next';
    default: return null;
  }
}

export function buildFlatWheelRing(
  accounts: WheelAccount[],
  defaultBoxName: string,
  disabledBoxes: ReadonlySet<string>,
): WheelRing {
  const defaultBox = (defaultBoxName || '').trim() || DEFAULT_BOX;
  const order: string[] = [];
  const seen = new Set<string>();
  for (const account of accounts) {
    const name = (account.box ?? '').trim() || defaultBox;
    if (!seen.has(name)) {
      seen.add(name);
      order.push(name);
    }
  }
  const boxes: WheelBoxMeta[] = order
    .filter((name) => !disabledBoxes.has(name) && name !== defaultBox)
    .map((name) => ({ name, disabled: false, projectId: '', projectName: '未归属', sortOrder: 0 }));
  return buildWheelRing({ accounts, boxes, defaultBox });
}

interface StateEnvelope {
  result?: {
    ok?: boolean;
    data?: { accounts?: unknown; boxes?: unknown; defaultBox?: unknown };
  };
}

export async function fetchWheelState(): Promise<WheelStateInput | null> {
  try {
    const response = await chrome.runtime.sendMessage({ kind: 'par.state' }) as StateEnvelope | undefined;
    const data = response?.result?.ok ? response.result.data : undefined;
    if (!data || !Array.isArray(data.accounts) || !Array.isArray(data.boxes)) return null;
    const boxes: WheelBoxMeta[] = [];
    for (const raw of data.boxes) {
      if (!raw || typeof raw !== 'object') continue;
      const item = raw as Record<string, unknown>;
      if (typeof item.name !== 'string' || !item.name) continue;
      boxes.push({
        name: item.name,
        disabled: item.disabled === true,
        projectId: typeof item.projectId === 'string' ? item.projectId : '',
        projectName: typeof item.projectName === 'string' ? item.projectName : '',
        sortOrder: typeof item.sortOrder === 'number' ? item.sortOrder : 0,
      });
    }
    return {
      accounts: data.accounts as WheelAccount[],
      boxes,
      defaultBox: typeof data.defaultBox === 'string' ? data.defaultBox : '',
    };
  } catch {
    return null;
  }
}

export async function fetchPreferredBox(host = ''): Promise<string> {
  try {
    const timer = new Promise<null>((resolve) => { setTimeout(() => resolve(null), 1500); });
    const response = await Promise.race([
      chrome.runtime.sendMessage({ kind: 'par.wheelContext', host }) as Promise<{ result?: { ok?: boolean; data?: { preferredBox?: string } } } | undefined>,
      timer,
    ]);
    return response?.result?.ok ? (response.result.data?.preferredBox ?? '') : '';
  } catch {
    return '';
  }
}

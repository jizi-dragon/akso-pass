// 生命周期状态网格内核

import { buildItemGrid } from './item-grid';
import type { GridItem } from './item-grid';

// 生命周期状态网格
export interface StatusWheelItem {
  id: string;
  code: string;
  name: string;
  isCurrent: boolean;
}

export interface StatusWheelOpts {
  statuses: StatusWheelItem[];
  /** 标题栏主行：生命周期名（更稳定），缺省退到实例名 */
  lifecycleName: string;
  /** 实例 / 对象展示名（空态用） */
  instanceLabel: string;
  /** 被过滤掉的停用/已删除状态数（只影响说明文案，不参与切换） */
  hiddenCount?: number;
  /** 当前状态本身已停用（已从列表里过滤掉） */
  currentDisabled?: boolean;
  disabledReason?: string;
  onPick: (item: StatusWheelItem) => void;
}

export function buildStatusWheel(root: HTMLElement, opts: StatusWheelOpts): void {
  root.innerHTML = '';
  root.classList.add('acct-grid');

  const current = opts.statuses.find((s) => s.isCurrent);
  const currentName = current?.name ?? '';
  const n = opts.statuses.length;
  const hidden = opts.hiddenCount ?? 0;

  const items: GridItem[] = opts.statuses.map((s) => ({
    key: s.code,
    label: s.name,
    sub: s.isCurrent ? '当前' : undefined,
    subKind: s.isCurrent ? 'on' : undefined,
    accent: s.isCurrent ? undefined : '#94A3B8',
    current: s.isCurrent,
  }));

  const hiddenNote = hidden ? ` · 已隐藏 ${hidden} 个停用` : '';
  const currentNote = currentName
    ? ` · 当前 ${currentName}`
    : opts.currentDisabled
      ? ' · 当前状态已停用'
      : '';
  const meta = opts.disabledReason ? '不可切换' : n ? `${n} 个启用${hiddenNote}${currentNote}` : '无启用状态';
  const emptyLine1 = opts.disabledReason || (hidden ? `没有启用的状态（已隐藏 ${hidden} 个停用）` : '没有读到可切换的状态');

  const wrap = buildItemGrid({
    items: opts.disabledReason ? [] : items,
    pageCount: 1,
    pagePos: 0,
    title: opts.lifecycleName || opts.instanceLabel || '当前实例',
    meta,
    onPage: () => undefined,
    onPick: (code) => {
      if (opts.disabledReason) {
        return;
      }
      const it = opts.statuses.find((s) => s.code === code);
      if (it) {
        opts.onPick(it);
      }
    },
    empty: {
      line1: emptyLine1,
      line2: opts.disabledReason ? '请切到对象实例页再试' : hidden ? '停用状态不参与切换' : '可能是当前账号无权查看该生命周期',
    },
    tip: opts.disabledReason ? '当前不可切换' : `点击切换 · 共 ${n} 个启用状态`,
  });
  root.append(wrap);
}

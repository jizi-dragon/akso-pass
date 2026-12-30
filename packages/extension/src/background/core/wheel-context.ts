// Alt+Q 轮盘的起始盒子：站点绑定盒 → 站点所属项目的首个可用盒 → 全局（由轮盘停在第 0 页兜底）

import { hostWithoutPort } from '../../shared/site-origin';

export interface WheelSiteContext {
  id: string;
  host: string;
  projectId: string;
}

export interface WheelBoxContext {
  name: string;
  disabled: boolean;
  count: number;
  siteId: string;
  projectId?: string;
}

export interface WheelPreferredContext {
  preferredBox: string;
  matched: boolean;
}

export function pickWheelPreferredBox(
  hostHint: string,
  sites: readonly WheelSiteContext[],
  boxes: readonly WheelBoxContext[],
): WheelPreferredContext {
  const bare = hostWithoutPort(hostHint);
  if (!bare) return { preferredBox: '', matched: false };

  const site = sites.find((s) => hostWithoutPort(s.host) === bare);
  if (!site) return { preferredBox: '', matched: false };

  const usable = (b: WheelBoxContext): boolean => !b.disabled && b.count > 0;

  // 1) 当前站点绑定的可用盒（按全局盒子顺序；禁用或空盒跳过）
  const bound = boxes.find((b) => usable(b) && b.siteId === site.id);
  if (bound) return { preferredBox: bound.name, matched: true };

  // 2) 站点所属项目的第一个可用盒（仍跳过禁用或空盒）
  if (site.projectId) {
    const projectBox = boxes.find((b) => usable(b) && (b.projectId ?? '') === site.projectId);
    if (projectBox) return { preferredBox: projectBox.name, matched: true };
  }

  // 3) 都不命中：轮盘从第 0 页（全局第一个可用盒）开始
  return { preferredBox: '', matched: false };
}

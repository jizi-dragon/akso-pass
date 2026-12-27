// 站点 host → Chrome 可选 host 权限匹配模式。
// Chrome match pattern / permissions origin 不接受端口；带端口的站点按 host 申请，
// 授权覆盖该 host 的所有端口（与 Chrome 扩展权限模型一致）。

/** 登录后「一键授权」使用的全站权限范围（仅 http/https）。 */
export const ALL_SITES_ORIGIN = '*://*/*';

export function hostWithoutPort(host: string): string {
  const value = host.trim();
  const i = value.indexOf(':');
  return (i >= 0 ? value.slice(0, i) : value).trim().toLowerCase();
}

export function hostPermissionPattern(host: string): string {
  return `*://${hostWithoutPort(host)}/*`;
}

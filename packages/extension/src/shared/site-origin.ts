// 站点 host → Chrome 可选 host 权限匹配模式。
// Chrome match pattern / permissions origin 不接受端口；带端口的站点按 host 申请，
// 授权覆盖该 host 的所有端口（与 Chrome 扩展权限模型一致）。

export function hostWithoutPort(host: string): string {
  const value = host.trim();
  const i = value.indexOf(':');
  return (i >= 0 ? value.slice(0, i) : value).trim().toLowerCase();
}

export function hostPermissionPattern(host: string): string {
  return `*://${hostWithoutPort(host)}/*`;
}

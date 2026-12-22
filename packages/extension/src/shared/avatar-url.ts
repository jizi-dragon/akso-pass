// 云端用户对象里的 avatar 是相对路径（/api/avatar/<id>?v=...）。
// 扩展页面里的 <img src="/api/..."> 会解析到 chrome-extension://<id>/api/...，因此必须按云端 origin 补全。

const DATA_AVATAR_RE = /^data:image\/(?:png|jpeg|webp);base64,/i;

export function resolveCloudAvatarUrl(baseUrl: string | undefined, raw: string | undefined): string {
  const value = (raw ?? '').trim();
  if (!value) return '';
  if (DATA_AVATAR_RE.test(value)) return value;
  let base: URL;
  try {
    base = new URL((baseUrl ?? '').trim());
  } catch {
    return '';
  }
  if (base.protocol !== 'https:' && base.protocol !== 'http:') return '';
  try {
    const resolved = new URL(value, `${base.origin}/`);
    if (resolved.origin !== base.origin) return '';
    return resolved.href;
  } catch {
    return '';
  }
}

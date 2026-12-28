// 校验解压后的更新包身份与完整性：版本一致、是 Akso Pass、关键入口齐全。
// 这里只做纯数据校验；写入目录前的“当前安装目录”核对在 UI 的 file-system 模块里。

import type { UpdateRelease } from './update-logic';
import { sha256Hex } from './update-logic';

export interface UpdateManifest {
  manifest_version: number;
  name: string;
  short_name?: string;
  version: string;
  background?: { service_worker?: string };
  action?: { default_popup?: string; default_icon?: Record<string, string> };
  icons?: Record<string, string>;
  content_scripts?: Array<{ js?: string[]; css?: string[] }>;
}

export interface VerifiedUpdate {
  manifest: UpdateManifest;
  files: Map<string, Uint8Array>;
}

function manifestFileRefs(manifest: UpdateManifest): string[] {
  const refs = new Set<string>();
  if (manifest.background?.service_worker) refs.add(manifest.background.service_worker);
  if (manifest.action?.default_popup) refs.add(manifest.action.default_popup);
  for (const icon of Object.values(manifest.icons ?? {})) refs.add(icon);
  for (const icon of Object.values(manifest.action?.default_icon ?? {})) refs.add(icon);
  for (const script of manifest.content_scripts ?? []) {
    for (const f of script.js ?? []) refs.add(f);
    for (const f of script.css ?? []) refs.add(f);
  }
  return [...refs];
}

/** hash/size 对字节负责，此函数对包的身份与文件完整性负责；任何一步失败都不应写盘。 */
export async function verifyUpdatePackage(
  rawZip: Uint8Array,
  files: Map<string, Uint8Array>,
  release: Pick<UpdateRelease, 'version' | 'zipSha256' | 'zipBytes'>,
): Promise<VerifiedUpdate> {
  if (rawZip.byteLength !== release.zipBytes) {
    throw new Error(`更新包大小不符（应为 ${release.zipBytes} 字节，实际 ${rawZip.byteLength} 字节）`);
  }
  if ((await sha256Hex(rawZip)) !== release.zipSha256.toLowerCase()) {
    throw new Error('更新包 SHA-256 校验失败，已取消更新');
  }
  const manifestBytes = files.get('manifest.json');
  if (!manifestBytes) throw new Error('更新包缺少 manifest.json');
  let manifest: UpdateManifest;
  try {
    manifest = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(manifestBytes)) as UpdateManifest;
  } catch {
    throw new Error('更新包里的 manifest.json 无效');
  }
  if (manifest.manifest_version !== 3) throw new Error('更新包不是 Manifest V3 扩展');
  if (manifest.short_name !== 'Akso Pass' || typeof manifest.name !== 'string' || !manifest.name.includes('Akso Pass')) {
    throw new Error('更新包不是 Akso Pass 扩展');
  }
  if (manifest.version !== release.version) {
    throw new Error(`更新包版本不符：清单为 ${release.version}，包内为 ${String(manifest.version)}`);
  }
  if (manifest.background?.service_worker !== 'background.js' || !files.has('background.js')) {
    throw new Error('更新包缺少后台入口 background.js');
  }
  if (!files.has('ui/profile/profile.html') || !files.has('ui/profile/profile.js')) {
    throw new Error('更新包缺少个人中心页面');
  }
  const missing = manifestFileRefs(manifest).filter((path) => !files.has(path));
  if (missing.length) throw new Error(`更新包缺少 manifest 引用的文件：${missing.slice(0, 3).join('、')}`);
  return { manifest, files };
}

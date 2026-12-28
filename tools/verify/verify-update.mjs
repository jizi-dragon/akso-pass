// 自更新纯逻辑、更新包校验与落盘顺序回归（不启动浏览器，不需要真实网络）。
import { build } from 'esbuild';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const ROOT = new URL('../..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const entry = [
  "export * as logic from './packages/extension/src/shared/update-logic.ts';",
  "export * as pkg from './packages/extension/src/shared/update-package.ts';",
  "export * as zip from './packages/extension/src/shared/zip.ts';",
  "export * as dir from './packages/extension/src/ui/profile/update-directory.ts';",
].join('\n');
const built = await build({
  stdin: { contents: entry, resolveDir: ROOT, loader: 'ts' },
  bundle: true,
  write: false,
  format: 'cjs',
  platform: 'node',
  target: 'node20',
});
const module = { exports: {} };
new Function('module', 'exports', 'require', built.outputFiles[0].text)(
  module,
  module.exports,
  createRequire(import.meta.url),
);
const { logic, pkg, zip: zipLib, dir } = module.exports;

const results = [];
const check = (name, ok, detail = '') => {
  results.push(Boolean(ok));
  console.log(`  ${ok ? 'OK  ' : 'FAIL'} ${name}${detail ? `  ${detail}` : ''}`);
};
const rejects = async (fn, needle) => {
  try {
    await fn();
    return false;
  } catch (error) {
    return String(error?.message ?? error).includes(needle);
  }
};

console.log('=== 版本与清单解析 ===');
const validRelease = {
  format: 'akso-pass-latest',
  version: '4.9.19',
  tag: 'v4.9.19',
  name: 'Akso Pass 4.9.19',
  releaseUrl: 'https://www.dragonrain.top/downloads/akso-pass/akso-pass-4.9.19.zip',
  zipUrl: 'https://www.dragonrain.top/downloads/akso-pass/akso-pass-4.9.19.zip',
  zipSha256: 'a'.repeat(64),
  zipBytes: 12345,
  publishedAt: '2026-12-26T00:00:00Z',
  notes: '修复若干问题',
};
const parsedRelease = logic.parseReleasePayload(validRelease);
check('合法清单能解析并规范版本号', parsedRelease?.version === '4.9.19' && parsedRelease.zipSha256 === 'a'.repeat(64));
check('清单 releaseUrl 不再指向已下线的云端下载页', parsedRelease?.releaseUrl === validRelease.zipUrl);
check('旧清单的 /download 链接回退为更新包直链',
  logic.parseReleasePayload({ ...validRelease, releaseUrl: 'https://www.dragonrain.top/download' })?.releaseUrl === validRelease.zipUrl);
check('清单缺少 releaseUrl 时回退为更新包直链',
  logic.parseReleasePayload({ ...validRelease, releaseUrl: undefined, html_url: undefined })?.releaseUrl === validRelease.zipUrl);
check('拒绝非 HTTPS 的更新包地址', logic.parseReleasePayload({ ...validRelease, zipUrl: 'http://x/a.zip' }) === null);
check('拒绝缺失/非法的 SHA-256', logic.parseReleasePayload({ ...validRelease, zipSha256: 'abc' }) === null);
check('拒绝非正整数的包大小', logic.parseReleasePayload({ ...validRelease, zipBytes: 0 }) === null);
check('拒绝不认识的清单格式', logic.parseReleasePayload({ ...validRelease, format: 'other' }) === null);
check('4.9.19 比 4.9.18 新', logic.isNewerVersion('4.9.19', '4.9.18') === true);
check('4.9.18 不比自身新', logic.isNewerVersion('4.9.18', '4.9.18') === false);
check('4.9.18 不比 4.9.19 新', logic.isNewerVersion('4.9.18', '4.9.19') === false);
check('预发布版本低于同号正式版', logic.isNewerVersion('4.9.19', '4.9.19-beta.1') === true);
const applied = logic.applyUpdateState({
  currentVersion: '0.0.1',
  release: validRelease,
  checkedAt: 123456,
  error: null,
}, '4.9.18');
check('applyUpdateState 不信任持久化旧当前版本', applied.currentVersion === '4.9.18' && applied.release.version === '4.9.19');
check('误写进新 key 的旧提醒状态视为未检查', logic.applyUpdateState({
  latest: '9.9.9', notified: '4.9.19', checkedAt: 99,
}, '4.9.18').release === null);
check('6 小时节流内不自动重复检查', logic.shouldAutoCheck(1000, 1000 + logic.UPDATE_CHECK_INTERVAL_MS - 1) === false);
check('超过 6 小时自动检查', logic.shouldAutoCheck(1000, 1000 + logic.UPDATE_CHECK_INTERVAL_MS) === true);
check('从未检查过则自动检查', logic.shouldAutoCheck(null, Date.now()) === true);

console.log('\n=== 更新包身份与完整性 ===');
const enc = new TextEncoder();
const manifest = {
  manifest_version: 3,
  name: 'Akso Pass · 多账号并行',
  short_name: 'Akso Pass',
  version: '4.9.19',
  background: { service_worker: 'background.js' },
  action: { default_popup: 'ui/popup/popup.html' },
  icons: { '16': 'assets/Icon16.png' },
};
const baseEntries = [
  ['manifest.json', JSON.stringify(manifest)],
  ['background.js', 'console.log("ok")'],
  ['ui/profile/profile.html', '<html></html>'],
  ['ui/profile/profile.js', 'void 0'],
  ['ui/popup/popup.html', '<html></html>'],
  ['assets/Icon16.png', new Uint8Array([1, 2, 3, 4])],
].map(([name, data]) => ({ name, data: typeof data === 'string' ? enc.encode(data) : data }));
const blob = zipLib.createZip(baseEntries);
const bytes = new Uint8Array(await blob.arrayBuffer());
const files = await zipLib.readZip(bytes);
const release = {
  version: '4.9.19',
  zipSha256: await logic.sha256Hex(bytes),
  zipBytes: bytes.byteLength,
};
const verified = await pkg.verifyUpdatePackage(bytes, files, release);
check('真实 ZIP → readZip → verifyUpdatePackage 全链通过', verified.files.size === baseEntries.length, `${baseEntries.length} 个文件`);
check('SHA-256 不符时拒绝', await rejects(() => pkg.verifyUpdatePackage(bytes, files, { ...release, zipSha256: '0'.repeat(64) }), 'SHA-256'));
check('大小不符时拒绝', await rejects(() => pkg.verifyUpdatePackage(bytes, files, { ...release, zipBytes: release.zipBytes + 1 }), '大小不符'));
check('包内版本与清单不符时拒绝', await rejects(() => pkg.verifyUpdatePackage(bytes, files, { ...release, version: '4.9.20' }), '版本不符'));
const missingBg = new Map(files);
missingBg.delete('background.js');
check('缺少 background.js 时拒绝', await rejects(() => pkg.verifyUpdatePackage(bytes, missingBg, release), 'background.js'));
const wrongShortName = { ...manifest, short_name: 'Other' };
const wrongBlob = zipLib.createZip(baseEntries.map((e) => e.name === 'manifest.json'
  ? { ...e, data: enc.encode(JSON.stringify(wrongShortName)) }
  : e));
const wrongBytes = new Uint8Array(await wrongBlob.arrayBuffer());
const wrongFiles = await zipLib.readZip(wrongBytes);
check('不是 Akso Pass 的包即使 hash 正确也拒绝', await rejects(async () => {
  const sha = await logic.sha256Hex(wrongBytes);
  return pkg.verifyUpdatePackage(wrongBytes, wrongFiles, { version: '4.9.19', zipSha256: sha, zipBytes: wrongBytes.byteLength });
}, '不是 Akso Pass'));
check('ZIP 路径穿越被拒绝', (() => {
  let thrown = false;
  try { zipLib.safeZipPath('../evil.js'); } catch { thrown = true; }
  return thrown;
})());

console.log('\n=== 写入顺序：先新内容 → 清旧文件 → 最后换 manifest/background ===');
function makeTree() {
  return { dirs: new Map(), files: new Map() };
}
function wrapDir(node, prefix, ops) {
  return {
    async getDirectoryHandle(name, options = {}) {
      let child = node.dirs.get(name);
      if (!child) {
        if (!options.create) {
          const err = new Error('not found');
          err.name = 'NotFoundError';
          throw err;
        }
        child = makeTree();
        node.dirs.set(name, child);
      }
      return wrapDir(child, `${prefix}${name}/`, ops);
    },
    async getFileHandle(name, options = {}) {
      if (!node.files.has(name) && !options.create) {
        const err = new Error('not found');
        err.name = 'NotFoundError';
        throw err;
      }
      return {
        async createWritable() {
          let staged = null;
          return {
            async write(data) {
              staged = data instanceof Blob ? new Uint8Array(await data.arrayBuffer()) : new Uint8Array(data);
            },
            async close() {
              ops.push(`write:${prefix}${name}`);
              node.files.set(name, staged);
            },
            async abort() {},
          };
        },
      };
    },
    async removeEntry(name) {
      if (!node.files.has(name)) {
        const err = new Error('not found');
        err.name = 'NotFoundError';
        throw err;
      }
      ops.push(`remove:${prefix}${name}`);
      node.files.delete(name);
    },
  };
}
const root = makeTree();
root.files.set('manifest.json', enc.encode('old-manifest'));
root.files.set('background.js', enc.encode('old-background'));
root.files.set('obsolete.js', enc.encode('old-extra'));
const ui = makeTree();
const profile = makeTree();
profile.files.set('old-profile.js', enc.encode('old'));
profile.dirs.set('deeper', makeTree());
profile.dirs.get('deeper').files.set('old.js', enc.encode('old'));
ui.dirs.set('old', makeTree());
ui.dirs.get('old').files.set('gone.js', enc.encode('old'));
ui.dirs.set('profile', profile);
root.dirs.set('ui', ui);
const ops = [];
const writeProgress = [];
const result = await dir.applyUpdateFiles(wrapDir(root, '', ops), files, [
  'manifest.json', 'background.js', 'obsolete.js',
  'ui/old/gone.js', 'ui/profile/old-profile.js', 'ui/profile/deeper/old.js',
], (done, total) => writeProgress.push({ done, total }));
check('写入/移除数量统计正确', result.written === 6 && result.removed === 4, JSON.stringify(result));
check('写入进度从 0 起步并逐项播报到总数', writeProgress[0]?.done === 0
  && writeProgress.at(-1)?.done === result.written + result.removed
  && writeProgress.at(-1)?.total === result.written + result.removed
  && writeProgress.every((item, index) => item.total === result.written + result.removed
    && (index === 0 || item.done > writeProgress[index - 1].done)));
check('包内文件全部写入且内容一致', new TextDecoder().decode(root.files.get('manifest.json')) === JSON.stringify(manifest)
  && root.files.get('assets') === undefined && root.dirs.get('assets').files.get('Icon16.png')?.[0] === 1);
check('不再存在的旧文件被清理（含嵌套目录）', !root.files.has('obsolete.js')
  && !ui.dirs.get('old').files.has('gone.js')
  && !profile.files.has('old-profile.js')
  && !profile.dirs.get('deeper').files.has('old.js'));
check('最后两步才是 manifest.json 与 background.js', ops.at(-2) === 'write:manifest.json' && ops.at(-1) === 'write:background.js');
check('移除旧文件发生在替换入口之前', ops.indexOf('remove:obsolete.js') < ops.length - 2);
check('manifest/background 确实是新内容', new TextDecoder().decode(root.files.get('background.js')) === 'console.log("ok")');

console.log('\n=== 记住的安装目录：点击手势内恢复读写权限 ===');
const permissionLog = [];
const permHandle = (query, request) => ({
  async queryPermission(options) { permissionLog.push(`query:${options?.mode}`); return query; },
  async requestPermission(options) { permissionLog.push(`request:${options?.mode}`); return request; },
});
permissionLog.length = 0;
check('已授予读写权限时直接复用，不再弹权限请求',
  (await dir.ensureDirectoryPermission(permHandle('granted', 'denied'), true)) === true
  && permissionLog.join(',') === 'query:readwrite');
permissionLog.length = 0;
check('点击手势内恢复：prompt 句柄请求读写权限并被允许后复用',
  (await dir.ensureDirectoryPermission(permHandle('prompt', 'granted'), true)) === true
  && permissionLog.join(',') === 'query:readwrite,request:readwrite');
permissionLog.length = 0;
check('用户拒绝恢复读写权限时返回 false，交由上层回退目录选择器',
  (await dir.ensureDirectoryPermission(permHandle('prompt', 'denied'), true)) === false
  && permissionLog.join(',') === 'query:readwrite,request:readwrite');
permissionLog.length = 0;
check('不带用户手势时只查询不主动请求权限',
  (await dir.ensureDirectoryPermission(permHandle('prompt', 'granted'), false)) === false
  && permissionLog.join(',') === 'query:readwrite');

const profileHtml = readFileSync(join(ROOT, 'packages/extension/src/ui/profile/profile.html'), 'utf8');
check('软件更新卡片属于登录后内容，未登录不显示', /<section[^>]*\bid="pf-update"[^>]*\bdata-auth-only\b[^>]*\bhidden\b/.test(profileHtml));
check('更新卡片说明已记住目录与权限确认复用',
  profileHtml.includes('首次选择安装目录后会被记住')
  && profileHtml.includes('浏览器弹出读写权限确认')
  && profileHtml.includes('无需重新选择目录'));
const directorySource = readFileSync(join(ROOT, 'packages/extension/src/ui/profile/update-directory.ts'), 'utf8');
const updateDocs = [
  profileHtml,
  directorySource,
  readFileSync(join(ROOT, 'README.md'), 'utf8'),
  readFileSync(join(ROOT, 'docs/USER-MANUAL.md'), 'utf8'),
  readFileSync(join(ROOT, 'docs/INSTALL.md'), 'utf8'),
];
check('更新界面、提示与文档不再提到已下线的下载页',
  updateDocs.every((text) => !text.includes('下载页')
    && !text.includes('dragonrain.top/download"')
    && !text.includes('dragonrain.top/download\'')));
const updatePanelSource = readFileSync(join(ROOT, 'packages/extension/src/ui/profile/update-panel.ts'), 'utf8');
const installSource = updatePanelSource.slice(updatePanelSource.indexOf('async function install'));
const refreshFeedAt = installSource.indexOf("kind: 'update.check', force: true");
const resolveDownloadAt = installSource.indexOf("kind: 'update.resolveDownload'");
check('安装前强制刷新云端清单、再申请下载地址（避免旧大小/SHA 误杀新包）',
  refreshFeedAt >= 0 && resolveDownloadAt > refreshFeedAt
  && installSource.includes('云端更新包已更新，已刷新版本信息'));
check('刷新后已是最新时不下载并恢复空闲态',
  installSource.includes("if (!hasNewerRelease(freshRelease))") && installSource.includes("当前已是最新版本，无需更新。"));
const firstPickAt = installSource.indexOf('pickInstallDirectory()');
const requestRestoreAt = installSource.indexOf('ensureDirectoryPermission(rememberedHandle, true)');
check('记住目录在点击手势内先尝试恢复权限，失败才回退目录选择器',
  requestRestoreAt >= 0 && firstPickAt > requestRestoreAt
  && installSource.includes('permissionDeclined')
  && installSource.includes('已记住的安装目录没有获得读写权限'));
check('更新面板不再依赖后台静默查询权限（rememberedReady 已移除）',
  !updatePanelSource.includes('rememberedReady')
  && updatePanelSource.includes("restoringPermission ? '恢复授权…' : '选择文件夹…'")
  && updatePanelSource.includes('正在恢复安装目录访问权限…')
  && updatePanelSource.includes('浏览器弹出确认'));

console.log('=== 更新后扩展 ID 与默认快捷键 ===');
const packSource = readFileSync(join(ROOT, 'scripts/pack-release.mjs'), 'utf8');
const releaseManifest = JSON.parse(readFileSync(join(ROOT, 'packages/extension/manifest.json'), 'utf8'));
const requiredDefaultCommands = ['quick-wheel', 'quick-status', 'quick-favorites', 'translate-input'];
check('发布包构建强制校验 manifest.key 与四个默认快捷键',
  packSource.includes('assertUpdateIdentity(manifest)')
  && packSource.includes("typeof manifest.key !== 'string'")
  && packSource.includes('REQUIRED_DEFAULT_COMMANDS')
  && !packSource.includes('delete manifest.key'));
check('源 manifest 声明稳定 key 与四个默认快捷键',
  typeof releaseManifest.key === 'string' && releaseManifest.key.length > 0
  && requiredDefaultCommands.every((name) => Boolean(releaseManifest.commands?.[name]?.suggested_key?.default)));

const passed = results.filter(Boolean).length;
console.log(`\n=== 汇总：${passed}/${results.length} 通过 ===`);
if (passed !== results.length) process.exit(1);
console.log('RESULT: OK');

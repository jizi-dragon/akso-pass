// Alt+Q 轮盘自动申请站点授权：静态判据 + site-origin 纯逻辑回归。
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { stripComments } from './_lib/strip-comments.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SRC = path.join(ROOT, 'packages', 'extension', 'src');
const results = [];
const check = (label, ok, detail = '') => {
  results.push(ok);
  console.log(`  ${ok ? '✔' : '✖'} ${label}${detail ? ' — ' + detail : ''}`);
};
const code = (rel) => {
  const p = path.join(SRC, rel);
  return fs.existsSync(p) ? stripComments(fs.readFileSync(p, 'utf8')) : '';
};

const out = path.join(ROOT, 'tmp', 'verify-site-origin.cjs');
fs.mkdirSync(path.dirname(out), { recursive: true });
await build({ entryPoints: [path.join(SRC, 'shared', 'site-origin.ts')], outfile: out, bundle: true, platform: 'node', format: 'cjs', logLevel: 'silent' });
const { hostWithoutPort, hostPermissionPattern } = await import(pathToFileURL(out).href + `?t=${Date.now()}`);
check('site-origin 能生成不含端口的 Chrome 权限 pattern', hostWithoutPort('Example.COM:8443') === 'example.com' && hostPermissionPattern('Example.COM:8443') === '*://example.com/*');
check('纯 host 也保持同样结果', hostPermissionPattern(' 127.0.0.1 ') === '*://127.0.0.1/*');

const messages = code('shared/messages.ts');
const overlay = code('content/wheel-overlay.ts');
const wheel = code('ui/wheel/wheel.ts');
const sw = code('background/service-worker.ts');
const ps = code('background/core/parallel-session.ts');
check('par.open 消息协议允许 permissionOrigin', /kind: 'par\.open'[^\n]*permissionOrigin\?: string/.test(messages));
for (const [name, src] of [['页内浮层', overlay], ['扩展轮盘', wheel]]) {
  check(`${name}复用共享的站点 pattern，并把 permissionOrigin 随 par.open 发送`,
    src.includes('hostPermissionPattern') && /kind: 'par\.open'[\s\S]{0,220}permissionOrigin: hostPermissionPattern\(siteHost\)/.test(src));
}
check('页内浮层在发送前从账号数据取 siteHost（不是从页面地址猜）',
  /const account = (?:pages|ring\.pages)\.flatMap\(\(p\) => p\.accounts\)\.find\(\(a\) => a\.id === accountId\)/.test(overlay)
  && overlay.includes("const siteHost = account?.siteHost?.trim() ?? ''"));

const branch = sw.indexOf('const wheelOpen = req');
const asked = sw.indexOf("chrome.permissions.request({ origins: [permissionOrigin] })", branch);
const beforeAsked = branch >= 0 && asked > branch ? sw.slice(branch, asked) : '';
check('SW 的 Alt+Q par.open 分支识别 permissionOrigin', branch >= 0 && sw.includes("wheelOpen.kind === 'par.open'") && sw.includes("typeof wheelOpen.permissionOrigin === 'string'"));
check('permissions.request 在分支内任何 await 之前同步发起（保留用户手势）', branch >= 0 && asked > branch && !/\bawait\b/.test(beforeAsked));
check('授权为 false 时明确取消，不进入 par.open', sw.includes("error: '未获得站点访问授权，已取消打开该账号。'") && sw.includes('if (!granted)'));
const grantedIdx = asked > 0 ? sw.indexOf('if (!granted)', asked) : -1;
const syncIdx = grantedIdx > 0 ? sw.indexOf('await syncRegisteredContentScripts();', grantedIdx) : -1;
const dispatchIdx = syncIdx > 0 ? sw.indexOf('dispatch(req as RuntimeRequest, sender)', syncIdx) : -1;
check('授权成功后先等动态内容脚本注册完成，再 dispatch 打开账号（不抢跑首屏 auto-login）', syncIdx > grantedIdx && dispatchIdx > syncIdx);
check('isEnforceable 也使用共享的 hostPermissionPattern', ps.includes('hostPermissionPattern(host)') && ps.includes('chrome.permissions.contains({ origins: [hostPermissionPattern(host)] })'));

const passed = results.filter(Boolean).length;
console.log(`\n=== 汇总：${passed}/${results.length} 通过 ===`);
if (passed !== results.length) process.exit(1);
console.log('RESULT: OK');

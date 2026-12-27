// Alt+Q 未授权站点快捷登录：授权必须发生在扩展页面自己的点击手势里。
//
// 2026-12-27 二次定位：Chrome 只为「受信任的用户手势」弹站点授权。页内浮层是宿主页的
// content script，后台 Service Worker 则由消息转发而来，两者都不能作为权限申请的可靠手势来源。
// 所以未授权站点按 Alt+Q 时不再注入浮层：后台直接打开带 account 参数的扩展小窗，用户在小窗里
// 点目标账号 → popup 同步 permissions.request → 等 par.grantChanged 同步完内容脚本 → par.open。
// 本脚本锁住这条链的静态接线与 site-origin 纯逻辑；窗口状态机由 verify-altq-window.mjs 真起浏览器验证。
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

// ── 消息协议：旧 par.open.permissionOrigin 已撤销；新链路三类消息在位 ──
check('协议新增 par.openWheel(host, accountId)，由页内浮层转交扩展窗口',
  /kind: 'par\.openWheel'; host\?: string; accountId\?: string/.test(messages));
check('协议新增 par.grantChanged，授权后通知后台同步站点脚本', /kind: 'par\.grantChanged'/.test(messages));
check('par.open 不再携带 permissionOrigin（不再让 SW 代申请）', ! /kind: 'par\.open'[^\n]*permissionOrigin/.test(messages));

// ── 页内浮层只转交，绝不自行申请权限，也不把宿主页地址当站点 ──
const overlayPickStart = overlay.indexOf('async function pick(');
const overlayPickEnd = overlay.indexOf('function goProject(', overlayPickStart);
const overlayPick = overlayPickStart >= 0 && overlayPickEnd > overlayPickStart ? overlay.slice(overlayPickStart, overlayPickEnd) : '';
check('页内浮层不调用 permissions.request（content script 没有可靠手势）', !overlay.includes('permissions.request'));
check('页内浮层从账号数据取 siteHost（不是从宿主页地址猜）',
  /const account = (?:pages|ring\.pages)\.flatMap\(\(p\) => p\.accounts\)\.find\(\(a\) => a\.id === accountId\)/.test(overlay)
  && overlay.includes("const siteHost = account?.siteHost?.trim() ?? ''"));
check('页内浮层发送 par.openWheel，带 siteHost 与目标 accountId',
  /kind: 'par\.openWheel'/.test(overlayPick) && overlayPick.includes('host: siteHost') && overlayPick.includes('accountId,'));
check('页内浮层只在后台确认窗口已打开后关闭，失败留在原地给提示',
  /if \(res\?\.result\?\.ok\)/.test(overlayPick) && /notify\(`未能打开快捷登录窗口：/.test(overlayPick));

// ── 独立轮盘：权限申请必须在自己的点击处理里直接发起 ──
const wheelPickStart = wheel.indexOf('async function pick(');
const wheelPickEnd = wheel.indexOf('let ring: WheelRing', wheelPickStart);
const wheelPick = wheelPickStart >= 0 && wheelPickEnd > wheelPickStart ? wheel.slice(wheelPickStart, wheelPickEnd) : '';
const asked = wheelPick.indexOf('chrome.permissions.request({ origins: [origin] })');
const beforeAsked = asked > 0 ? wheelPick.slice(0, asked) : '';
check('扩展轮盘复用共享的站点 pattern helper', wheel.includes("from '../../shared/site-origin'") && wheel.includes('hostPermissionPattern(siteHost)'));
check('扩展轮盘在自己的点击处理里直接调用 permissions.request', asked > 0 && wheelPick.includes('async function pick('));
check('permissions.request 前没有任何 await（保留扩展页面点击手势）', asked > 0 && !/\bawait\b/.test(beforeAsked));
check('申请前显示 info 等待提示并锁住页面防重入', asked > 0 && beforeAsked.includes('正在申请站点访问授权') && beforeAsked.includes('picking = true') && beforeAsked.includes("wheelEl.setAttribute('aria-busy', 'true')"));
const grantedIdx = asked > 0 ? wheelPick.indexOf('if (!granted)', asked) : -1;
const syncIdx = grantedIdx > 0 ? wheelPick.indexOf("kind: 'par.grantChanged'", grantedIdx) : -1;
const syncOkIdx = syncIdx > 0 ? wheelPick.indexOf('synced?.result?.ok !== true', syncIdx) : -1;
const openIdx = syncOkIdx > 0 ? wheelPick.indexOf("kind: 'par.open'", syncOkIdx) : -1;
check('授权被拒绝（false）时在调用 par.open 前结束', grantedIdx > asked && grantedIdx > 0 && grantedIdx < openIdx && wheelPick.slice(grantedIdx, openIdx).includes('return;'));
check('授权成功后先等 par.grantChanged（内容脚本同步），再发 par.open', syncIdx > grantedIdx && syncOkIdx > syncIdx && openIdx > syncOkIdx);
check('后台未确认同步失败时不打开账号，留原窗提示重试',
  syncOkIdx > 0 && wheelPick.slice(syncOkIdx, openIdx).includes('return;') && wheelPick.includes('更新自动填表脚本失败'));
check('打开成功才 window.close，失败与拒绝都给可读提示', wheelPick.includes("source: 'wheel'") && wheelPick.includes('请再次点击账号') && wheelPick.indexOf('window.close()') > openIdx);
const finalOpenCall = wheelPick.slice(openIdx, openIdx + 160);
check('最终 par.open 不再带 permissionOrigin（只走已授权后的正常打开）', finalOpenCall.length > 0 && !wheelPick.includes('permissionOrigin'));

// ── 后台：只负责开扩展窗口 / 同步 / 正常打开，不再持有权限申请 ──
check('Service Worker 不再调用 permissions.request（旧手势丢失路径已删）', !sw.includes('chrome.permissions.request'));
const grantCase = sw.indexOf("case 'par.grantChanged':");
const openWheelCase = sw.indexOf("case 'par.openWheel':");
const grantBlock = grantCase >= 0 ? sw.slice(grantCase, grantCase + 520) : '';
check('par.grantChanged 清授权健康缓存并等动态内容脚本注册完成',
  grantCase >= 0 && grantBlock.includes('invalidateEnforcementCache()') && grantBlock.includes('await syncRegisteredContentScripts()'));
check('par.openWheel 打开扩展小窗并把目标账号转交给窗口',
  openWheelCase >= 0 && sw.includes('openAccountWheelWindow(req.host ?? \'\', req.accountId ?? \'\', sender.tab)')
  && sw.includes('return createWheelWindow(host, pendingAccountId, tab)')
  && sw.includes("url.searchParams.set('account', pendingAccountId)"));
check('Alt+Q 先查当前页持久授权：已授权才走页内浮层，未授权不再注入（直接开扩展窗口）',
  sw.includes("chrome.permissions.contains({ origins: [hostPermissionPattern(wheelHost)] })")
  && /if \(currentPageGranted\)[\s\S]{0,420}executeScript\(/.test(sw)
  && /else \{[\s\S]{0,140}直接打开扩展授权窗口/.test(sw)
  && sw.includes('await createWheelWindow(wheelHost, \'\', tab)'));
check('isEnforceable 也使用共享的 hostPermissionPattern', ps.includes('hostPermissionPattern(host)') && ps.includes('chrome.permissions.contains({ origins: [hostPermissionPattern(host)] })'));

const passed = results.filter(Boolean).length;
console.log(`\n=== 汇总：${passed}/${results.length} 通过 ===`);
if (passed !== results.length) process.exit(1);
console.log('RESULT: OK');

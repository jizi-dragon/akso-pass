// 自动截图需求判据（2026-12-22 商店合规版：按站点临时授权，仅录制当前页签）
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripComments } from './_lib/strip-comments.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..', '..');
const EXT = join(ROOT, 'packages', 'extension');
const SRC = join(EXT, 'src');

const results = [];
function check(label, ok, detail = '') {
  results.push(ok);
  console.log(`  ${ok ? 'OK  ' : 'FAIL'} ${label}${detail ? '  ' + detail : ''}`);
}

function code(rel) {
  const p = join(SRC, rel);
  if (!existsSync(p)) return null;
  return stripComments(readFileSync(p, 'utf8'));
}
function raw(rel) {
  const p = join(SRC, rel);
  return existsSync(p) ? readFileSync(p, 'utf8') : null;
}

console.log('=== ① 最小权限：不静态注入全站脚本，录制靠 activeTab 且仅当前页签 ===');
const manifest = JSON.parse(readFileSync(join(EXT, 'manifest.json'), 'utf8'));
const optional = manifest.optional_host_permissions ?? [];
const required = manifest.host_permissions ?? [];
check(
  'manifest 不再静态注入全站内容脚本',
  !Array.isArray(manifest.content_scripts) || manifest.content_scripts.length === 0,
  `content_scripts=${JSON.stringify(manifest.content_scripts ?? null)}`,
);
check(
  'host_permissions 不含全站通配',
  !required.some((p) => p === '<all_urls>' || p === '*://*/*' || p === 'http://*/*' || p === 'https://*/*'),
  JSON.stringify(required),
);
check(
  '全站可选权限仅为按站点申请入口，不含 <all_urls>',
  optional.includes('*://*/*') && !optional.includes('<all_urls>'),
  JSON.stringify(optional),
);
check(
  '录制依赖 activeTab（点击扩展图标时临时授权当前页签）',
  Array.isArray(manifest.permissions) && manifest.permissions.includes('activeTab'),
);

const popup = code('ui/popup/popup.ts');
check('popup.ts 存在且非空', Boolean(popup && popup.length > 1000));
if (popup) {
  const mHandler = /shotBtn\??\.addEventListener\(\s*'click'/.exec(popup);
  const idxHandler = mHandler ? mHandler.index : -1;
  check('能在 popup.ts 里定位开录按钮的 click 处理器', idxHandler >= 0, `@${idxHandler}`);
  const body = idxHandler > 0 ? popup.slice(idxHandler) : '';
  check('开录处理器不再申请主机权限（只用 activeTab + shot.start）', idxHandler > 0 && !/permissions\s*\.\s*(request|remove)/.test(body) && body.includes("kind: 'shot.start'"));
  check('弹窗按钮文案限定为当前页签', popup.includes('录制当前页签') && !popup.includes('录制整个浏览器'));
}
const shotPage = code('ui/shot/shot.ts');
if (shotPage) {
  check('自动截图页不再申请或回收全站权限', !/permissions\s*\.\s*(request|remove|contains)/.test(shotPage));
}
const shotHtml = raw('ui/shot/shot.html');
if (shotHtml) {
  check('shot.html 不再有全站授权横幅与按钮', !shotHtml.includes('id="perm-bar"') && !shotHtml.includes('id="grant"') && !shotHtml.includes('在所有网站上读取数据'));
}

const cs = code('background/content-scripts.ts');
check('存在按站点动态注册内容脚本的模块', Boolean(cs && cs.length > 1000));
if (cs) {
  check('动态脚本只注册用户授权的具体站点 origin（排除通配与云 API）',
    cs.includes('function siteOriginFromPattern(origin: string): string | null')
    && cs.includes('CLOUD_HOSTS')
    && cs.includes("url.hostname.includes('*')")
    && cs.includes('CLOUD_HOSTS.has(url.hostname)'));
  check('统一授权后只展开已添加账号的站点，不把全站通配交给注册器',
    cs.includes('out.push(...(await configuredSiteOrigins()))')
    && cs.includes('const origin = siteOriginFromPattern(hostPermissionPattern(row.siteHost));')
    && cs.includes('await db.accounts.list()'));
  check('内容脚本按站点授权直接注册，不再有隐私同意前置门禁',
    /const origins = await grantedSiteOrigins\(\);/.test(cs)
    && !/hasCurrentPrivacyConsent|privacyConsent|PRIVACY_CONSENT_KEY/.test(cs));
  check('隐私同意模块与引导页已移除',
    !existsSync(join(SRC, 'shared', 'privacy-consent.ts')) && !existsSync(join(SRC, 'ui', 'onboarding')));
  check('注册走原子更新/补注册并清理多余旧 id（防止撤销授权后残留，也不留注销空窗）',
    cs.includes('chrome.scripting.updateContentScripts(toUpdate)') && cs.includes('chrome.scripting.registerContentScripts(toRegister)') && cs.includes('chrome.scripting.unregisterContentScripts({ ids: toRemove })'));
  check('翻译内容脚本仅在翻译开关开启时注册', cs.includes('if (settings.translate_enabled)') && cs.includes('content/translate.js'));
  check('权限/翻译开关变化都会重新同步注册', ['permissions.onAdded.addListener', 'permissions.onRemoved.addListener', 'changes.translate_enabled'].every((s) => cs.includes(s)));
  check('不再主动撤销统一全站授权（它代表用户允许按已添加站点展开）', !cs.includes('revokeLegacyBroadGrant'));
  check('新增账号或站点后（本地快照变化）会重新展开授权站点并同步脚本',
    cs.includes('CACHE_META_KEY') && cs.includes('changes[CACHE_META_KEY]'));
}
const parallelCode = code('ui/parallel/parallel.ts');
check('站点权限 pattern 会剥掉端口（Chrome match pattern 不接受端口）',
  Boolean(parallelCode && /function patternOfHost\(host: string\): string \{[\s\S]*?return `\*:\/\/\$\{hostNoPort\(host\)\}\/\*`;/.test(parallelCode)));

console.log('\n=== ② 录制范围仅开始时选中的当前页签 ===');
const capture = code('background/core/shot-capture.ts');
check('shot-capture.ts 存在且非空', Boolean(capture && capture.length > 4000));
if (capture) {
  check('只记录开始所选页签的事件', capture.includes("if (tabId !== running.tabId)") && capture.includes('只记录开始时选中的当前页签'));
  check('不再把录制器铺到整个浏览器的其他页签', !/attachAllTabs\s*\(/.test(capture) && !/onActivated/.test(capture) && !/chrome\.tabs\.query\(\{\}\)/.test(capture));
  check('页签刷新只为录制页签重挂录制器',
    /onUpdated\.addListener[\s\S]*?!running \|\| tabId !== running\.tabId[\s\S]*?injectRecorder\(tabId, running\.sessionId\)/.test(capture));
  check('关闭录制页签才收尾并给出明确原因', capture.includes("reason: '录制的页签已关闭'"));
  check('非前台页签跳过截图（只记文字）', capture.includes('if (!tab.active)') && capture.includes('页签不在前台，跳过截图'));
  check('截图权限失败降级为只记文字并提示点扩展图标重试', capture.includes('当前页签没有临时截图权限') && capture.includes('请点击工具栏扩展图标后重试'));
}

console.log('\n=== ③ 只框选目标，不铺遮罩 ===');
const annotate = code('shared/shot-annotate.ts');
check('标注逻辑已拆成 shared/shot-annotate.ts（预览与后台共用同一份）', Boolean(annotate && annotate.length > 400));
if (annotate) {
  check('drawFrame 从该文件导出', /export function drawFrame\s*\(/.test(annotate));
  check('标注里没有任何填充（fillRect / fill()）', !/\.fillRect\s*\(|\.fill\s*\(/.test(annotate));
  check('没有遗留的压暗色 rgba(15, 23, 42', !/rgba\(\s*15\s*,\s*23\s*,\s*42/.test(annotate.replace(/\s/g, ' ')));
}
if (capture) {
  check('shot-capture.ts 里也不再有压暗填充', !/\.fillRect\s*\(/.test(capture), '压暗就是这里画出来的');
  check('shot-capture.ts 用的是共享的 drawFrame', /import\s*\{\s*drawFrame\s*\}/.test(capture));
}

console.log('\n=== ④ 导出文档可读且 md 自带图片 ===');
const docx = code('shared/docx.ts');
check('docx.ts 存在且非空', Boolean(docx && docx.length > 4000));
if (docx) {
  check('docx 带默认样式 word/styles.xml', docx.includes('word/styles.xml') && docx.includes('[Content_Types].xml'));
  check('docx 的默认字体含中文 eastAsia', docx.includes('eastAsia'));
  check('docx 有页脚页码（footerReference）', docx.includes('footerReference') && docx.includes('PAGE'));
  check('docx 用真表格（w:tbl）承载信息与附录', docx.includes('<w:tbl>'));
  check('docx 图片同时封宽与封高（细长截图不被裁）',
    docx.includes('MAX_IMAGE_W_EMU') && docx.includes('MAX_IMAGE_H_EMU'));
  check('docx 有"操作概览"章节', docx.includes('操作概览'));
}

const markdown = code('shared/markdown.ts');
check('markdown.ts 存在且非空', Boolean(markdown && markdown.length > 2000));
if (markdown) {
  check('md 默认内嵌图片（embedImages 缺省 true）', /embed\s*=\s*opts\.embedImages\s*\?\?\s*true/.test(markdown));
  check('md 真的写出 data: URI', markdown.includes('data:image/png;base64,'));
  check('md 有操作概览表', markdown.includes('操作概览'));
}

if (shotPage) {
  check('导出 md 时传了 embedImages: true', /embedImages:\s*true/.test(shotPage));
  const iZip = shotPage.indexOf('buildImageZip(');
  const iMd = shotPage.indexOf('buildMarkdown(');
  check('buildImageZip 只服务「导出图片包」，不在 md 路径上', iZip > 0 && iZip > iMd, `zip@${iZip} md@${iMd}`);
  check('md 下载不再附带 assets 压缩包', !/assets\.zip|'-assets'/.test(shotPage));
}

console.log('\n=== ⑤ 自证：读到的都是真文件 ===');
check('被测源码都在盘上且非空',
  [popup, shotPage, shotHtml, capture, cs, annotate, docx, markdown].every((s) => Boolean(s && s.length > 400))
  && Boolean(manifest.permissions?.length));

const passed = results.filter(Boolean).length;
console.log(`\n=== 汇总：${passed}/${results.length} 通过 ===`);
if (passed !== results.length) {
  results.forEach((ok, i) => {
    if (!ok) console.log(`  第 ${i + 1} 项失败`);
  });
  process.exit(1);
}
console.log('RESULT: OK');

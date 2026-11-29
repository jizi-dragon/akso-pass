// 自动截图需求判据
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

// 读源码并剥注释
function code(rel) {
  const p = join(SRC, rel);
  if (!existsSync(p)) return null;
  return stripComments(readFileSync(p, 'utf8'));
}
function raw(rel) {
  const p = join(SRC, rel);
  return existsSync(p) ? readFileSync(p, 'utf8') : null;
}

console.log('=== ① 截图权限走「所有网站」而不是全网通配 ===');
const manifest = JSON.parse(readFileSync(join(EXT, 'manifest.json'), 'utf8'));
const optional = manifest.optional_host_permissions ?? [];
const required = manifest.host_permissions ?? [];
check(
  'manifest 的可选主机权限里有「所有网站」(all-sites)',
  optional.some((p) => p === '<all_urls>') || required.some((p) => p === '<all_urls>'),
  `optional=${JSON.stringify(optional)}`,
);
check(
  '全网通配（登录流用）仍在可选主机权限里',
  optional.some((p) => /^\*:\/\/\*\/\*$/.test(p)),
  JSON.stringify(optional),
);

const popup = code('ui/popup/popup.ts');
check('popup.ts 存在且非空', Boolean(popup && popup.length > 1000));
if (popup) {
  // 开录按钮处理器
  const mHandler = /shotBtn\??\.addEventListener\(\s*'click'/.exec(popup);
  const idxHandler = mHandler ? mHandler.index : -1;
  check('能在 popup.ts 里定位开录按钮的 click 处理器', idxHandler >= 0, `@${idxHandler}`);
  const body = idxHandler > 0 ? popup.slice(idxHandler) : '';
  const iReq = body.indexOf('permissions.request');
  const iAwait = body.indexOf('await');
  check(
    '开录处理器里有 permissions.request',
    iReq > 0,
    iReq > 0 ? `@+${iReq}` : '没有 ⇒ 截图权限永远拿不到',
  );
  check(
    'permissions.request 出现在该处理器**第一个 await 之前**',
    iReq > 0 && iAwait >= 0 && iReq < iAwait,
    `request@+${iReq} await@+${iAwait}（用户手势在 await 之后就失效了）`,
  );
}

const shotPage = code('ui/shot/shot.ts');
if (shotPage) {
  check('自动截图页有「授予截图权限」的入口（permissions.request）', shotPage.includes('permissions.request'));
  check('自动截图页用 permissions.contains 判断当前是否已授权', shotPage.includes('permissions.contains'));
}
const shotHtml = raw('ui/shot/shot.html');
if (shotHtml) {
  check('shot.html 有授权横幅 #perm-bar 与按钮 #grant', shotHtml.includes('id="perm-bar"') && shotHtml.includes('id="grant"'));
}

console.log('\n=== ② 录制范围是整个浏览器 ===');
const capture = code('background/core/shot-capture.ts');
check('shot-capture.ts 存在且非空', Boolean(capture && capture.length > 4000));
if (capture) {
  // 窗口过滤比较
  const windowFilters = [...capture.matchAll(/(?:running|state|active)\.windowId\s*!==|tab\.windowId\s*!==/g)];
  check(
    '没有按 windowId 过滤页签（多窗口录制的前提）',
    windowFilters.length === 0,
    windowFilters.length > 0 ? `${windowFilters.length} 处窗口比较` : '零处',
  );
  check('开录时会把录制器铺到整个浏览器（attachAllTabs）', /attachAllTabs\s*\(/.test(capture));
  // attach 函数定义位置
  const iDef = capture.indexOf('async function attachAllTabs');
  const iCall = capture.indexOf('await attachAllTabs(');
  check('attachAllTabs 既有定义也被 startShot 调用', iDef > 0 && iCall > 0, `def@${iDef} call@${iCall}`);
  // 停止时的页签查询
  const removals = [...capture.matchAll(/chrome\.tabs\.query\(\{([^}]*)\}\)/g)].map((m) => m[1].trim());
  check(
    'onRemoved 收尾用的是全浏览器 tabs.query({})',
    removals.some((a) => a === ''),
    `query 形态=${JSON.stringify(removals)}`,
  );
  check(
    '最后一页签关掉才收尾（reason 文案还在）',
    capture.includes('录制的页签都已关闭'),
  );
  check(
    '站点授权 pattern 用不带端口的 host（match pattern 不接受端口）',
    capture.includes('const pattern = `*://${hostBare}/*`'),
  );
  check('截图失败不再整体抛出（降级为"只记文字"）', /hasImage:\s*false|hasImage: false|image = null/.test(capture) || capture.includes('没有截图权限'));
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
  check('docx 带默认样式 word/styles.xml', docx.includes("word/styles.xml") && docx.includes('[Content_Types].xml'));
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
  //   前者在前，用裸字符串比会**假红**（本轮踩过）。
  const iZip = shotPage.indexOf('buildImageZip(');
  const iMd = shotPage.indexOf('buildMarkdown(');
  check('buildImageZip 只服务「导出图片包」，不在 md 路径上', iZip > 0 && iZip > iMd, `zip@${iZip} md@${iMd}`);
  check('md 下载不再附带 assets 压缩包', !/assets\.zip|'-assets'/.test(shotPage));
}

console.log('\n=== ⑤ 自证：读到的都是真文件 ===');
check('8 份被测源码都在盘上且非空',
  [popup, shotPage, shotHtml, capture, annotate, docx, markdown].every((s) => Boolean(s && s.length > 400))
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

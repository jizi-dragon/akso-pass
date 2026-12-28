// 截图判据的反证（对应当前商店合规版 verify-shot.mjs）
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..', '..');
const SRC = join(ROOT, 'packages', 'extension', 'src');
const EXT = join(ROOT, 'packages', 'extension');
const CHECK = join(HERE, 'verify-shot.mjs');

function edit(file, find, replace) {
  const original = readFileSync(file, 'utf8');
  const crlf = original.includes('\r\n');
  const norm = (s) => s.replace(/\r\n/g, '\n');
  const src = norm(original);
  const needle = norm(find);
  if (src.split(needle).length !== 2) {
    throw new Error(`injection anchor hits ${src.split(needle).length - 1} times in ${file}`);
  }
  writeFileSync(file, crlf ? norm(src.replace(needle, norm(replace))).replace(/\n/g, '\r\n') : src.replace(needle, norm(replace)), 'utf8');
  return original;
}

const CASES = [
  {
    file: join(EXT, 'manifest.json'),
    find: '  "action": {',
    replace: '  "content_scripts": [{ "matches": ["<all_urls>"], "js": ["content/title-hook.js"] }],\n  "action": {',
    expect: 'manifest 不再静态注入全站内容脚本',
    why: '恢复静态 <all_urls> 内容脚本会让商店审核认为扩展要求全站常驻访问',
  },
  {
    file: join(EXT, 'manifest.json'),
    find: '  "host_permissions": [\n    "https://www.dragonrain.top/api/*"',
    replace: '  "host_permissions": [\n    "*://*/*",\n    "https://www.dragonrain.top/api/*"',
    expect: 'host_permissions 不含全站通配',
    why: '把通配写进必选主机权限会触发全站读取警告，且启动时无法按需授权',
  },
  {
    file: join(SRC, 'background/content-scripts.ts'),
    find: 'if (allSites) out.push(...(await configuredSiteOrigins()));',
    replace: 'if (allSites) out.push(ALL_SITES_ORIGIN);',
    expect: '统一授权后只展开已添加账号的站点，不把全站通配交给注册器',
    why: '把通配直接交给脚本注册器会绕过「只对已添加账号站点注入」的边界',
  },
  {
    file: join(SRC, 'background/content-scripts.ts'),
    find: '  const origins = await grantedSiteOrigins();',
    replace: '  const consent = await hasCurrentPrivacyConsent();\n  const origins = await grantedSiteOrigins();',
    expect: '内容脚本按站点授权直接注册，不再有隐私同意前置门禁',
    why: '重新引入隐私同意门禁会让未同意用户拿不到页面脚本',
  },
  {
    file: join(SRC, 'background/core/shot-capture.ts'),
    find: "  if (tabId !== running.tabId) {\n    return { ok: false, error: '只记录开始时选中的当前页签' };",
    replace: "  if (false) {\n    return { ok: false, error: '只记录开始时选中的当前页签' };",
    expect: '只记录开始所选页签的事件',
    why: '不限制页签就会把其他页签的记录混进录制',
  },
  {
    file: join(SRC, 'background/core/shot-capture.ts'),
    find: "    const running = await loadActive();\n    if (!running || tabId !== running.tabId) return;\n    try {\n      await injectRecorder(tabId, running.sessionId);",
    replace: "    const running = await loadActive();\n    if (!running) return;\n    try {\n      await injectRecorder(tabId, running.sessionId);",
    expect: '页签刷新只为录制页签重挂录制器',
    why: '刷新其他页签也重挂录制器会扩大录制范围',
  },
  {
    file: join(SRC, 'background/core/shot-capture.ts'),
    find: '  if (!tab.active) {',
    replace: '  if (false) {',
    expect: '非前台页签跳过截图（只记文字）',
    why: '对非前台页签截图会截到别的页面，属于错误取证',
  },
  {
    file: join(SRC, 'shared/shot-annotate.ts'),
    find: '  ctx.save();',
    replace: '  ctx.save();\r\n  ctx.fillStyle = "rgba(15, 23, 42, 0.55)";\r\n  ctx.fillRect(0, 0, 10, 10);',
    expect: '标注里没有任何填充',
    why: '压暗遮罩会盖住框外内容（用户明确反感）',
  },
  {
    file: join(SRC, 'shared/markdown.ts'),
    find: 'opts.embedImages ?? true',
    replace: 'opts.embedImages ?? false',
    expect: 'md 默认内嵌图片',
    why: '不内嵌就退回到"另发一个 assets.zip"，用户只拿 .md 时图片全裂',
  },
  {
    file: join(SRC, 'shared/docx.ts'),
    find: '<w:footerReference w:type="default" r:id="rIdFooter"/>',
    replace: '',
    expect: 'docx 有页脚页码',
    why: '没有页脚 ⇒ 打印出来的手册翻页即散',
  },
];

const results = [];
function check(label, ok, detail = '') {
  results.push(ok);
  console.log(`  ${ok ? 'OK  ' : 'FAIL'} ${label}${detail ? '  ' + detail : ''}`);
}

function runCheck() {
  const r = spawnSync(process.execPath, [CHECK], { cwd: ROOT, encoding: 'utf8' });
  return { code: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
}

console.log('=== 前提：判据现在是绿的 ===');
const base = runCheck();
check('基线：verify-shot.mjs 全绿', base.code === 0, `exit=${base.code}`);

for (const [i, c] of CASES.entries()) {
  console.log(`\n=== 反证 ${i + 1}/${CASES.length}：${c.why} ===`);
  let original;
  try {
    original = edit(c.file, c.find, c.replace);
  } catch (e) {
    check('注入点存在且唯一', false, e instanceof Error ? e.message : String(e));
    continue;
  }
  try {
    const bad = runCheck();
    const failLine = bad.out.split(/\r?\n/).find((line) => line.includes('FAIL') && line.includes(c.expect));
    check(`注入缺陷后变红，且红的是「${c.expect}」`, bad.code === 1 && Boolean(failLine), failLine ? '命中' : `exit=${bad.code}`);
  } finally {
    writeFileSync(c.file, original, 'utf8');
  }
}

console.log('\n=== 还原：逐字节核对 ===');
const after = runCheck();
check('还原后判据重新全绿', after.code === 0, `exit=${after.code}`);

const passed = results.filter(Boolean).length;
console.log(`\n=== 汇总：${passed}/${results.length} 通过 ===`);
if (passed !== results.length) {
  results.forEach((ok, i) => {
    if (!ok) console.log(`  第 ${i + 1} 项失败`);
  });
  process.exit(1);
}
console.log('RESULT: OK');

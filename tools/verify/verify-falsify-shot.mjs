// 截图判据的反证
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..', '..');
const SRC = join(ROOT, 'packages', 'extension', 'src');
const EXT = join(ROOT, 'packages', 'extension');
const CHECK = join(HERE, 'verify-shot.mjs');

// 反证用例表
const CASES = [
  {
    file: join(EXT, 'manifest.json'),
    find: ',\r\n    "<all_urls>"',
    replace: '',
    expect: 'manifest 的可选主机权限里有「所有网站」',
    why: '没有 all-sites 权限 ⇒ captureVisibleTab 必然抛错，每步都只剩文字',
  },
  {
    file: join(SRC, 'ui/popup/popup.ts'),
    find: "shotRunning === null ? chrome.permissions.request({ origins: ['<all_urls>'] })",
    replace: "shotRunning === null ? (await Promise.resolve(), chrome.permissions.request({ origins: ['<all_urls>'] }))",
    expect: 'permissions.request 出现在该处理器**第一个 await 之前**',
    why: '手势在 await 之后失效 ⇒ 授权气泡不弹',
  },
  {
    file: join(SRC, 'background/core/shot-capture.ts'),
    find: 'if (running && running.sessionId === sessionId) {',
    replace: 'if (running && running.windowId !== 0) return false;\r\n  if (running && running.sessionId === sessionId) {',
    expect: '没有按 windowId 过滤页签',
    why: '按窗口过滤 ⇒ 新窗口/新页签的操作全丢（本功能的原始缺陷）',
  },
  {
    file: join(SRC, 'background/core/shot-capture.ts'),
    find: 'const pattern = `*://${hostBare}/*`;',
    replace: 'const pattern = `*://${host}/*`;',
    expect: '站点授权 pattern 用不带端口的 host',
    why: 'match pattern 不接受端口 ⇒ 带端口的站点永远"缺少授权"',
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

/** 跑一次判据，返回 {code, out} */
function runCheck() {
  const r = spawnSync(process.execPath, [CHECK], { cwd: ROOT, encoding: 'utf8' });
  return { code: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
}

console.log('=== 前提：判据现在是绿的 ===');
const base = runCheck();
check('基线：verify-shot.mjs 全绿', base.code === 0, `exit=${base.code}`);

for (const [i, c] of CASES.entries()) {
  console.log(`\n=== 反证 ${i + 1}/${CASES.length}：${c.why} ===`);
  const original = readFileSync(c.file, 'utf8');
  if (!original.includes(c.find)) {
    check(`注入点存在（${c.file.split(/[\\/]/).slice(-2).join('/')}）`, false, '找不到要替换的片段 ⇒ 这条反证是空的');
    continue;
  }
  try {
    writeFileSync(c.file, original.replace(c.find, c.replace));
    const bad = runCheck();
    const failLine = bad.out
      .split(/\r?\n/)
      .find((line) => line.includes('FAIL') && line.includes(c.expect));
    check(`注入缺陷后变红，且红的是「${c.expect}」`, bad.code === 1 && Boolean(failLine), failLine ? '命中' : `exit=${bad.code}`);
  } finally {
    writeFileSync(c.file, original);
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

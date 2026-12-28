// 用户文档一致性判据
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..', '..'); // tools/verify/ → 仓库根（两层）

const results = [];
function check(label, ok, detail = '') {
  results.push(ok);
  console.log(`  ${ok ? 'OK  ' : 'FAIL'} ${label}${detail ? `  ${detail}` : ''}`);
}

const MANUAL = join(ROOT, 'docs', 'USER-MANUAL.md');
const manual = readFileSync(MANUAL, 'utf8');
const lines = manual.split('\n');

/** 带时间标记的行 = 正确的历史留痕，**不要动** */
const HISTORICAL = /v3\.\d|已废除|已删除|已整体废除|再也解不开|已经不存在|原先那套|旧版/;

console.log('=== 1. 前提自证：文档确实被读到了 ===');
check('USER-MANUAL.md 非空且像一份手册', manual.length > 3000 && lines.length > 100,
  `${lines.length} 行 / ${manual.length} 字符`);

// 现状语气的假陈述
const FALSE_CLAIMS = [
  {
    pat: /AES-GCM\s*加密(保存|存放)在?本机|AES-GCM\s*加密存放本机/,
    why: '本机凭据存储 v3.18 已整体废除 —— 口令存云端，本机不留',
  },
  {
    pat: /不上传任何服务器/,
    why: '口令**上传**云端账号库（服务端 Fernet 加密落库）',
  },
  {
    pat: /任何服务器（包括扩展作者）都(拿不到|看不到)/,
    why: '同上：口令在服务端，这条承诺已不成立',
  },
  {
    pat: /备份文件\s*[=＝]\s*密码本|等效密码本|内含解密种子|带着解密所需的密钥种子/,
    why: 'v3.18 起导出物**不含任何凭据材料**（无口令、无种子）',
  },
  {
    pat: /含加密密码|含加密口令/,
    why: '导出物只含元数据（站点/页签名/盒子/账号名）',
  },
  {
    pat: /文件自带的密钥种子解密|用\*\*本机的密钥重新加密\*\*入库/,
    why: '导出物里既没有种子也没有密文',
  },
  {
    pat: /账号与加密密码存在\*\*本机|密码存在\*\*本机/,
    why: '账号与口令存在**云端账号库**，本机只留不含口令的只读副本',
  },
];

console.log('\n=== 2. 面向用户的"数据在哪 / 备份含什么"不得与代码相反 ===');
let falseHits = 0;
for (const { pat, why } of FALSE_CLAIMS) {
  for (let i = 0; i < lines.length; i++) {
    if (!pat.test(lines[i])) continue;
    if (HISTORICAL.test(lines[i])) continue; // 正确的历史留痕
    if (/不含|不再等同于|没有|不是/.test(lines[i])) continue;
    console.log(`  FAIL L${i + 1}: ${lines[i].trim().slice(0, 96)}`);
    console.log(`        理由：${why}`);
    falseHits++;
  }
}
check('没有"现状语气"的假陈述', falseHits === 0, falseHits ? `${falseHits} 处` : '');

console.log('\n=== 3. 而"真相"必须被明说（防止有人把假陈述删掉却不补真相）===');
check('文档明说口令在**云端账号库**', /云端账号库/.test(manual));
check('文档明说本机**不保存口令**', /不留口令|不保存口令|不含口令/.test(manual));
check('文档明说云端同步且跨机自动恢复', /账号、站点、盒子都以云端为准/.test(manual)
  && /登录同一个云端账号，数据会自动回来/.test(manual)
  && /登录同一个云端账号即可同步/.test(manual));
check('文档不再宣传已移除的导入数据/导出数据入口', !/导入数据|导出数据/.test(manual));

console.log('\n=== 4. manifest 的商店描述也必须与现状一致 ===');
const manifest = JSON.parse(
  readFileSync(join(ROOT, 'packages', 'extension', 'manifest.json'), 'utf8'),
);
const desc = String(manifest.description ?? '');
check('manifest.description 不再声称本地加密保存', !/AES-?GCM|加密保存|本地保存/.test(desc),
  desc.slice(0, 60));
check('manifest.description 提到账号存云端', /云端/.test(desc), '');

console.log('\n=== 5. 翻译图标的落地开关必须与用户手册/代码一致 ===');
const translateHtml = readFileSync(
  join(ROOT, 'packages', 'extension', 'src', 'ui', 'translate', 'translate.html'),
  'utf8',
);
const translateContent = readFileSync(
  join(ROOT, 'packages', 'extension', 'src', 'content', 'translate.ts'),
  'utf8',
);
const translateUi = readFileSync(
  join(ROOT, 'packages', 'extension', 'src', 'ui', 'translate', 'translate.ts'),
  'utf8',
);
const translateSettings = readFileSync(
  join(ROOT, 'packages', 'extension', 'src', 'shared', 'translate-settings.ts'),
  'utf8',
);

check('翻译面板有「点图标时填充输入框」开关',
  /id="icon_fill_enabled"/.test(translateHtml) && /for="icon_fill_enabled"/.test(translateHtml));
check('开关关闭时标题/说明改为复制',
  /iconPathTitle\.textContent = fill \? '点图标回填原文' : '点图标复制译文'/.test(translateUi)
  && /iconActionDesc\.textContent = fill/.test(translateUi));
check('隐私默认关闭：总开关、悬浮图标、点图标填充都默认 false',
  /translate_enabled: false/.test(translateSettings)
  && /floating_icon_enabled: false/.test(translateSettings)
  && /icon_fill_enabled: false/.test(translateSettings));
check('内容脚本按开关分流到填充/剪贴板',
  /settings\.icon_fill_enabled/.test(translateContent)
  && /writeClipboard\(reply\.text/.test(translateContent));
check('用户手册说明该开关且标明默认关闭', /点图标时填充输入框/.test(manual) && /只复制到剪贴板/.test(manual) && /默认关闭/.test(manual));
check('用户手册写明内容脚本/联网翻译需先同意隐私告知',
  /隐私告知/.test(manual) && /默认关闭/.test(manual) && /storage\.session/.test(manual));

console.log('\n=== 6. 翻译快捷键 ===');
check('manifest 翻译快捷键是 Ctrl+X',
  manifest.commands?.['translate-input']?.suggested_key?.default === 'Ctrl+X');
check('用户手册写的是 Ctrl+X', /Ctrl\+X/.test(manual));

const passed = results.filter(Boolean).length;
console.log(`\n=== 汇总：${passed}/${results.length} 通过 ===`);
if (passed !== results.length) {
  results.forEach((ok, i) => { if (!ok) console.log(`  第 ${i + 1} 项失败`); });
  process.exit(1);
}
console.log('RESULT: OK');

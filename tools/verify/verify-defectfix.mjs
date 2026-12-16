// 缺陷修复回归判据
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripComments as stripCommentsShared } from './_lib/strip-comments.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SRC = path.join(ROOT, 'packages', 'extension', 'src');

let bad = 0;
const ok = (m) => console.log(`  ✓ ${m}`);
const fail = (m) => { console.log(`  ✗ ${m}`); bad++; };

// 剥注释（保留字符串）
const stripComments = stripCommentsShared;

const read = (rel) => readFileSync(path.join(SRC, rel), 'utf8');
const readCode = (rel) => stripComments(read(rel));

// 按花括号配平取函数体
function functionBody(rawCode, signature) {
  const at = rawCode.indexOf(signature);
  if (at < 0) {
    return null;
  }
  // 函数体起点定位
  let i = at;
  let paren = 0;
  for (; i < rawCode.length; i++) {
    const c = rawCode[i];
    if (c === '(') {
      paren++;
    } else if (c === ')') {
      paren--;
      if (paren === 0) {
        i++;
        break;
      }
    }
  }
  const open = rawCode.indexOf('{', i);
  if (open < 0) {
    return null;
  }
  let depth = 0;
  for (let i = open; i < rawCode.length; i++) {
    const c = rawCode[i];
    if (c === '{') {
      depth++;
    } else if (c === '}') {
      depth--;
      if (depth === 0) {
        // 取到的体可能带注释 ⇒ 交给调用方按需再剥
        return rawCode.slice(at, i + 1);
      }
    }
  }
  return null;
}

// ══════════════════════════ 前提
console.log('=== 前提 ===');
const PS = 'background/core/parallel-session.ts';
const SW = 'background/service-worker.ts';
const SHIELD = 'content/shield-main.ts';
const PAR = 'ui/parallel/parallel.ts';
const CLOUD = 'background/core/cloud-store.ts';
const SEND = 'ui/send.ts';

for (const [name, rel] of Object.entries({ PS, SW, SHIELD, PAR, CLOUD, SEND })) {
  try {
    read(rel);
    ok(`${name} 存在（${rel}）`);
  } catch {
    fail(`${name} 读不到（${rel}）—— 文件被挪走了？本判据的锚点要跟着改`);
  }
}
if (bad > 2) {
  console.error('\n前提不成立，后面每条都会误报，直接停。');
  process.exit(2);
}

console.log('\n=== A. `open()` 的 `reused` 只有一个来源（曾经被算成两个值）===');
{
  const code = readCode(PS);
  // A1：不许有"把 reused 写死成字面量"的返回
  const literal = /reused:\s*(false|true)\b/.exec(code);
  if (literal) {
    fail(`出现了字面量 \`reused: ${literal[1]}\`（${literal[0]}）—— `
      + '该字段必须来自"复用判定"那一次计算，不能就地写死（两个来源迟早不一致，且不一致时不报错）');
  } else {
    ok('没有把 `reused` 写死成字面量');
  }
  // 复用 tabId 的声明
  const decl = /const\s+reused\s*=\s*tabId\s*!==\s*null/.exec(code);
  if (!decl) {
    fail('找不到 `const reused = tabId !== null` —— 复用判定的唯一来源没了');
  } else {
    ok('复用判定只算一次（`const reused = tabId !== null`）');
  }
  const uses = (code.match(/\breused\b/g) ?? []).length;
  if (uses < 3) {
    fail(`\`reused\` 全仓只出现 ${uses} 次（应 ≥3：声明 + forensics + return）—— `
      + '少一处就说明又分叉成两个来源了');
  } else {
    ok(`forensics 与 return 共用同一个 \`reused\`（共 ${uses} 次出现）`);
  }
}

console.log('\n=== B. 明文凭据只交给本账号站点自己的 frame（曾经任意 iframe 都能取）===');
{
  // ★★ 断言必须读**剥了注释的代码**，不能读原文：
  const code = readCode(SW);
  const start = code.indexOf('CONTENT_MESSAGE.autoLoginRequest');
  const end = start < 0 ? -1 : code.indexOf('CONTENT_MESSAGE.autoLoginEvent', start);
  const branch = start < 0 || end < 0 ? null : code.slice(start, end);
  if (!branch) {
    fail('找不到 autoLoginRequest 的处理分支（锚点漂了？）');
  } else {
    const body = branch;
    if (!/boundHostOf\(/.test(body)) {
      fail('该分支没有取"本页签绑定的站点 host"（`boundHostOf`）—— 凭据又变成"只要是这个 tab 的 frame 就给"');
    } else {
      ok('取到了页签绑定的站点 host（`boundHostOf`）');
    }
    if (!/originHostOf\(/.test(body)) {
      fail('该分支没有解析请求方的来源域（`originHostOf`）—— 无法判断 frame 属于谁');
    } else {
      ok('解析了请求方 frame 的来源域（`originHostOf`）');
    }
    if (!/senderHost\s*!==\s*boundHostBare|senderHost\s*!==\s*boundHost\b/.test(body)) {
      fail('没有把"请求方来源域"与"绑定站点"做比对 —— 校验存在但没生效');
    } else {
      ok('来源域与绑定站点做了比对（不匹配即拒绝）');
    }
    if (!/hostNoPortOf\(/.test(body)) {
      fail('没有对绑定 host 做去端口归一化 —— 带端口的内网站点会**永远匹配不上**，'
        + '表现为自动填表对这类站点静默失效');
    } else {
      ok('两侧 host 已归一化（去端口），带端口站点不会误伤');
    }
  }
  // B2：归一化助手本身必须在（否则上面的调用是悬空的）
  //   ★ 同样必须读剥过注释的代码：头部说明里提到过这个函数名，
  //     读原文会让这条断言在"函数其实被删了"时照样绿。
  if (!/function\s+originHostOf\(/.test(readCode(SW))) {
    fail('`originHostOf` 没有定义 —— 上面的校验会直接抛（而抛在消息监听器里是静默的）');
  } else {
    ok('`originHostOf` 有定义');
  }
}

console.log('\n=== C. 叛逃清扫走**原生** IDB / CacheStorage（曾经走补丁版 ⇒ 恒不命中）===');
{
  const code = readCode(SHIELD);
  // C1：清扫函数体内不许再出现补丁版的调用
  const rawFn = functionBody(read(SHIELD), 'function nsWipeShared(');
  if (!rawFn) {
    fail('找不到 `nsWipeShared` 函数体（锚点漂了？）');
  } else {
    const body = stripComments(rawFn);
    const patched = /\bindexedDB\.(?:databases|deleteDatabase)\s*\(|\bcaches\.(?:keys|delete)\s*\(/.exec(body);
    if (patched) {
      fail(`清扫里仍在调补丁版 \`${patched[0].trim()}\` —— 补丁会把 ns 前缀**剥掉**、`
        + '删除时又**再加一次**前缀，于是 `startsWith(ns)` 恒为 false：一个库都删不掉，且不报错');
    } else {
      ok('清扫不调用补丁版 IDB/CacheStorage');
    }
    if (!/rawIdbDatabases|rawCachesKeys/.test(body)) {
      fail('清扫没有使用原生函数引用（`rawIdbDatabases` / `rawCachesKeys`）');
    } else {
      ok('清扫使用原生函数引用（能看到真实库名/缓存名）');
    }
  }
  // 原生引用须在补丁前捕获
  const capIdx = code.indexOf('rawIdbDatabases');
  const patchIdx = code.indexOf("patch(idbProto, 'databases'");
  if (capIdx < 0 || patchIdx < 0) {
    fail('找不到原生引用捕获点或 IDB `databases` 补丁点（锚点漂了？）');
  } else if (capIdx > patchIdx) {
    fail('原生引用是在**补丁之后**捕获的 —— 那时它已经是补丁版了，等于没修');
  } else {
    ok('原生引用在补丁之前捕获（顺序正确）');
  }
  if (!/nsWipeSharedDone/.test(readCode(SHIELD)) || !/nsWipeSharedDone/.test(readCode(PS))) {
    fail('清扫结果没有回报（壳侧或后台侧缺 `nsWipeSharedDone`）—— '
      + '"清扫成功且无事可做"与"清扫逻辑没生效"在取证里会长得一模一样');
  } else {
    ok('清扫结果有回报（壳 → 后台 forensics）');
  }
}

console.log('\n=== D. 界面文案不指向已废除的"数据源"控件（v3.18 已删）===');
{
  const stale = [
    { re: /在数据源处/, what: '"在数据源处…"' },
    { re: /重新点击「云端」/, what: '"重新点击「云端」"' },
    { re: /点击「云端」/, what: '"点击「云端」"' },
  ];
  for (const [rel, label] of [[PAR, 'parallel.ts'], [CLOUD, 'cloud-store.ts']]) {
    // 读文本（不剥注释）
    const text = readCode(rel);
    const hits = stale.filter((s) => s.re.test(text));
    if (hits.length) {
      fail(`${label} 里仍有指向不存在控件的文案：${hits.map((h) => h.what).join('、')}`);
    } else {
      ok(`${label} 无"数据源"残留指令（已剥注释，只看代码）`);
    }
  }
  // D2：必须指向真实存在的控件
  const real = /重新登录/.test(read(CLOUD));
  if (!real) {
    fail('cloud-store.ts 的报错文案没有指向「重新登录」—— 用户仍然不知道该点哪里');
  } else {
    ok('报错文案指向真实存在的控件（「重新登录」）');
  }
}

console.log('\n=== E. 3 秒轮询不再无条件写盘（曾经稳态每 3 秒一次磁盘写）===');
{
  // 读平行管理页源码
  const code = readCode(PAR);
  const loadBody = functionBody(read(PAR), 'async function loadSites(');
  if (!loadBody) {
    fail('找不到 `loadSites` 函数体（锚点漂了？）');
  } else {
    const body = stripComments(loadBody);
    // 轮询路径不许直接写盘
    const direct = [...body.matchAll(/chrome\.storage\.local\.(set|remove)\(/g)];
    if (direct.length) {
      fail(`\`loadSites()\` 里仍有 ${direct.length} 处直接写 \`chrome.storage.local\` —— `
        + '它由 3s 轮询驱动，稳态下会一直写同一个值。写盘要收进有守卫的函数里');
    } else {
      ok('`loadSites()` 自身零写盘（写盘全部委托给带守卫的函数）');
    }
    // E2：它确实调了清理（否则旧的本地名单永远留在盘上）
    if (!/purgeLegacyHostLists\(/.test(body)) {
      fail('`loadSites()` 没有调用 `purgeLegacyHostLists()` —— 旧版本的本地名单不会被清理');
    } else {
      ok('`loadSites()` 调用了旧名单清理');
    }
  }

  const purgeBody = functionBody(read(PAR), 'async function purgeLegacyHostLists(');
  if (!purgeBody) {
    fail('找不到 `purgeLegacyHostLists()` 函数体');
  } else {
    const body = stripComments(purgeBody);
    const call = [...body.matchAll(/chrome\.storage\.local\.remove\(/g)];
    if (call.length !== 1) {
      fail(`\`purgeLegacyHostLists()\` 里有 ${call.length} 处 \`remove\`（应恰好 1 处）`);
    } else {
      // ★ 与旧判据同一条道理：**看上一行非空内容是不是守卫**，
      const lineStart = body.lastIndexOf('\n', call[0].index) + 1;
      const above = body.slice(0, lineStart).split('\n').reverse();
      const before = above.find((l) => l.trim() && !/^\s*(\/\/|\*|\/\*)/.test(l)) ?? '';
      if (!/^\s*(if\s*\(|\}\s*$)/.test(before)) {
        fail('清理的写盘没有被条件守卫包住（上一行非空内容是 '
          + `\`${before.trim().slice(0, 60)}\`）—— 它由 3s 轮询驱动，稳态下会一直写`);
      } else {
        ok('旧名单清理有守卫（仅在有残留时才写盘）');
      }
    }
    if (!/Array\.isArray\(/.test(body) || !/\.length\s*>\s*0/.test(body)) {
      fail('清理的守卫没有把"空数组"当成已清理 ⇒ 稳态下每次轮询都会写一次盘');
    } else {
      ok('守卫把"空数组"也当作已清理（稳态零写）');
    }
  }
}

console.log('\n=== F. UI 通信层不再把 `undefined` 交给调用点（曾经导致 refreshAll 中断）===');
{
  //   （"判据没变红"，查下去才发现断言读到的是注释）。
  //     根因都是**范围没划对**（规则 23）。
  const code = readCode(SEND);
  const sendBody = functionBody(code, 'export function send(');
  if (!sendBody) {
    fail('找不到 `send()` 的函数体（锚点漂了？）—— 后面四条断言无从谈起');
  } else if (!/chrome\.runtime\.lastError/.test(sendBody)) {
    fail('`send()` 没有读 `chrome.runtime.lastError` —— 拿不到失败原因，且浏览器会报 Unchecked runtime.lastError');
  } else {
    ok('`send()` 读了 `lastError`');
  }
  if (sendBody && !/synthFailure|result:\s*\{\s*ok:\s*false/.test(sendBody)) {
    fail('`send()` 不合成失败响应 ⇒ 空应答会把 `undefined` 交给调用点（读 `res.kind` 抛 TypeError）');
  } else if (sendBody) {
    ok('`send()` 合成失败响应（形状与后台 `dispatch` 的失败分支一致）');
  }
  if (sendBody && !/setTimeout\(/.test(sendBody)) {
    fail('`send()` 没有超时 —— 后台忙/SW 未起时调用点会永久 pending');
  } else if (sendBody) {
    ok('`send()` 有超时兜底');
  }
  if (sendBody && !/\blog\.(warn|error|info|debug)\(/.test(sendBody)) {
    fail('`send()` 的失败路径没有留痕（体内无 `log.*` 调用）—— '
      + '静默的合成失败与"后台正常回了空数据"不可分（规则 29）');
  } else if (sendBody) {
    ok('`send()` 的失败有留痕（体内 `log.*` 调用）');
  }
}

console.log('\n=== G. 浏览器层授权变化必须被监听 + 重新门控（v4.2.3）===');
{
  const sw = readFileSync(path.join(ROOT, 'packages', 'extension', 'src', 'background', 'service-worker.ts'), 'utf8');
  const swCode = stripComments(sw);

  for (const ev of ['onAdded', 'onRemoved']) {
    if (!new RegExp(`chrome\\.permissions\\.${ev}\\.addListener`).test(swCode)) {
      fail(`没有监听 \`chrome.permissions.${ev}\` —— `
        + (ev === 'onAdded'
          ? '用户在浏览器里新授权时，`enforcement` 缓存不会失效 ⇒ 卡片一直显示「未授权·已暂停」（用户实测报的就是它）'
          : '收回授权后不重算 ⇒ **DNR 改头规则残留**：没权限了却还在改写鉴权头'));
    } else {
      ok(`监听了 \`chrome.permissions.${ev}\``);
    }
  }

  // 监听体里必须既清缓存、又重新门控
  const handler = functionBody(swCode, 'function onBrowserPermissionsChanged(');
  if (!handler) {
    fail('找不到 `onBrowserPermissionsChanged()` —— 两条监听应该共用它（锚点漂了？）');
  } else {
    if (!/invalidateEnforcementCache\(\)/.test(handler)) {
      fail('授权变化时没有 `invalidateEnforcementCache()` ⇒ 缓存不失效，卡片状态不会变');
    } else {
      ok('授权变化时清了授权健康缓存');
    }
    if (!/parallelSession\.restore\(\)/.test(handler)) {
      fail('授权变化时没有 `parallelSession.restore()` ⇒ **规则与 token/Cookie 快照没重新门控**，'
        + '收回授权后改头规则会残留（只清缓存是"半个修复"，而它看起来完全正常）');
    } else {
      ok('授权变化时重新门控（restore）');
    }
    if (!/\blog\.(warn|error)\(/.test(handler)) {
      fail('`restore()` 失败时没有留痕 ⇒ "授权变了但规则没重装"是静默的');
    } else {
      ok('`restore()` 失败有留痕');
    }
  }
}

console.log('\n=== H. 授权判定不得被扩展自己的通配声明弄真（v4.2.3 → v4.2.12 换向）===');
{
  const par = readFileSync(path.join(ROOT, 'packages', 'extension', 'src', 'ui', 'parallel', 'parallel.ts'), 'utf8');
  const parCode = stripComments(par);

  const ensure = functionBody(parCode, 'async function ensureHostPermission(');
  if (!ensure) {
    fail('找不到 `ensureHostPermission()` 的函数体（锚点漂了？）');
  } else {
    if (/\.includes\(\s*['"`][^'"`]*\*\/\*[^'"`]*['"`]\s*\)/.test(ensure)
      || /\.some\([^)]*includes\(/.test(ensure)) {
      fail('授权判定里出现了"包含通配"的写法 ⇒ `getAll().origins` 里那条**声明本身**会让它恒真，'
        + '于是判据永远为真（用户实测报过"删任何站点都弹未能回收"）');
    } else {
      ok('授权判定不是"包含通配"的恒真形态');
    }
    // H2：必须真的问一次"是否已被覆盖"，而不是猜
    if (!/chrome\.permissions\s*\.\s*contains\(/.test(ensure)) {
      fail('授权判定没有调 `chrome.permissions.contains()` ⇒ 它只能靠猜，'
        + '而"已被更宽授权覆盖"是 Chrome 的真实语义（v4.2.9 实测：那种情况下'
        + '具体 origin 不会出现在 `getAll()` 里，请求也不弹窗）');
    } else {
      ok('授权判定实查了一次 `permissions.contains()`');
    }
    if (!/chrome\.permissions\s*\.\s*request\(/.test(ensure)) {
      fail('`ensureHostPermission()` 没有 `permissions.request()` —— 它就不再是"补齐授权"了');
    } else {
      ok('`ensureHostPermission()` 会发起授权请求');
    }
  }

  // 手势路径必须同步发起
  const wide = functionBody(parCode, 'function requestWideHostPermission(');
  if (!wide) {
    fail('找不到 `requestWideHostPermission()` —— 登录那一次手势里就没有地方要通配授权了，'
      + '结果是每换一个站点都会弹一次窗（用户明确要求不要再看到授权这件事）');
  } else {
    const body = wide.slice(wide.indexOf('{') + 1).split('\n').map((l) => l.trim());
    // 手势路径分段检查
    const joined = wide.split('\n')
      .filter((l) => !l.trim().startsWith('//') && !l.trim().startsWith('*') && !l.trim().startsWith('/*'))
      .join(' ');
    const firstStmt = joined.slice(joined.indexOf('{') + 1).split(';')[0].trim();
    if (!/^return\s+chrome\.permissions\s*\.\s*request\(/.test(firstStmt)) {
      fail('`requestWideHostPermission()` 的**第一句可执行代码**不是 `chrome.permissions.request(...)` —— '
        + `实际是 \`${firstStmt.slice(0, 80)}\`。晚一步用户手势就失效，Chrome 会`
        + '**不弹窗、不报错、返回 false**（本仓 v4.2.7 / v4.2.9 连着栽过两次）');
    } else {
      ok('通配授权在函数第一句就发起（手势未失效）');
    }
  }

  if (!/authReloginBtn\.addEventListener\(\s*'click'/.test(parCode)
    || !/capture:\s*true/.test(parCode)) {
    fail('登录按钮上没有捕获阶段的授权监听器 ⇒ 手势可能先被设备流那一路的 await 吃掉');
  } else {
    ok('登录按钮上挂了捕获阶段的授权监听器');
  }
}

console.log('\n=== I. 站点地址先做 host 校验再发云端（2026-12-11 用户现场：中文名填进地址框）===');
{
  // 症状：把「联邦制药本地配置环境」填进**地址**框，客户端 `parseSiteInput` 原样把它当 host，
  // `if (!host)` 那道判据放行 ⇒ 一路到云端才 400「不是有效的域名」。
  // 判据：① 有与云端逐字一致的 host 正则；② `par.upsertSite` 之前必须走 `siteHostError()`；
  //       ③ 协议要一起发出去（否则 http 站点在云端被记成 https）。
  const pc = stripComments(readFileSync(path.join(SRC, 'ui', 'parallel', 'parallel.ts'), 'utf8'));
  if (!/const SITE_HOST_RE = \/\^\[a-z0-9\]/.test(pc)) {
    fail('没有 `SITE_HOST_RE` —— 地址栏里的中文名/带路径的串会一路发到云端才被 400');
  } else {
    ok('有 host 正则 `SITE_HOST_RE`');
  }
  if (!/function siteHostError\(/.test(pc)) {
    fail('没有 `siteHostError()` —— 添加站点与编辑站点各写一份校验就会漂');
  } else {
    ok('校验收敛在 `siteHostError()` 一处');
  }
  // 2026-12-14 层级重构：添加站点改为「项目组里的 ＋ 添加站点」弹窗（openSiteCreator），旧 siteForm 已删
  const formAt = pc.indexOf('function openSiteCreator(');
  const sendAt = pc.indexOf("kind: 'par.upsertSite'", formAt < 0 ? 0 : formAt);
  if (formAt < 0 || sendAt < 0) {
    fail('找不到添加站点的提交流程（`openSiteCreator` / `par.upsertSite`）⇒ 这条判据失去锚点，先修判据');
  } else {
    const scope = pc.slice(formAt, sendAt);
    if (!/siteHostError\(/.test(scope)) {
      fail('`par.upsertSite` 之前没有 `siteHostError()` ⇒ 非法 host 会直接打到云端');
    } else {
      ok('发云端之前先校验 host');
    }
    if (!/hostLike\(/.test(scope) || !/\[rawHost,\s*rawName\]\s*=\s*\[rawName,\s*rawHost\]/.test(scope)) {
      fail('没有「地址/名称填反了就按内容对调」—— 两个输入框只有 placeholder 当标签，填上字就分不出谁是谁');
    } else {
      ok('地址与名称填反时按内容对调');
    }
    if (!/scheme:\s*parsed\.scheme/.test(pc.slice(sendAt, sendAt + 600))) {
      fail('`par.upsertSite` 没带 `scheme` ⇒ http 站点在云端被记成 https（`upsertSiteOnCloud` 默认 https）');
    } else {
      ok('协议随站点一起发给云端');
    }
  }
}

console.log(`\n${bad === 0 ? 'RESULT: OK' : `RESULT: ${bad} 处不符`}`);
process.exit(bad === 0 ? 0 : 1);

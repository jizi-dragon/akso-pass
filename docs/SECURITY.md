# 安全模型与残余风险

适用版本：**v4.10.0**（隐私同意一次长期有效，后续更新不再重复弹窗；翻译总开关默认开启，悬浮图标与点图标填充仍默认关闭；移除问题反馈管理模块与导入/导出入口；发布包强制保留 `manifest.key` 与默认快捷键声明。4.9.30 恢复扩展内自更新与 `alarms`、发布清单和对象存储主机权限；4.9.14 起按用户要求将 DeepSeek API Key 恢复保存在本机扩展存储，更新或重启后保留）。本文回答三个问题：**保护什么**、
**防谁**、**哪些风险是有意接受而不是漏修**。改动涉及信任边界时，请同步更新本文与
`tools/verify/verify-frameisolation.mjs` 的对应断言；权限、隐私同意与内存存储边界另见第四节之后的
「4.9.1 隐私与权限基线」。

---

## 一、资产

| 资产 | 位置 | 泄露后果 |
|---|---|---|
| 平台账号口令 | 云端账号库（服务端加密）；扩展按需取明文，仅交给绑定站点的 frame | 直接登录该账号 |
| 每账号 Bearer token | `chrome.storage.session` 的 `parTokens`（仅内存会话，浏览器退出即失） | 以该账号身份调用平台接口 |
| Cookie 快照（含 HttpOnly） | 同上；按账号注入，不进真实 jar | 会话劫持 / 越权 |
| 云端授权 token、fernetKey | `chrome.storage.local` 的 `cloudAuth`（仅本机扩展存储，不参与浏览器账号同步；4.9.4 起为保持登录持久化，退出账号、授权失效、撤回同意或卸载时清除） | 读云端账号库、取账号口令 |
| 待自动填写的账号凭据 | 仅 Service Worker 内存（旧 `session` 残留启动时读取一次即删） | 短暂获取平台登录态 |
| DeepSeek API Key | `chrome.storage.local` 的 `ql:llmSettings`（仅本机、不参与浏览器账号同步；4.9.14 起按用户要求持久化，扩展更新/重载/重启后保留；点「清除 Key」、撤回同意或卸载清除） | 第三方模型调用额度 / API Key 泄露 |
| 翻译历史 | `chrome.storage.session`（仅内存会话；不落盘、不同步、退出浏览器清除） | 翻译文本泄露 |
| 页面/剪贴板文本 | 仅在同意隐私告知且翻译总开关开启（默认开启，可关闭）后、由用户主动触发时，发往所选第三方引擎 | 业务数据外泄 |
| 设备指纹、账号只读快照（不含口令） | `chrome.storage.local` / IndexedDB | 关联与画像，风险较低 |

## 二、信任边界

```
扩展 SW / 扩展页面（可信）
   │  chrome.runtime 消息（来源由 SW 注入：tabId/frameId/url/origin）
   ▼
content script（ISOLATED，可信代码、不可信运行环境）
   │  window.postMessage（页面 JS 也能收发，故【不可信】）
   ▼
MAIN world 壳（我们的代码，但与页面 JS 同一 realm）
   │
   ▼
页面 JS / 跨域 iframe / 网络（全部不可信）
```

关键结论：**MAIN world 不是安全边界**。页面 JS 能读 MAIN 壳写在 `localStorage` 里的
任何东西，也能伪造 `postMessage`。因此凭据只能在「后台按 frame 来源校验后」下发给
**确属该账号站点**的 frame，壳内的 host 校验只是纵深防御，不能单独承重。

## 三、攻击者能力假设

- 能在**已绑定站点**上执行 JS（XSS、第三方脚本、恶意业务代码）。
- 能在绑定页签内嵌入**任意跨域 iframe**（广告、在线客服、视频）。
- 能向桥发送任意形状的 `postMessage`。
- 能在同机器上读取扩展的 `chrome.storage.local`（本地磁盘读取，非管理员提权）。
- **不在**范围内：Chrome 自身 0day、其他扩展越权、平台服务端鉴权缺陷、物理接触。

## 四、控制矩阵（v4.2.41 起）

| 威胁 | 控制 | 判据 |
|---|---|---|
| 跨域 iframe 收到 bind 并读走 token | `bind` 只投 `{ frameId: 0 }`；下行载荷带 `host`，壳用 `location.host` 拒收 | `verify-frameisolation` A/I；`verify-bindframe`（浏览器） |
| 任意 frame 发 `hello` 换 token | 所有桥上行 op 按 `sender.url` 的 host+port 校验归属，fail-closed | B |
| 页签漫游到外部站点仍保留凭据 | 导航归属用 `ownedBy`（精确 host/子域+端口），越界即解绑并取证 | D |
| 同页签第三方 iframe 借 DNR 加 Bearer | Authorization 规则加 `initiatorDomains`，且只覆盖 `main_frame`/`sub_frame`/`xmlhttprequest`/`websocket`/`other`（v4.2.33 剔除静态资源） | E |
| 同页签第三方 iframe 借回放 Cookie 发 CSRF | Cookie 规则拆三层：strip(1，全类型 remove) + nav(2，main_frame/other set) + sub(2，其余 set 且 `initiatorDomains`=账号站点) | K；`verify-cookiereplay`（浏览器） |
| https 账号被导航到同 host 的 http，Bearer 明文出网 | 按绑定 scheme 给 Authorization 规则加 `regexFilter: '^https://'`（http 账号不加，内网明文照旧） | J；`verify-dnrscheme`（浏览器） |
| https 账号被导航到同 host 的 http，回放 Cookie 明文出网 | 只给 nav/sub 两条 set 规则加 `regexFilter: '^https://'`；strip 仍覆盖 http（v4.2.38） | K；`verify-dnrscheme` D/E |
| `foo.co.uk` 被当成 `co.uk` 的同站 | 公共后缀 / 托管域表 | E |
| 页面伪造 `bagChanged` 注入 Cookie | 名/值形状校验 + 回放侧二次过滤 + 条数/长度上限 | G |
| 页面反复 `needsReload` 制造刷新循环 | 绑定校验之后 + 60s/3 次令牌桶 | C |
| SW 冷启后旧规则叠加，解绑后旧 token 仍被改写 | `restore()` 先整体摘除本扩展会话规则再按持久化重建（v4.2.39） | `verify-ruleidem`（浏览器） |
| 云端请求走明文 / 权限 API 异常时放行 | https 闸门 + `hasHostAccess` fail-closed | F |
| 未同意隐私告知或未授权站点仍被注入脚本 / 发起翻译 | 无静态 `content_scripts`；按同意 + 已授权具体 origin 动态注册；未同意时翻译请求与面板开关 fail-closed | `verify-permgates`、`verify-falsify-permgates`、`verify-load`、`verify-edge` |
| 未同意隐私或用户关闭后仍发生翻译 / 悬浮图标或点击填充在用户不知情时开启 | 未同意不注册翻译脚本且联网请求 fail-closed；同意后翻译总开关默认开启（可在面板关闭），悬浮图标与点图标填充仍默认关闭；仅用户显式开启对应子项后生效 | `verify-permgates`；`verify-user-docs` |
| 自动截图借全站主机权限读取所有页面 | 改为 `activeTab` 临时授权 + 只录制用户点图标时选中的页签；事件按 `sender.tab`/`tabId`/`sessionId` 绑定，切到其他页签不接入 | `verify-shot` 45/45；`verify-falsify-shot` 12/12 |
| 兄弟子域跨账号命中页面缓存 | 缓存分区按注册域（`app.example.com` ↔ `api.example.com`） | 人工/load |
| 日志/取证里的令牌 | 通道级 `redact` + 裸 JWT 形状规则 | `verify-log-redaction` 145/145 |
| 恶意 XLSX 原型污染 / ReDoS | `xlsx` 0.20.3（CDN 版），8MB/1000 行上限 | 依赖锁定 |

## 五、残余风险（有意接受，不是漏修）

1. **云端登录与 DeepSeek Key 保存在本机，其余会话数据仍仅内存**。4.9.4 起按产品要求把云端授权令牌（`cloudAuth`）
   保存在本机 `chrome.storage.local`，关闭浏览器再打开仍保持云端登录；它不参与浏览器账号同步，
   退出账号、401/403 授权失效、撤回同意或卸载扩展时清除，仍不会写进日志。代价是该令牌与账号只读
   快照等本机元数据一样，能被同机可读取扩展 `storage.local` 的主体取得（见第三节攻击者假设），
   这是为登录连续性的明确取舍。平台 token/Cookie 快照、翻译历史仍只存
   `chrome.storage.session`（平台 token 在 SW 重启即失、session 在浏览器重启后清除）。4.9.14 起按用户要求，
   DeepSeek API Key 也保存在本机 `chrome.storage.local`（`ql:llmSettings`），扩展更新、重新加载或重启浏览器后
   仍保留，点「清除 Key」、撤回同意或卸载时删除；它同样可被同机能读取扩展 `storage.local` 的主体取得，
   这是为不再每次更新后重新申请 Key 的明确取舍。待自动填写的
   临时凭据仅在 SW 内存。浏览器完全退出后平台账号需要重新「打开」并由自动填表恢复登录，不保存
   平台凭据到磁盘。
2. **`fernetKey` 按契约留存但当前不参与填表**。它是服务端下发的账号库密钥，和 token
   同处 `cloudAuth`。若确认长期不用，应连同服务端契约一起移除，而不是只删客户端字段。
3. **Web Worker 内打开的 IndexedDB 不受补丁**。主世界只能补 `window.indexedDB`；
   Worker 有独立全局。缓解：页面功能不依赖 Worker 里的账号数据；发现站点确实在 Worker
   中开库时，按"该站点不支持并行"处理。
4. **Cookie 回放靠三层优先级而不是单条 `initiatorDomains`**。`main_frame` 导航
   （reload / 地址栏 / SSO 跳转）常无 initiator，单规则加了会整片掉登录，所以保留
   一条无 initiator 的 nav 规则；跨域 iframe 的请求落到 priority 1 的 strip 规则上。
   Chrome 取"同一请求优先级最高的 modifyHeaders 规则"这一行为是本设计的前提，
   `verify-cookiereplay` 的 E 组反证在真浏览器里盯着它。
   ★ Cookie 的**剥离**规则刻意不按 scheme 限定：http 请求也必须被剥掉真实 jar。
   但**回放**（nav/sub 两条 set）从 v4.2.38 起对 https 账号加 `regexFilter: '^https://'`
   —— 否则账号被降级到同 host 的 http 时，会话 Cookie 会被塞进明文请求，与 v4.2.35
   修掉的 Bearer 是同一类问题。取舍是：http 降级时回放不生效（宁可掉登录，不落明文）。
5. **Authorization 规则仍含 `main_frame`**。平台导出接口靠顶层导航下载、缺头即 401，
   这是兼容性取舍；`initiatorDomains` 已把它限制在站点自己发起的导航。
   ★ `initiatorDomains` 的条目**包含子域**（`verify-dnrscheme` F 组实测）：
   账号页面被重定向到 `www.`/`sub.` 时 Bearer 仍在；反过来说，账号 host 的任意子域
   都被视作"站点自己"，这与 `ownedBy` 的归属判定一致。
6. **同源 iframe 的迟到 bind**：壳若在绑定建立前已置 `unbound`，只投顶层的 bind 不会
   再唤醒它；依赖各 frame 自身的 `hello` 重试。属于边缘时序，未观察到功能影响。
7. **页面总能 DoS 自己所在的页签**（死循环、占满 CPU）。`needsReload` 限流只挡"借扩展
   放大刷新"这一种。
8. **翻译文本出站**：请求由浏览器直发网易有道 / MyMemory，或用户自带 Key 时发 DeepSeek，不经本项目
   服务器；须先同意隐私告知，翻译总开关默认开启但可在翻译面板关闭。含敏感信息的字段不应翻译。
9. **平台服务端鉴权**：客户端只保证呈现层账号分离；若服务端以某凭证返回他人数据，
   属于平台越权缺陷，应向平台方反馈。

### 4.9.1 隐私与权限基线（2026-12-22 Chrome 应用商店整改）

- **静态 `content_scripts` 已移除，主机访问需要明示授权**：`manifest.json` 保留 `optional_host_permissions: ["*://*/*"]`
  作为可选主机权限入口，但没有预授予；4.9.23 起在用户点击「一键授权所有站点」时由浏览器弹窗确认 http/https 全站可选权限，未完成授权时还可在 Alt+Q 轮盘里按站点授权。授权后仍只对已同意隐私告知且已添加的业务站点动态注册页面脚本（见下一条），不会给任意未配置站点注入。`permissions` 保留 `tabs/activeTab/scripting/cookies/storage/webRequest/
  declarativeNetRequestWithHostAccess/webNavigation`，每一项均在 `docs/INSTALL.md` 权限表写明用途。
- **同意先于注入**：首次安装打开 `ui/onboarding/onboarding.html`（竖向文档式阅读，正文框可滚动），同意前
  不注册任何页面脚本；`background/content-scripts.ts` 仅按 `grantedSiteOrigins()` 返回的、
  已在具体 origin 上授予的主机权限动态注册基础 6 脚本；同意一次长期有效，后续版本更新不再重复弹窗；只有同意且翻译总开关开启（默认开启，可关闭）才追加翻译脚本。
  权限移除、站点授权撤回或隐私同意撤回时同步注销对应注册（保留无权限的 no-op 状态）。
- **翻译默认开启**：`TRANSLATE_DEFAULTS` 的 `translate_enabled` 为 `true`，用户显式关闭后保存为 `false`；
  `floating_icon_enabled`、`icon_fill_enabled` 仍为 `false`；未同意时翻译/测试连接/页面翻译消息返回明确错误，不向第三方
  发请求；`translate.ts` 在页面上保留常驻的隐私政策链接。
- **数据最小化**：设备信息、站点/盒子等元数据、截图、统计等仍可存
  `chrome.storage.local`。**4.9.4 起云端授权令牌 `cloudAuth` 也保存在本机 `storage.local`**
  （仅本机、不参与同步，退出账号/授权失效/撤回同意/卸载时清除）；**4.9.14 起按用户要求，DeepSeek API Key
  也保存在本机 `storage.local` 的 `ql:llmSettings`**（仅本机、不参与同步，扩展更新/重新加载/重启后保留，
  点「清除 Key」、撤回同意或卸载时清除）。平台账号会话、翻译历史和待登录凭据仍仅保存在
  `chrome.storage.session` 或 SW 内存。旧版本落盘的平台会话等敏感键
  在升级后迁移一次并立即从 `local` 删除；4.9.1–4.9.3 暂存在会话里的 `cloudAuth` 会在同一浏览器
  会话内升级时迁回 `local`。同意页「撤回同意」会注销脚本、关闭翻译并调用 `clearMemorySecrets()`
  清空内存敏感数据与云端登录令牌。
- **更新边界（4.9.30 恢复 4.9.19–4.9.23 的自更新机制）**：后台定时从 `https://www.dragonrain.top/downloads/akso-pass/latest.json` 检查版本，发现新版时在扩展图标显示 `NEW` 角标；个人中心「软件更新」可下载并更新，未登录不显示更新内容。下载前必须登录 Akso Cloud，用当前云端会话换取短时 HTTPS 地址，并先强制刷新云端清单；下载只在用户点击「下载并更新」后开始，且必须先由用户选择当前加载的安装目录。页面核对目录里的 `manifest.json`、`background.js` 与运行包逐字节一致后才会联网下载；校验清单与包大小、ZIP 路径与条目 CRC/SHA-256、版本、入口文件后才替换该目录文件。更新面板展示下载、校验、写入、重新加载四阶段进度条。新内容先写、旧文件清理后再最后替换 `manifest.json` / `background.js`；写完后先弹出完成提示，由用户确认「重新加载扩展」才调用 `chrome.runtime.reload()`（也可选择「稍后」），中途失败不会重载。**残余风险**：更新包在逻辑上仍是从云端获取并执行的远程代码，更新服务的 HTTPS/域名/云端账号信任一旦失守即可影响扩展；清单仅靠 HTTPS 真实性，没有独立离线签名；写盘失败没有完整事务回滚。升级时清理一次 4.9.18 之前遗留的 `ql:updateState` 本机状态（如存在）。
- **截图最小权限**：`ui/shot` 的录制操作必须由工具栏弹窗点击触发（`activeTab`）；录制中仅在当前
  录制页签位于前台时 `captureVisibleTab` 并标注，事件来源必须是该页签的 `sender.tab` 与同一录屏
  `sessionId`，新开页签/其他页签不会被接入，页签关闭即结束。
- **隐私政策**：<https://www.dragonrain.top/privacy/akso-pass>（akso-cloud 静态页，无脚本、无内联
  样式、严格 CSP）；扩展内告知页、翻译面板、用户手册与安装说明均链接到该地址。

## 六、怎么验证

```powershell
npm run typecheck
npm run build
node tools/verify/verify-frameisolation.mjs     # A–K 十一组，秒级
node tools/verify/verify-falsify-frameisolation.mjs  # 上一条的反证（13 条必须变红）
node tools/verify/verify-bindframe.mjs          # 真装 Chromium：广播 bind 也进不了跨域 iframe（8 项）
node tools/verify/verify-dnrscheme.mjs          # 真装 Chromium：https 限定只对 https 生效；父域 initiator 覆盖子域（8 项，含 Cookie 回放）
node tools/verify/verify-cookiereplay.mjs       # 真装 Chromium：跨域 iframe 借不到回放 Cookie（9 项，含 ping）
node tools/verify/verify-ruleidem.mjs           # 真装 Chromium：杀 SW 再拉起，DNR 规则不叠加（5 项）
node tools/verify/verify-permgates.mjs           # 权限/同意门禁
node tools/verify/verify-falsify-permgates.mjs   # 上一条的反证
node tools/verify/verify-shot.mjs                # 当前页签截图权限/页签边界（45 项）
node tools/verify/verify-falsify-shot.mjs        # 上一条的反证（12 项）
node tools/verify/run-all.mjs --static           # 全部静态用例（数量以 --list 为准）
node tools/verify/verify-load.mjs               # 真装 Chromium，20 项
```

`verify-defect` / `verify-jarhygiene` / `verify-v310` 需要云端会话（账号只存在于云端）；
本机未登录时会 SKIP 或取不到账号，这不是代码回归。

## 七、改动纪律

- 任何"把凭据交给某个 frame"的新路径，必须先回答：**这个 frame 的 `sender.url`
  凭什么算本账号站点**。答不上来就不要下发。
- 任何新的 DNR 规则，必须同时写 `tabIds` 与 `initiatorDomains`（或说明为什么不能）。
- 任何新的日志/取证字段，先过 `redact` / `redactDetail`，并补一条 `verify-log-redaction`。
- 不要用「MAIN world 里已经校验过了」当安全论证——见第二节。
- 「Bearer 仍发父域」是产品决定（见第八节），不是遗漏；要改它先改该节决策与触发条件。
  「平台令牌 / 翻译历史只放内存会话」「隐私同意一次长期有效」「翻译默认开启但可关闭，悬浮图标与点图标填充默认关闭」「无静态 content_scripts」
  是 4.9.1 起的用户隐私/商店合规决定，不要为了省一次重新填表或翻译把它们改回 `storage.local`、
  加回全站 host 权限或常驻 content script。**明确例外**：云端授权令牌 `cloudAuth` 4.9.4 按用户要求恢复本机
  `storage.local` 持久化；DeepSeek API Key 4.9.14 按用户要求恢复本机 `storage.local` 持久化（见第八节台账）；
  不得把这一决定扩大套用到其它敏感会话数据。相关判据在 `verify-permgates` / `verify-falsify-permgates` /
  `verify-cloud-auth`。

## 八、修复台账（审计发现 → 处置 → 判据）

审计报告里的可疑项不是都"已经修了"，这张表逐条说明**处置方式**。判据列写的是
"删掉修复就会红"的那一条，不是"跑过一遍"。

| 发现 | 处置 | 版本 | 判据 |
|---|---|---|---|
| bind 广播到所有 frame，token/Cookie 袋灌进跨域 iframe | `pushDown` 只投 `{ frameId: 0 }`；`handleBind` 再按 `location.host` 与顶层校验 | 4.2.32 | `verify-bindframe` 8/8；frameisolation A/I |
| 桥上行无来源认证，任意 frame 可伪造 `hello`/`storageWrite` | 所有桥 op 按 `sender.url` 的 host+port 校验，失败即丢弃 | 4.2.32 | frameisolation B |
| 导航归属用"权限"判断，通配授权下任意站点都算同站 | `ownedBy`（精确 host/子域+端口），越界即解绑并取证 | 4.2.32 | frameisolation D |
| 页面反复 `needsReload` 制造刷新循环 | 绑定校验之后 + 60s/3 次令牌桶 | 4.2.32 | frameisolation C |
| `parentDomainOf` 取末两段，`foo.co.uk` 被当成 `co.uk` | 多级公共后缀表 + 托管域表 | 4.2.32 | frameisolation E |
| DNR 按 tab 生效，跨域 iframe 可借 Bearer | `initiatorDomains`；Authorization 只给 5 类资源；Cookie 兜底覆盖全部 13 类 | 4.2.32–4.2.37 | frameisolation E/K；`verify-dnrscheme` |
| 回放 Cookie 对跨域 iframe 也生效（CSRF） | strip(1) + nav(2) + sub(2, initiator) 三层 | 4.2.36 | `verify-cookiereplay` 9/9；K |
| https 账号被降级到 http，Bearer / 回放 Cookie 明文出网 | 按绑定 scheme 加 `regexFilter: '^https://'` | 4.2.35 / 4.2.38 | `verify-dnrscheme` 8/8；J |
| 云端权限 API 异常时放行；`normalizeBaseUrl` 允许任意 http | `hasHostAccess` fail-closed + https 闸门 | 4.2.32 | frameisolation F |
| 页面伪造 `bagChanged` 注入任意 Cookie | 名/值形状校验 + 回放侧二次过滤 + 条数上限 | 4.2.32 | frameisolation G |
| `xlsx@0.18.5` 原型污染 / ReDoS | 0.20.3（CDN tarball，npm 无修复版） | 4.2.32 | 依赖锁定；`check_deps` |
| 打码规则漏裸 JWT（无键名的数组项/第三方字段） | 裸 JWT 形状规则 | 4.2.32 | `verify-log-redaction` 145/145 |
| `targetUrl` 未限定协议 | 只接受 http/https，fail-closed | 4.2.34 | 代码闸门（`open()` 入口） |
| 兄弟子域命中同一页面缓存 | 缓存分区按注册域（`app.` ↔ `api.`） | 4.2.32 | `verify-load`；`siteFamilyOf` |
| SW 冷启后 DNR 规则叠加，解绑后旧 token 仍被改写 | `restore()` 先摘除重建 | 4.2.39 | `verify-ruleidem` 5/5 |
| Chrome 应用商店合规：全站 host 与静态内容脚本、无明确同意即注入 | 移除必须的 `<all_urls>` 主机权限与静态 content_scripts；4.9.1–4.9.22 的 `optional_host_permissions` 仅逐站点申请，4.9.23 起可经浏览器弹窗明示「一键授权所有站点」；始终按同意 + 已配置 origin 动态注册；首次安装打开告知页 | 4.9.1；4.9.23 更新授权粒度 | `verify-shot`；`verify-falsify-shot`；`verify-altq-window` |
| 翻译、悬浮图标、点击填充默认开启；翻译数据出站告知不足 | 三项默认关闭；未同意 fail-closed；未同意时面板保留同意提示与政策链接，已同意后隐私与授权入口收至个人中心底部 | 4.9.1 / 4.9.6 | `verify-permgates`；`verify-user-docs` |
| 每次协议版本更新都重新弹窗、翻译默认关闭不符合当前产品要求 | 4.9.33 同意一次长期有效，`hasCurrentPrivacyConsent` 只看 `accepted`；翻译总开关默认 `true`，显式保存 `false` 仍关闭；未同意仍 fail-closed；悬浮图标与点图标填充保持默认关闭 | 4.9.33 | `verify-cloud-auth`；`verify-llm-key`；`verify-permgates`；`verify-user-docs` |
| 更新后插件快捷键丢失 | 发布包强制保留 `manifest.key` 与 4 个默认快捷键声明，避免扩展 ID 变化；不在运行时覆盖用户手动改键 | 4.9.33 | `npm run build`；`npm run pack`；`verify-load` |
| 管理台保留已废弃的问题反馈模块 | 删除问题反馈页签、图片预览、消息与后台取图入口，仅保留用户、发信、更新公告与审计 | 4.9.33 | `verify-cloud-console`；源码禁用检查 |
| 自动截图需「在所有网站上读取数据」且接入新开/其他页签 | 改为工具栏弹窗手势授予的 `activeTab`，只录当前页签；事件绑定 sender/tab/session | 4.9.1 | `verify-shot` 47/47；`verify-falsify-shot` 12/12 |
| 4.9.1 撤销旧全站通配时用通配模式调 `permissions.remove()`，把用户已批的站点授权和云端必需权限一并删掉，内容脚本无法注册，Alt+Q 不自动填账密 | 先 `getAll()` 只移除真实存在的全站通配项；站点 pattern 去端口；补回归判据并做 Chromium 端到端自动填充验证 | 4.9.2 | `verify-shot` 47/47；`verify-falsify-shot` 12/12 |
| Alt+Q 在未授权站点只能先到站点管理手动授权，或误以为轮盘无反应 | 轮盘选择把目标站点交给 SW，在消息处理同步栈内 `permissions.request`；允许后先等待该站点的动态脚本登记完成再打开账号页，拒绝则取消；独立轮盘与页面内浮层两条路径都验证手势传入 | 4.9.3 | `verify-altq-grant` 11/11；Chromium 原生权限弹窗端到端 |
| 云端 token、平台令牌、DeepSeek Key、翻译历史落盘 `storage.local` | 改 `chrome.storage.session` 或 SW 内存，升级迁移并清旧键；撤回同意清内存凭据 | 4.9.1 | `verify-permgates`；`verify-user-docs` |
| 4.9.1 后云端授权令牌只存会话内存，完全退出浏览器后需重新登录云端，影响日常使用 | 按用户要求将 `cloudAuth` 恢复保存到本机 `chrome.storage.local`（不参与同步），保留退出账号/401/403/撤回同意/卸载清理；同会话从 4.9.1–4.9.3 升级时自动迁回，平台令牌/DeepSeek Key/翻译历史仍仅 session/SW 内存；隐私政策版本与文案同步到 2026-12-23 并重新征求同意 | 4.9.4 | `verify-cloud-auth`；`verify-permgates`；`verify-load`；`verify-edge` |
| 4.9.7–4.9.13 将 DeepSeek API Key 收紧到会话内存，每次扩展更新后需重新申请并填写 Key | 按用户要求将 DeepSeek API Key 恢复保存到本机 `chrome.storage.local`（不参与浏览器同步），扩展更新/重新加载/重启浏览器后仍保留；点「清除 Key」、撤回同意或卸载时清除；移除丢失提醒与时间标记；隐私政策版本与文案同步到 2026-12-25 并重新征求同意 | 4.9.14 | `verify-cloud-auth`；`verify-llm-key`；`verify-user-docs`；`verify-load` |
| Alt+Q 在未授权站点选了账号却打不开；旧方案把浏览器权限请求放在后台转发链里，未能在扩展弹窗的点击手势内可靠完成授权 | 在独立/页内轮盘自己的点击处理里先同步调用 `chrome.permissions.request({origins:[host]})`；等待时保持窗口并显示提示；允许后同步内容脚本再 `par.open`。登录后提供「一键授权所有站点」的明示授权卡片，覆盖当前及未来新增的已配置站点 | 4.9.23 | `verify-altq-grant` 23/23；`verify-altq-window`（真实 Chromium）；`verify-shot` 48/48 |

**已决策（2026-11-05，产品确认「都不用改」；第 2 条先后经历 2026-12-22 4.9.1 与 2026-12-23 4.9.4 调整）**：

1. **Bearer 的目标域保持 `host + 父域`**。理由：平台的 SSO/共享 API 可能跨子域，收窄成显式清单需要平台给出权威域名表，否则会把"菜单/导出/附件 401"变成难排查的静默故障。**重新评估的触发条件**：平台提供 `apiHosts` 清单，或出现父域下不可信子域（第三方托管、子域接管）。
2. ~~**cloud token 保持 `chrome.storage.local`**~~ → 2026-12-22（4.9.1）改为 `chrome.storage.session`（Chrome 应用商店上架与隐私合规）→ **2026-12-23（4.9.4）按用户产品决定恢复 `chrome.storage.local` 持久化**：4.9.1–4.9.3 的实际体验是关浏览器即需重登云端，用户明确要求保持登录。权衡：扩展仍只存本机、不参与浏览器同步，退出/失效/撤回/卸载时清除；隐私政策 2026-12-23 版本如实披露并重新征求同意。平台 token/Cookie 快照、翻译历史与临时登录凭据仍仅内存/会话。**DeepSeek API Key 2026-12-25（4.9.14）按用户要求同样例外恢复 `chrome.storage.local` 持久化**：更新/重载/重启仍保留，点「清除 Key」/撤回同意/卸载清除；隐私政策 2026-12-25 版本重新征求同意。
3. **`fernetKey` 按契约留存但当前不参与填表**；若确认长期不用，要连同服务端契约一起删，不能只删客户端字段。

**待环境/已知边界（不是漏修）**：

4. Web Worker 内 IndexedDB（主世界能力边界，已在残余风险 3 说明）；
5. 第三方翻译端点（要"知情同意"式 UI，属产品范围）；
6. `verify-defect` / `verify-jarhygiene` / `verify-v310`（账号只在云端，需登录后补跑）。

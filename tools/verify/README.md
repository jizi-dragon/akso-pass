# tools/verify —— 验证脚本索引

> **这些脚本曾经不存在于版本控制里。**
> 2026-10 之前它们放在 `tmp/`（被 `.gitignore` 忽略，`git ls-files tmp/` = 0），
> 且依赖 `playwright-core` 却**没有在 `package.json` 里声明**——
> 只因为本机 `node_modules/` 里有一次 `npm install --no-save` 的残留才能运行。
> ⇒ **换一台机器、新 clone、CI，一个都跑不起来，而且不报"缺依赖"，只在运行时 `ERR_MODULE_NOT_FOUND`。**
>
> 同样的损失此前已经发生过一次：`tools/e2e/` 一整套（`harness.mjs` / `peek.mjs` /
> `analyze-events.mjs` 等）在"收束清理"中被删除（`git show <删除前提交>:tools/e2e/…` 可取回）。

## 运行前提

```powershell
npm ci            # 依赖现在已显式声明（含 playwright-core）
npm run check:fast  # 先做秒级依赖/类型检查，不改 dist
npm run build       # 验证前必须构建：脚本从 dist/manifest.json 读 key 来算扩展 ID
npm run verify -- --only cloud-console  # 只跑本次改动相关的脚本
npm run verify:cloud-contract          # 云 API 轻量契约：MockCloud ↔ 真实 akso-cloud
npm run verify:static   # 静态层：不启动浏览器
npm run verify:browser  # 最终候选：真起 Chromium / Edge 的回归
npm run check:full      # 最终全量门禁（check + build + 全部验证），每个候选版本跑一次
```

**测试分层（2026-12-28）**：先 `check:fast`，再按改动面用 `--only` 目标脚本；静态层通过后再进
`verify:static`；浏览器层仅在接线完整、构建成功后的候选版本跑一次。不要在每次文案/样式微调后
重跑全量浏览器回归；同一失败先留证归因，不盲目连续重跑。`npm run verify` 仍等价于显式
`--browser` 的完整回归，不会偷偷省略任何脚本。
编排器默认 **4 并发**（`--jobs N` 或 `VERIFY_JOBS=N` 可覆盖），`--static` / `--browser-only`
只决定脚本集合。

**真实登录夹具（2026-12-28）**：浏览器回归不再手工伪造云端会话或向 storage 塞 token。
`_lib/browser-fixture.mjs` 的 `prepareSignedInPass()` 复制一份 `dist/` 到 `tmp/`，启动本机
`MockCloud`，然后在真实扩展页面走邮箱密码登录并等待动态内容脚本注册完成（不修改产品代码）。
`_lib/cloud-fixture.mjs` 只实现测试需要的云端 API；`_lib/tls-origin.mjs` 提供隔离测试用的
本地 HTTPS 原站。`verify-cloud-contract.mjs` 会同时启动真实 `akso-cloud` 源码（同级的
`akso-cloud/src`，可用 `AKSO_CLOUD_ROOT` 指定）和 `MockCloud`，对同一串登录/读/写请求比对
HTTP 状态与响应 JSON 字段形状（21 项，不比较动态值）。它防的是两边契约漂移，不替代各自的
业务行为测试。找不到云端源码时明确 SKIP，不假装通过。

★ **`npm run build` 是硬前提**：每个脚本都做
`JSON.parse(fs.readFileSync(path.join(ROOT, 'dist', 'manifest.json')))`，
用 manifest 的 `key` 反推稳定扩展 ID（`sha256(Base64(key))` 前 32 位十六进制 → 映射成 a–p）。
没有 `dist/` 会直接抛错。

★ **但有两个脚本不需要浏览器**，可以直接单独跑（**秒级**，适合放进日常动手前的自检）：

```powershell
node tools/verify/verify-log-redaction.mjs          # 日志打码验收：170 条
node tools/verify/verify-log-ring.mjs               # 环形缓冲合并写：25 条
node tools/verify/verify-falsify-logredaction.mjs   # 上一条的反证：28/28
node tools/verify/verify-falsify-loglevel.mjs       # 第 16 节的反证（要重新构建）：6/6
```

`run-all.mjs` 只收 `verify-*.mjs` 前缀，所以这两个也在 `npm run verify` 的清单里
（会跟着起一次 Chromium —— 它们自己不用，但编排器统一要求 `--browser`）。
**正因为编排器要起浏览器，所以它们必须能单独跑**：日志打码是改动前就该跑的自检，
不该为了它等几分钟。

★ **脚本会在 `tmp/` 下读写**：Chrome 档案（`tmp/ui-*`）、截图、回归事件流。
`tmp/` 仍是 gitignored（**刻意如此**——里面是浏览器运行时状态，不是源码）。
**规则是：脚本入库，运行产物不入库。**

## 目录结构

| 路径 | 内容 | 何时跑 |
|---|---|---|
| `verify-*.mjs` | **70 个回归用例**（`(Get-ChildItem tools/verify/verify-*.mjs).Count` 实测；28 个需要浏览器）。每个脚本自带断言，输出 `✔/✖` 与 `N/M` 汇总（★ 数量以本表为准，别在别处再抄一份） | 改动 `packages/extension/src/**` 后 |
| `_lib/strip-comments.mjs` | ★ **不是判据，是被判据依赖的公共件**：**字符串感知**的注释剥离器。任何"先剥注释再断言"的脚本都必须用它，**不要自己写剥离正则** —— 非贪婪块注释正则**会跨字符串字面量**匹配，把活代码整段吃掉（`PITFALLS #35`）。 | 写新判据时 |
| `_lib/browser-fixture.mjs` | 浏览器脚本的公共夹具：找 Chromium、复制 `dist/`、授权测试域名、从真实登录页建立云端会话；`prepareSignedInPass()` 返回扩展页 / 模拟云 / 浏览器上下文。 | 写需要云账号的浏览器回归时 |
| `_lib/cloud-fixture.mjs` | 确定性 `MockCloud`：账号/站点/盒子/项目/资料/凭据/管理 API；客户端仍走真实扩展登录与后台消息链。 | 目标浏览器脚本接入夹具时 |
| `_lib/tls-origin.mjs` | 自签证书的本地 HTTPS 原站（127.0.0.1:443），供隔离、Cookie、填充节奏测试使用。 | 需要同源 HTTPS 的浏览器回归时 |
| `verify-cloud-contract.mjs` | **云 API 轻量契约**：真实 `akso-cloud` 与 `MockCloud` 并排比较状态码和响应字段形状（21 项）；`npm run verify:cloud-contract`。 | 改云 API、`MockCloud` 或请求形状时 |
| `probe-create.mjs` | **诊断探针**（不是断言用例）：打印扩展创建页签时的实际状态，用于排障 | 排查"页签没建起来"类问题时 |
| `baseline/*-out.txt` | **历史输出基线**（从 `tmp/` 归档）。用于对照"这次运行与上次是否一致" | 回归出现差异时人工比对 |
| `../e2e-records/vpn-experience-*.mjs` | **4 个真机联调记录**。依赖真实 VPN + `10.100.0.105` 环境，**不参与常规回归** | 只有在那个内网环境里才跑 |

## 回归用例

| 脚本 | 覆盖 | 历史结果 | 需要浏览器 |
|---|---|---|---|
| `verify-v310.mjs` | 平面 1.5 广播隔离 / 轮盘盒分组 / 默认盒禁用 / 导入数据、导出数据入口已移除 | —（需云端会话） | ✔ |
| `verify-jarhygiene.mjs` | 会话卫生三层防线（preJar 基线 / 快照差集清扫 / onChanged 驱逐） | 5/5 | ✔ |
| `verify-defect.mjs` | 身份叛逃处置（继承 / 重载 / 解绑 / 快照护栏 / 命名空间回滚 / 治愈） | 8/8 | ✔ |
| `verify-dingtalk.mjs` | ★ **钉钉扫码登录与绑定在真实扩展里的闭环**（v4.9.12，真起 Chromium）：钉钉 iframe 页与云端 `/profile` 回跳页由 Playwright 路由提供本地测试桩，云端 API 由 SW fetch 桩应答（`bind`/`unbind`/`activate` 的 `dingtalk` 与真实后端一样不带 `enabled`）—— 未登录显示「钉钉扫码登录」→ 点击加载钉钉 iframe 且带 redirect_uri / client_id / state → 刷新得到新 state → 派发 SDK 形状的 postMessage 模拟扫码成功 → 进入成员视图显示演示账号 → 资料显示未绑定与「绑定钉钉」→ 发起绑定写入 session pending、打开钉钉授权标签页 → 模拟回跳触发 webNavigation 完成 exchange(bind)+bind → 自动轮询显示已绑定未激活，**无需刷新即显示激活区** → 点击「发送激活通知」显示已通知 → 解除绑定回到未绑定可再次绑定；mock 核对 config/exchange(login)/key/profile/bind/start/exchange(bind)/bind/activate/unbind 调用与页面零未捕获异常 | **23/23** | ✔ |
| `verify-order-ui.mjs` | ★ **项目 / 盒子 / 账号三级排序的浏览器级回归**（v4.9.16，真起 Chromium + 本地云端桩）：并行账号页按项目排序显示筛选项，默认首项目首盒且无「全部」入口 → 切换项目 / 盒子只显示对应账号并按盒内 sortOrder 排列 → 盒子管理默认全部项目折叠，点项目只展开该组且 aria-expanded 同步，再点收起，重排以后展开状态保持 → 项目行最右侧是独立的「项目排序」胶囊（上移/下移项目），未归属固定末尾且没有重复标题和项目排序控件 → 折叠时真实行不可见 → 展开后可拖动手柄或点 ↑/↓ 调整盒内顺序 / 项目顺序，依次发出 `POST /api/accounts/sort`、`POST /api/boxes/sort`、`POST /api/projects/sort` → 新建盒子弹窗的站点下拉只列所选项目站点；mock 为准本地服务，不访问外网 | **28/28** | ✔ |
| `verify-bindframe.mjs` | ★ **bind 载荷不外溢到跨域 iframe**（v4.2.32 审计 V1 的浏览器级回归）：同一本地站点用 `localhost` / `127.0.0.1` 造两个 origin，把 bind **广播**给所有 frame，断言顶层正常灌种子、跨域 iframe 的 localStorage / `document.cookie` 一个账号键都没有且未被迟到 bind 触发刷新 —— 即 `handleBind` 的 `locationMatchesHost` 自校验真的拦住了 | 8/8 | ✔ |
| `verify-dnrscheme.mjs` | ★ **凭据不落明文 HTTP**（v4.2.35 Bearer，v4.2.38 Cookie）：本地 `http://qllocal.test` 与 `https://qllocal.test`（自签证书 + host-resolver-rules）各起一个记录请求头的服务；断言带 `regexFilter: '^https://'` 的会话规则只给 https 请求加头 / set Cookie，http 不加，且去掉正则后 http 又带上（证明缺席来自正则而非匹配失败）—— 即 https 账号被降级到 http 时 Authorization 与回放 Cookie 都不会进明文请求；★ F 组还验证了 `initiatorDomains` 写父域时**子域页面发起的请求仍命中**（账号被重定向到子域时 Bearer 不掉） | 8/8 | ✔ |
| `verify-cookiereplay.mjs` | ★ **回放 Cookie 只给本账号站点自己发起的请求**（v4.2.36，v4.2.37 补 ping）：顶层 `localhost`（账号站点）+ iframe `127.0.0.1`（第三方 origin），按产品的三层优先级装规则 —— strip(1，全类型 remove) + nav(2，main_frame/other set) + sub(2，set + `initiatorDomains`）。断言基线真实 jar 的 `real=1` 会出站、装规则后顶层拿到 `SID=ACC` 且 `real=1` 被剥、跨域 iframe 的请求与 **ping** 都**零 Cookie**、`main_frame` 导航仍回放；★ 反证：去掉 sub 的 `initiatorDomains` 后同一个 iframe 立刻拿到 `SID=ACC`（证明"零 Cookie"不是没匹配上）。<br>★ ping 是独立 resourceType：显式列 `resourceTypes` 时漏掉它就完全不匹配（v4.2.37 修） | 9/9 | ✔ |
| `verify-ruleidem.mjs` | ★★ **SW 冷启不叠 DNR 规则**（v4.2.39）：写 `ql:parTabBindings` / `ql:parTokens` 造一个绑定页签，用 CDP 杀掉 `background.js` 的 service worker 再拉起（模块重新求值 → `restore()`），断言冷启后会话规则总数不增长、AUTH 与回放 Cookie 仍是当前快照。★ 修复前实测第二轮 **8 条**（首轮 4 条 + 重建 4 条）；旧规则不在 `installed` 里，`clearTab` 永远摘不掉 ⇒ 解绑后旧 token 仍被改写，规则数还会撞 5000 上限 | 5/5 | ✔ |
| `verify-favui.mjs` | ★★ **常用页面编辑器的浏览器级判据**（v4.2.44）：真装扩展打开 `parallel.html`，摘掉未登录遮罩后切到「常用页面」——① 是行编辑器（无 textarea）且默认 6 条名称对得上 ② 「＋ 添加一条」新增并聚焦名称框 ③ 编辑后出现「有未保存的修改」 ④ 保存后**真的**写进 `chrome.storage.local`、相对路径补成 `/admin/…`、提示「已保存 7 条」 ⑤ 重新打开页面第 7 条仍在（不是内存态） ⑥ 「恢复默认」删用户键并回 6 条 ⑦ 全程无未捕获页面错误。<br>★ 纯逻辑在 `verify-favorites.mjs`；这条只补它覆盖不到的「HTML id / 事件绑定 / 与后台消息往返」那一层 | 10/10 | ✔ |
| `verify-autologin.mjs` | 自愈式提交（首击被吞后重试 ≤4 次 / 提交时值完整 / 用户键入即让位） | 5/5 | ✔ |
| `verify-debugjump.mjs` | ★★ **调试跳转的浏览器级判据**（v4.2.45）：本地服务同时扮演业务页与平台接口 —— ① 只有 `mid` 时经菜单反查 objectId ② 带 `bid` 时不重复请求菜单 ③ 四个候选地址精确（对象配置 / 生命周期 / 工作流 / 对象接口） ④ **Alt+2 页面热键**能开浮层、显示对象名、**复用 `buildItemGrid` 的 5×4 定尺网格**（与账号/状态/常用页面同一内核，v4.2.48）、Esc 关闭 ⑤ v4.2.46：`debug.open` 必须走账号绑定（含离线回退） ⑥ 无对象上下文 / 未登录各自明确报错 ⑦ v4.7.6：「视图设置」只认 **UserView**（≠ Listlayout）—— A 断言「一次 Listlayout 都不调」，V 断言菜单多张时取带默认标记的那张，B 断言没有 mid 时**不给视图 id**；假数据里 `LIST_LAYOUT_ID` 与视图 id 故意不同，谁拿 listLayoutId 当视图 id 用就当场红 ⑧ v4.7.5/4.7.6：**W —— 页面正在用的视图优先于菜单视图列表**（假业务页先 `fetch('UserView/GetView?id=…')`，菜单给另一张，视图格必须跟页面走且 `source === page`、不再问菜单） ⑨ v4.7.7：**M —— 「菜单设置」端到端**（hash 带名称路径 → 假 antd 树自动展开 → 点中目标行 → 右侧详情出现该 Code；树上放了**同名不同 Code 的干扰行**，靠路径消歧选错就当场红）。<br>★ 顺带钉住一个 Chrome 限制：`chrome.commands` 只允许 **4 个**命令带默认键，第 5 个会让**整个扩展装载失败**（`ERR_BLOCKED_BY_CLIENT`）—— 所以 Alt+2 由 `content/debug-hotkey.js` 在页面侧监听后转给后台；v4.2.53 起含管理端反查与「拿不到就忽略」的兜底 | 57/57 | ✔ |
| `verify-autologin-gap.mjs` | ★ **自动填表"值进了 DOM、平台状态没收到"**：密码框在同源 srcdoc iframe 里、平台的 input 监听器晚于我们首次填充才挂上 ⇒ 点登录后平台校验报「请输入密码」。断言**只看平台状态**，不看 DOM；PITFALLS #55 | 7/7 | ✔ |
| `verify-dynsnap.mjs` | 快照动态化（登录后票据实时进回放 / 轮换 / 作废移除 / 袋回流） | 6/6 | ✔ |
| `verify-fillrhythm.mjs` | 填充节奏五重门控（iframe 延迟挂载 / 拒绝后重填 / 让位 / 停止重试） | 9/9 | ✔ |
| `verify-httpscheme.mjs` | scheme 数据化（纯 http 站点探测翻转 / https 不误伤） | 10/10 | ✔ |
| `verify-adopt.mjs` | opener 亲子继承（同站继承 / 异域解绑 / 手动不继承 / 原页签保持） | 5/5 | ✔ |
| `verify-duplicate.mjs` | ★ **复制页签的账号归属**（站点开窗继承 / 前台是别的账号时复制 / 前台未绑定时复制 / 不串号）+ 迟到 bind 不再打断在途导航，PITFALLS #51 / #52 | 12/12 | ✔ |
| `verify-ui-select.mjs` | ★ **「添加账号」的选择不被 3 秒轮询改回去**（站点下拉 / 盒子下拉 / 选项集合稳定）。用**假云端** `/api/ui/state` 复现"在线态"—— 离线路径本来就不抖，只有在线轮询才复现，PITFALLS #53 | 6/6 | ✔ |
| `verify-translate-focus.mjs` | ★ **翻译焦点跟踪的两类"无声失效"**：页面在内容脚本注入前就 `focus()` 了输入框 / 输入框在 shadow root 里 ⇒ 老实现不出图标、按 Ctrl+X 完全没反应（浏览器接着执行自己的剪切）。含"焦点不在输入框时不接管 Ctrl+X"与普通输入框回归，PITFALLS #54 | 8/8 | ✔ |
| `verify-boxmgmt.mjs` | 盒子管理（重命名 / 删除两步确认 / 冷启保持） | — | ✔ |
| `verify-defbox.mjs` | 默认盒重命名 / 新账号归属 / 冷启 | — | ✔ |
| ~~`verify-track.mjs`~~ | **已于 2026-10-16 下线**：它验的是 **v3.9 的环形扇区**（`120°` 固定弧 + 节点），而那个形态在 **v4.1 已被网格平铺取代** —— `ui/wheel/*.ts` 里 `arc` / `扇形` / `轨道` 的匹配数是 **0**，所以它**永远不可能通过**（第一条断言就 `TypeError`）。<br>★ 覆盖去哪了：渲染 → `verify-acct-grid.mjs`；盒子增删改 → `verify-boxmgmt.mjs`；默认盒 → `verify-defbox.mjs`。★ **诚实的缺口**：网格版的"切盒 / 页码点"目前**没有任何脚本覆盖**。 | — | ✘ |
| **`verify-log-redaction.mjs`** | **日志打码通道（16 节）**：该打掉的 / 不该打掉的 / `log()` 端到端（含**对象直传**与**分隔参数**）/ 结构性扫裸 `console` / 闭环 / 三通道分工 / 离线判定唯一 / SW 入口不静默落空 / 网络平面失败可见 / 凭据不进日志调用 / DOM 双向一致性 / 静默失败白名单 / **SW 侧落盘接线** / **跨环境转发**；闭环同时断言管理页已移除「导出诊断」入口且不再组装诊断包 | **162/162** | ✘ |
| **`verify-log-ring.mjs`** | ★★ **环形缓冲的合并写**（静态、秒级，v4.3.2 新增）：用 `esbuild` 把 `background/core/ring-write.ts` 打成 CJS **在 node 里真的跑**，靠一个 `get`/`set` 都带 **2 ms 延迟**的 `chrome.storage.local` 桩钉住 —— ① **对照组**：改造前的"裸读改写"写法 50 条并发**只剩 1 条**（证明这个桩真能复现竞态，否则后面的绿都是假的）② 合并写 50 条**一条不丢、顺序不乱** ③ `cap=5` 只留最后 5 条 ④ 跨批次接在后面（`a0,a1,a2,b0,b1,b2`）⑤ 多键同批各写各的（`ql:diag` + `ql:forensics`）⑥ `set` 抛错**不抛异常**、之后仍可继续 ⑦ 2000 条 burst 后只剩 cap 条、末条是最新的 ⑧ 静态：两个文件都不再有 `ql:diag`/`ql:forensics` 的裸 `get → set`。<br>★★ 起因（PITFALLS #57）：`diag()` / `forensics()` 原来是"读整个键 → `slice(-N)` → 写回"，同一 tick 的多条**互相覆盖** —— 实测 **20 条并发只剩 1 条**，而登录流程里一次失败同时写 3–5 条是常态 ⇒ 诊断包里恰好只剩最后一条，**看起来像"前面什么都没发生"**。 | **25/25** | ✘ |
| **`verify-falsify-logredaction.mjs`** | **上一条的反证（25 条）**：拆 `drain` / 并行页重新组装诊断包 `appLogs` / 热路径改回 `diag` / 重复 `OfflineError` / 拆 `dispatch` 的 `default` / 契约加 kind / `log.error` 降级为 `debug` / 裸传凭据 / `${deviceCode}` 插值 / 孤儿 HTML id / 注释掉 `installLogPersist()` / 拆回灌 / `restoreToRing` 喂回 sink / 拆 `installLogForwarding` / `ql.log` 不入环 / 转发前不打码 / `sendSafe` 又变静默 / **㉓–㉗ 第 13 节新补的 5 个站点** ⇒ 各自变红 | **26/26** | ✘ |
| **`verify-falsify-loglevel.mjs`** | ★ **第 16 节（级别开关活在产物里）的反证**：级别退回**模块局部变量** / `log()` 不再经 `shouldLog()` 现读 / **删掉 `dist/`** ⇒ 各自变红。<br>★ 它是本仓**唯一"需要重新构建"**的反证（因为第 16 节读的是 `dist/`）⇒ 单独成篇，不拖慢日常那份。★ 它自己踩过一次坑：副本漏拷 `assets/` ⇒ build 失败 ⇒ `dist/` 没生成 ⇒ 所有注入**假通过**；现已**先断言"副本构建成功"**再注入 | **6/6** | ✘ |
| **`verify-forensics-redaction.mjs`** | **取证 / 诊断通道的打码**（`forensics()` / `diag()` 写入 `chrome.storage.local`，而它们**会进诊断包被一键导出**）—— **真的把模块求值、真的调 `forensics()` 再读回落盘内容** | **25/25** | ✘ |
| **`verify-falsify-forensics.mjs`** | **上一条的反证**：`forensics` 不打码 / `diag` 不打码 / 敏感键名单只剩裸 `password` ⇒ 必须变红 | **3/3** | ✘ |
| **`verify-autologin-reject.mjs`** | ★★ **「后台明确回绝 ⇒ 内容脚本立刻停」与「诊断日志只许一种时间基准」的判据**（静态、秒级，v4.6.3 新增）：① 拒绝分支回 `{ retry: false, reason }` 而不是 `null`，拒绝日志走 `noteAutoLoginRejected`（同 tab+frame+reason 十秒只记首条、带 `suppressed`）② 「绑定对了但没有待登录凭据」也回 `retry: false`（`no-pending-creds`）③ 内容脚本的 `retry === false` 守卫必须**排在退避调度之前**且 `return` ④ 代码里没有 `toISOString().slice(11, 23)`、两处 `diag` 都走 `stampLocal()`，且管理页已移除诊断包组装（导出诊断入口已移除）⑤ **自证**：把上述任一处改回缺陷形态（内存里改、不落盘）⇒ 判据必须变红。<br>★ 起因：`www.kdocs.cn` 一次会话打了 18 条 `autoLoginRejected`（2 次加载 × 9 次退避），把 `ql:forensics` 环（120）刷掉 15%、真实失败被挤没，9 条消息还持续唤醒 MV3 的 SW；而 `diagLog` 是 UTC 无日期、`appLogs` 是 epoch 毫秒、`exportedAt` 是 `Z` ⇒ 同一份证据三种时间基准（我看错过一次）。 | **21/21** | ✘ |
| **`verify-icons.mjs`** | **图标源与派生产物**：源在且**同时含品牌蓝与强调橘**（占位图不具备该性质）/ 4 档方形且含两色 / 大档覆盖率与源相近 / ★ **小档覆盖率必须与大档不同**（有意手调）/ 假源 `src-icon*` 不存在 / manifest 声明的路径在 **`dist/`** 下存在 | **42/42** | ✘ |
| **`verify-falsify-icons.mjs`** | **上一条的反证**：换占位源 / Icon16 弄成 16×9 / 抹掉小档手调 / 放回假源 ⇒ 各自变红 | **4/4** | ✘ |
| **`verify-user-docs.mjs`** | **用户可见的功能描述必须与代码一致**：`USER-MANUAL.md` 里"数据在哪 / 备份含什么"不得与代码相反、**真相必须被明说**、已移除的导入数据/导出数据不再被宣传、`manifest.description` 不声称本地加密、翻译图标的"填充/复制"开关在 UI/内容脚本/手册三处一致、快捷键 `Ctrl+X` 与译文 50 字符限制（含词边界） | **16/16** | ✘ |
| **`verify-status-cache.mjs`** | **状态轮盘缓存的纯逻辑**：TTL 命中/过期、按页签失效、容量淘汰、clear；防止"缓存跨账号/永不失效"回归 | **6/6** | ✘ |
| **`verify-statusfilter.mjs`** | ★ **状态轮盘只呈现「启用」的生命周期状态**（v4.2.42）：用 `esbuild` 把 `instance-status.ts` 就地转成 CJS，喂假接口响应后**真的调** `pageLoadStatuses` —— ① `isEnabled=false` / `isDeleted=true` 被过滤 ② `0` / `"false"` / `enabled:false` 等形态也认 ③ **响应里没有启停字段时一个都不许少**（不能把"未知"当"停用"清空整表）④ 全停用时 `statuses` 为空但 `hiddenCount` 如实 ⑤ 当前状态落在停用项上时 `currentDisabled=true` ⑥ v4.2.46：列表页（只有 bid/mid、无 id）与管理端 `/admin/` 不算实例页，带 `id` 的数据页才算。 | **12/12** | ✘ |
| **`verify-favorites.mjs`** | ★ **常用页面保存链路的纯逻辑**（v4.2.44）：用 `esbuild` 打包 `favorites.ts` + `chrome.storage.local` 替身，断言 ① 相对路径补前导 `/`、完整 http(s) 原样、名称去空白 ② `javascript:` / `data:` / 协议相对 `//host` / 反斜杠 / 空名称全部忽略并计入 `skipped` ③ 归一化后同路径去重（`/a` 与 `a` 算一条，保留先出现的）④ **空数组不回落默认**（删光不复活）、只有键不存在才回落 ⑤ 超 60 条截断且 `truncated` 如实 ⑥ `resetFavorites` 删键回默认 ⑦ `resolveFavoriteUrl` 拒绝 `javascript:`、相对路径按 base 拼接 ⑧ 超长名称截到 60 字但条目保留。<br>★ 起因：旧版是 textarea +「每行 `名称,路径`」，保存是**静默**的 —— 协议不对/路径重复/超 10 条都被无声丢掉，用户只看到"我加过怎么没了" | **9/9** | ✘ |
| **`verify-falsify-userdocs.mjs`** | **上一条的反证**：把修复前/旧功能时期的**五处原文**逐条注回去 ⇒ 各自变红（缺陷版用真句，不是我编的近似句） | **5/5** | ✘ |
| **`verify-load.mjs`** | ★ **装载冒烟**（本篇唯一**需要浏览器**的那条）：真起 Chromium + `--load-extension`，验 ① 扩展被装载 ② 产物齐全性（**能取的从页面内 `fetch`、不能取的查磁盘**）③ 自有页面能开且无未捕获错误 ④ ★ **SW 真的活着**（能应答 `ql.diag` 且回了 `logs` 数组）⑤ 无致命错误。<br>★ 它**不验**登录 / 列表 / 开页签 / 盒子 / 设备流 / 离线降级 —— 那些要真实云端账号 + 真实内网平台，**必须人工走**（B7 的剩余部分），本脚本**不冒充**那部分覆盖 | **24/24** | ✔ |
| **`verify-edge.mjs`** | ★★ **Edge 兼容性**（v4.3.1，本篇**唯一真起 Edge** 的那条）：`findEdge()` 先认 `EDGE_PATH`（给了就只认它），否则依次试三个常见安装路径；**没装 Edge 就只跑静态判据并打印 SKIP、`exit 0`**（静态红了仍 `exit 1`）。32 条判据：① 静态判据 —— `src/ui/**` 不得再硬编码 `chrome://extensions`、`parallel.ts` 三处必须走 `extensionsPageText()`、`translate.ts` 必须用 `shortcutsPageUrl/Text()`、`ensureCloudOriginPermission` 只允许 `permissions.contains`（不得并发 `permissions.request`）、`retryDeviceLogin` 必须先 `openDevicePanel()` 再 `showDeviceError()` ② 真起 Edge 装载扩展 ③ `ql.diag` 应答且 `browser.family === 'edge'`（`version` 形如 `159.x`、`tag` 以 `edge/` 开头、`ua` 含 `Edg/`）④ 自有页面能开、零 pageerror（`OWN_PAGES` 与 `src/ui/**/*.html` 反向核对）⑤ ★ **端到端**：`translate.html` 的 `#shortcut-link` 文案必须正好是 `edge://extensions/shortcuts` ⑥ `manifest.commands` 的 5 个 key 都被 `getAll()` 报出、4 个带键位 ⑦ 未授权站点时 MAIN world 不注入（`window.__QL_SHIELD_INSTALLED__` 不为真、无动态注册脚本）⑧ DNR 会话规则加/撤往返 ⑨ SW 里 `windows.create({type:'popup'})` 真开出轮盘页 ⑩ 全程无未捕获错误。<br>★ 起因（PITFALLS #56/#66）：`chrome://` 在 Edge 会被**自动改写**成 `edge://`；登录按钮同一点击并发两个 `permissions.request` 时 Edge 会拒绝第二个、导致登录静默失败（v4.8.4）。<br>★ 两次实测修正：`commands.getAll()` 会多报 `_execute_action`（共 6 条）⇒ 判据改用 manifest 的 key 集合、不数总条数；headless Edge 把 popup 宽度压到 800（headed 是 1180）⇒ 不判宽度、改判"窗里装的是轮盘页"。<br>★ 三次反证：`shortcutsPageText()` 退回固定 `chrome://` ⇒ ⑤ 红；UI 里塞一行硬编码 ⇒ 静态红并报出 `文件:行`；`EDGE_PATH` 指向不存在的路径 ⇒ 走 SKIP 且 `exit 0` | **32/32** | ✔ |
| **`verify-css-vars.mjs`** | ★ **CSS 变量卫生**（静态、秒级，**两个方向都查**）：逐页面按**真实 CSS 依赖链**（`<link rel=stylesheet>` + 递归 `@import`）解析，断言 ① 无「`var()` 无 fallback 又解析不到」（那会让**整条声明被丢弃**）② ★ **反方向**：定义的变量都有人用 ③ 无**自引用** `--x: var(--x)`（等于未定义）④ ★ **样式链无环、无重复引用**（`@import` 成环时浏览器行为是实现相关的，而去重会把环**静默吞掉**）。<br>★★ 起因：`wheel.css` 里品牌蓝 `#1e6fff` 散在 **12 处**（8 处 fallback + 4 处裸硬编码），而 `theme.css` 定义了一次 ⇒ **同一个颜色 13 处，改一处必漂**；我整理时又用全局替换把 `:root` 里**那一行自己的值**也换掉，造出 `--acc: var(--acc)`。<br>★ 而"截图逐字节相同"**没能发现它**（轮盘需有账号才渲染）⇒ **这类缺陷只能静态查，不能靠截图**。<br>★★ **② 的"使用者"范围必须按全目录算**：我第一版探针**把 `theme.css` 排除在"使用者"之外** ⇒ 把 `--sb-brand-hover` / `--sb-bg`（**只在 theme.css 自己的第 36/48/56 行被用**）报成死变量 —— **两个假缺陷**。 | **22/22** | ✘ |
| **`verify-brand.mjs`** | ★ **品牌色一致性 + 不新增硬编码**（静态、秒级）：① **三处独立定义逐字等价**（`tokens.css` 的 `--sb-brand` / `wheel.css` 的 `--acc` 兜底 / `constants.ts` 的 `SESSION_COLORS[0]`）② ★ TS/JS 里品牌色的硬编码处数 **≤ 冻结基线（只减不增）** ③ 白名单每条写明"为什么它不能用 var"。<br>★★ 起因：CSS 侧我把品牌色收敛到 1 处之后**才去查 TS 侧** —— 发现 **24 处硬编码**（跨 6 个文件）。`typecheck` 不管颜色、`verify-css-vars` 只看 CSS ⇒ **跨语言的那一份从来没人看**。<br>★ 本轮消掉 `ring-wheel-style.ts` 的 **13 处**（10 处 `var(--acc,#1e6fff)` 的兜底**永远不会被用到** —— `ring-wheel.ts` 在每个扇区的 style 里都显式定义了 `--acc`）⇒ 基线 **24 → 15**，判据是轮盘截图**逐字节不变** | **10/10** | ✘ |
| **`verify-type-scale.mjs`** | ★★ **字号刻度**（静态、秒级，**v4.2.12 新增**）：① 7 档名字与值**逐字等于 `akso-cloud` 的约定**（跨仓逐字比；那个仓不在同级目录就 SKIP）② `font-size` **不许有裸 px 字面量** ③ 每一处只许引用那 7 档 ④ ≥13px 的档之间相差 ≥2px ⑤ ★★ **注入宿主页 Shadow DOM 的那份必须带兜底值**（`var(--fs-13, 13px)`）。<br>★★ 起因：本仓**一个字号令牌都没有**，实测 **99 处字面量、18 种取值**（相邻两档只差 0.5px）。而 `akso-cloud` 早就有 7 档并被 `test_type_scale.py` 钉着 ⇒ 用户 2026-10-13 要求"两端页面美学与设计令牌统一"，这条就是那个要求的可执行形式。<br>★★ **⑤ 是本条最贵的一条**：`ACCT_GRID_CSS` 有**两个消费者** —— 小窗用 `<link>`（`:root` 拿得到），而**三个页内浮层把它内联进宿主页的 Shadow DOM**（拿不到、且 `:host{all:initial}` 会重置）。没有兜底就**整条声明被丢弃**、字号静默退回继承值 —— 而 `verify-css-vars.mjs` **抓不到**（它按**页面**的解析链算，而 `wheel.html` 那条链是通的）。<br>★ 反证 `verify-falsify-typescale.mjs`：**9/9**（注入裸 px / 自造档 / 无兜底 / 兜底值不符 ⇒ 各自如期变红） | **14/14** | ✘ |
| **`verify-spacing.mjs`** | ★★ **间距刻度**（静态、秒级，**v4.2.12 新增**）：① 14 档名字与值**逐字等于 `akso-cloud`** ② 间距声明的**绝大多数在刻度上（阈值与那个仓同为 75%）** ③ `1px` 只许走 **`--sp-hair`** ④⑤ Shadow DOM 那份必须带兜底、且兜底值等于令牌值。<br>★★ 起因：本仓**一个间距令牌都没有**，实测 **173 处裸 px、61 种数值组合**。而 `akso-cloud` 早就有 14 档并被 `test_pages.py` 钉着（≥75%）。<br>★★ **② 的"比例而不是零"是刻意的**：`margin-left: auto` / `padding: 0` 是**合法的裸值**，而"零裸 px"会逼出"把某个值凑到刻度上只为达标"的假改动。**③ 也是刻意的**：`padding: 1px 6px` 里的 `1px` 是**描边的另一半**不是留白，换成 2px 会让徽章胖一圈 —— 所以给它自己的令牌而不是硬塞进刻度。<br>★ 反证 `verify-falsify-spacing.mjs`：**9/9** | **14/14** | ✘ |

★ 上面**八个**是 **2026-10-09 新增 / 扩充**的（`PITFALLS #3`~`#5`、`#12`~`#18`、`#22`~`#25`）；
★ `verify-load.mjs` 是**同日晚些**新增的（`PITFALLS #27`），
**唯一需要真起浏览器**的那条 —— 因为它验的正是"**manifest 合法 ≠ Chrome 装得上**"。
它们的形态与其余脚本不同：**不启动浏览器、秒级**——打码、图标像素、文档文本都是纯静态对象，
用浏览器验只会让"改一行就要等几十秒"。

★ **2026-10-12 补齐本表的两处漏收**：下面这两个脚本**此前在盘上、却从未进过本表**
（`verify-agents-budget.mjs` / `verify-boxsync.mjs`）——
也就是说"加了脚本要同步这张表"这条约定**已经退化过一次**，
而这次是**靠人肉对账**发现的（`node tools/verify/run-all.mjs --list` 与本文表格逐个比对）。
⇒ ★ 注意：**"脚本清单 vs 本表"的自动比对目前仍然没有**（本轮补的是"死协议"，
不是"清单同步"）。在那之前，改脚本清单必须同时跑上面两条命令，并**手工**比对本文表格。

| 脚本 | 覆盖 | 历史结果 | 需要浏览器 |
|---|---|---|---|
| **`verify-engines.mjs`** | ★ **免费翻译引擎清单的回归判据**（静态、秒级，v4.6.6 新增）：① `EngineId` 恰好四值（auto/deepseek/youdao/mymemory）② `IMPL` 恰好两路、全仓零 `viaTransmart`/`viaLingva` ③ 自动顺序是 **有道 → MyMemory**（有道在前）④ 去注释后 `transmart`/`lingva` **各只出现一次**且都在 `normalizeEngineId` 的回落表里（老设置值统一落回 `auto`）⑤ 有道超时 3s、显式分支走 `timeoutOf(engine)`（不再固定 8s 一把梭）⑥ UI 引擎卡 4 条、界面与错误文案不再提「腾讯 / Lingva」⑦ **自证 6 条**（把任一处改回缺陷形态必须变红）。<br>★★ 起因：2026-11-26 实测 `transmart.qq.com:443` **TCP 连不上**（20s 超时、DNS 一致、外部已报停运）、`lingva.ml` **20/20 都是 403**，而它们**还在自动模式的赛马里** ⇒ 每次整句翻译都白等满 8s（端到端实测 **9867ms / 10043ms**）。界面照样提示"翻译完成"、日志没有 error、**所有既有门禁全绿**。<br>★ 诚实边界：只钉"清单与顺序还在不在"，**不能**证明剩下的两路当下可用 —— 那要真机翻译一次。 | **15/15** | ✘ |
| **`verify-agents-budget.mjs`** | ★ **规则入口的"体积 + 一致性"判据**（静态、秒级）：① `AGENTS.md` **&lt; 48 KB** ② `AGENTS.md` 的规则**索引**与 `docs/RULES.md` 的**正文**编号集合**双向相等**且连续（1..40，无缺号）③ 两份文件互相有指针、并都指向 `PITFALLS.md`。<br>★★ 起因：`AGENTS.md` 长到 **66 KB** 时**被指令预算截断** —— 规则 39 读不全，而**没有任何门禁能发现**（规则 40 的由来）。 | **11/11** | ✘ |
| **`verify-boxsync.mjs`** | ★ **盒子与云端对账**（静态、秒级）：用 `esbuild` 把 `shared/box-reconcile.ts` **就地转成 CJS** 再加载，以合成数据钉住三条约束 —— ① 云端有答复时**多余的本地盒名必须被剪掉** ② ★ **离线（云端没答复）时一个都不许剪** ③ ★ **账号里正在用的盒名永远不许剪**。（②③ 是**反方向**判据：只验"剪掉了多余的"是不够的，"一律清空"也能过那一条。）<br>★★ 起因：用户报"盒子的数据没有做好同步"，实测**扩展 5 个盒子、云端 2 个**，两边都不报错。 | **OK** | ✘ |
| **`verify-excel-import.mjs`** | ★ **Excel 导入的纯逻辑判据**（静态、秒级）：① 表头别名 / 跳过标题行 / Excel 1-based 行号 ② 已存在站点、仅站点名匹配、新站点地址、未知站点、坏地址、文件内重复、云端已存在、协议冲突 ③ 空密码只警告不阻断 ④ 模板可生成。 | **OK** | ✘ |
| **`verify-defectfix.mjs`** | ★ **八个"修好后 `typecheck`/`build` 照样全绿"的缺陷的回归判据**（静态、秒级）：`reused` 单一来源 / 凭据只交给本账号站点的 frame / 叛逃清扫走**原生** IDB·CacheStorage / 界面文案不指向已废除的"数据源"控件 / 3 秒轮询不再无条件写盘 / UI 通信层不把 `undefined` 交给调用点 / 站点地址必须先过 host 校验再发云端、协议随站点一起发（2026-12-11 用户现场：中文名填进地址框）。<br>★★ 之所以单独一个脚本：这八条**全都不是类型错误**（而是"两个事实不一致""走了补丁版 API""文案指向不存在的控件"）⇒ 没有能红的判据，下一次重构会把它们原样带回来。<br>★ 诚实边界：它只能验「**写法还在不在**」，**不能**证明"凭据真的只交给了本站点的 frame"——那要真机。 | **OK** | ✘ |
| **`verify-frameisolation.mjs`** | ★ **凭据隔离的回归判据**（静态、秒级，v4.2.32 新增）：A bind 只投 `{ frameId: 0 }`（广播 = 跨域 iframe 也能拿到 token） / B 桥上行按 `sender.url` 判归属 / C `needsReload` 在绑定校验之后且过令牌桶 / D 导航归属用 `ownedBy` 而不是"权限" / E DNR 带 `initiatorDomains` + 公共后缀表 / F 云端授权 fail-closed + https 闸门 / G Cookie 袋在写入与回放两侧校验 / H 裸 JWT 打码 / I `BridgeSender` 与 bind `host` 的类型契约 / J https 账号的 AUTH 规则带 `regexFilter`、Cookie 规则不受 scheme 限定、scheme 经绑定持久化且未知→已知也重建 / K Cookie 三层：strip(1)+nav/sub(2) 分层、只有 sub 带 `initiatorDomains`、strip 恒装、回放需三条齐备、解绑摘两条 set、https 账号的回放带 `regexFilter` 且 scheme 翻转重建，且兜底覆盖 object/ping/csp_report（显式 resourceTypes 漏列 = 不匹配）。<br>★★ 这批缺陷的共同点是**删掉任何一行都仍然 typecheck / build 全绿**（只在该被攻击时显形）⇒ 没有能红的判据，下一次重构就会原样带回来。 | **OK** | ✘ |
| **`verify-deeplinks.mjs`** | ★ **调试深链的拼装判据**（静态、秒级，v4.2.45）：用 esbuild 把 `shared/deeplinks.ts` 转 CJS 后断言 —— ① 管理端路径形状（`base`、`list-layout?id=`、`form-layout?bid=`、`relation?id=`、`lifecycle/<id>`、`workflow`、`workflow/edit?id=`）② 端口与 `http` 内网 origin 原样保留 ③ id 里的 `&` / `/` / 空格被 `encodeURIComponent` ④ 工作流列表不带任何 query ⑤ 候选矩阵可扩展：`buildDebugTargets` 默认六条，额外传一条就变七条，置灰格仍占位并带原因 ⑥ 业务菜单整格已下线（2026-12-11）。<br>★ 路径不是猜的：来自平台 SPA bundle 的链接构造器表与页面 chunk 取参代码，旁边注释写明了出处。 | **35/35** | ✘ |
| **`verify-falsify-defectfix.mjs`** | **上一条的反证（8 条）**：把仓库复制到 `tmp/`（只拷 `src` + `tools/verify`），逐个注入"修复前"的写法 —— `reused: false` / 拆掉来源域校验 / 改回 `indexedDB.databases()` / 注回"在数据源处" / 改回无条件写盘 / `send()` 改回裸 `resolve` / 站点提交不校验 host / 不发 `scheme` ⇒ 每条都必须**变红且红在对的那一节**。<br>★ 它也**反过来验自己**：`poke()` 会**数锚点出现次数**，不是恰好 1 次就明确失败（否则 `String.replace` 会改到别处，而"没变红"会被误读成"判据恒真"）；且两侧行尾**先归一化**（本仓同目录下 CRLF 与 LF 混用）。<br>★ 真实工作区**从未被改动**（副本结束时删除）。 | **OK** | ✘ |
| **`verify-falsify-frameisolation.mjs`** | **上一条的反证（13 条）**：同样复制到 `tmp/` 后逐条注入"修复前"的写法 —— 去掉 `{ frameId: 0 }` / hello 的来源校验改 `if (false)` / 导航护栏改 `if (false)` / 删 `initiatorDomains` / `hasHostAccess` 的 catch 改 `return true` / 回放侧删 `saneCookiePair` / 删裸 JWT 规则 / 删 `locationMatchesHost` 调用 / 删 `regexFilter: '^https://'` / 删 Cookie 子资源规则的 `initiatorDomains` / 删 `ALL_MATCH_TYPES` 里的 `ping` / 删 Cookie 回放的 https 限定 / 删 scheme 翻转后的回放重建 ⇒ 每条都必须**变红且红在对的那一节**（A/B/D/E/F/G/H/I/J/K/L/M/N）。<br>★ 它自己踩过一次假绿：H 最初只改规则名"裸 JWT"，而该文件的注释里也有这四个字、且 `strip-comments.mjs` 会被正则字面量里的引号带偏 ⇒ 判据仍绿。改成**整行删掉规则**、判据改读**可执行形态 `re: /\\beyJ`** 后才真正变红。 | **OK** | ✘ |
| **`verify-deadprotocol.mjs`** | ★ **死协议判据**（静态、秒级）：对**每个**消息 kind 与桥上行 op，要求它能报出**对端** —— ① 只出现在定义文件 ⇒ **类型孤儿**；② 只出现在定义 + 处理文件（`service-worker.ts` / `parallel-session.ts`）⇒ **零发送方**（handler 永不被走到）。<br>★★ 起因：清理时实测本仓曾有 **8 处**这类东西（`site.grants.list` / `site.grant.add` / `wheel.toggle` / `cloud.auth` / `CloudMergeReport` / `okOf()` / `registerAuthHandlers()` / `journalRollbackDone`），而 `typecheck` 与 `build` **全绿**、没有任何门禁会说话。<br>★ 白名单**只有一条**（`hold`：下行应答天然只有"定义 + 发送方"两个文件），每条都写明理由 —— 表每长一条，判据就弱一分（规则 26）。 | **OK** | ✘ |
| **`verify-acct-grid.mjs`** | ★ **定尺网格（三个选择器共用）的回归判据**（真起 Chromium，约 15 秒）：① 源码不得再对列表做 `slice(0, N)`；`buildSectorWheel`/`buildRingWheel` 与径向原语（`polar`/`radialText`/`sectorPath`）**全部零命中** ② ★ **样式唯一源**：构建产物 `acct-grid.css` 与 `grid-style.ts` 的常量**逐字节一致**、`dist` 与源一致、三个浮层都引用**共用常量**且无第二份内联样式 ③ ★★ **`wheelIntent()` 纯函数 7 个边界用例**：空页 / 不足一屏 / 已滚到边界 ⇒ 都必须判 `'page'`；**`pickWheelPreferredBox()` 10 个三级起始盒用例**：站点绑定盒优先、禁用/空盒跳过、所属项目首个可用盒、全局回退 ④ 运行期：18 项 → **18 格**、**无数字键角标**（v4.2.43 已移除）、文字**零旋转**；26 项 → **全部进 DOM 且可滚动**；行数恒 4、槽位恒 20、8 与 18 项**首格几何逐项相同**；★ **真机滚轮 `通桥 → 空盒子 → 内网`**。<br>★★ 起因有两条**真实事故**：v4.1 之前 `WHEEL_MAX = 10` 是硬上限、超出**直接丢弃**；以及 v4.1.1 用户实测**切到空盒子后滚轮失效、被困在空页里**（守卫误写成"这一页有没有内容"）。③ 就是后者的直接判据。 | **OK** | ✔ |
| **`verify-altq-window.mjs`** | ★★ **Alt+Q 独立轮盘窗口生命周期回归（15 项，真起 Chromium 约 5 秒，v4.9.23 新增）**：运行构建产物并用可控的 `par.open` pending 桩，断言等待站点授权超过 400ms 后 blur 不调 `window.close`、等待中显示 info 提示 / 禁用网格 / 防重复点击、拒绝后留在原窗显示 error 与重试指引并解除 busy、重试期间再次 blur 仍不关闭、普通非等待态 blur 仍关闭、授权成功后才关闭、全程无页面 JS 异常。`--dist` 可指向反证用的旧构建副本（修复前会红在 blur 守卫与提示）。 | **15/15** | ✔ |
| **`verify-falsify-permgates.mjs`** | **权限门控那一族改动的反证（11 条）**：把"每个新站点都弹一次 `permissions.request`" / "用 `confirm` 当门控" / "`permissions.contains` 的结果被当成永久事实"等**修复前的写法**逐条注回去，每条都必须变红。<br>★ 它验的是 v4.2.12 那条"**只对站点做增删改，不再把浏览器授权当成站点管理的一部分**"：判据不能只看"弹窗没了"，还要看"**该静默补齐的地方仍然会补**"（`ensureHostPermission` 在点击手势里跑）。<br>★ 与 `verify-falsify-defectfix.mjs` 同一套纪律：锚点必须唯一、行尾先归一化、真实工作区不动。 | **11/11** | ✘ |
| **`verify-usage-stats.mjs`** | ★★ **功能使用统计与日志面板的判据**（静态、秒级，v4.7.9 新增，v4.7.11 按「只要次数」重做）：用 `esbuild` 把 `shared/usage-stats.ts` 转 CJS，以假 `StorageArea` 驱动 —— ① 登记表**恰好四个**快捷键功能（quickLogin/quickStatus/quickJump/translate）且 id 唯一、name/shortcut/hint 齐、没有分组字段 ② **只累加次数**（不记日期、不落 `days`）、多功能互不干扰 ③ 未登记 id 不计（功能下线不留幽灵行）④ **坏盘不抛**（`get`/`set` 抛错都回落快照，统计故障不许拖垮功能）⑤ 落盘清洗（负值/0/浮点/未登记功能）⑥ 清空 ⑦ 四个功能**各恰好一处**调用点且 id 全登记 ⑧ **统计不是留痕**：剥注释后数据层不出现 password/token/url/title/email/account ⑨ **日志面板是只读的**：页面用 `ql.logs`（不是会 drain 的 `ql.diag`）、协议两端齐、SW 走 `peek()` | 40/40 | ✘ |
| **`verify-falsify-usagestats.mjs`** | **上一条的反证（6 条）**：逐条改坏再加跑判据 —— 少记一次 / 放行未登记 id / 读盘失败直接抛 / 不清洗非法计数 / 日志面板改用 `ql.diag` / SW 用 `drain()` 顶替 `peek()`，确认判据**当场变红**，每跑完一条立刻复原 | **6/6** | ✘ |
| **`verify-script-roster.mjs`** | ★★ **"加脚本要同步本文这张表"这条约定，自己的判据**（静态、秒级，v4.2.12 新增）：① 盘上每个 `verify-*.mjs` 都在 README 里被提到 ② 反向：表格里不留**指向不存在脚本的幽灵条目** ③ README 里那个"本表里的 `N 个`"活数字必须等于实际个数 ④ 自证：脚本数 > 20（否则前三条在"几乎没脚本"时恒真）。<br>★★ 起因：这张表**已经漏收过两次**（`verify-agents-budget.mjs` / `verify-boxsync.mjs` 在盘上跑了很久却从未进表），而那次是**靠人肉对账**发现的。README 自己诚实写着"「脚本清单 vs 本表」的自动比对目前仍然没有" —— 这条判据就是把那句话补上。<br>★ 第 ③ 条治的是 README 自己记过的事：那个数字**连续写错过五次**，因为"一个没人会去核对的数字，会安静地过期好几个月"。⇒ 现在它是**被算出来的**。<br>★ 它上线第一次跑就**抓到了它自己**（新脚本自己没进表）—— 这是它有效的第一个证据；本轮它一共**抓到三次**（自己 + `verify-radius` + `verify-falsify-radius`）。 | **6/6** | ✘ |
| **`verify-radius.mjs`** | ★★ **圆角刻度**（静态、秒级，v4.2.12 新增）：① 四档 `8 / 12 / 16 / 999px` 的值等于约定 ② `border-radius` **不许有裸 px**（`50%` 与 `0` 除外）③ 只许引用那四档 ④⑤ Shadow DOM 那份必须带兜底、且兜底值等于令牌值。<br>★★ 起因：本仓圆角是**两档 + 22 处裸值**（`5/6/8/9/10/11/13px` 七种取值挤在 5–13 之间），而 `akso-cloud` 是 `8/12/16`。用户 2026-10-13 拍板「**akso-pass 用 8/12/16**」⇒ **卡片 16px 刻意不变**，动的是中间档（10→12）与原先不存在的小档。<br>★ **为什么放行 `50%` 而不放行 `999px`**：`50%` 是"做成圆"（与元素尺寸成比例，没有第二个合理值，令牌化它只是形式主义）；`999px` 是**胶囊弧度**，那是个具体的设计选择 ⇒ 它现在有令牌了（原先全仓裸写 17 处，想调得搜全仓）。<br>**⑥ 是跨仓判据的“另一端”**：akso-cloud/tools/verify_two_ends_roles.py 拿**两端同名**的选择器逐个比档位（那是**测量**，所以可靠），但它只覆盖两端都存在的名字。而我自己犯过一次错 —— 看名字猜“角色是卡片”，把 akso-cloud 的 .box-option / .import-panel / .batch-bar 一起提到 16px，而本仓是 12px：**一边在修“两端不一致”，一边造了 5 处新的不一致**。⇒ 把这份“名字 → 档”的小名单写死在本条里，本仓改档位时当场红。 | **12/12** | ✘ |
| **`verify-shot.mjs`** | ★★ **自动截图那一块的四类判据 + 4.10.1 隐私流程移除（49 条，静态、秒级，v4.6.1 新增）**：① **截图权限**——`<all_urls>` 必须在 `manifest.json` 的 `optional_host_permissions` 里、`permissions.request` 必须出现在手势处理器的**第一个 `await` 之前**、录制页必须有补授权入口、`tab.active` 为假时只记文字不配图 ② **整浏览器录制**——`shot-capture.ts` 里**没有**按 `windowId` 过滤页签、`attachAllTabs` 有定义也有调用、`onRemoved` 用 `tabs.query({})` 在整个浏览器里补挂、站点授权 pattern 用**不带端口**的 host ③ **只画框不压暗**——`shared/shot-annotate.ts` 里 `fillRect`/`fill()` **零命中**，且 `shot-capture.ts` 不再自带第二份绘制代码 ④ **导出能读**——Word 有 `word/styles.xml`/`footerReference`/`PAGE` 域/`w:tbl`/高度封顶/「操作概览」，Markdown 默认把图片内嵌成 data URI（`buildImageZip` 只留在"导出图片包"那条路径上）；4.10.1 起增加：内容脚本按站点授权直接注册、不再有隐私同意前置门禁、隐私模块与引导页已移除、权限/缓存变更监听不含同意键。<br>★★ 起因是用户 2026-11-23 提的三点：「**录制整个浏览器**，而不是单个页面」「框选之外黑糊糊的，**只要框**」「文档缺乏阅读性，且**下载的 md 里图片加载不出来**」。三个都不是"功能没写"，而是**写法看起来正常**：`permissions.contains` 返回 true 却不给截、`tabIds` 建了却按 windowId 过滤、md 与 assets.zip 分开下载。<br>★ 其中**端口**那条是 e2e 现场抓出来的真 bug：Chrome 的 match pattern **不接受端口**，`*://host:port/*` 是非法值 ⇒ 非默认端口的站点永远报"缺少站点授权"，而**按提示重授权也没用**。<br>★ **诚实边界**：静态判据只钉"写法还在不在"。`captureVisibleTab` 到底能不能截、新页签到底接没接上，本轮是用一次性 e2e（`tmp/`，不入库）跑真的 Chromium 验的：`tabIds` 从 `[A]` 变成 `[A,B]`，4 步里 3 步带图。 | **49/49** | ✘ |
| **`verify-altq-grant.mjs`** | **Alt+Q 未授权站点自动申请权限（11 项，静态、秒级，v4.9.3 新增）**：`par.open` 携带 `permissionOrigin`；页面内浮层与独立轮盘都把目标站点经统一 pattern helper 交给 SW；SW 在任何 `await` 前同步调用 `permissions.request`；拒绝返回取消；允许后先 `await syncRegisteredContentScripts()` 再打开页签；`isEnforceable` 共用去端口 helper。 | **11/11** | ✘ |
| **`verify-cloud-auth.mjs`** | **云端登录持久化与隐私流程移除回归（22 项，静态、秒级，v4.9.4 新增，v4.9.14 / v4.10.1 同步）**：esbuild 真打包 `cloud-store` 并用假 `chrome.storage` 驱动，验证云端授权写 `storage.local`、模块重启后能读回、旧 session 数据自动迁回并删旧副本、退出/401/403 清理边界；同时静态断言平台令牌/翻译历史仍仅在 session 或内存，DeepSeek Key 按本机持久化口径保存在 `storage.local`；4.10.1 起验证隐私同意模块/引导页/门禁键已彻底移除、四份用户文档不再含同意流程措辞、akso-cloud 隐私页与 `web/static` 已下线。 | **22/22** | ✘ |
| **`verify-update.mjs`** | **自更新核心回归（44 项，静态、秒级，v4.9.19 新增，v4.9.20 / v4.9.22 扩展，v4.9.30 恢复接入验证，v4.10.2 补充目录记忆权限恢复，v4.10.3 移除下载页）**：版本/更新清单解析与拒绝非法地址、缺 SHA-256、非正大小；`update-logic` 只认真实运行版本、短时节流与过期检查；真 ZIP 走 `readZip` → `verifyUpdatePackage`（版本、入口、Akso Pass 清单、路径穿越），「先写新内容 → 删旧文件 → 最后替换 manifest/background」的写入顺序与写入进度回调；更新卡登录后可见、安装前强制刷新云端清单并防止旧包元数据误校验；4.10.2 起验证记住的目录在点击手势内恢复读写权限（已授权直接复用、prompt 请求允许后复用、拒绝回退选目录、无手势只查询不请求）且更新面板不再依赖后台静默查询权限；4.10.3 起验证清单 `releaseUrl` 回退到更新包直链、更新界面/提示/文档不再出现「下载页」文案；发布包强制保留稳定 `manifest.key` 与四个默认快捷键。 | **44/44** | ✘ |
| **`verify-llm-key.mjs`** | **DeepSeek Key 本机持久化、一次性迁移与清除回归（31 项，v4.9.7 新增，v4.9.14 重写，v4.10.1 同步）**：引擎层用假 fetch 验证 key 跨会话保存/读取/清除、显式 DeepSeek 只在有 Key 时请求、不吐密钥原文；真 Chromium 驱动翻译面板验证保存后 `local` 持久化（本机扩展存储，不参与浏览器同步）且脱敏回显、关浏览器重开后仍在、普通保存空 Key 输入不删 Key、只有「清除 Key」才主动清空、旧 session Key 首次读取自动迁回 local 并删旧副本、旧 session-only 丢失提醒不再出现、4.10.1 起无隐私同意横幅与前置门禁且不误清 Key、翻译开关文案正常。 | **31/31** | ✔ |
| **`verify-falsify-shot.mjs`** | **上一条的反证（12 条）**：去掉 `<all_urls>` / 把手势请求挪到 `await` 之后 / 注入按 `windowId` 过滤 / 把 pattern 改回带端口的 `host` / 给标注加一块压暗 `fillRect` / 把 md 的 `embedImages` 默认值改成 false / 整段删掉 `footerReference` / 把隐私同意门禁重新塞回按站点授权注册之前 —— 每条都必须**变红且红在指名的那条断言上**。<br>★ 三个写法教训（都写在脚本注释里）：① 本仓源码是 **CRLF**，注入锚点里写 `\n` 会"找不到注入点"⇒ **反证是空的**（改用不带换行的锚点）；② 只断言"退出码 1"不够 —— **脚本自己崩了也是 1**，所以必须断言红的是**哪一条**；③ 删 token 要**整段删**，把 `rIdFooter` 改成 `rIdFooterX` 时 `footerReference` 还在，判据不红 ⇒ 假反证。 | **12/12** | ✘ |
| **`verify-falsify-radius.mjs`** | **上一条的反证（9 条）**：注入"修复前"的写法 —— `--sb-radius` 改回 10px / 删掉 `--sb-radius-sm` / 把一处改成裸 `5px` / 引用没定义的档 / 拿掉 Shadow DOM 的兜底 / 兜底值写错 ⇒ 每条都必须**变红且红在指名的那条断言上**。<br>★ 定位用**断言名**而不是小节号：判据里的小节标题是**合并**的（`=== ② … / ③ … ===`）且会重复出现，按小节号找会挑错，而那会被误读成"判据写错了"（本轮的 `verify-falsify-spacing` 就在这上面栽过一次）。 | **9/9** | ✘ |

### ★★ 提交前怎么跑（2026-12-28 实测，默认 4 并发）

本仓的脚本分两组（`run-all.mjs` 的 `BROWSER_SCRIPTS`，双向自证）：

| 组 | 个数 | 耗时（默认 4 并发） | 跑法 |
|---|---|---|---|
| 静态（不需要浏览器） | 42 | ≈12 s | `run-all.mjs --static` |
| 浏览器（真起 Chromium / Edge） | 28 | ≈36 s | `run-all.mjs --browser-only` |
| 全部 | 70 | ≈44 s | `run-all.mjs --browser` |

★ 默认并发由 8 降为 **4**（4.10.1，用户口径）；`--jobs N` 或 `VERIFY_JOBS=N` 可临时覆盖。
全量跑时静态与浏览器脚本在**同一个并发池**里排队（`EXCLUSIVE_SCRIPTS` 仍串行），
所以 `≈44 s` 不是 `12 + 36`。

★ `akso-cloud/tools/acceptance.py` 已不存在 —— 跨仓不再编排本仓脚本，
提交前直接跑 `npm run verify`（或先 `verify:static` 再 `verify:browser`），不存在"两边各跑一遍"的问题。
本仓的 `BROWSER_SCRIPTS` 仍会双向自证：源码里加载 `playwright-core` 的必须登记、登记了的必须真加载。

★ 而日常迭代**不需要**上面任何一种：改哪跑哪，`--only <名字>` 最快
（例如 `node tools/verify/run-all.mjs --only css-vars`，1 秒内）。

★ **本表里的"70 个"与上面各条的 `N/M` 是活数字** —— 加脚本或加检查项时**同步改这里**。
（此前本表长期写着 `14 个` / `37/37` / `3/3`，而实际是 `20 个` / `121` / `23`；
后来又先后写成 `24 个`（实际 25）、`39/39`（实际 42）、`26 个`（实际 27）、
`27 个`（实际 28），以及 `28 个`（实际 29）——
**一个没人会去核对的数字，会安静地过期好几个月**。
★ 而我自己在改这几行时**连续写错五次**（凭数数写了 `19`／把 `42/42` 抄成 `39/39`／
把 `27` 数成 `26`／把 `28` 数成 `27`／把 `29` 数成 `28`）——
所以这一行现在**直接给出可跑的判据**，而不是一个裸数字：

```powershell
(Get-ChildItem tools/verify/verify-*.mjs).Count   # 70
node tools/verify/run-all.mjs --list              # 与上一条应当一致
```

★★ 另外订正一句**早先不准确的描述**：下面曾写"`npm run verify` 里的脚本每个都真起
一个带扩展的 Chromium"。**实际只有浏览器回归真起**（`verify-load` 与
`v310` / `jarhygiene` / `defect` / `autologin` / `dynsnap` / `fillrhythm` /
`httpscheme` / `adopt` / `boxmgmt` / `defbox` / `track`）；打码、图标、CSS 变量、品牌色、
文档、规则预算、盒子对账、缺陷回归**都是纯静态、秒级**的。
`--browser` 是编排器的**统一确认开关**（拦"批量"这个动作），不是"每个脚本都需要浏览器"。）

## 写新验证脚本的四条规矩

从 `tmp/` 这次退化里总结出来的，加脚本时照做：

1. **必须放在被跟踪的 `tools/` 下**，不要放 `tmp/`。
2. **依赖必须写进 `package.json`**（`tools/check_deps.mjs` 会机检这件事）。
3. **根路径用 `path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')`**
   —— 本目录深度是两层，写一层会**静默**指向 `tools/` 并去找 `tools/dist/manifest.json`。
4. **断言必须能红**：写完先问"拆掉什么它才会红"，答不上来说明它没在验任何东西
   （同 `akso-mogul` 的 PITFALLS #119）。

## 云端账号入口回归（4.9.26；4.10.6 起管理台已迁出）

`verify-cloud-console.mjs`：静态检查已移除浏览器授权 / 「打开 Akso Cloud」入口，并真起 Chromium
验证公司邮箱两步验证码重置密码，并确认管理员与普通用户下四个扩展页面（个人中心 / 并行账号 / 翻译面板 / 自动截图）
都没有管理台入口、面板或 `/api/admin/` 请求，以及并行账号「查看密码」的错误提示、正确口令展示与关闭后清空。默认用本地假云端；
设置 `CLOUD_CONSOLE_SHOTS=1` 时另留截图到 `tmp/cloud-console-*.png`。

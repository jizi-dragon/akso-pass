## 4.10.6（2026-12-30）

**移除扩展内管理台入口与管理员控制台（管理后台迁至 akso-cloud `/admin`）**

- 删除扩展内嵌管理台：`ui/profile/admin-panel.ts`、`ui/sidebar-admin.ts`、`background/core/cloud-admin.ts`；`shared/messages.ts` 去掉 `cloud.admin.access` / `cloud.admin.request` 请求与响应类型，Service Worker 去掉对应分发；`profile.ts` / `parallel.ts` / `translate.ts` / `shot.ts` 去掉初始化调用，`profile.html` / `parallel.html` / `translate.html` / `shot.html` 去掉「管理台」入口，`profile.html` 删除 `#pf-admin-panel` 整块，`profile.css` / `sidebar.css` 删除配套样式。
- 管理后台统一由 akso-cloud 的 `/admin` 提供（0.9.45 起）；4.10.6 起扩展左侧导航只保留「账号中心 / 翻译面板 / 自动截图 / 个人中心」四项，管理员与普通用户四个页面都不再有管理台入口或面板，也不再请求 `/api/admin/`。
- 回归：`verify-cloud-console.mjs` 重写，保留邮箱验证码重置与查看密码流程，改为对管理员/普通用户两种身份在四个页面断言无管理台入口/面板/请求；README、用户手册、功能与安全文档同步。
- 版本 `4.10.6`（patch），本地构建与回归，不发布 Release、不改下载清单。

## 4.10.5（2026-12-29）

**Alt+Q 轮盘起始盒子按站点绑定优先匹配**

- 起始盒子匹配改为三级：当前站点绑定的可用盒子 → 当前站点所属项目首个可用盒子 → 全局第一个可用盒子（由轮盘第 0 页兜底）；绑定的盒子被禁用或为空时跳过，继续按后续规则匹配。
- 匹配逻辑抽为纯函数 `pickWheelPreferredBox` 并由 Service Worker 的 `wheelContextFor` 调用；用户手册同步新规则。
- 回归：`verify-acct-grid` 新增 10 个三级匹配边界用例（站点绑定优先、跨项目绑定、禁用/空盒跳过、项目与全局回退、子域不误匹配、多绑定按顺序）。
- 版本 `4.10.5`（patch），本地构建与回归，不发布 Release、不改下载清单。

## 4.10.4（2026-12-29）

**移除管理页的「导出诊断」按钮**

- 并行账号管理页页头删除「导出诊断」按钮及其点击处理（导出 JSON、复制剪贴板和临时按钮文案）；保留个人中心「导出日志」和后台 `ql.diag` 诊断协议。
- 诊断指南改为通过 Service Worker 控制台读取 `ql:forensics` / `ql:diag`；用户手册同步去掉旧按钮表述。
- 回归：`verify-v310` 改为断言导入/导出数据及导出诊断入口均已移除；`verify-log-redaction`、`verify-falsify-logredaction` 与 `verify-autologin-reject` 改为断言管理页不再组装诊断包，`verify-deadprotocol` 为保留的 `ql.diag` 补充台架调用白名单说明。
- 版本 `4.10.4`（patch），本地构建与回归，不发布 Release、不改下载清单。

## 4.10.3（2026-12-28）

**移除已下线的云端下载页入口与手动更新文案**

- 个人中心「软件更新」卡片去掉「前往下载页手动更新」链接；不支持目录选择的提示改为升级浏览器后重试；README、安装说明、用户手册不再出现下载页/手动覆盖目录更新的说法。
- 更新清单解析不再回退到 `https://www.dragonrain.top/download`：旧清单里的 `/download` 与缺失 `releaseUrl` 一律回退到更新包直链（`zipUrl`）；发布打包脚本生成的 `releaseUrl` 也改为更新包直链。
- 回归：`verify-update` 增加旧清单回退、文档/界面无下载页文案的断言。
- 版本 `4.10.3`（patch），本地构建与回归，不发布 Release、不改下载清单。

## 4.10.2（2026-12-28）

**记住的自更新目录支持点击时恢复权限，减少重复选目录**

- 自更新目录记忆增强：上次已选择过安装目录时，点击「下载并更新」先在用户手势内请求/恢复该目录的读写权限；浏览器确认「允许」（可选「始终允许」）后直接复用该目录，不再弹出目录选择器；拒绝、权限失效或目录被换过时回退到目录选择器并给出提示。
- 更新卡片说明与 README、安装说明、用户手册、安全边界同步补充「记住目录 / 浏览器确认允许复用」口径。
- 回归：`verify-update` 增加目录权限恢复单测与更新面板静态检查（保留安装前强制刷新清单等既有断言）。
- 版本 `4.10.2`（patch），本地构建与回归，不发布 Release、不改下载清单。

## 4.10.1（2026-12-28）

**彻底移除隐私协议/同意流程，验证默认 4 并发**

- 彻底删除扩展内隐私同意机制：删除 `shared/privacy-consent.ts` 与引导页 `ui/onboarding`、`onboarding` 构建入口；内容脚本按已授权站点直接注册，不再受同意状态门禁；翻译面板不再有同意横幅与前置门禁，总开关默认开启；个人中心底部不再保留「隐私与授权 / 隐私政策」入口。
- 云端同步下线公开隐私页：删除 `akso-cloud/web/privacy-akso-pass.html` 与 `web/static/`（仅隐私页使用的样式/图标/字体），移除 `servePublicFile` 路由；akso-cloud 升至 `0.9.41`。
- 文档与判据同步：README、安装说明、用户手册、安全边界重写为无同意流程口径；新增「隐私模块/引导页/门禁/云端隐私页均已移除」回归；`verify-cloud-auth` 改为 22 项、`verify-shot` 49 项、`verify-falsify-shot` 12 项、`verify-load` 24 项、`verify-edge` 32 项。
- 验证编排默认并发由 8 降为 **4**（可用 `--jobs` / `VERIFY_JOBS` 覆盖）；`verify-adopt` 弹窗等待放宽以适配并发；`verify-edge` 修正新装 profile 断言（云端 COS 主机不再被当作站点注册内容脚本）。
- 版本 `4.10.1`（patch），本地构建与回归，不发布 Release、不改下载清单。

## 4.10.0（2026-12-28）

**正式版：云端账号与服务管理、Alt+Q 轮盘体验、扩展内自更新与界面精简**

本版本汇总 4.9.1～4.9.33：

- 个人中心内完成 Akso Cloud 邮箱密码登录、钉钉扫码登录与资料管理；管理员控制台迁入扩展（用户、发信、更新公告与审计），账号卡片支持复核登录密码后查看明文密码，支持限定公司邮箱的邮箱验证码两步重置密码。
- Alt+Q 账号轮盘：未授权站点可直接选账号并申请站点授权，已授权站点点击账号后直接打开不再二次点击；A/D 在当前项目内循环盒子、W/S 跨项目循环，支持「项目 → 盒子 → 账号」三级排序与全局盒环。
- 恢复扩展内自更新：云端 `latest.json` 检查与 `NEW` 角标、下载前刷新清单、SHA-256/大小/版本校验、四阶段进度、完成后确认重新加载；发布包始终保留 `manifest.key` 与 4 个默认快捷键声明，避免更新后扩展 ID、快捷键和登录态丢失。
- 隐私同意一次长期有效；翻译总开关默认开启，悬浮图标与点图标填充仍默认关闭；DeepSeek API Key 本机持久保存；移除问题反馈模块、「导入数据 / 导出数据」入口与翻译使用统计。
- 修复 Edge 登录时并发权限请求导致的静默失败、退出浏览器后云端登录态丢失、云端头像不显示、引导页隐藏面板外露等缺陷；新增真实登录夹具与分层验证入口。
- 版本 `4.10.0`（minor，正式发版），构建发布包并更新云端下载清单。

## 4.9.32（2026-12-28）

**精简并行账号页：移除「导入数据」「导出数据」功能**

- 页头移除「导入数据」「导出数据」按钮与导入文件选择器，只保留「导出诊断」；同步删除对应事件处理、`data.import` / `data.export` 消息协议及后台处理。账号配置仍以云端账号库为准，换机登录同一云端账号即可恢复。
- 用户手册与诊断说明同步移除导入/导出的旧入口描述；删除只覆盖旧导入授权路径的验证脚本，并将浏览器回归改为检查两个入口已移除、「导出诊断」仍保留。
- 版本 `4.9.32`，本地构建与验证，并发布到更新清单（供低版本用户测试扩展内自更新）；不打 GitHub Release。

## 4.9.31（2026-12-28）

**优化 Alt+Q 轮盘：已授权站点点击账号后不再要求二次点击**

- 页内浮层点击目标账号后，后台先检查目标账号站点的持久授权：已授权直接打开账号并关闭浮层，不再打开独立轮盘窗口；只有目标站点尚未授权时才转入独立窗口，保留扩展页面内的点击手势申请站点权限。
- 独立轮盘带目标账号启动时自动检查授权：已授权自动继续打开；未授权时停在目标账号并明确提示“站点尚未授权”，用户点击该账号后再弹出浏览器授权。
- 手动点击、等待授权期间失焦不关窗、拒绝授权留在原窗重试、打开成功才关窗等原有行为保持不变；补充静态与真实 Chromium 回归。
- 版本 `4.9.31`，本地构建与验证，不发布正式 Release。

## 4.9.30（2026-12-28）

**恢复扩展内自更新，彻底移除商店更新路径**

- 恢复登录后个人中心「软件更新」：云端 `latest.json` 检查与 `NEW` 角标、登录后短时下载地址、SHA-256/大小/版本/ZIP 校验、四阶段进度、写入所选解压目录及完成后确认重新加载；未登录不显示更新内容，下载前强制刷新云端清单。后台恢复每 6 小时 `alarms` 检查与 `update.*` 消息/状态。
- 恢复 `alarms` 与更新下载主机权限；`npm run pack` 支持 `--keep-key` 并生成 `latest.json`，恢复 `npm run release`（COS 上传 + akso-cloud 下载清单 + 部署校验）。
- 删除商店上架材料 `docs/store` 与商店分发口径；手册、安装说明、安全边界同步为自更新。版本 `4.9.30`，本地构建与验证，不发布正式 Release。

## 4.9.28（2026-12-28）

**Agent 效率优化：测试与验证分层、短状态入口**

- 新增 `npm run check:fast`（依赖/类型秒检）、`check:full`（快检 + 构建 + 全量验证）、`verify:static`、`verify:browser` 分层入口；保留按目标运行 `npm run verify -- --only <名字>` 与 `verify:list`。
- 新增 [`docs/AGENT-STATE.md`](docs/AGENT-STATE.md) 短入口卡，并从 `AGENTS.md` 顶部指路；定位稳定事实与验证分层，减少往返重读和微调后重复跑全量浏览器。
- 未改变任何扩展运行时功能、消息协议、账号数据或构建目标；验证说明见 `tools/verify/README.md`。
- 版本 `4.9.28`，本地构建与验证，不发布正式 Release。

## 4.9.27（2026-12-28）

**管理台迁到左侧导航；重置密码改为公司邮箱两步验证；翻译面板去掉使用统计**

- 管理员登录后，「管理台」常驻左侧导航并紧跟「账号中心」，不再占用个人中心的页内页签；直接打开管理台地址仍只对管理员生效。
- 忘记密码只接受 `@aksoinfo.com` 公司邮箱，前端和后端都会拦截其他邮箱。先获取并校验邮箱验证码，校验成功后才显示新密码和确认密码输入框；校验失败留在原步骤并保留重试与重发能力。
- 翻译面板删除「使用统计」区块及独立统计存储；个人中心原有的快捷键功能统计保持不变。
- 版本 `4.9.27`，本地构建与验证，不发布正式 Release。

## 4.9.26（2026-12-28）

**Akso Cloud 管理能力迁入扩展；新增看密码与邮箱验证码重置密码**

- 管理员可在个人中心内维护用户、发信、更新公告、问题反馈与审计；账号卡片新增「查看密码」，需再次输入当前 Akso Cloud 登录密码，凭据只在当前弹窗展示，不落盘。
- 移除扩展的浏览器授权登录入口；登录卡片新增忘记密码，通过邮箱验证码重置后吊销全部云端会话。
- 版本 `4.9.26`，本地构建与验证，不发布正式 Release。

## 4.9.25（2026-12-27）

**扩展构建和样式收敛**

- 提取账号网格透明样式源，合并重复的 UI 复制逻辑与盒子/项目导航辅助函数，清理未引用导出及冗余样式。行为、快捷键与公开消息契约不变。
- 版本 `4.9.25`，本地构建与验证，不发布正式 Release。

## 4.9.24（2026-12-27）

**Alt+Q 轮盘键位优化；移除扩展内自更新，恢复商店分发**

- Alt+Q 账号轮盘支持用 **A / D** 在当前项目内首尾循环切换盒子，用 **W / S** 在项目之间首尾循环切换；单盒项目与项目边界不会越界，新按键同样不区分大小写。独立小窗和页内浮层同步更新提示与事件，旧 Q / E 键位不再触发切页。
- 删除扩展内的「软件更新」面板、版本检查/下载/校验/写入/重新加载流程、后台更新调度，以及更新包读取逻辑；移除 `alarms` 权限、自更新下载主机权限和相关消息/状态。扩展更新统一由 Chrome Web Store 分发。
- `npm run pack` 只生成商店安装包与 `.sha256`；删除 `npm run release`、云端上传脚本与相关测试/文档。版本 `4.9.24`，本地构建与商店包校验，不发布 Release。

## 4.9.23（2026-12-27）

**修复 Alt+Q 快捷登录的站点授权链路，并新增登录后一键授权所有站点**

- 未授权站点按 Alt+Q 时，轮盘在**自己的点击手势**里直接申请该站点的可选权限，等待期间保持窗口打开、显示「请在浏览器弹窗中点击允许」并防重复点击；拒绝或同步失败留在原窗显示可读原因，允许后等到自动填表脚本注册完成才打开账号。页内浮层的转交链路也同步调整：不再由后台异步消息代申请权限，避免在消息转发里丢失用户手势。手动「打开」一次账号后仍可补齐该站点授权。
- 登录后的个人中心显示「开启快捷登录与自动填表」卡片：点「一键授权所有站点」会在按钮点击手势里调用 `chrome.permissions.request({origins:['*://*/*']})`，由浏览器弹窗明示确认 http/https 访问范围；点「稍后再说」可关闭，之后仍会按站点申请。授权/撤销后卡片即时刷新。`*://*/*` 只是可选访问范围：仍要求当前隐私知情同意、只对已添加账号/站点动态注册页面脚本，不向全站静态注入，也不读取或改写未添加的站点；新增站点或账号无需再次确认。个人中心权限卡片、轮盘与页内浮层均会如实显示未授权、等待、被拒绝或失败状态。
- 登录后的本地日志会保留授权失败与快捷打开失败的原因（例如未授权、授权异常、同步脚本失败、打开失败），单条包含账号 id 与站点 host，不记录口令或令牌；方便用户导出诊断。补充 `verify-altq-grant.mjs`（23 项）与 `verify-altq-window.mjs`（15 项），并更新授权、日志打码与更新相关回归；静态套件通过，`typecheck`/`build` 通过，浏览器环境限制见验证说明。
- 版本 `4.9.23`，仅本地构建，不发布正式 Release。

## 4.9.22（2026-12-26）

**未登录不展示更新内容，下载前刷新云端清单，修复旧清单校验新包失败**

- 「个人中心 → 软件更新」改为仅登录 Akso Cloud 后显示；未登录不再展示更新内容、更新按钮或手动下载入口。扩展图标的新版本 `NEW` 角标仍会提示（登录后可在软件更新卡片查看详情）。
- 点击「下载并更新」并选好安装目录后，先强制刷新云端 `latest.json`，再用最新清单校验下载地址、更新包大小、SHA-256 与版本；已是最新则提示并恢复空闲，不下载。若云端更新包与页面缓存不一致，会刷新版本提示并让用户再点一次，避免拿旧大小/SHA 误判新包（修复从 4.9.20 升级时可能报“更新包大小与云端清单不符，已取消更新”的问题）。
- 更新验证脚本增至 31 项，浏览器 E2E 覆盖未登录隐藏所有更新内容与重新检查云端清单；版本 `4.9.22`，仅站外自更新发布，不发布正式 Release。

## 4.9.21（2026-12-26）

**自更新测试版本**

- 为在浏览器中验证扩展内更新流程，将版本号从 4.9.20 提升至 4.9.21；功能与 4.9.20 相同。
- 自更新发布包保留 `manifest.key`，避免更新重载后扩展 ID 变化导致本地登录态和设置丢失；`npm run release` 自动使用 `pack --keep-key`，商店用的默认 `npm run pack` 仍可生成不含 `key` 的包。
- 仅本地构建与验证，便于测试「发现新版本 → 进度条 → 完成弹窗 → 确认重新加载」；未发布正式 Release。

## 4.9.20（2026-12-26）

**更新过程看得见，完成后由用户确认重新加载**

- 「个人中心 → 软件更新」新增更新进度条与四阶段状态（下载、校验、写入、重新加载）：下载 0–70%，校验 70–82%，写入安装目录时实时显示已完成/总文件数（82–100%）；下载文件大小、写入数量与阶段进度同步展示，状态栏同时有文字说明。
- 写入完成后不再直接自动重载：页面停在「更新已就绪」并打开提示弹窗，明确告知用户两步操作——点「重新加载扩展」，再刷新已打开的业务页面。用户可选择「稍后」或关闭弹窗，随时从更新卡片重新打开；确认重新加载后才调用 `chrome.runtime.reload()`。账号、站点和盒子保留，无需重新登录；手动重载仍可用。
- 安装目录写入的每个文件/清理旧文件通过进度回调上报；失败仍不会自动重载，也不会清除已下载更新。`tools/verify/verify-update.mjs` 增至 28 项，浏览器回归覆盖慢速更新进度、完成弹窗可访问性/焦点、稍后与确认重载，以及 390px 窄屏布局。
- 版本 `4.9.20`；仅更新本地构建，不发布正式 Release。

## 4.9.19（2026-12-26）

**恢复扩展内更新，支持在个人中心一键下载并更新**

- 新增「个人中心 → 软件更新」面板：启动/每 6 小时自动检查云端 `latest.json`，也可手动「检查更新」；发现新版本时显示版本、大小、发布日期与更新说明，并在扩展图标上显示 `NEW` 角标。检查失败不会清掉已有更新提示。
- 点击「下载并更新」后先让用户选择当前加载的解压安装目录（记住的目录仅在浏览器仍授权读写时复用），核对目录里的 `manifest.json` / `background.js` 与当前运行版本逐字节一致；登录 Akso Cloud 后才通过云端会话换取短时下载地址。
- 下载到内存后校验 ZIP 大小、SHA-256、版本号、入口文件、路径与 CRC；先写新文件、清理旧文件，最后替换 `manifest.json` / `background.js` 并调用 `chrome.runtime.reload()`。任一步失败都给明确提示且不重载；下载失败时保留云端下载页兜底。
- 恢复 `alarms`、`https://www.dragonrain.top/downloads/akso-pass/*` 与 `https://jizi-1345427022.cos.ap-shanghai.myqcloud.com/*` 主机权限；新增 `tools/verify/verify-update.mjs` 与浏览器 E2E 回归（共 30 项）。**注意：恢复自更新后扩展会下载并加载云端更新包，与 Chrome Web Store「不使用远程代码」政策可能冲突，商店分发方式需另行确认。**
- 版本 `4.9.19`；未打包或发布正式 Release。

## 4.9.18（2026-12-25）

**Chrome Web Store 版移除扩展自更新**

- 删除扩展内「检查更新 / 下载更新包 / 忽略版本 / 更新角标与横幅」全部入口和后台任务，解除 `alarms` 权限与 `downloads/*` 主机权限；更新统一由 Chrome Web Store 分发。升级后清理一次旧 `ql:updateState` 状态与遗留角标。
- 移除两个旧的更新回归脚本（静态套件随之瘦身）；发布包 `4.9.18`。上架分发方式为 **Unlisted**，供拿到链接的用户安装。

## 4.9.17（2026-12-25）

**界面文案瘦身与交互清理**

- 精简翻译面板、并行账号、个人中心、自动截图与弹窗中的说明文字：翻译设置的高级选项默认折叠，账号 / 站点帮助保留必要信息，去掉实现细节和重复提示；字段、按钮 id 与交互流程不变。
- 清理假按钮：个人中心「忘记密码」由可点击按钮改为纯提示「忘记密码？请联系管理员重置。」，避免给出可点但没有实际动作的控件。全部静态按钮 id 均有脚本引用；补跑装载、更新、排序、站点 / 盒子等浏览器回归。
- `verify-llm-key.mjs` 增加高级设置默认折叠断言（31 项）；版本 `4.9.17`，未打包正式 Release。

## 4.9.16（2026-12-25）

**盒子管理支持折叠项目，并把项目排序与盒内排序分到两侧**

- 盒子管理默认折叠全部项目，只显示展开箭头、项目序号、名称与盒子 / 账号数量；点项目行或箭头展开 / 收起。「未归属」固定末尾且不再重复显示标题；同一页面会话内排序重绘仍保留展开状态，重新加载页面恢复默认折叠。
- 项目排序改为项目行最右侧独立的浅蓝「项目排序」胶囊（含拖动手柄和带 aria-label 的上移 / 下移项目箭头）；盒内排序只在展开后的浅蓝嵌套区出现，弱化为左侧手柄 + 小号箭头，两组控件不再相邻混排。仍然只能从手柄开始拖拽、自动保存，沿用原有云端排序模型与接口。
- `tools/verify/verify-order-ui.mjs` 增至 28 项（默认折叠、单项目展开 / 收起、aria-expanded、项目排序胶囊文案与位置、未归属去重且无项目控件、重排后展开状态保持等），版本 `4.9.16`；未打包正式 Release。

## 4.9.15（2026-12-25）

**账号中心与盒子管理界面精简：默认聚焦首个项目与盒子，排序入口更清爽**

- 并行账号的项目 / 盒子筛选条不再提供「全部项目」「全部盒子」：打开账号中心直接显示第一个项目及其第一个盒子，切换项目自动进入该项目的第一个盒子；项目 chip 只列实际项目，未归属仅在存在时出现。页头的批量管理 / 批量导入 / Excel 导入 / ＋ 添加账号统一为一组，次级动作补齐描边；添加账号弹窗标题与关闭按钮归位，填写提示精简。
- 盒子管理改为按项目分组的紧凑卡片：项目组头显示项目序号及盒子 / 账号统计；组头与盒子行均可拖动左侧 6 点手柄或按 ↑/↓ 调整顺序；新建盒子改为页头按钮打开的弹窗（盒子名称、归属项目、关联站点，站点候选随所选项目过滤，新盒子排在项目末尾）；删除确认区默认收起，点「删除」才展开「同时删除盒内 N 个账号」与「删除盒子」。
- 账号卡片、项目组头、盒子行只有按住手柄才能开始拖拽，避免整行误触；改完自动保存为云端顺序。数据模型与接口沿用 4.9.13 的项目 / 盒子 / 账号三级排序。
- `tools/verify/verify-order-ui.mjs` 增至 22 项（1440×900、默认首项目首盒、无「全部」chip、删盒确认默认隐藏等），`verify-boxmgmt` 同步折叠式删除入口；版本 `4.9.15`；未打包正式 Release。

## 4.9.14（2026-12-25）

**DeepSeek API Key 恢复为本机持久保存，不再随扩展更新或浏览器重启清空**

- DeepSeek 设置改为保存在 `chrome.storage.local`（本机扩展存储，不参与浏览器账号同步）：更新/重新加载扩展、关闭浏览器重开都仍保留；只有点「清除 Key」、撤回隐私同意或卸载扩展才删除。翻译历史、平台 token、待登录临时凭据仍只存 `chrome.storage.session`。
- 4.9.7–4.9.13 存在 `session` 里的旧 Key 会在同一浏览器会话内首次读取时自动迁回 `local` 并清掉旧副本；跨浏览器重启的旧 `session` 值无法恢复（Chrome 已清空），需最后重填一次。移除「DeepSeek Key 已随本次会话清除」提醒及旧的会话记忆标记；普通「保存设置」不会因 Key 输入框留空而删除已保存 Key，只有「清除 Key」会主动清空。
- 隐私告知与政策页版本升为 `2026-12-25`（说明本机持久化及本机其他主体可读取的边界，旧同意需重新确认；重新同意不会清掉已保存 Key）；翻译面板 API Key 文案同步。重写 `tools/verify/verify-llm-key.mjs`（30 项：存储/引擎语义 + 真 Chromium 保存、离线重启、旧 session 迁移、普通保存与清除）并更新 `verify-cloud-auth.mjs`；版本 `4.9.14`；未打包正式 Release。

## 4.9.13（2026-12-24）

**并行账号的「项目 → 盒子 → 账号」三级排序与 Alt+Q 全局盒环**

- 账号中心新增项目筛选条；添加账号改为并行账号页头的「＋ 添加账号」两列弹窗（取消 / Esc / 点遮罩关闭），成功后新账号排在目标盒尾并关闭弹窗；原「添加账号」页签删除。批量导入 / Excel 导入入口移到并行账号页头，沿用同一弹窗的互斥面板；顶部工具栏重复的 Excel 导入入口移除。
- 支持拖动（也可聚焦手柄后按 ↑/↓）调整排序并自动保存：盒子管理里拖项目组头调整**项目顺序**、拖盒子行调整**项目内盒子顺序**（未归属组固定在最后）；并行账号筛到具体盒子后可拖卡片调整**盒内账号顺序**。新建盒子必须选归属项目，关联站点候选项只列该项目的站点；盒子不能绑定到其他项目的站点。账号归属的项目以所在盒子为准，项目管理里的站点账号列表仅作只读查看入口。
- 账号轮盘一次只显示当前盒子所属的一个项目（顶部胶囊 + 左右箭头 / `Q` 上一个项目、`E` 下一个项目），滚轮 / ← → / 圆点则沿「项目顺序 → 项目内盒子顺序」首尾相接的全局盒环翻页（跨项目连续并绕回）；禁用 / 空盒子不占页，页内账号按盒内顺序从左到右、从上到下排列。打开时当前站点属于某项目则先定位到该项目的首个可用盒子，否则从全局第一盒开始。
- 配套 akso-cloud 增加项目 / 盒子 / 账号排序接口与盒子归属项目字段（含旧数据迁移）；用户手册同步，新增 `tools/verify/verify-order-ui.mjs`（真起 Chromium + 本地云端桩，11/11）。版本 `4.9.13`；未打包正式 Release。

## 4.9.12（2026-12-24）

**钉钉绑定后的激活入口即时出现，激活文案改为机器人主动发消息**

- 修复钉钉绑定、解绑、激活后界面需要刷新才更新：云端这三个动作接口只返回 `dtPublic`（`bound`/`unionId`/`activated`），不带 `enabled`；扩展解析不再把缺少 `enabled` 误判为云端停用了钉钉。绑定完成、轮询到结果后立即显示「已绑定钉钉……通知尚未激活。」与通知激活区，解绑/激活的即时状态也一致。
- 激活区提示改为「点击下方按钮，钉钉机器人会主动给你发送一条消息来确认激活通知，无需先在钉钉里给机器人发消息。」，按钮由「我已发送，激活通知」改为「发送激活通知」；用户手册同步。
- `tools/verify/verify-dingtalk.mjs` 的云端桩对齐真实后端返回（`bind`/`unbind`/`activate` 的 `dingtalk` 不带 `enabled`），新增「绑定完成后无需刷新即显示激活区」「激活按钮文案」断言（23/23 通过）。版本 `4.9.12`；未打包正式 Release。

## 4.9.11（2026-12-24）

**钉钉扫码登录与钉钉绑定进入 akso-pass 个人中心**

- 未登录的个人中心登录卡片新增「钉钉扫码登录」：读取云端钉钉配置，在卡片内用 iframe 显示钉钉授权二维码，支持刷新二维码（每次重新获取 state）与切回邮箱密码登录；收到钉钉授权结果后换取登录令牌，并复用现有登录完成流程（取得 fernet key、同步账号库与站点盒子数据）。
- 已登录的「个人资料」新增钉钉绑定区：可「绑定钉钉」（在新标签页完成钉钉整页授权，回跳后由后台处理）、查看已绑定标识与通知激活状态、「我已发送，激活通知」以及「解除绑定」。绑定的待完成状态只存 `chrome.storage.session`，过期、取消与失败都有明确提示；页面不接触云端令牌。
- 新增后台 `background/core/cloud-dingtalk.ts` 及 `cloud.dingtalk.*` 消息、钉钉相关用户手册说明；新增 `tools/verify/verify-dingtalk.mjs`（真实扩展 + 本地钉钉/云端桩，21/21）。版本：`4.9.11`；未打包正式 Release。

## 4.9.10（2026-12-24）

**移除无调用的历史辅助函数**

- 删除 7 个没有运行时调用方的历史导出：`site-auth.ts` 的 `setSchemeHint`、重复的旧版
  `parseSiteInput`，以及 `dropCachedSnapshot`、`fetchAccountCount`、`clearPendingAutoLogin`、
  `clearPageLoginState`、`shieldNsPrefix`。同步移除只服务于已删函数的 logger 引入，以及
  `verify-log-redaction.mjs` 中为 `clearPageLoginState` 保留的静默失败检查项；现有行为不变。
- 类型检查、构建、依赖检查与全量静态验证继续通过；未打包正式 Release。

## 4.9.9（2026-12-24）

**清理个人中心云端账号迁移残留**

- 删除退出结果里无消费方的 `cleared` 字段、两个无引用的头像容器 id、无样式定义的 footer 类名；
  移除已无用途的 `.pf-chip.is-bad` 与重复的 `.pf-btn-danger:hover` 规则。界面与交互行为不变。
- 类型检查、构建与 59 项「真实扩展 + 云端 mock」本地 E2E 继续通过；未打包正式 Release。

## 4.9.8（2026-12-24）

**在个人中心内完成云端账号登录与资料管理**

- 未新增「云端账号」菜单或侧栏项。未登录时仍在「个人中心」内显示一张登录卡片，可在「登录 / 注册」间切换：
  支持邮箱密码登录、邮箱验证码注册（含重新发送倒计时）、忘记密码提示、密码显示切换；底部保留
  「使用浏览器授权登录」。登录后留在个人中心；账号规模、数据统计与日志信息仅在已登录时显示。
- 已登录后显示头像、显示名与登录邮箱，并提供「个人资料 / 账号安全」两个页签：可更换或移除头像、
  修改显示名并保存（登录邮箱只读）；可经原密码校验更新密码（当前扩展保持登录，其它设备需重新登录）。
  退出登录增加确认，先通知云端吊销当前会话，再清本机登录状态和同步缓存；吊销未确认时仍退出本机并如实提示。
- 后台新增云端账号请求模块；云端凭证仍只存 `chrome.storage.local`，密码与令牌不进入页面 DOM 或日志。
  同步更新用户手册；新增本地真实扩展 + 云 API mock 的 E2E 覆盖 59 项。版本：`4.9.8`；未打包正式 Release。

## 4.9.7（2026-12-23）

**DeepSeek Key 丢失提醒与显式保存**

- 修复更新/重载扩展或重启浏览器后，用户不易察觉 DeepSeek Key 已随会话清除的问题：
  翻译面板区分「未配置 / 已配置 / 已丢失」，丢失时在 DeepSeek 设置处显示暖色提醒，说明上次填写时间、
  会话内存策略，以及当前引擎的影响。自动模式仍回落免费引擎并在翻译成功提示中明确告知；
  手动选 DeepSeek 时明确提示需重新填写，不再静默切换。
- 新增「重新填写 Key」（展开高级设置并聚焦输入框）、「暂不恢复」（关闭提醒）与独立的
  **「保存 Key」**按钮（仅输入框非空时可用）；底部「保存设置」留空不会删除已有 Key。
  主动清除 Key 或撤回同意会一并删除提醒标记，之后不再提示。
- Key 仍只驻留 `chrome.storage.session`，绝不写入 `local`、日志或诊断包；`local` 仅保存
  `ql:llmKeyMemory` 的时间戳（不含 Key），用于分辨“曾配置但丢失”与“从未配置”。
  同步更新隐私告知、隐私政策与用户文档；新增 `verify-llm-key`（27/27，引擎 + 真 Chromium），
  `verify-cloud-auth` 扩至 27/27。版本：`4.9.7`；未打包正式 Release。

## 4.9.6（2026-12-23）

**隐私入口收至个人中心底部**

- 翻译面板顶部不再常驻「隐私告知与授权设置 / 隐私政策」提示行，恢复简洁界面；
  未同意时的隐私同意提示仍保留，直到用户明确同意后才隐藏。
- 已同意用户的「隐私与授权」（查看告知、授权设置与撤回同意）及「隐私政策」入口，移至个人中心页面最底部右侧，
  以小号次级文字低调呈现。同意、撤回与清除本机凭据的行为不变。
- 同步更新用户手册、安装说明与安全文档；版本：`4.9.6`（`package.json`、`package-lock.json`、`manifest.json`、`EXT_VERSION` 同步）；未打包正式 Release。

## 4.9.5（2026-12-23）

**隐私告知页优化：隐藏「暂不同意」，同意后直达账号中心**

- 首次同意页只保留「我已阅读并理解」勾选与「同意并继续」按钮；不再显示「暂不同意」按钮及对应处理逻辑。
  暂不同意时直接关闭页面即可，页面脚本、翻译等功能保持未启用；同意仍必须由用户勾选后主动点击。
- 点击「同意并继续」并保存同意状态后，自动跳转到账号中心（替换引导页，不保留返回栈），不再停留在
  “已同意”操作页；以后从翻译面板的「隐私告知与授权设置」进入时仍可查看并撤回同意。
- 同步更新页面说明、安装文档与用户手册；版本：`4.9.5`（`package.json`、`package-lock.json`、`manifest.json`、`EXT_VERSION` 同步）；未打包正式 Release。

## 4.9.4（2026-12-23）

**修复退出浏览器后云端登录态丢失**

- 4.9.1 为商店隐私将云端授权令牌从 `chrome.storage.local` 改成仅会话内存，导致完全退出浏览器再打开后
  需要重新登录云端。4.9.4 按用户要求恢复保存到本机 `chrome.storage.local`（不参与浏览器账号同步）：
  关闭再打开浏览器仍保持云端登录；退出账号、401/403 授权失效、撤回同意、卸载扩展时照常清除。
- 同一浏览器会话内从 4.9.1–4.9.3 升级时，自动把 session 中的旧令牌迁回 local 并删除 session 副本；
  若旧版本下已重启过浏览器，旧令牌已被清除，升级后重新登录一次即可。平台账号令牌、页签绑定、
  DeepSeek Key、翻译历史与待自动填写临时凭据仍仅使用 session 或内存，不落盘。
- 隐私政策版本升至 `2026-12-23`：onboarding 需重新同意，政策文案与云端隐私页同步披露云端授权令牌
  本机持久化及清除方式。验证新增 `verify-cloud-auth`（26/26），覆盖重启读回、旧数据迁移、
  退出/失效清理边界、撤回同意保留设置、政策版本失效与文档一致性。
- 版本：`4.9.4`（`package.json`、`package-lock.json`、`manifest.json`、`EXT_VERSION` 同步）；未打包正式 Release。

## 4.9.3（2026-12-22）

**Alt+Q 在未授权站点也能直接选账号并申请授权**

- 未授权站点按 Alt+Q 时仍先在独立窗口显示轮盘；选中账号后，轮盘把目标站点交给 Service Worker，
  由其在用户点击的同一消息处理栈内调用 `chrome.permissions.request()` 申请该站点的精确 origin 权限，
  不必先去站点管理手动授权。用户允许后先等待动态内容脚本（含自动填表）登记完成，再打开账号页并自动填充；
  用户拒绝则取消，不会提前打开页面。页面内浮层与独立轮盘两条入口都走同一授权闸门。
- 抽取 `shared/site-origin.ts` 统一生成不带端口的 Chrome match pattern（修复带端口站点 pattern 非法的问题，
  `isEnforceable` 与授权申请共用）；`par.open` 消息增加 `permissionOrigin`，只在通过站点 host 生成校验后使用。
- 验证：`verify-altq-grant` 11/11；真实 Chromium 扩展端到端确认点击后原生权限弹窗处于等待允许状态
  （用户允许前不打开站点），模拟允许后确认目标站点 6 个内容脚本已登记且账号页签正常打开。
- 版本：`4.9.3`（`package.json`、`manifest.json`、`EXT_VERSION` 同步）；未打包正式 Release。

## 4.9.2（2026-12-22）

**修复 4.9.1 的三处回归：误撤站点授权导致 Alt+Q 无法自动填账密、引导页隐藏面板外露、云端头像不显示**

- **Alt+Q 无法快速填充（高优先级）**：`revokeLegacyBroadGrant()` 原先无条件用通配模式
  `*://*/*` / `<all_urls>` 调 `chrome.permissions.remove()`。Chrome 的 `remove()` 会用通配模式
  匹配并删除所有更窄的 host 权限，连 manifest 必需的云端 API 权限和用户在站点管理里逐个批准的
  站点权限也一起删掉；权限变化又触发动态内容脚本重算，隔离层与自动填表脚本不再注入。
  改为先 `chrome.permissions.getAll()`，只对真正存在的全站通配授权逐项 `remove()`；
  同时站点权限 pattern 改用 `hostNoPort()` 去掉端口（Chrome match pattern 不接受端口）。
  判据：动态注册诊断中 `127.0.0.1` 授权不再丢失，同意后注册 6 个脚本；Chromium + 本地
  假云端端到端实测 Alt+Q 打开账号页后用户名与 iframe 内密码均自动填入。
- **引导页出现“莫名其妙的按钮”且点击无反应**：`onboarding.css` 未定义 `.hidden`，
  “已同意”后的操作区在同意前也显示，且主按钮 `<a>` 被正文链接色覆盖。补齐 `.hidden` 规则、
  限定正文链接选择器、给禁用的“同意并继续”明确禁用样式。截图核对同意前只显示告知与
  “同意并继续 / 暂不同意”，勾选前同意按钮为禁用态。
- **云端头像不显示**：云端 `/api/auth/me` 返回相对路径 `/api/avatar/...`，扩展页直接赋值会解析成
  `chrome-extension://<id>/api/...`。新增 `shared/avatar-url.ts`，`getCloudAuth()` 读取会话时把
  相对头像按云端 origin 补全、拒绝跨源 URL 并允许 PNG/JPEG/WebP 的 data URL；URL 解析判据 6/6。
- 验证：`npm run check`、`npm run build`、全量静态验证 39/39、`verify-shot` 47/47
  （新增撤销授权/端口 pattern 判据）与反证 12/12、`verify-load` 26/26、`verify-edge` 33/33。
- 版本：`4.9.2`（`package.json`、`manifest.json`、`EXT_VERSION` 同步）。

## 4.9.1（2026-12-22）

**Chrome 应用商店合规整改：最小权限、隐私同意、默认关闭可选功能、会话数据仅内存**

- 移除静态 `<all_urls>` 内容脚本与全站 host 权限；`optional_host_permissions: *://*/*` 仅作为在站点管理中
  由用户手势逐个申请具体 origin 的入口。同意隐私告知后才按已授权站点动态注册页面隔离脚本；翻译只在
  同意且用户手动开启总开关后追加注册。首次安装/升级后打开《隐私告知与授权》页并可随时撤回同意。
- 翻译总开关、悬浮图标、点图标填充三项默认关闭；未同意时翻译/测试连接/页面翻译消息直接拒绝。
  翻译面板增加常驻隐私政策链接、告知与同意入口；隐私政策
  <https://www.dragonrain.top/privacy/akso-pass>（akso-cloud 新增无脚本静态页，首页/下载/帮助页
  footer 同步链接）。
- 自动截图改为工具栏弹窗手势触发的 `activeTab` + `scripting` 临时授权，只录制开始时选中的当前页签；
  不再申请全站主机权限、不自动接入新开或切换的页签；仅前台时截图，关闭录制页签才结束。移除
  「录制整个浏览器」按钮，改为「录制当前页签」。
- 云端会话 token、平台 token/Cookie 快照、DeepSeek API Key、翻译历史迁到 `chrome.storage.session`；
  待自动填写账号凭据仅驻 Service Worker 内存；旧 `storage.local` 副本迁移读取一次后删除。浏览器
  完全退出后需重新授权云端/平台账号与翻译 Key；账号、站点等元数据与截图仍为本地持久数据。
- 同步重写 README、安装说明、用户手册与安全模型，更新版本徽章、权限说明、隐私政策版本日期；
  新增/更新 `verify-permgates`、`verify-falsify-permgates`、`verify-shot`、`verify-falsify-shot`、
  `verify-user-docs`、`verify-defectfix` 等回归门禁。
- 版本：`4.9.1`（三处同步）；未打包 release、未提交 Chrome 应用商店。

## 4.9.0（2026-12-22）

**正式版：项目管理、环境标识与云端下载体验升级**

本版本汇总 4.8.1～4.8.5：

- 项目管理升级为「项目 → 站点 → 账号」层级视图：项目组卡片可折叠，站点卡片可展开账号列表；顶部统一「＋ 添加站点」入口，弹窗可选择所属项目、站点标记并同时创建同名盒子。
- 站点支持项目分组与标记（云端 / 配置 / 验证 / 生产 / 其他）；删除项目需输入 akso-cloud 登录密码。页签图标与站点徽章按环境上色：云端蓝、配置绿、验证橙、生产红、其他灰。
- 更新下载统一走云端 COS，不再跳转 GitHub Releases；无云端会话或换取链接失败时回到云端下载页。
- 修复 Edge 浏览器登录时并发权限请求导致的静默失败；登录失败会先打开设备授权面板并显示可操作的错误提示。
- 「配置环境」与「验证环境」的提醒颜色对调：配置为绿色、验证为橙色。

## 4.8.5（2026-12-20）

**对调「配置环境」和「验证环境」的提醒颜色**

- 改法：站点标记徽章与浏览器页签图标的配色对调——配置=绿、验证=橙；云端蓝、生产红、其他灰不变。用户手册同步更新配色说明。
- 判据：`npm run typecheck`、`npm run build`、`npm run check-deps` 通过；`title-hook.ts` 与 `parallel.css` 两个位置的 `config` / `verify` 色值互换后保持一致。
- 版本：`4.8.5`（三处同步）；未打包 release。

## 4.8.4（2026-12-16）

**修复 Edge 登录：同一点击里并发两个 `permissions.request`，Edge 在第一个授权弹窗未结束时直接拒绝第二个，登录静默失败**

- 现象：Edge 用户（含本机复现）点击管理页「登录」，浏览器弹出扩展授权提示；用户允许后页面没有任何变化——没有设备授权弹窗、没有新标签页、没有错误提示，看起来像「无法登录」。从用户 Edge profile 取证：点击前 `tonbridge-config...` 站点授权为 false，点击约 5 秒后变为 true（说明全网通配权限已经授予），但历史记录里 21:09 前后没有 `/authorize` 页面。
- 根因：`authReloginBtn` 的同一次 click 上挂了两路监听——capture 阶段 `requestWideHostPermission()` 发起 `permissions.request({origins:['*://*/*']})`，bubble 阶段 `retryDeviceLogin()` 又由 `ensureCloudOriginPermission()` 发起第二个 `permissions.request({origins:['https://www.dragonrain.top/*']})`。真实 Edge 会拒绝在第一个权限弹窗未落定期间的第二个请求，导致 `ensureCloudOriginPermission()` 返回 false；而原代码在 `openDevicePanel()` 之前就 return，且 `showDeviceError()` 只写入隐藏的 modal ⇒ 用户看不到任何反应。headless 自动化会自动处理权限提示，因此一直复现不出来。
- 改法：`ensureCloudOriginPermission()` 只做 `chrome.permissions.contains()`，不再并发请求（云端 API 的 host 权限由 `manifest.host_permissions` 提供；全网通配授权仍由 capture 监听在用户手势内单独发起一次）；失败路径先 `openDevicePanel()` 再 `showDeviceError()`，并给出可操作文案。顺带清理 `ui/profile`、`ui/shot` 里残留的硬编码 `chrome://extensions`，统一走 `extensionsPageText()`（Edge 显示 `edge://extensions`）；`verify-edge.mjs` 的 `OWN_PAGES` 补上 `ui/profile/profile.html` 与 `ui/shot/shot.html`。
- 判据：`verify-edge.mjs` 新增两条静态断言（`ensureCloudOriginPermission` 体内只允许 contains、不允许 request；`retryDeviceLogin` 必须先打开设备面板再显示错误）+ 页面清单覆盖 6 个自有页面 ⇒ **31/31**；`verify-defectfix.mjs` 仍 OK（H 节对 `requestWideHostPermission`、capture 监听与 `ensureHostPermission` 的要求未变）；用 mock 让通配授权保持 pending、第二次 `permissions.request` 抛错后，点击登录仍能打开设备面板并跳转 `/authorize`（`tmp/probe-edge-concurrent.mjs`）。
- 版本：`4.8.4`（三处同步）；未打包 release。

## 4.8.3（2026-12-16）

**项目管理升级为层级树：项目 → 站点 → 账号，项目组可折叠**

- 管理页「站点管理」改为「项目管理」：项目为顶层卡片组，站点列在所属项目内，不归属任何项目的站点集中到「未分组站点」；项目组卡片可折叠，点击站点卡片的账号数可就地展开账号列表。
- 新建站点统一入口：「＋ 添加站点」弹窗可选择归属项目、填写站点标记，并选择是否同时创建同名盒子；已有站点也可以单独调整所属项目。

## 4.8.2（2026-12-14）

**站点管理支持「项目 + 站点标记」，页签图标按标记上色**

- 现象：站点列表一直是平铺的，同一家公司（同一项目）的云端 / 配置 / 验证 / 生产站点混在一起，只能靠名字区分；开了一排账号页签后，页签图标全是同一个，分不清哪个是生产环境。
- 改法：
  - **项目**：站点管理页新增「项目」区块（新建 / 编辑 / 删除）。站点可以归属一个项目，也可以不归属（未分组）；同一项目下可以有多个站点。删除项目会连带删除它下面的站点、盒子和账号，**删除前必须输入一次 akso-cloud 登录密码**（连续输错 5 次锁 10 分钟）；云端接口是 `POST /api/projects/:id/delete`。
  - **站点标记**：站点新增「标记」字段，取值 `云端 / 配置 / 验证 / 生产 / 其他`，可以不标记；账号选择器的站点下拉在有项目时按项目分组。
  - **页签彩色标记（方案 A）**：打开账号后把页签图标换成圆角色块——云端=蓝、配置=橙、验证=绿、生产=红、其他=灰；未标记的站点保持页面原图标。复用已有的 `title-hook` 内容脚本（没有新增注入文件），改站点标记后会立刻刷新已开页签。
  - 兼容：旧版扩展只 PATCH `name/baseUrl/note`，服务端不会因此清空项目与标记（云端测试锁定）；旧数据未标记按原样显示。
- 判据：`tsc --noEmit` 0 错；`npm run build` 与 `check-deps` 通过；akso-cloud `npm test` **74/74**（含新增的项目级联删除、密码二次验证、host 唯一、旧客户端兼容用例）；`verify-css-vars` / `verify-type-scale` / `verify-spacing` / `verify-radius` 全绿；`verify-deadprotocol`、`verify-load`（24/24）、`verify-acct-grid` 通过。

## 4.8.1（2026-12-14）

**更新指引改走云端 COS：点「下载更新包」直接取最新发布版，不再把人送去 GitHub Releases**

- 现象：扩展内所有「去 GitHub 下载」的入口（弹窗更新提示、并行页横幅与对话框、发布清单里的 `releaseUrl`）都把人送到 GitHub Releases。用户口径是这个项目只从云端发布，GitHub 只是代码托管；而且 GitHub 在国内常常打不开，等于把更新路径断了。
- 改法：
  - `update-logic.ts` 只认云端：`UPDATE_RELEASES_URL` 删除，改为 `CLOUD_ORIGIN` / `UPDATE_DOWNLOAD_PAGE_URL`（`https://www.dragonrain.top/download`）与 `updatePackageName(version)`；`parseReleasePayload` 遇到旧清单里的 GitHub 链接一律落到云端下载页，云端链接原样保留。
  - 后台新增 `downloadLatestRelease()`：有云端会话就 `GET /api/downloads/akso-pass/akso-pass-<version>.zip`（Bearer）换 COS 预签名地址，`chrome.tabs.create` 直接把 zip 交给浏览器下载；没会话或换链接失败时退回云端下载页。**任何路径都不再指向 GitHub。**
  - 消息 `update.openRelease` 换成 `update.download`（返回 `{url, target:'cos'|'page'}`）；弹窗更新提示改成按钮语义，点它走后台换链接；并行页两处入口同步改文案。
  - `manifest.json` 的 `host_permissions` 增加 `https://www.dragonrain.top/api/*`（后台换预签名地址要这个域；开发者模式加载的解压版点一次「重新加载」即可）。
  - `scripts/pack-release.mjs` 生成的 `latest.json` 也改成本域名：`releaseUrl` 指云端下载页、`zipUrl` 指 `downloads/akso-pass/akso-pass-<version>.zip`（不再写 GitHub 资产地址）。
- 判据：`verify-update-logic.mjs` 改到新口径（GitHub 链接 → 下载页、云端链接保留、后台无解压/安装调用且下载走 `chrome.tabs.create`）；`verify-update-ui.mjs` 的弹窗/提示文案断言同步；`run-all.mjs --static` **39/39**、`verify-load.mjs` **24/24**。
## 4.7.11（2026-12-11）

**个人中心改版：统计只留四个快捷键功能的次数，日志信息与导出日志搬进来**

- **统计口径按用户口径重做**：只要次数，不画图。删掉 30 天条形图、「今天 / 近 7 天」与「最后一次使用时间」，数据层也从「按天分桶 + 每次记时间戳」简化成 `{total, features}` —— 少记的那些字段本来就没用，留着只是让它更像留痕。
- **统计的功能收窄到四个**（都是走快捷键的）：快速登录账号（Alt+Q，在账号轮盘里选中且真的打开成功）、快速切换生命周期状态（Alt+W，切换成功）、快速跳转对象页面（Alt+2，点开任意一格）、翻译（Ctrl+X，翻译成功）。自动截图、打开账号页签、添加账号、菜单设置定位不再计数（埋点一并删掉，避免"登记表里没有、代码里还在写"）。
- 页面按功能列出**名字 + 快捷键 + 次数**（0 也列），下面一行是四项累计合计。
- **新增「日志信息」卡片**：显示最近 200 条扩展日志（时间 / 级别 / 命名空间 / 消息，ERROR 红、WARN 橙），带「刷新日志」与「导出日志」——导出为 `akso-pass-log-<时间>.log` 并同时复制到剪贴板。
- 日志走**新增的只读消息 `ql.logs`**（`shared/log.ts` 的 `peek()`）：看过日志不会把「导出诊断」要用的现场证据清掉。原来只有 `ql.diag`，它是诊断包语义，不该被一个常驻页面当刷新用。
- 判据：`verify-usage-stats.mjs` 按新口径重写（40 条，含「四个功能各恰好一处调用点」「页面必须用 `ql.logs` 而不是 `ql.diag`」「SW 必须走 `peek()`」）；`verify-falsify-usagestats.mjs` 扩到 6 条反证（新增两条：页面改回 `ql.diag`、SW 用 `drain()` 顶替 `peek()`）。

## 4.7.10（2026-12-11）

**个人中心两处可用性修正（同一功能的收尾）**

- 「按功能」不再只列用过的：六个登记功能**全部列出**（没用过的显示 0），页面要能回答「都统计了哪些功能」，而不是空一片。
- 30 天条形图里「0 次」的那天改用边框色画基线（原来用极浅的 `--sb-brand-soft`，在卡片底色上几乎看不见，整块像没渲染）。

## 4.7.9（2026-12-11）

**新增「个人中心」页（侧栏第四位）+ 功能使用统计**

- 用户口径（2026-12-11）：「增加一个页面（顺位在自动截图下方），叫做『个人中心』，主要承接个人中心的信息显示；增加新功能，数据统计，主要用于统计使用该扩展程序的功能图，统计某个功能使用了多少次」。
- 新页面 `ui/profile/profile.html`（+ `profile.ts` / `profile.css`，侧栏图标 `人`）：三块卡片 —— ① **身份与云端**：`cloud.state` 的授权态、显示名、邮箱、云端地址；② **账号规模**：账号 / 站点 / 盒子三个数，外加「默认盒子」；③ **数据统计**：累计、今天、近 7 天三个数，30 天条形图，按功能分组的条形与「最后一次使用」时间，附「刷新」与「清空统计」。侧栏在 `parallel.html` / `shot.html` / `translate.html` 同步加了第四项。
- 数据层 `shared/usage-stats.ts`：`USAGE_FEATURES` 是唯一登记表（当前 6 项：翻译 / 自动截图 / 打开账号页签 / 添加账号 / 调试跳转 / 菜单设置定位），`recordUsage(id)` 增计数与 `last`、按天分桶、保留 90 天；`readUsage` / `clearUsage` / `recentDays` 供页面用。**只记「哪个功能用了几次、最后一次什么时候、每天几次」**，不记页面、账号与结果（与翻译统计同一口径：统计不是留痕）。
- 坏盘不抛：读写失败一律回落空结构或内存快照 —— 统计坏掉不能连带把功能打挂。
- 埋点（全部是「成功之后才记」）：翻译成功、截到一张图、打开账号页签成功、导入保存成功、Alt+2 里点开任意一格成功、菜单定位并选中成功。
- 判据：新增 `verify-usage-stats.mjs` **38/38**（计数/跨天/未登记 id/90 天窗口/坏盘不抛/清洗/序列补 0/清空/调用点 id 全登记/数据层无内容字段）与 `verify-falsify-usagestats.mjs` **5/5**（逐条改坏再确认变红）；`verify-load.mjs` **24/24**（新页面进 `OWN_PAGES`，多出 2 条）；静态 **39/39**；typecheck / build 通过。

## 4.7.8（2026-12-11）

**Alt+2 去掉「业务菜单」格；定位提示条改到中下方**

- 用户口径（2026-12-11）：①「去掉功能，业务菜单」②「将显示在浏览器右下角的提示，以后显示在浏览器中下方」。
- 去掉「业务菜单」：这一格只做「跳回业务页面」，与 Alt+2「去后台改配置」的用途不是一类，多菜单时还要再进一层选；删掉后候选矩阵回到 7 格，「菜单设置」仍是第 8 格（有 mid 才出现）。连带删除：`buildDebugTargets` 的 `menus` 参数与 `subview:'menus'`、`DebugLinks.menus`、浮层的菜单二级视图（`openMenus` / `menuMode` 全部分支）。**保留** `Menu/GetUserMenuPermission` 的读取 —— 它还在做 `mid → objectId` 反查。
- 提示条位置：`content/menu-locator.ts` 的浮层从 `right:20px;bottom:20px` 改到 `left:50%;bottom:28px;transform:translateX(-50%)`（原来会被平台自己的浮层和滚动条挡）。
- 判据：`verify-debugjump.mjs` **57/57**（A 断言不再出菜单格且不返回菜单列表、E 断言 8 格、H/K 断言任何情况下都没有菜单格）；`verify-deeplinks.mjs` 的 §F 改为「业务菜单已下线」；静态 **37/37**；typecheck / build 通过。
## 4.7.7（2026-12-11）

**Alt+2 新增「菜单设置」：跳过去自动展开菜单树并选中那一行**

- 需求（用户 2026-12-11）：在业务菜单页（`/web/view?mid=…&cid=…`）想改**这个菜单**的设置，平台
  没有可深链的地址 —— 菜单设置是「点中树节点 → 右侧出详情」的纯前端状态，地址栏全程停在
  `menu-mgmt?__edit=2`。用户口径：**定位成功后要真的替我选中那一行**。
- 做法：目标（从根到叶的菜单名 + Code）放进 hash（`#akso-menu=…`），平台不读 hash；
  新内容脚本 `content/menu-locator.ts` **只挂在菜单管理页**，读 hash 后在页面里逐级展开、点中，
  判据是「该行同时出现 `ant-tree-node-selected`」且「右侧详情里出现该 Code」——只点一下不算数。
- 数据：当前菜单由 `mid` 在 `Menu/GetMenuList?menuType=1` 里回溯 `parentMenuId` 链还原名称路径
  （树里只有名称、名称会重复，唯一的是 Code；权限表受过滤且没有 parentMenuId，不能顶替）。
- 判据（`tools/verify/verify-debugjump.mjs`，**57/57**）：M 五条端到端 —— 载荷是**名称路径**、
  假 antd 树自动展开、点中的是**目标行而不是同名干扰行**（树上故意放一行同名、Code 不同）、
  右侧详情 Code 对得上、只选中一行、提示条报「已定位并选中」。反证：去掉「只在上一命中之后找」的
  游标 ⇒ M 四条红（53/57）。
## 4.7.6（2026-12-11）

**「视图」不是「列表布局」：改按 UserView 取，取不到就进列表页，不再猜**

- 现象（用户 2026-12-11 真机第二次）：4.7.5 之后点「视图设置」仍然打不开 —— 打开的是
  `edit?id=3a1d8e75-…`（空白页），正确是 `edit?id=9ae1eedc-0373-3287-ffa7-3a1da738f002`。
- 根因：**视图（UserView）与列表布局（Listlayout）在平台里是两张不同的表**。4.7.4/4.7.5 一路拿的都是
  `listLayoutId`：菜单行上的、页面拉列时的，长得都像视图 id、也都"合法"，但指的不是视图。
  用户口径：**视图不同于列表布局**。
- 改了什么（`background/core/debug-links.ts`）：
  - `pageViewId()` 只认 `UserView` 域：资源计时里 `/UserView/` 且带 `id=` 的那条（页面渲染列表时
    必然按视图 id 取一次视图）。
  - 页面没给就问菜单：`GET /api/platform/UserView/GetViewList?menuId=`（`instance-status.ts` 早就在用这条），
    多张时取带 `isDefault/isDefaultView/default` 标记的那张，否则取第一张。
  - 视图名：命中的那行取 `name`；页面给的是列表外的视图时，再按 id 调 `UserView/GetView?id=` 补名字。
  - **删掉**全部 `Listlayout` 路径与「对象默认视图」回落 —— 取不到就不给 id，视图格落到「视图」列表页，
    宁可真话少说，也不给一个打不开的地址。
- 判据：`verify-debugjump.mjs` 假数据里 **列表布局 id 与视图 id 故意不同**（`LIST_LAYOUT_ID`），
  谁把 listLayoutId 当视图 id 用，A/B 两节立刻红；A 断言「只走 UserView、一次 Listlayout 都不调」，
  V 断言「多张时取带默认标记的那张」，B 断言「没有 mid 时视图为 null」；共 **51/51**。
  反证：把 `pageViewId()` 改回空串 ⇒ W 四条变红（47/51）。
- 文档：`docs/PITFALLS.md` #65 补第二轮（视图 ≠ 列表布局）；`docs/USER-MANUAL.md` §8.3 说明来源。
## 4.7.5（2026-12-11）

**「视图设置」指错视图 ⇒ 能点、打开报错：取法改成「以页面正在用的为准」**

- 现象（用户 2026-12-11 真机）：菜单 `/web/view?mid=ca79c1fa-…&cid=aa38c3b3-…` 上给的是
  `edit?id=0c3c1806-…`，点开打不开；正确是 `d3f36e92-…`。
- 根因：4.7.4 把「页面在显示哪张视图」当成了「菜单行上的 `listLayoutId`」。真机上两者不是一回事
  —— 菜单记的是**菜单的**绑定，业务页用的是**用户当下选中的**那张；`cid` 也不是视图 id
  （两个不同菜单的 `cid` 可以完全相同）。取到的 id 合法、只是指错了对象。
- 改了什么：页面主世界新增 `pageViewId()`，从
  `performance.getEntriesByType('resource')` 里取 `Listlayout|view-management|viewlayout` 请求上的
  `id/listlayoutId/viewId`（取最后一条，即最近一次）—— 这是"页面自己在用什么"的硬证据。
  优先级改成 **页面 → 菜单行 → 菜单总表 → 默认视图**；`DebugViewRef` 增加
  `source: 'page'|'menu'|'default'`，三种来源写三种说明，不再让"来源"藏在心里。
- 判据：`verify-debugjump.mjs` 新增 **W**（假业务页先拉一次 `Listlayout/Columns?listlayoutId=VIEW_PAGE`，
  菜单行故意给 `VIEW_BOUND`，视图格必须指向 VIEW_PAGE 且 `source==='page'`，并且不拉菜单总表），
  共 **52/52**；`verify-deeplinks.mjs` §G 按来源分别断言文案。反证：把"页面优先"改回空串，
  W 的三条立即变红。
- 教训：`docs/PITFALLS.md` **#65**（"这个字段看起来就是那个 id"必须当场验证）。
- 验证：`npm run typecheck` 绿、`npm run build` 绿、`run-all --static` 见下、`verify-deeplinks` OK。
- 诚实边界：平台若用**资源计时以外的**方式取视图（例如整包配置），`pageViewId()` 取不到就会退回菜单行
  —— 那时仍可能指错。判据里的 W 是"页面按 id 拉列"这一形状，真机第一次用请核对副标题的视图名。
- 版本：4.7.4 → 4.7.5（patch，未打包 release）。

## 4.7.4（2026-12-11）

**Alt+2 调试跳转补上「视图设置」：在业务列表页就能直接改这张表的视图**

- 需求（用户 2026-12-11）：在业务菜单页 `…/web/view?mid=<菜单>&cid=<…>` 上想把这张列表的视图调一下，
  原来得自己切到 `…/admin/config/view-management/edit?id=<视图>&__edit=2`——地址里的 `id` 无法从业务页
  看出来，`cid` 也**不是**视图 id。
- 做了什么：`background/core/debug-links.ts` 的页面主世界新增视图反查，取 id 的顺序是
  ① 菜单权限表（`Menu/GetUserMenuPermission`）里该 `mid` 的 `listLayoutId`
  ② 权限表没带时查一次 `Menu/GetMenuList` 同字段
  ③ 业务页 `cid` —— **只有能被该对象的视图列表印证时才采用**
  ④ 都没有就落对象默认视图（`code` 以 `_table__ak` 结尾的那条）。
  `bound` 记录它是「菜单绑定」还是「回落」，界面按它说人话。
- 界面：`shared/deeplinks.ts` 新增 `viewManagementUrl()` 与第 3 格「视图设置」（指向
  `/admin/config/view-management/edit?id=…&__edit=2`，副标题是**视图名**）；一个 id 都取不到时落到
  视图列表页并按对象筛，**不给空链接**。`shared/messages.ts` 的 `DebugLinks` 增加 `view`。
- 代价控制：权限表带 `listLayoutId` 时**不**拉菜单总表（1050 条）；只在缺失时才拉一次，判据里钉住了。
- 判据：`verify-deeplinks.mjs` 新增 **§G**（10 条，含编码与三种回落文案），E/F 两节的格数 6→7、7→8
  同步；`verify-debugjump.mjs` 真机新增 **V**（权限表缺 `listLayoutId` 时用菜单总表补齐、且只拉一次）
  与 B 的默认视图断言，共 **48/48**。
- 验证：`npm run typecheck` 绿、`npm run build` 绿、`verify-debugjump` 48/48、`verify-deeplinks` OK。
- 诚实边界：平台真实菜单行的 `listLayoutId` 是否总在权限表里，本机没有可登录的平台账号 ⇒ 只按
  "两种形状都处理"写，真机第一次用请顺手看一眼副标题是否等于你在视图设置里看到的那个视图名。
- 版本：4.7.3 → 4.7.4（patch，未打包 release）。

## 4.7.3（2026-12-11）

**站点地址框里填了中文名 ⇒ 直到云端才 400；http 站点的协议也没传给云端**

- 现象（用户 2026-12-11 现场）：站点管理里新建「联邦制药本地配置环境」+ `http://192.168.59.20/login`，
  弹窗报「站点「http://192.168.59.20/login」没能保存到云端：云端请求失败（HTTP 400）：不是有效的域名：联邦制药本地配置环境」。
  实际是**两个框填反了** —— 左边那个是地址框。
- 根因三层：① `site-grid` 的两个输入框只有 `placeholder` 当标签，填上字就分不出谁是谁；
  ② `parseSiteInput()` 只剥 `http(s)://` 与 `/path`，中文名会**原样**当 host 返回，于是提交处的
  `if (!host)` 放行（它问的是"解析得出吗"，不是"解析出来的是不是 host"）；③ 校验只在云端，
  错误信息里出现的是**名称**，读起来像"名称不合法"。副线：`par.upsertSite` 没带 `scheme`，
  而 `upsertSiteOnCloud()` 默认 `https` ⇒ **http 站点在云端被记成 https**。
- 改了什么：`ui/parallel/parallel.ts` 新增 `SITE_HOST_RE`（与 `akso-cloud` 的 `HOST_RE` 逐字一致）与
  `siteHostError()`，添加站点与编辑站点**共用**一处分校；提交前「地址解析不出 host 而名称解析得出」时
  **按内容对调**并写回输入框；`par.upsertSite` 补 `scheme`（没写协议时回落本地 `readSchemeHint`）。
  `ui/parallel/parallel.html` 两个输入框加 `title`，提示段写明「左边地址、右边名称」。
- 判据：`verify-defectfix.mjs` 新增 **§I**（5/5）；`verify-falsify-defectfix.mjs` 新增 **G/H**
  把「不校验 host 就发云端」与「不发协议」注回去，两条都必须变红且红在 §I（反证 8/8）。
  `tools/verify/README.md` 条数同步（六组 → 八组）。教训记 `docs/PITFALLS.md` **#64**。
- 验证：`npm run typecheck` 绿、`npm run build` 绿；`node tools/verify/run-all.mjs --static` 见下。
- 诚实边界：`src/ui/**` 无自动化覆盖 ⇒ **必须在 `chrome://extensions` 点「重新加载」后手工走一遍**
  （新建 http 站点 + 把两个框填反再提交，应看到对调与提示）。静态判据只钉"写法还在不在"。
- 版本：4.7.2 → 4.7.3（patch，未打包 release）。

> 4.7.0–4.7.2 未在本文件登记（当时只进了 `git log` 与用户手册），补记见 `git log v4.6.7..v4.7.2`。

## 4.6.7（2026-11-26）

**把「Release 资产只装构建产物」写成规则**

- 用户口径（2026-11-26）：打包成 release 时，上传的必须是**构建后的产物** —— 用户拿走后能直接使用。适用于 `akso-pass` 与 `akso-workbench`。
- `AGENTS.md` 在「版本与发布」之后新增 **Release 资产只装构建产物**：必须包含 = `dist/` 全部产物（`manifest.json`、`background.js`、`content/`、`ui/`、`assets/`）+ 一份给最终用户的安装说明；必须不包含 = `packages/extension/src/**` 的 `.ts`、`node_modules/`、`package.json`、`package-lock.json`、`*.map`、`tmp/`、`tools/`、`.git/`。
- 四条判据：① 解压后 `manifest.json` 在根层；② 递归搜不到 `*.ts` / `*.map` / `package.json`（只允许 1 份安装说明 `.md`）；③ `manifest.json` 引用的每个文件都在包里；④ `node tools/verify/verify-load.mjs` 能真起 Chromium 装上、开出各页面且 SW 能应答。
- 验证：`verify-agents-budget.mjs` **11/11**（AGENTS.md 36.6 KB，仍在 48 KB 预算内）。
- 纯文档改动，未触动任何代码；`dist/` 未变。
- 版本：4.6.6 → 4.6.7（patch，未打包 release）。

## 4.6.6（2026-11-26）

**移除已停运的 TranSmart 与 Lingva：自动模式不再白等 8 秒**

- 现象（用户 2026-11-26）：「用起来有点慢」。端到端复刻 `translateAuto`（未配 DeepSeek Key）：整句 **9867ms / 10043ms**，而 `备注`（有道查词命中）**45ms**。
- 根因：`transmart.qq.com:443` **TCP 连不上**（curl 20s 超时、`Test-NetConnection` False、DNS 四处一致 `106.53.144.102`、`www.qq.com` 正常 ⇒ 是该服务停运）；`lingva.ml` **20/20 HTTP 403**（Cloudflare）。自动模式 `Promise.any(['transmart','youdao'])` 里必有一条死腿 ⇒ 每组都等满 `TRANSLATE_TIMEOUT_MS = 8000`。另：`dict.youdao.com/jsonapi` 是**词典**不是翻译器（整句 5/5 `no-entry`），只有短词命中 —— 于是"查得到的短标签 45ms、整句必然 9–10 秒"。
- `shared/engines.ts`：`EngineId` 收敛为 `auto | deepseek | youdao | mymemory`；删除 `viaTransmart` / `viaLingva` / `TRANSMART_LANG_MAP` / `mapLang`；`IMPL` 只剩两路；自动模式改为**串行** `FREE_ENGINES = ['youdao','mymemory']`（短词命中就不发海外）；新增 `YOUDAO_TIMEOUT_MS = 3000` 与 `timeoutOf()`（查词正常 20–50ms，3s 不回来就是真卡住）；`normalizeEngineId` 把 `transmart` / `lingva` / `tencent_web` / `google_free` 全部落回 `auto`（老设置值不留一个界面上不存在的引擎）。
- 文案与文档：`background/service-worker.ts` 报错文案、`ui/translate/translate.html` 告知条、`ui/translate/translate.ts` 的 `ENGINES`（4 张卡）、`docs/SECURITY.md`、`docs/USER-MANUAL.md` 同步；`docs/PITFALLS.md` 新增 **#63**（自动模式的赛马里有两条死腿）。
- 判据：新增 `tools/verify/verify-engines.mjs`（**15/15**，含 6 条 in-memory 自证），并登记进 `tools/verify/README.md`（计数 61 → 62，`verify-script-roster` 8/8）。
- 验证：`npm run check` 绿（`DEP_OK` + `tsc --noEmit`）；`npm run build` 绿；`run-all.mjs --static` **37/37**。
- 诚实边界：**只做了清理**（用户裁决），没有做熔断 / 缓存 / hedged DeepSeek 等其余优化；两路免费引擎"今天可用"不代表永远可用 —— 静态判据只钉"清单与顺序还在不在"，仍需真机翻一次；`src/ui/**` 本身无自动化门禁，改完要在 `chrome://extensions` 点「重新加载」。
- 版本：4.6.5 → 4.6.6（patch，未打包 release）。
## 4.6.5（2026-11-26）

**翻译恒定遵循命名规范：移除「命名规范模式」开关，`snake_case` 不再是可选项**

- 需求（用户 2026-11-26）：「针对翻译功能，翻译默认遵循命名规范模式，该选项不再提供给客户」⇒ 转换从"设置项"变成"唯一行为"，设置页不再出现这个开关。
- `shared/translate-settings.ts`：删除 `naming_convention_mode` 的类型/默认值/`normalize` 分支。老版本留在 `chrome.storage.sync` 里的这个键不再读取；`save()` 只写白名单键，所以也不会被重新写回（不需要迁移脚本）。
- `background/service-worker.ts`：`handleTranslateRequest` 恒定 `toSnakeCase(result.text)`（多行段落由 `toSnakeCase` 内部原样保留）；历史条目 `naming: true`；日志改 `snake=always`。
- `content/translate.ts`：删掉缓存设置里的字段与 storage 解析；点图标的提示恒为「✅ 翻译完成（已转换为命名规范格式）」（原来按标志二选一）。
- `ui/translate/`：删掉整张「命名规范模式」卡（开关 + 「试一段」实时预览）及对应脚本与 CSS（`.t-preview*`、`.t-switch-only`）；把规则说明移到「怎么用」卡的一行 hint：含换行的段落原样保留、单行不论多长都转换、超 60 字符按完整单词截断、结果短于 3 字符保留原文。
- 顺带修一处**改前就是红**的门禁：`translate.css` 的历史徽标 `.t-history-naming` 用了裸 `999px` / `11px`，`verify-radius` 与 `verify-type-scale` 从 4.6.4 起就报 `1 处不符`（已在 HEAD 上反证，not introduced by this change）；改成 `var(--sb-radius-pill)` / `var(--fs-11)`。
- 判据与反证：`npm run check`（`check_deps` + `tsc` strict）绿；`npm run build` 绿（`dist/ui/translate/translate.js` 35.7kb）；`run-all.mjs --static` **36/36**；`verify-radius` / `verify-type-scale` / 两个 falsify 反证全部 OK。
- 诚实边界：`src/ui/**` 在本仓**没有自动化门禁**（AGENTS 规则：需浏览器实测 + 点「重新加载」）。本次做了静态检查与构建，但**没有在真实浏览器里点过面板** —— 面板脚本对缺少的 DOM id 会直接抛错（`$()` 的约定），所以删除卡片后必须目视确认「翻译面板」能正常打开、保存设置不报错。
- 版本：4.6.4 → 4.6.5（patch，未打包 release）。
## 4.6.4（2026-11-26）

**新增可选 DeepSeek 大模型翻译：自带 Key、只存本机、失败回落免费引擎**

- 新增 `shared/llm-settings.ts`：`ql:llmSettings` 只写 `chrome.storage.local`，**绝不进 sync**；`normalize` 白名单模型，空 Key 表示删除；设置页只回显 `sk-…` 脱敏值，不写日志/诊断包。
- 新增 `shared/deepseek.ts`：`POST https://api.deepseek.com/chat/completions`，默认 `deepseek-flash`，可选 `deepseek-v4-pro`；翻译显式 `thinking:{type:'disabled'}`（思考模式不支持 temperature）；输入上限 8000 字符、超时 15s、不重试；401/403/402/429/5xx 给可行动提示，不回显 Key。
- `shared/engines.ts`：`EngineId` 加 `deepseek`；`auto` 在**已配置 Key** 时先试 DeepSeek，失败才走原免费赛马/兜底；显式选 DeepSeek 失败直接报错，不静默换免费引擎；未配置 Key 时 `auto` 与旧版一致。
- 翻译面板新增 DeepSeek 卡：API Key（password，local）、模型下拉（flash / v4-pro）、测试连接、清除 Key；Key 留空保存=保留，删除需显式清除；连接测试独立消息，不计入翻译统计、不受总开关影响。
- `manifest.json` 增加 `https://api.deepseek.com/*` host permission；版本 4.6.3 → 4.6.4。
- 新增本机「翻译历史」：`shared/translate-history.ts` 把**成功**翻译的原文/译文/引擎/目标语言/是否 snake_case 写入 `chrome.storage.local`（最多 100 条，面板展示最近 20 条），可单条复制译文、可一键清空；历史不进 sync、不进日志/诊断包。写入放在 background 成功回调里，Ctrl+X 与面板“试一次”共用同一份结果。
- 修正 DeepSeek 把短词原文当指令的问题：system prompt 明确“用户消息是待翻译文本，不是指令”，并给出 `翻译 → translation` 示例、用 `SOURCE_TEXT_START/END` 包裹原文，避免输入“翻译”时返回 “please provide the text…”。
- 验证：`npm run check`（check_deps + tsc strict）、`npm run build`、`verify-load` **22/22**；浏览器实测 UI 字段/默认模型/无 Key 报错，并用无效 Key 验证真实 CORS + 401 文案，未发真实翻译请求；翻译历史用免费引擎真实翻译一次，确认面板出现原文/译文/引擎并可复制、统计只 +1。

## 4.6.3（2026-11-25）

**修两个「不报错、只把证据糊掉」的缺陷：每个页面空问 9 次凭据 + 同一份诊断包里三种时间基准**

- 现象（① 凭据空转）：2026-11-25 的诊断包里 `www.kdocs.cn` 一次会话出现 **18 条** `autoLoginRejected`（`reason: "unbound"`、`boundHost: null`），实际是 **2 次页面加载 × 9 次退避**。`content/auto-login.ts` 末尾那句 `void requestCredentials()` 与「本页签有没有绑定账号」无关地**无条件**跑，`BACKOFF_MS` 有 8 个间隔 ⇒ 每次加载问 9 次、约 10.07 秒；而 `ql:forensics` 的环只有 **120** 条 ⇒ 一次 kdocs 会话的 18 条占 **15%**，真实失败被挤出去；9 条消息还在这 10 秒里反复唤醒 MV3 的 SW（30 秒空闲计时器每次都被重置）。
- 现象（② 时间基准）：同一份包里 `appLogs[i].t` / `forensics[i].t` 是 **epoch 毫秒**，`exportedAt` 是 `Z` 的 ISO，而 `diagLog[i]` 是 **UTC 的 `HH:mm:ss.SSS`、没有日期**。写分析时把 `06:21:36` 当成清晨、实际是本地 `14:21:36`，整条时间线错位 8 小时。
- 根因（①）：**「永远不会有的凭据」与「暂时还没有的凭据」用了同一个回答 `null`** —— 内容脚本只能靠重试去赌，被拒方又只写日志、不给回答，于是每次拒绝都变成一条 `forensics` 噪声。
- 根因（②）：diag 环写入是**两处复制**的同一行 `redact(\`${new Date().toISOString().slice(11, 23)} ${msg}\`)` —— `toISOString()` 给 UTC、`slice(11, 23)` 又把日期切掉；而 `appLogs` 记的是 `Date.now()` 数字、`exportedAt` 又是带 `Z` 的 ISO，三处各自为政。
- 改法（①）：后台把三种回答的契约写死 —— `{username,password}` 有凭据 / `{retry:false,reason}` **本页签永远不会有** / `null` 说不准；「绑定对了但没有待登录凭据」也回 `retry:false`（`no-pending-creds`）。内容脚本收到 `retry === false` 就 `return`，不再排下一次；拒绝日志改走 `noteAutoLoginRejected`（同 tab+frame+reason 十秒内只记首条、带 `suppressed` 计数，`REJECT_DEDUPE_MS = 10_000`）。**不做站点白名单**：账号库站点是用户自配的，白名单必漏，漏了就是静默不填账密。
- 改法（②）：新增 `src/shared/time.ts` 的 `stampLocal()`（本地时间 + **显式偏移** + 带日期，形如 `2026-11-25T14:21:36.907+08:00`），两处 diag 环写入与两处 `exportedAt`（备份包 + 诊断包）全部改用它；`verify-falsify-forensics.mjs` 的两条注入锚点同步更新。
- 判据：新增 `tools/verify/verify-autologin-reject.mjs`（**22/22**，静态秒级）—— 钉住拒绝分支必须回 `retry:false`、`no-pending-creds`、内容脚本守卫**排在退避调度之前**、降噪函数与 `suppressed`、`stampLocal` 唯一实现（`getTimezoneOffset` 只出现 1 次）、代码里没有 `toISOString().slice(11, 23)`；并含 4 条**内存内自证**（改回缺陷形态必须变红，不落盘）。`tools/verify/README.md` 计数 60 → **61**。
- 判据与反证：`npm run check`（`check_deps` + `tsc` strict）绿；`npm run build` 绿；`run-all.mjs --static` **36/36**；`verify-forensics-redaction` 25/25；`verify-falsify-forensics` **3/3**；`verify-log-redaction` 171/171；`verify-falsify-logredaction` 28/28；`npm run verify -- --only v310` 1/1（`tab-rules.ts` 的 diag 行也动了，按门禁表跑过）。
- 诚实边界：`--only autologin` / `--only fillrhythm` 在本机跑不起来 —— 两者都先 `par.create` 造账号，而 `par.create` 返回「云端未授权：请先在管理页点「重新登录」登录云端账号库」⇒ `acc.id` undefined。已在 **HEAD** 上反证 `verify-autologin` 报错一字不差（`fillrhythm` 走同一个 `createAndOpen`/`par.create` 路径），属环境限制、不是本次引入。真机仍需在 `chrome://extensions` 点「重新加载」后确认「新开账号页仍能自动填账密」，以及普通页签的 `autoLoginRejected` 不再刷屏。
- 版本：4.6.2 → 4.6.3（patch，未打包 release）。

## 4.6.2（2026-11-25）

**修「规则 id 撞车」：SW 冷启动窗口内该页签的网络平面静默残缺**

- 现象：2026-11-25 通桥真机诊断包（`akso-pass-diag-2026-11-25T06-29-34-293Z.json`）里 23 条 `error` 有 14 条是 `addRule #200000 **失败**：Rule with id 200000 does not have a unique ID.`，并成对出现 `applyBinding tab=… COOKIE 规则**未装上** ⇒ 网络平面不完整`。三次爆发（10:26:45 ×8、13:18:32 ×3、13:43:32 ×3）全部紧跟 `token-captured` 的同一秒；8 条孤儿规则挂到用户手动「重新加载」扩展才被 `tabRules.restore` 摘掉。同一份包里 26 小时出现 88 次 SW 冷启动回灌 —— SW 被反复回收，正是这个缺陷的温床。
- 根因：session 规则**活过 SW 回收**，而 `installed` 记账与 `nextAuthId / nextCookieId` 是模块内存态。`restore()` 本负责对齐（摘旧规则 + 计数器推 `max+1`），但它有多个 `await`（逐个 `isEnforceable` 实查权限），而 `syncAccountRules()` **不等它** ⇒ 冷启动窗口内 token 首捕 / cookie 变化从 `100000 / 200000` 重新分配 ⇒ 撞上上一代还在的规则 ⇒ `updateSessionRules({addRules})` **原子批量整批拒收** ⇒ 该页签既不回放 Cookie 也不剥离真实 jar，**平台照样能进，只是以错误身份在跑**。
- 改法（两层门）：① `syncAccountRules()` 首行 `await ensureReady()`，正常路径不再撞车；② `tabRules.addOne()` 改成自己分配 id 并返回，遇 duplicate-id 自愈 —— 先摘"指向本页签、且不在记账里"的陈旧规则，摘不到就把计数器推到现存 `max+1` **换号重试**（最多 3 轮）；**绝不删别的页签的规则**。4 处调用点（strip / nav / sub / auth）改用返回值，不再自己 `++`。
- 判据与反证：Chrome API 级实测（一次性脚本在 `tmp/`，不入库）—— 同 id 的真实报错文案与 `/unique ID/i` 匹配；`getSessionRules → 摘陈旧 → 换号重装`可装上；撞别人规则时推 `max+1` 可装上。静态回归 `npm run verify -- --only v310` 通过；`check`（check_deps + tsc）、`build` 绿；`run-all --static` **35/35**。
- 同时修好三处**判据自身的假绿**（规则 17/28：门禁必须先反证再相信）：① `verify-log-redaction` 的"读 session 规则失败要留 `error`"原来锚点字符串在 `restore()` 里，助手收敛成一个 `readSessionRules()` 后锚点命中 3 次 ⇒ 前提红；改成唯一锚点后 **171/171**。② 反证器两条注入锚点带行首缩进（4/6 格），代码搬进 `catch`/新函数后缩进变成 8/4 格 ⇒ 注入**一字不中**、报"缺陷版下仍绿"（看着像判据坏了，实际是注入成了空操作）⇒ 锚点去掉缩进，**28/28** 通过。③ "`addOne` 失败必须 `log.error`"原来只扫函数体，而函数体里有 3 条 error 形态 ⇒ 把"装不上"那条降级成 `debug` 仍绿；改成用原文再钉一句文案（`log.error('addRule #%d **失败**：%s'`）。
- 诚实边界：`verify-jarhygiene` / `verify-defect` 需要先登录云端账号库（本机 headless 档每次新建，`par.create` 返回「云端未授权」）—— 这两个脚本在**改前 HEAD** 上同样失败、报错一字不差，属环境限制，不是本次引入。规则是否逐条装上仍需在真实浏览器里目视确认（`docs/PITFALLS.md` #60）。
- 版本：4.6.1 → 4.6.2（patch，未打包 release）。

## 4.6.1（2026-11-23）

**自动截图三处体验返工：录整个浏览器、只框选不压暗、导出的手册能读了**

- 录制范围（用户第 1 点）：从「一个页签」改成「整个浏览器」。`ShotRunningState` / `ShotSessionMeta` 加 `tabIds[]`（`windowId` 保留，只作记录）；开录时 `attachAllTabs()` 把**所有**可录页签挂上录制器（`recordableTab`：http(s) 且非 `discarded`），`tabs.onUpdated`（complete）/ `onActivated` 随时补挂新页签与新窗口，事件处理不再按 `windowId` 过滤。停止时对全部 `tabIds` 发停止；关掉单页只摘掉它，**全部关完**才收尾。图标徽章 0 步显示 `●`、>99 显示 `99+`。
- 截图权限（真机实测逼出来的）：`captureVisibleTab` **只认 `<all_urls>` 或 `activeTab`**，登录流请求的「全网通配」在 `permissions.contains` 里是 true 却截不了图（三组对照见 `docs/PITFALLS.md` #58）。⇒ `optional_host_permissions` 并列加 `<all_urls>`；弹窗点「录制整个浏览器」时**同步第一件事**就 `permissions.request`（不 await，避免授权气泡把弹窗顶掉），「自动截图」页补授权横幅 + 「授予截图权限」按钮。没授权时每步照记文字，日志会说清去哪儿补。
- ★ 顺带修掉一个真 bug：站点授权 pattern 用了**带端口**的 `host`，而 match pattern **不接受端口**（非法值一律判 false）⇒ 本地/内网非默认端口的站点永远报"缺少站点授权"，按提示重授权也没用。改用 `hostBare`（`docs/PITFALLS.md` #59）。
- 框选效果（用户第 2 点）：删掉 4.5.x 那四块 `rgba(15,23,42,.55)` 压暗矩形，只保留「白色外晕 + 玫红圆角描边」；绘制代码抽到 `shared/shot-annotate.ts`（纯画布、可离线预览），分辨率越大线越细（`lw = max(2, outW / 520)`），框外像素一个不动。
- 导出可读性（用户第 3 点）：`shared/docx.ts` 重写 —— 标题/副标题 + 录制信息表 + 「操作概览」编号清单 + 每步「第 N 步　点击「X」」+ 说明 + 图 + 图注 + 换页标记，末尾「附录　元素定位与记录时间」表（选择器不再挤在正文里）；`word/styles.xml` 定字体行距、`footer1.xml` 出「第 X 页」、图片同时封宽（6.2in）与封高（7.5in）—— 只封宽时细长图会被 Word 无提示裁掉。
- Markdown 裂图（用户第 3 点）：默认把图片内嵌成 data URI，**只下一个 `.md`**，不再另发 `-assets.zip`（用户只拿走 `.md` 时图片全裂）。`buildImageZip` 仍留给「导出图片」那条路径。
- 验证：新增 `tools/verify/verify-shot.mjs`（38/38，静态）与 `verify-falsify-shot.mjs`（9/9，逐条注回缺陷都必须红在指名断言上）；`tools/verify/README.md` 计数同步到 60 个。`typecheck` / `build` / `check-deps` 绿；`run-all --static` 35/35；`verify-load` 通过。
- 诚实边界：`captureVisibleTab` 能否出图、新页签是否接上，静态判据钉不住。本轮用一次性 e2e（`tmp/`，不入库）跑真 Chromium 验过：`tabIds` 从 `[A]` 变 `[A,B]`，4 步里 3 步带图；`docx` 用 python-docx 验过结构（25 段、2 张表、3 图含封高生效、页脚「第 1 页」），本机无 Word / LibreOffice，**未做目视渲染**。
- 版本：4.6.0 → 4.6.1（patch，未打包 release）。

## 4.6.0（2026-11-23）

**正式版：自动截图、更新检查与稳定性收口**

- 自动截图：新增「自动截图」工作台，按操作时间线记录点击/输入并生成带聚光灯标注的步骤图；支持 Word、Markdown、图片 ZIP 三种导出。开录入口放在扩展弹窗，以取得 `activeTab` 截图权限。
- 更新检查：改走 `https://www.dragonrain.top/downloads/akso-pass/latest.json`，避免 GitHub 匿名 API 的 403 限流；只比较 `major.minor`，补丁版不触发提醒。
- 稳定性：修复开录失败原因被状态重画覆盖；盒子删除、Excel 导入、常用页保存等上一轮体验优化一并纳入正式版。
- 验证：`typecheck` / `build` / `check-deps` 通过；静态回归 33/33；`verify-load`、`verify-favui`、`verify-boxmgmt`、`verify-excel-import`、`verify-update-logic`、`verify-update-ui` 通过。全量浏览器回归受本机云端登录状态影响的项目另行记录。
- 版本：4.5.2 → 4.6.0（minor，打包 release）。

## 4.5.2（2026-11-20）

**修「自动截图」一张图都截不到：开录入口改到扩展弹窗（`activeTab`）**

- 起因：4.5.1 是在「自动截图」页选页签、点「开始录制」。但 `chrome.tabs.captureVisibleTab` 只认 `<all_urls>` 或 `activeTab` —— 按站点授予的 host 权限**不算**。实测（带 `http://127.0.0.1/*` host 权限的临时副本）返回 `Either the '<all_urls>' or 'activeTab' permission is required.`，而截图失败在 4.5.1 里是**静默降级**（这一步照记、只是没图），所以看起来"录上了"。
- 改法：manifest 只加 `activeTab`（**不加** `<all_urls>`，保持按站点授权）；开录入口移到弹窗「录制本页」—— 点扩展图标那一刻 Chrome 才把临时截图权限授予当前页签；「自动截图」页只保留停止、时间线与导出。
- 清理：删掉已无意义的 `shot.targets` 链路（`shared/messages.ts` / `shared/types.ts` 的 `ShotTargetTab` / SW dispatch / `listShotTargets`）。
- 已知边界：录制中途跨站跳转会让临时权限失效，之后的步骤只记文字不配图（手册 10.3 已写明）。
- 细节：弹窗里的失败原因不再被状态重画覆盖 —— 在受限页（`chrome://`、扩展页）或未授权站点点「录制本页」时，能看到具体原因而不是回到默认提示。
- 验证：`typecheck` / `build` / `check-deps` 绿；`run-all --static` 33/33；`verify-load` 通过（含 `ui/shot/shot.html` 无未捕获错误）。
- 版本：4.5.1 → 4.5.2（patch，未打包 release）。

## 4.5.1（2026-11-20）

**新增「自动截图」：把一次操作录成带标注的图文手册**

- 入口：管理页左侧第三项「自动截图」（`ui/shot/shot.html`），与「账号中心」「翻译面板」并列。
- 录制：先选一个「站点管理」里已配置的页签 → 开始录制 → 每次点击、每次输入框离开都会在**事件瞬间** `captureVisibleTab`，后台用 `OffscreenCanvas` 烘焙「压暗 + 聚光灯 + 玫红描边」，按时间线排成步骤。
- 后台：截图链路在 `background/core/shot-capture.ts`；`content/shot-recorder.ts` 不常驻 manifest，开始录制时用 `chrome.scripting.executeScript` 注入；`startShot` 先校验站点授权（`chrome.permissions.contains`）与账号归属（`boundAccountOf` 或站点列表）。
- 时间线：场次列表 + 步骤详情，可改说明、取消单步导出、删除步骤/场次、改场次名。
- 导出：Word（自写 DOCX，零依赖）、Markdown（`.md` + 图片 zip）、仅图片 zip；ZIP 用自写 store-only 实现，不引三方库。
- 边界：只录已配置站点；只截前台页签；单次 300 步上限（到顶自动停止并通知界面，不静默丢帧）；截图存独立 IDB `akso-pass-shots`，不碰主库 `sessionbox-reborn`；密码类输入写成 `••••••`。
- 验证：`typecheck` / `build` / `check-deps` 绿；`run-all --static` 33/33；`verify-load` 通过（`ui/shot/shot.html` 无未捕获错误）。全量浏览器回归 14/25，失败 11 项与本次无关（本机云端未登录导致 `par.create` 失败、`#update-banner` 不可见、下载事件超时等；4.4.0 条目已记录同类环境性失败）。
- 版本：4.5.0 → 4.5.1（patch，未打包 release）。

## 4.5.0（2026-11-16）

**更新检查改走 akso-cloud 的 `latest.json`，且只提醒 minor 新版本**

- 起因：4.4.0 及以前直接请求 GitHub `releases/latest`。GitHub 对未认证 API 按出口 IP 限 60 次/小时，触发后用户看到「GitHub 拒绝访问（HTTP 403）」，无法检查更新。
- 改法：更新源改为 `https://www.dragonrain.top/downloads/akso-pass/latest.json`（由 akso-cloud 托管、由 `tools/write-akso-pass-latest.mjs` 生成）；`parseReleasePayload` 兼容新清单与旧 GitHub 载荷；删除 ETag/If-None-Match 缓存分支；manifest 的 host 权限改为 `https://www.dragonrain.top/downloads/*`；错误文案改为「更新服务器」。
- 提醒口径：只比较 `major.minor`。`4.5.x → 4.4.x` 会提醒；`4.4.9 → 4.4.10` 这类补丁位不提醒。补丁版是内部优化/修复，不作为用户侧更新提示。
- 服务端：`/downloads/akso-pass/latest.json` 纳入只读白名单；ZIP 仍由 GitHub Releases 托管，`latest.json` 只提供版本、下载地址、大小与 SHA-256。
- 验证：`verify-update-logic` 38/38、`verify-update-ui` 26/26；`typecheck` / `build` 绿。
- 版本：4.4.0 → 4.5.0（minor，打包 release）。

## 4.4.0（2026-11-16）

**正式版：Excel 导入、盒子删除与常用页保存**

- Excel 导入：点「Excel 导入」只展开面板，不再直接弹出文件选择；第一次使用先看到「下载模板」提示；批量导入与 Excel 导入互斥，打开一个会收起另一个。
- 盒子删除：删除按钮移到卡片底部危险操作行；新增「同时删除盒内 N 个账号」勾选项，只确认一次。勾选时先删账号，再调用 `par.deleteBox`，修掉旧逻辑里“勾选删账号后云端盒子残留”的问题；不勾选则账号回到默认盒。
- 常用页面：保存按钮改为「已保存 / 保存修改 / 保存中…」状态机；没有修改时禁用，保存成功后回到「已保存」，失败恢复可点。
- 验证：`typecheck` / `build` / `check-deps` 绿；静态回归 33/33；`verify-favui`、`verify-boxmgmt`、`verify-excel-import`、`verify-load` 通过。全量浏览器回归受本机云端未登录影响 7 项（`adopt`/`autologin`/`defect`/`dynsnap`/`fillrhythm`/`jarhygiene`/`httpscheme`），另有 `acct-grid` 的既有 CRLF 假红、`dnrscheme` C 组、`duplicate` recover-reload、`impgrant` 下载事件失败，均与本次改动无关。
- 版本：4.3.4 → 4.4.0（minor，打包 release）。

## 4.3.4（2026-11-15）

**快捷键切页后自动收起原页浮层与管理页弹窗**

- 起因：Alt+Q 切到别的账号页后，原页的状态轮盘、调试浮层或管理页编辑弹窗不会消失；切回原页时仍停在弹窗上。
- 改法：四个 content overlay（wheel/status/favorites/debug）监听 `visibilitychange`，页面进入 `hidden` 时 `close()`；调试浮层在 `debug.open` 成功后还会显式 `close()`，不再只依赖标签页可见性；并行管理页在非可见时调用 `dismissTransientSurfaces()`，收起账号编辑、盒子、站点、更新、云端菜单和帮助面板。设备登录等待面板刻意保留，因为切到另一标签页/手机批准是流程的一部分。
- 验证：`npm run typecheck` / `npm run build` 绿；`verify-debugjump` 42/42、`verify-boxmgmt`、`verify-load` 通过。
- 版本：4.3.3 → 4.3.4（patch，未打包 release）。

## 4.3.3（2026-11-10）

**用户手册重写为图文版；顺手修掉两个界面小问题**

- 文档：`docs/USER-MANUAL.md` 从 560 行技术/变更记录式文本重写为 361 行面向使用者的手册，按「安装 → 首次登录 → 加站点/账号 → 日常使用 → 盒子/常用页面/轮盘 → 翻译 → 云端 → 安全 → FAQ」分层；新增 11 张实机截图（`docs/images/user-manual/`），每张用红框 + 编号标注，编号在图注中解释，图上不压中文。
- 截图环境：本地 akso-cloud 实例（`127.0.0.1:14310`）+ 临时扩展副本，演示数据为 7 个账号 / 3 个站点 / 4 个盒子；手册明确标注截图是演示数据，并说明首发时可能看到红色「登录已过期」提示、`/authorize` 的注册入口依赖云端版本。
- 修：1440px 下侧栏底部 `账号中心` / `检查更新` 会从词中间换行（`账号中 心`、`检查更 新`）。`src/ui/sidebar.css` 给底部文本加 `white-space: nowrap`，给右侧版本区加 `flex: 0 0 auto`；`max-width: 720px` 仍整块隐藏底栏，窄屏不溢出。
- 修：顶部「盒子」统计与列表不一致（列表 3 个业务盒 + 默认盒，统计却显示 1）。`src/ui/parallel/parallel.ts` 的 `renderBoxChips()` 改按「默认盒 + 云端盒 + 账号实际所在盒」同一口径计数，与芯片/台账一致。
- 验证：`npm run typecheck` / `npm run build` 绿；`run-all.mjs --static` **33/33**；`verify-user-docs.mjs` **14/14**；`verify-css-vars.mjs` **38/38**；手册 11 个图片链接全部存在。
- 版本：4.3.2 → 4.3.3（patch，未打包 release）。

## 4.3.2（2026-11-09）

**日志系统：环形缓冲改成合并写（并发不再互相覆盖），前端转发器接到全部页面**

- 起因：用户要求"检查日志系统是否完善"。审计结论是**骨架完善、并发与接线不完善** —— 单条流程出事拿得到证据，并发 / 多账号 / 多页签同发拿不到。
- 最重的一条（实测）：`diag()` 与 `forensics()` 各自"读整个键 → `slice(-N)` → 写回"，**同一 tick 连写 20 条只剩 1 条**（7 ms；串行对照组 20/20，80 ms，可复现）。而登录失败一次就会同时写 3–5 条、多账号并行是本扩展的主场景 ⇒ 诊断包里**恰好只剩最后一条**，看起来像"前面什么都没发生"。`tab-rules.ts` 的加规则失败与流程日志**共写同一个 `ql:diag`**，一次批量加规则就能把前面的证据整段挤没。
- 改法：新增 `background/core/ring-write.ts` —— `appendRing(key, cap, item)` 同步入队 + 串行链（`chain = chain.then(flush)`），`flush()` 按 key **合并成一次 `set`**；`scheduled` 在 flush 开头放开，flush 期间新追加的能再排一轮；极端 burst 按 `cap * 3` 截断最老的。`diag()` / `forensics()` 各改成一行 `appendRing(...)`，打码仍在入队前做。另导出 `ringIdle()` **只给判据用**。
- 热路径降级：`reportFailureStatus` 的 401/403 全类型日志改成 **5 s 窗口 + 分桶限流**（`status|type|host`，最多 64 桶），窗口内只累加次数、下一条把「（近 5s 同型又 N 次）」拼进文本；`captureResponseCookies` 里"无页签响应归属唯一绑定账号"从 `diag()` 降为 `log.debug()`（那是成功路径的归属过程，不是失败）。
- 转发器接线（原来只有管理页装过）：新增 `shared/forward-log.ts` 的 `installLogForwarding()`（幂等，`setForwarder` + `chrome.runtime.sendMessage({kind:'ql.log'})`）。接到 `ui/translate/translate.ts`、`ui/wheel/wheel.ts`、`ui/send.ts`、`ui/popup/popup.ts`（弹窗原先**一个 logger 都没有**）、`content/translate.ts`、`content/auto-login.ts`（后两者从 `getLogger` 换成 `getForwardingLogger`）⇒ 这些页面的日志现在会进诊断包，而不是只留在自己的控制台。
- 静默失败白名单补 8 个同形站点（规则 29：改了才配进表）：`favorites.resolveFavoriteUrl` / `favorites.activeOrigin`（原来"取不到页签/基准"会被界面报成「路径无效」，与真因不符）、`cloud-store.fetchCloudBoxes`（盒子对账取不到零痕迹）、`auto-login-cache.clearPageLoginState`（点"退出"后页面登录态仍在）、`cloud-device.pollDeviceFlow`（注释写着"要留痕"却用了默认被过滤的 debug）、`popup.refreshUpdateHint`（更新检查失败与"已是最新"长得一样）、`content/translate.getSettings`、`service-worker.wheelContextFor`。
- 新增 `tools/verify/verify-log-ring.mjs`（**25 条**，静态 0.4 s）：用 esbuild 把 `ring-write.ts` 打成 CJS **在 node 里真跑**，`chrome.storage.local` 桩的 `get`/`set` 各带 2 ms 延迟（同步桩会让竞态窗口消失）。★ 第一条是**对照组**：改造前的写法 50 条并发必须只剩 1 条 —— 桩不能复现竞态，后面所有绿都是假的。反证：把串行链拆掉 ⇒ **14/25、exit 1**。
- 门禁同步：`verify-log-redaction.mjs` **145 → 170 条**（第 13 节白名单 9 → 18 条、第 15 节从"只查管理页装了转发器"改成"**每个用 `getForwardingLogger` 的文件都必须装**"，实测 7 个文件）；`verify-falsify-logredaction.mjs` **28/28**（⑲ 的锚点跟着实现换成 `installLogForwarding()`）；`verify-forensics-redaction.mjs` **25/25**（判据改成 `await ringIdle()` 之后再读 —— 落盘现在是队列，立刻读会读到上一次的状态）。README 与 `run-all.mjs --list` 计数同步到 **静态 33 / 浏览器 25 / 合计 58**。
- 文档：`PITFALLS.md` 新增 **#57**（"读-改-写共享异步状态"必须串行化或合并；判据与写入之间的异步边界；静态桩必须带延迟；环长不是容量问题而是证据问题）。
- 顺手修掉一条**批次里的偶发假红**：`verify-update-ui.mjs` 原来在点完「忽略此版本」后**立刻读一次** `ql:updateState`，单独跑 3/3 全绿，但在 `--browser-only` 全量批次里偶发读到 `null`（那两条判据同时红）。写这个键的是后台，页面先拿到应答、落盘在后面 ⇒ 改成**有界轮询**（8 s，断言仍然要求严格等于 `9.9.10`，只是不再和调度赛跑）。这是 PITFALLS #57 那条推广的第二个实例。
- 验证：`typecheck` / `build` / `check-deps` 绿；`run-all.mjs --static` **33/33**；`run-all.mjs --browser-only` **16/25** —— 失败的 9 个与本次改动无关且可归因：7 个要先登录云端账号库（无会话时 `par.create` 401）、`verify-duplicate` 的 `recover-reload` 断言在 HEAD 上同样失败、`verify-impgrant` 等不到下载事件；`verify-log-redaction` **170/170**；`verify-log-ring` **25/25**；`verify-forensics-redaction` **25/25**；`verify-falsify-forensics` **3/3**；`verify-falsify-logredaction` **28/28**；`verify-edge` **27/27**。
- 边界：**没有改** `ql:log`（落盘镜像）的任何行为，也没有把 `ql:log` 加进诊断包（那是另一个决定）；第 7 节注释里"45 个 diag 调用点"已过时（实测 68），本轮**只记录不改注释**，避免与文档预算冲突。
- 版本：4.3.1 → 4.3.2（patch，未打包 release）。

## 4.3.1（2026-11-09）

**Edge 兼容性：用户可见地址按浏览器家族给，并新增一条真起 Edge 的回归**

- 起因：用户要求"增加对 Edge 的兼容性"，而本仓此前**零处 Edge 判据**（USER-MANUAL 里只能写"未经完整验证"）。
- 先做对照再改：Edge 157.0.4341.42 对 Chromium 151.0.7922.34 逐项实测（装载 / `ql.diag` / 4 个自有页面 / MAIN world 注入 / 5 个命令键位 / DNR 会话规则 / 兜底小窗 / 27 项被隔离层改写的内建属性描述符）——**结果一致**，没有找到"Edge 特有的失效"。
- 真正的问题在提示文案：`chrome://extensions` 在 Edge 会被**自动改写**成 `edge://extensions`（浏览器兜底），于是"Edge 打不开扩展管理页"这种结论**不做对照就敢说**；而**反向不成立** —— Chrome 打开 `edge://` 只得到空地址的死页签。所以地址必须按家族选。
- 改法：新增 `src/shared/browser-env.ts`（纯 UA 判定，不碰 `chrome.*`）：`browserFamily/Version/Label/Tag`、`extensionsPageText`、`shortcutsPageUrl/Text`。接入五处 —— 管理页三处提示（版本错配 / 未授权宿主 / 刷新失败）、翻译面板的「改键」链接（文案与 `tabs.create` 的目标）、`ql.diag` 的 `browser` 字段、`shieldPatch` 取证里的 `browser`。
- 诊断：`ql.diag` 与诊断包现在写明浏览器家族与版本（形如 `browser: edge/157.0.0.0`）⇒ 下次报"Edge 上卡死"时不用再问一句"你用的哪个浏览器"。★ 精度只到主版本：Edge 的 `navigator.userAgent` 把 build 号抹成 `Edg/157.0.0.0`，精确 build 只能靠 `userAgentData`，而它在 http 页面上不存在（隔离层所在的世界拿不到），故刻意用 UA。
- 新增 `tools/verify/verify-edge.mjs`（**27 条**，真起 Edge，约 7 秒；没装 Edge 的机器只跑静态 3 条并 exit 0）：覆盖静态"UI 层不得再硬编码扩展管理页地址" + 装载 + `browser.family==='edge'` + 四个自有页面无报错 + ★ 端到端"翻译面板的改键链接文案必须正好是 `edge://extensions/shortcuts`" + 命令键位 + MAIN world 注入 + DNR 往返 + 兜底小窗。已登记进 `run-all.mjs` 的 `BROWSER_SCRIPTS`（双向自证会核对）。
- 反证（规则 17）：把 `shortcutsPageText()` 退回固定 `chrome://` ⇒ 端到端那条红（26/27）；在 UI 里塞一行硬编码 ⇒ 静态红并报出 `文件:行`；`EDGE_PATH` 指向不存在的路径 ⇒ 走 SKIP 且 exit 0。
- 文档：`USER-MANUAL.md` 的 Edge 段落重写为「已验到的（自动化 27 条）/ 仍未验到的（登录、列表、开页签、盒子、设备流、离线降级，必须人工）/ 卡死报告取证」；`PITFALLS.md` 新增 **#56**（`chrome://` 会被改写 ⇒ "兼容性缺陷"与"浏览器兜底"长得一样），并给 **#38** 追加"假设被证伪"的实测日期（27 项描述符在两浏览器上都存在且 `configurable: true`，唯一差异是 UA-CH brands）。
- 边界：2026-10-12 那条"Edge 打开账号卡死/闪退"**仍未复现**，本版**不宣称修好它**；这次只是让下次的报告可归因。
- 验证：`typecheck` / `build` / `check-deps` 绿；`run-all.mjs --static` **32/32**；`verify-load.mjs` **20/20**；`verify-edge.mjs` **27/27**。
- 环境限制（与本次改动无关，如实记下）：本机 `--browser-only` 的 25 个里 16 个通过 —— 7 个要先登录云端账号库（无会话时 `par.create` 401，脚本在 `acc.id` 上崩：adopt / autologin / defect / dynsnap / fillrhythm / jarhygiene / httpscheme），`verify-duplicate` 的 `recover-reload` 断言**在 HEAD 上 stash 对照同样失败**，`verify-impgrant` 等不到下载事件。
- 版本：4.3.0 → 4.3.1（patch，未打包 release）。
## 4.3.0（2026-11-09）

**修复「检查更新」点了没反应：补 GitHub host 权限，结果改为对话框**

- 现象：点侧栏底部或弹窗里的「检查更新」，提示「检查更新失败：后台没有响应」。
- 根因：扩展 manifest 的 `host_permissions` 为空，后台 `fetch("https://api.github.com/.../releases/latest")` 的跨域请求被拦成 `TypeError: Failed to fetch`；界面又把「后台执行失败」和「后台没应答」合并成同一句话，真实原因被吞掉。
- 改法：manifest 补 `https://api.github.com/*`（只这一条，其他站点仍走可选授权）；检查结果改成居中对话框——有新版时带「去 GitHub 下载」，已是最新时直接说明，失败时把原因翻译成人话（网络/代理、403 限流、404、5xx），不再一律「后台没有响应」；扩展弹窗里的同一段判断一起修正。
- 边界不变：只提醒，不自动更新；下载仍由用户到 GitHub Releases 手动完成。后台没有下载/解压/安装代码。
- 验证：`verify-update-ui.mjs` 扩到 **26/26**；`run-all.mjs --static` **32/32**；`verify-load.mjs` **20/20**；`npm run check`、`npm run build` 绿。
- 迁移：Chrome 更新后会因为新增 host 权限提示一次「读取 api.github.com 上的数据」，允许后按钮才真正生效。
## 4.2.56（2026-11-09）

**手动「检查更新」按钮：随时知道自己是不是最新版**

- 管理页侧栏底部新增常驻按钮「检查更新」（在版本号左侧），弹窗新增同款按钮；点一次就强制查一次 GitHub，**不受 6 小时自动检查节流限制**。
- 结果反馈：已是最新 → 提示「已是最新版本 vX」；有新版本 → 横幅亮起（即使之前「忽略过」该版本）并提示版本号；失败 → 提示原因。
- 请求期间按钮禁用并显示「检查中…」避免连点；版本 chip 的点击行为保留（有新版时打开 Releases）。
- 验证：`verify-update-ui.mjs` 扩到 21/21；`verify-update-logic.mjs` 29/29；typecheck / build 绿。

## 4.2.55（2026-11-09）

**更新提醒：只提醒，不自动更新**

- 触发：浏览器启动、扩展安装/更新、每 6 小时定时、手动点侧栏版本号；数据源为 GitHub Releases 公开 API（带 ETag，304 省配额）。
- 提醒面：工具栏角标 `1` + 管理页顶部横幅（写明「当前版本 / 最新版本 / 不会自动更新」）+ 弹窗底部一行入口；横幅可「稍后」或「忽略此版本」，忽略后同一版本不再打扰。
- 边界：后台模块**没有**下载/解压/安装代码；点击只 `chrome.tabs.create` 打开 Releases 页，由用户自己下载。
- 权限：新增 `alarms`（定时检查；无用户可见警告），**不新增 host 权限**（GitHub API 允许跨域且暴露 ETag）。
- 数据源现状：仓库 GitHub Releases 最新仍是 v4.2.25，而当前版本 4.2.55 ⇒ 本版不会弹提醒（比较口径是「最新 Release > 当前」，不是「有更新的构建」）。要让提醒生效，需把可分发版本发布为 GitHub Release。
- 验证：`verify-update-logic.mjs` **29/29**；typecheck / build 绿；CSS 变量 38/38、字号 13/13、间距 13/13、圆角 11/11、死协议、用户文档 14/14 全绿。
## 4.2.54（2026-11-06）

**修复快捷登录不填账密：云端改为「按客户端分端点」，Pass 仍取明文**

- 现象：Alt+Q 打开发账号后停在平台 `/login`，用户名与密码都为空；forensics 里 `staged:"no-creds"`。
- 根因（跨仓）：akso-cloud `fe32aef`（11-05）把 `GET /api/accounts/:id/password` 换成
  `POST /api/accounts/:id/egmp-token`（只回 JWT），Pass 仍调旧端点 ⇒ 404；
  `resolveAccountPlaintext()` 把所有异常 `catch { return null }`，于是静默变成「没有凭证」。
- 改法：云端新增 `POST /api/accounts/:id/credential`，只对 `X-Akso-Client: akso-pass`
  下发 `{username,password}`；Workbench/agent 继续走 `egmp-token`，口令不出云端。
  Pass 的 `fetchPlaintextPassword()` 改调新端点（`requestJson` 已统一带客户端头）。
- 边界：口令仍是「云端解密、按需下发、用完即弃」，不落 Pass 磁盘；
  `X-Akso-Client` 是**误用边界**，不是安全边界——agent 的工具层没有这条路径。
- 验证：akso-cloud `npm test` **37/37**（新增：无客户端头 403 / workbench 403 / pass 200）；
  Pass typecheck、build 绿；静态 31/31、`verify-load` 1/1。
- 部署依赖：akso-cloud 部署该提交后，Pass 的自动填表才真正恢复。
## 4.2.53（2026-11-06）

**调试跳转：拿不到的可选项直接忽略，不再让整次解析失败**

- 场景：有些对象没有配业务菜单，或在对象配置页读不到表单实例；旧代码把
  `GetFormInstance` 失败当成「读取对象信息失败」，整次 Alt+2 只显示错误，连对象配置/布局入口都没了。
- 改法：`GetFormInstance` 失败时容忍（对象 id 仍来自 URL），名称/生命周期留空、生命周期格置灰；
  `AllEnableObjects` 反查失败也只影响当前页，不抛整次错误；业务菜单本来就是「有则多一格、没有就不出」。
- 根因（同版一起修）：管理端页面把 `?id=`（对象 id）误当 **实例 id** 传给 `GetFormInstance`，
  接口必然失败；现在对象配置/列表布局/对象关系/表单布局/工作流编辑页取完 objectId 后显式把
  `instanceId` 清空，只有真正的实例页才用它。
- 兜底：表单实例读不到时，用 `AllEnableObjects` 按 id 补 `name/code/lifeCycleId`；仍找不到就只用 id。
- 判据：`verify-debugjump` 新增 K 组（模拟接口 500 + 菜单为空）：仍解析出对象 id、不出业务菜单格、
  生命周期置灰、共 6 格；H 组新增「管理端 ?id= 不作为 instanceId 传给 GetFormInstance」⇒ **41/41**；
  `verify-deeplinks` 35/35；静态 31/31、`verify-load` 1/1。
## 4.2.52（2026-11-06）

**调试跳转增加「对象关系」候选**

- 需求：对象配置之外，还要能直接看该对象的关系定义（父子、引用、级联规则）。
- 深链：`/admin/config/basic-objects/edit/relation?id=<objectId>`，与对象配置、列表布局同属
  `/admin/config/basic-objects/edit/*`，共用 `?id=` 取参。
- 候选顺序：对象配置 → 列表布局 → 表单布局 → **对象关系** → 对象生命周期 → 工作流 → 业务菜单（有菜单时）。
  仍是 `buildItemGrid` 的 5×4 定尺网格，加页面只改 `buildDebugTargets` 一处。
- 判据：`verify-deeplinks` 35 项（含关系页地址与 `&` 编码）、`verify-debugjump` 36/36（含 7 格顺序与关系页反查）；
  静态 31/31、`verify-load` 1/1。
## 4.2.51（2026-11-06）

**调试跳转：管理端页也能反查；修掉「点面板内任意处就关浮层」**

- 需求：在对象配置 / 列表布局 / 表单布局 / 生命周期配置 / 工作流编辑页按 Alt+2，也要能拿到可跳转信息
  （尤其是回业务菜单）。
- 反查：管理端 `?id=`、表单布局 `?bid=` 直接取对象；生命周期路径用 `AllEnableObjects` 按 `lifeCycleId`
  反查对象；工作流编辑页用 `GetWorkflowBasic?id=<configId>` 反查 `objectId/lifecycleId`；业务菜单由
  `GetUserMenuPermission` 按 objectId 过滤（单个直接跳，多个在浮层内展开第二层）。
- 修复：遮罩关闭曾写成 `e.target === host`，但面板在 shadow root 内，真实点击冒泡到 host 会被**重定向**
  成 host ⇒ 点面板内任何位置都关闭浮层（工作流二级层刚展开就被关掉，表现为「点了没反应」）。
  改为 `e.composedPath().includes(root)`；判据用 `el.click()`（`composed=true`）专门覆盖这条路径。
- 移除：按反馈删掉「对象接口」候选（实际调试用不到）。
- 判据：`verify-debugjump` 34/34、`verify-deeplinks` OK；静态 31/31、`verify-load` 1/1。
## 4.2.50（2026-11-06）

**工作流改为浮层内直接列出（只列启用状态），不再落平台列表页**

- 背景：平台工作流列表页不解析任何 URL 筛选参数（bundle 里没有 `searchParams → filters` 的代码，
  「生命周期」是页面内 UI 状态），深链无法预置筛选。
- 改法：点「工作流」格不再开新页签，而是在同一浮层里展开第二层，调 `GetObjectWorkflowList`
  取该对象的工作流，只保留 `status === 20`（启用）；10 未启用 / 30 禁用 / 40 编辑中不列。
  点条目按 `newVersionWorkflowConfigId` 打开编辑器（`/admin/config/workflow/edit?__edit=2&id=…`），
  用 basicId 会打不开。页脚「← 返回」回候选矩阵，第二层仍是 `buildItemGrid` 的 5×4 网格。
- 判据：`verify-debugjump` 25/25（含停用/未启用被过滤、接口只调一次、编辑器用 config id）、
  `verify-deeplinks` 含 `workflowEditUrl` 编码断言；静态 31/31、`verify-load` 1/1。
## 4.2.49（2026-11-06）

**调试跳转增加「列表布局」「表单布局」两个候选**

- 需求：Alt+2 候选矩阵里补上该对象的列表布局页与表单布局页，少跳一次菜单。
- 深链：`/admin/config/basic-objects/edit/list-layout?id=<objectId>`、
  `/admin/config/form-layout/list?bid=<objectId>`。参数名都取自平台页面 chunk 的取参代码
  （`objectId: P.id` / `basicObjectGetById(N.bid)`），不是猜的；`_searchKey` 属可选搜索态，不传也能过滤。
- 候选顺序：对象配置 → 列表布局 → 表单布局 → 对象生命周期 → 工作流 → 对象接口（共 6 格，
  仍是 `buildItemGrid` 的 5×4 定尺网格，加页面只改 `buildDebugTargets`）。
- 判据：`verify-deeplinks` 20 项（含两条新地址与 id 编码）、`verify-debugjump` 18/18（含 6 格顺序），
  静态 31/31、`verify-load` 1/1。
- 未做：工作流页按生命周期自动筛选 —— 平台列表页不解析任何 URL 筛选参数（见 4.2.48 后的调研），
  需要产品在「落页后自动点筛选」和「扩展内列出该生命周期的工作流」之间选。
# Changelog

版本号约定：每次功能性更新同步递增根 `package.json`、`packages/extension/manifest.json` 与 UI 内显性展示的 `EXT_VERSION`（`src/shared/constants.ts`），三处必须一致。

> **更名说明（2026-10-11）**：本项目 2026-10-11 由 `quick-login` 更名为 `akso-pass`，品牌名 `QuickLogin` → **Akso Pass**。
> **历史条目里的旧名保留不动** —— "当时叫 QuickLogin"是事实，改写它等于伪造当时的记录。

## 4.2.48（2026-11-06）

### 调试跳转接回共用网格内核：和三个轮盘是同一份渲染代码

- **问题**：v4.2.47 虽然把内容改成了数据驱动，但浮层仍在**自己拼** head / grid / foot
  （`.ag-head`、`.ag-cell`、20 格占位都是手写的），和账号（Alt+Q）、状态（Alt+W）、
  常用页面（Alt+1）调用的 `buildItemGrid` 只是「长得像」。用户直接质疑「根本没有统一
  弹出窗口径」——这个判断是对的：改内核时调试浮层不会跟着变。
- **改法**：`content/debug-overlay.ts` 删掉自绘外壳，改为
  `buildItemGrid({ items, pageCount, pagePos, onPage, onPick, empty, tip, footStart })`：
  - 5 列 × 4 行定尺网格、不足 20 格补 `.ag-slot`、页码点 / 左右箭头 / 滚轮翻页、
    空态 `.ag-empty`、页脚提示，全部来自 `ui/wheel/item-grid.ts`；
  - `PER_PAGE` 直接用内核的 `GRID_SLOTS`，不再另写一个 20；
  - 「复制 objectId / lifecycleId」通过新增的 `footStart?: HTMLElement` 槽位进页脚左侧；
  - 单元格仍是 `targets` 驱动（v4.2.47），副行改短（格宽只有一列），完整说明放 `title` 悬停。
- **判据**：`verify-debugjump.mjs` 增加源码级「口径判据」——必须 import
  `buildItemGrid` + `GRID_SLOTS`、必须调用内核、必须用 `footStart`，且**不得**再出现
  手写的 `ag-head` / `ag-cell` 外壳；浏览器侧仍断言 4 个 `data-kind` 的顺序与名称。
  结果 **16/16**；静态门禁 **31/31**。

## 4.2.47（2026-11-06）

### 调试跳转改成「候选矩阵」：数据驱动，加页面只多一格

- **问题**：v4.2.46 的浮层虽然换了统一外观，但三格是**写死在 HTML 里的**
  （三个 `<button data-go=…>`），新增可跳转页面就得改浮层结构、判据和文案。
  用户要的是可以持续加页面的候选矩阵，不是固定数量的对话框。
- **改法**：
  - `shared/messages.ts`：`DebugLinks.urls` 换成 `targets: DebugTarget[]`，
    每项自带 `kind / title / subtitle / href / accent / disabledReason`。
  - `shared/deeplinks.ts`：新增 `buildDebugTargets(origin, object, lifecycle, extra?)`，
    这是「加一个可跳转页面」的唯一落点；`extra` 供扩展与判据使用。
  - `content/debug-overlay.ts`：网格改为按 `targets` 循环创建 `.ag-cell`，
    不再认识任何具体页面；3 列自动换行、超出 `66vh` 滚动（`ACCT_GRID_CSS` 自带）。
- **顺手加了一格真实入口**：对象接口详情
  （`/admin/config/object-interface/detail?id=…`，路径同样取自平台 bundle 的链接构造器表），
  现在默认四格（3 + 1），直观证明「多一条就多一格」。
- **验证**：`verify-deeplinks.mjs` 新增候选矩阵断言（默认四条、extra 追加、
  置灰格仍占位并带原因），共 **20/20**；`verify-debugjump.mjs` 断言浮层格子的
  `data-kind` 与后台 `targets` 顺序一致，**16/16**；静态门禁 **31/31**；
  全部 **54** 个脚本（静态 31 + 浏览器 23）。

## 4.2.46（2026-11-06）

### 调试跳转：视觉统一、跳转不再丢登录；Alt+W 只在实例页出现

- **视觉统一**：调试跳转浮层不再自绘「对话框卡片」（kicker / 右上角 × / 大按钮列表），
  改用 `ACCT_GRID_CSS + OVERLAY_CHROME_CSS` 的同一套骨架 —— `.ag-head` 标题栏、
  `.ag-cell` 网格卡（左侧色条）、`.ag-foot` 页脚与底部 `.hint` 药丸；关闭方式也与
  另外三个浮层一致：`Esc`（任意焦点）或点击遮罩空白处。
- **跳转保持登录**：`debug.open` 原先是裸 `chrome.tabs.create`，新页签没有账号绑定
  （无 DNR 的 Bearer、无 Cookie 回放、无命名空间种子），管理端只认页面里的
  `__auth_token__` ⇒ 直接跳登录页。现改为与「常用页面」同一条绑定链路：
  能确认来源页签属于某账号且目标同 host 时，走
  `parallelSession.open(accountId, true, { targetUrl, stageCredentials: false })`
  以账号身份开新标签；账号信息取不到（离线 / 云端会话过期）时退回普通新标签并记日志。
- **Alt+W 只在实例页弹出**：`isInstanceContext` 此前只要求 `objectId || menuId`，
  列表页（URL 只有 `bid` / `mid`、没有具体数据的 `id`）也会点亮状态轮盘，但轮盘既读不到
  当前状态、选中后也没有可切换的实例。现收紧为：必须有 `instanceId`，且路径不在
  `/admin/` 下（管理端的 `id` 是配置对象 id，不是实例 id）。空态文案同步说明原因。
- **验证**：`verify-statusfilter.mjs` 新增 4 条实例页判定（列表页 / 数据页 / 管理端 /
  非 http），共 **12/12**；`verify-debugjump.mjs` **15/15**（含统一网格骨架与
  「跳转必须走账号绑定」的决策判据）；静态门禁 **31/31**；
  全部 **54** 个脚本（静态 31 + 浏览器 23）。

## 4.2.45（2026-11-05）

### 新增「调试跳转」：从业务菜单页直达对象 / 生命周期 / 工作流

- **需求**：调菜单时经常要跳到对应对象的配置页、生命周期页或工作流页，
  此前只能手动拼管理端地址。要求「结合 API 文档」实现，入口定为 `Alt+2`。
- **实现**：
  - 新增 `background/core/debug-links.ts`：在业务页 **MAIN world** 注入解析函数，
    从 `bid`（或 `mid` → `GetUserMenuPermission` 反查）拿 objectId，
    用 `GetFormInstance` 取对象与 `lifeCycleId`，返回对象名/code 与生命周期名；
    带 4 s 超时与明确的「未登录 / 无上下文 / 登录失效」错误。
  - 新增 `shared/deeplinks.ts`：对象配置 `/admin/config/basic-objects/edit/base`、
    生命周期 `/admin/config/lifecycle/<id>`、工作流列表 `/admin/config/workflow`；
    路径来自平台 SPA bundle 的链接构造器，id 一律 `encodeURIComponent`。
  - 新增页内浮层 `content/debug-overlay.ts`（Shadow DOM，`Esc` 关闭、可复制
    objectId/lifecycleId）；三个按钮由 background 打开，origin 取**页签自己的地址**，
    内网纯 http 站点同样可用。
  - **Alt+2 不走 `chrome.commands`**：Chrome 只允许 4 个命令带默认键，第 5 个会让
    整个扩展静默装载失败（实测 `ERR_BLOCKED_BY_CLIENT`）。改为
    `content/debug-hotkey.ts` 页面侧监听后转发；`quick-debug` 命令仍保留，
    可在 `chrome://extensions/shortcuts` 手绑。
  - `debug.resolve` 只解析**内容脚本**所在页签（`sender.url` 为 http/https），
    扩展页才允许显式指定 `tabId`；`debug.open` 只允许同 origin + http(s)。
- **验证**：新增 `verify-deeplinks.mjs`（9/9，三路径形状、端口与内网 origin、
  id 编码）；新增 `verify-debugjump.mjs`（14/14，只有 mid 时反查、带 bid 不重复请求、
  三地址精确、Alt+2 开浮层与 Esc 关闭、无上下文/未登录各自报错）。
  静态门禁 **31/31**；全部 **54** 个脚本（静态 31 + 浏览器 23）。
- **文档**：`docs/USER-MANUAL.md` 新增 §8.5 与快捷键表两处 `Alt+2`。

## 4.2.44（2026-11-05）

### 常用页面改为可视化行编辑；保存不再静默丢条目

- **需求**：常用页面（`Alt+1` 的数据源）此前是管理页里的一个 textarea，
  一行一条 `名称,路径`。列不对齐、顺序拖不动、粘错一个分隔符整条失效，
  而且保存前看不出哪条会被丢 —— 用户要求改成可视化为主、易编辑易更新，
  字段为「页面名称」「页面路径」。
- **修正**：
  - `parallel.html` / `parallel.css` / `parallel.ts`：换成行编辑器（每行两个输入框 +
    拖动手柄 + `↑↓` + 删除；「＋ 添加一条 / 保存 / 恢复默认」；页头显示条数与
    「有未保存的修改」；关闭页面前确认；行内提示空名称/非法路径）。
  - 保存**不再直写 `chrome.storage.local`**：新增 `favorites.save` / `favorites.reset`
    消息，由 `background/core/favorites.ts` 统一归一化 —— 补前导 `/`、只放行
    `http(s)`、拒绝协议相对地址与反斜杠、按路径去重、按上限截断，并把
    `skipped / duplicates / truncated` 如实回给界面（提示「已保存 N 条，忽略 a，
    合并重复 b，截断 c」）。
  - `listFavorites` 区分「键不存在 ⇒ 默认」与「空数组 ⇒ 空」：旧逻辑把「删光」
    也当成「没配过」，删到最后一条再保存，轮盘里又冒出 6 个默认书签。
  - `FAVORITES_MAX` 10 → **60**：轮盘一页 20 格、超出可滚动，旧上限与格数矛盾，
    第 11 条起会被静默截断。
- **验证**：新增 `tools/verify/verify-favorites.mjs`（9/9，esbuild 打包
  `favorites.ts` + `chrome.storage` 替身，覆盖归一化/拒绝非法协议/去重/空数组不回落/
  上限截断/reset/`resolveFavoriteUrl`）；新增 `tools/verify/verify-favui.mjs`
  （10/10，真装 Chromium 打开管理页：行结构、添加聚焦、脏提示、保存落盘、
  重开仍在、恢复默认），补静态层覆盖不到的「HTML id / 事件绑定 / 消息往返」。
  静态门禁 **30/30**；全部 **52** 个脚本（静态 30 + 浏览器 22）。
- **文档**：`docs/USER-MANUAL.md` 常用页面一节补「编辑方式」。

## 4.2.43（2026-11-05）

### 选择器移除数字键快选；Esc 在任意焦点下都能关闭

- **需求**：弹出窗（账号 `Alt+Q` / 生命周期 `Alt+W` / 常用页 `Alt+1`，以及独立小窗版账号轮盘）
  不再用数字键快速选择；`Esc` 必须能关闭弹窗 —— 包括焦点在输入框里的情况。
- **修正**：
  - 四个呈现（三个页面内浮层 + `ui/wheel/wheel.ts` 小窗）删除数字键分支，只保留 `Esc`；
  - `Esc` 处理**提前到输入框守卫之前**，`preventDefault + stopPropagation` 后关闭；
  - 删除格子右下角的数字角标（`item-grid` 的 `KEY_MAX` 与 `.ag-key` 样式）、
    页脚「点击或按数字键」文案改为「点击选择 / 点击切换 / 点击打开」。
- **顺带修掉**：小窗版用 `Number(e.key) === 0` 判等，`Number(' ') === 0` ⇒ 空格会误选第 10 个账号；
  数字键移除后该路径整体消失。
- **验证**：`verify-acct-grid` 新增 ①-b 组（四个呈现无数字键分支、Esc 优先、角标/文案零残留）
  与运行期「角标 0 个」判据，**RESULT: OK**；静态门禁 **29/29**。
- **文档**：`docs/USER-MANUAL.md` §8.1/§8.2/快捷键表同步；
  `docs/CODEBASE_OVERVIEW.md` 的历史坑标注「数字键已随 v4.2.43 移除」。

## 4.2.42（2026-11-05）

### 状态轮盘只呈现「启用」的生命周期状态

- **需求**：`Alt+W` 的状态列表此前把生命周期里**停用**的状态也列出来，点下去必然失败（或
  切到不允许流转的状态）。用户要求过滤掉停用项，只显示启用状态。
- **修正**：`pageLoadStatuses` 在映射 `GetListByBasicId` 的返回后按平台字段过滤
  （与 `Status/Create`、`Status/Update` 入参同名）：`isEnabled=false`、`isDeleted=true`
  （并兼容 `enabled/enable/isDisabled/disabled` 与 `0/"false"` 形态）不再进入列表；
  返回值新增 `hiddenCount` / `currentDisabled`，浮层显示「已隐藏 N 个停用」；当前状态
  本身落在停用项上时提示「已停用」，而不是含糊的「当前状态未知」。
- **刻意不做**：响应里若**没有**这些字段，一律按启用保留 —— 宁可多显示，也不能把
  「未知」当「停用」把整张表清空（服务端形状不稳定，旧版本可能不带 `isEnabled`）。
- **验证**：新增 `tools/verify/verify-statusfilter.mjs`（8/8，esbuild 就地转 CJS 后
  真的调 `pageLoadStatuses`，喂假接口响应）；静态门禁 **29/29**。

## 4.2.41（2026-11-05）

### 安全决策落档：父域 Bearer 与 local token 均保持现状

- 产品确认「都不用改」：Bearer 继续发 `host + 父域`（保 SSO/共享 API 兼容），
  cloud token 继续存 `chrome.storage.local`（保重启免登录）。
- `docs/SECURITY.md` 第八节把这两项从「未处置」改为「已决策」，写明理由与
  **重新评估的触发条件**（平台给出 `apiHosts` 清单 / 部署到共用工作站），
  第七节加一条纪律：改这两处要先改决策，不能在重构里顺手「修」掉。
- 只改文档，不改行为。

## 4.2.40（2026-11-05）

### 安全文档：补「发现 → 处置 → 判据」台账

- `docs/SECURITY.md` 新增第八节：15 条审计发现逐条写明处置版本与"删掉就会红"的判据，
  另列 5 条**未处置**项（显式 `apiHosts`、cloud token 存储位置、Worker 内 IDB、
  第三方翻译端点、需云端会话的三个浏览器门禁），避免把"修了一部分"读成"全修了"。
- 只改文档，不改行为；`npm run typecheck` / `build` / 静态门禁 **28/28**。

## 4.2.39（2026-11-05）

### SW 冷启不再叠加 DNR 规则：旧 token 不会在解绑后复活

- **风险**：`restore()` 此前只清理「孤儿规则」（`tabIds` 已不在持久化绑定里的），
  然后 `installed.clear()`。但 `installed` 是**模块级** Map，MV3 的 service worker
  被回收后就是空的 —— 下一次冷启 `applyBinding` 以为什么都没装，对持久化里的每个
  页签**再装一套**。会话规则活到浏览器关闭，于是每次冷启 +4 条/页签；更糟的是旧规则
  不在 `installed` 里，`clearTab()` 永远摘不掉它们：**解绑之后，旧 token 与旧 Cookie
  仍会被 DNR 改写**。规则数还会一路撞向 5000 上限，一旦 `updateSessionRules` 整批
  被拒，网络平面全灭。
- **修正**：`restore()` 先把本扩展的会话规则（`id >= AUTH_BASE`）**整体摘除**再重建；
  摘除成功才以「剩下的规则」计算孤儿与下一个 ruleId，失败则退回旧行为并 `log.error`
  明示「本轮只能叠加重建」。摘除与重建之间有毫秒级无规则窗口 —— AUTH 缺失是
  fail-closed（401），Cookie strip 缺失可能短暂露出真实 jar；比「永久残留旧凭据」可接受。
- **验证**：`npm run typecheck` / `npm run build` / 静态门禁 **28/28**；新增浏览器回归
  `verify-ruleidem` **5/5** —— 用 CDP 杀掉 `background.js` 的 service worker 再拉起，
  断言冷启后规则总数不增长、AUTH 与回放 Cookie 仍是当前快照。修复前该脚本实测
  首轮 4 条、第二轮 **8 条**，缺陷稳定复现。

## 4.2.38（2026-11-05）

### 回放 Cookie 不落明文 HTTP：与 v4.2.35 的 Bearer 同一类降级

- **风险**：https 账号的 Cookie 回放规则（nav/sub 两条 set）此前与 scheme 无关。
  账号一旦被书签/外链/302 降级到 `http://同 host`，会话 Cookie 就会被塞进**明文**
  请求，同网段可直接读走 —— 与 v4.2.35 修掉的 Bearer 降级是同一类问题；当时只修了
  Authorization，Cookie 留作已知取舍。
- **修正**：`buildCookieRule` 增加 `scheme`，给 https 账号的 **nav/sub 两条 set 规则**
  加 `regexFilter: '^https://'`；**strip 规则始终不加**（http 请求仍必须剥掉真实 jar）。
  `RuleMeta.cookieScheme` 记录回放是按哪个 scheme 装的，scheme 翻转时整组重建。
- **刻意不做**：http 账号不加正则（内网明文是正常形态）；http 降级时回放不生效，
  宁可掉登录也不明文回放。
- **验证**：`npm run typecheck` / `npm run build` / 静态门禁 **28/28**；
  `verify-frameisolation` K 组新增「回放规则只匹配 https」「scheme 翻转重建」；
  反证新增 M/N 两个案例（**13/13**）；`verify-dnrscheme` 增加 Cookie 对照组
  （https 命中 `Cookie: SID=…`、http 不命中）**7/7**。

## 4.2.37（2026-11-05）

### Cookie 兜底补齐冷门资源类型：ping / object / csp_report 不再漏真实 jar

- **风险**：DNR 规则一旦**显式**给出 `resourceTypes`，未列出的类型就**不在匹配范围**
  （不是"兜底匹配"）。`ALL_MATCH_TYPES` 此前漏了 `object`/`ping`/`csp_report`，于是
  remove 规则碰不到它们 —— 绑定页签里 `<a ping>` 发出的 ping、`<object>` 子资源、
  CSP 报告仍会带上**真实 jar** 的 Cookie。「真实 jar 对绑定页签隐身」在冷门类型上是
  破的，且这条路径可由第三方 iframe 触发（`<a ping>` 的目标可以是账号站点）。
- **修正**：`ALL_MATCH_TYPES` 补上 `object`/`ping`/`csp_report`（AUTH 的显式收窄列表
  不变，Bearer 仍不附到这些类型上）；strip 规则因此覆盖全部 13 个 resourceType。
- **验证**：`npm run typecheck` / `npm run build` / 静态门禁 **28/28**；
  `verify-frameisolation` K 组新增「兜底覆盖 object/ping/csp_report」；反证新增 L 案例
  （删 `ping` ⇒ K 变红，11/11）；`verify-cookiereplay` 增加 `evilping` 探针 **9/9** ——
  基线里跨域 iframe 的 ping 带 `real=1`，装规则后零 Cookie（说明 ping 真的被兜底覆盖）。

## 4.2.36（2026-11-05）

### Cookie 回放按发起方分层：跨域 iframe 借不到账号 Cookie

- **风险（审计报告残留项）**：COOKIE 规则是「全类型 + set + 无 `initiatorDomains`」，
  绑定页签里的**跨域第三方 iframe** 向账号站点发起的请求也会被塞进账号 Cookie。
  它读不到响应，但能触发以"账号本人"身份执行的写请求（CSRF）；反过来，单规则若直接
  加 `initiatorDomains`，`main_frame` 导航（地址栏、reload、SSO 跳转）常常没有
  initiator，会整片掉登录。
- **修正**：拆成三层，按 Chrome「同一请求取优先级最高的 modifyHeaders 规则」叠加：
  - priority 1：全类型 `remove`（无 initiator）—— 真实 jar 对绑定页签隐身，同时是
    跨域 iframe 的兜底；
  - priority 2：`main_frame`/`other` 的 `set`（无 initiator）—— 导航/下载不回退；
  - priority 2：其余子资源 `set` + `initiatorDomains: [账号站点]` —— 页面自己发起
    的子资源与会话内同源 iframe 拿回放值，跨域 iframe 落到 remove 那条。
  `applyBinding` 始终安装 strip 兜底；回放需 nav + sub 两条都装上才算就绪（半回放
  会按未配置重建）；切换账号/解绑时三条一起摘。
- **验证**：`npm run typecheck` / `npm run build` / 静态门禁 **28/28**；
  `verify-frameisolation` 新增 K 组（7 条：分层/类型划分/initiator 适用面/恒装/
  成对安装/就绪判据/解绑摘除）；反证新增 K 案例（10/10 变红）；
  新增浏览器级 `verify-cookiereplay` **7/7** —— 顶层 `localhost` + iframe
  `127.0.0.1`，断言基线真实 jar 的 `real=1` 会随请求出去、装规则后顶层拿到
  `SID=ACC` 且 `real=1` 被剥、跨域 iframe 零 Cookie、`main_frame` 导航仍回放；
  ★ 反证：去掉子资源规则的 `initiatorDomains` 后同一个 iframe 立刻拿到 `SID=ACC`。

## 4.2.35（2026-11-05）

### Authorization 按 scheme 限定：https 账号的 Bearer 不落明文

- **风险（审计报告残留项）**：DNR 的 Authorization 规则只按 `requestDomains` + `tabIds`
  匹配，**不看 scheme**。https 账号一旦被导航到同一 host 的 `http://`（书签、外链、
  302 降级），扩展照样把长期 Bearer 塞进明文请求 —— 同网段/热点上的旁观者可以直接
  读走令牌。v4.2.33 收窄资源类型只减少了暴露面，没有解决明文传输本身。
- **修正**：`ParBinding` 记录账号 scheme（打开时取账号档案，收编页签取已落地的 URL），
  `applyBinding` 把它传给 `buildAuthRule`；scheme 为 https 时给 Authorization 规则加
  `regexFilter: '^https://'`（与 `requestDomains` 是 AND，域条件先筛、regex 只在候选
  上跑）。账号 scheme 翻转（http ↔ https）时整条 Authorization 规则重建。
  http 账号（内网平台）不追加正则，行为不变。
- **刻意不做**：Cookie 规则不加 scheme 限定。Cookie 有「回放」和「剥离」两种语义，
  若只对 https 生效，http 请求既不会回放也不会剥离，真实 jar 的 Cookie 会自己发出去，
  反而破坏「真实 jar 对绑定标签隐身」。该降级风险记入 `docs/SECURITY.md` 残余风险。
- **验证**：`npm run typecheck` / `npm run build` / 静态门禁 **28/28**；
  `verify-frameisolation` 新增 J 组（26 条，含「scheme 从未知变为已知时也要重建规则」）；
  反证新增 J 案例（9/9 变红）；
  新增浏览器级 `verify-dnrscheme` **5/5** —— 本地 `http://qllocal.test` 与
  `https://qllocal.test` 各起记录请求头的服务，断言带 `regexFilter: '^https://'` 的
  规则只给 https 加头、http 不加，且去掉正则后 http 又带上头（证明缺席来自正则）。

## 4.2.34（2026-11-05）

### 收口：`targetUrl` 只接受 http/https

- **风险（审计报告低危项）**：`parallelSession.open()` 的 `targetUrl` 直接交给
  `tabs.create`/`tabs.update`。当前唯一调用方（常用页面跟随当前账号）已要求同 host，
  但函数本身对协议没有下限 —— 将来新增调用方若传入 `data:` / `javascript:` /
  `file:`，落点就不是"打开页面"而是执行脚本或读本地文件。
- **修正**：`open()` 在解析账号后先解析 `targetUrl`；不可解析或协议不是 `http:` /
  `https:` 时抛中文错误（fail-closed，不创建页签）。
- **验证**：`npm run typecheck` / `npm run build` / 静态门禁 **28/28** / `verify-load` **20/20**。
- **回归补强**：新增浏览器级 `verify-bindframe`（8/8）——同一本地站点用
  `localhost` 与 `127.0.0.1` 造两个 origin，把 bind **广播**给所有 frame：顶层正常
  灌种子，跨域 iframe 的 `localStorage` / `document.cookie` 一个账号键都没有，且不会
  被迟到 bind 触发刷新。它补的是静态判据证明不了的那一层：`handleBind` 的
  `locationMatchesHost` 在真实浏览器里确实拦得住。

## 4.2.33（2026-11-05）

### DNR 最小权限：Authorization 不再附加到静态资源

- **风险（审计发现）**：Authorization 规则用全资源类型集合，`script` / `stylesheet` /
  `image` / `font` / `media` 请求只要命中 `requestDomains` 也会被写入该账号的 Bearer。
  `initiatorDomains` 已挡住跨域 iframe 冒用，但"同站页面里一张指向本站的图片/字体"
  仍会带 token，把它送进 CDN、代理与访问日志，属于不必要的暴露面。
- **修正**：新增 `AUTH_MATCH_TYPES`，只保留 `main_frame`（顶层下载/导航）、
  `sub_frame`（管理端 iframe 文档）、`xmlhttprequest`（API）、`websocket`（WS 握手）、
  `other`（`<a download>` 下载归型）；静态资源五类剔除。Cookie 规则保持全类型
  （受保护的图片/字体等子资源仍需要会话 Cookie）。
- **验证**：`verify-frameisolation` E 组新增三条断言（收窄清单、`buildAuthRule` 使用
  `AUTH_MATCH_TYPES`、Cookie 规则未被误收窄），全套静态 **28/28**。
- **反证**：新增 `tools/verify/verify-falsify-frameisolation.mjs`（8 条注入），
  去掉 `{ frameId: 0 }` / hello 来源校验 / `ownedBy` 护栏 / `initiatorDomains` /
  fail-closed catch / 回放侧 Cookie 校验 / 裸 JWT 规则 / `locationMatchesHost`
  时，判据必须分别在 A/B/D/E/F/G/H/I 变红 —— 证明它们不是恒真。

## 4.2.32（2026-11-05）

### 安全加固：信任边界从「页签」收到「frame」，凭据不再外溢

- **风险（审计发现）**：`bind` 下行用 `chrome.tabs.sendMessage(tabId, …)` 未指定 frameId ⇒
  广播到页签内**所有 frame**（含跨域第三方 iframe）。`handleBridge` 只认 tabId，任意 frame
  发一句 `hello` 就能换到该账号的 Bearer token 与整袋 Cookie，而 MAIN 壳会把种子写进
  **该 frame 自己 origin 的 localStorage**。同一缺口还让 `bagChanged` 可注入任意 Cookie、
  `needsReload` 可制造刷新循环。
- **根因**：来源证据（`sender.url` / `sender.frameId`）在 service worker 里被丢弃；导航护栏用
  `isEnforceable(host)`（只回答"浏览器给没给权限"）判断归属，而 `ensureHostPermission()` 的
  正常路径是申请全通配授权 ⇒ 护栏对任意域恒真，页签漫游到外部站点仍会 `pushBind`。
- **修正**：
  - bind 只投顶层 frame（`{ frameId: 0 }`）；`hello` 与所有桥上行 op 都按 `sender.url` 的
    host/port 校验归属，不匹配 fail-closed；`bridgeDown` 载荷带上 `host`，MAIN 壳用
    `location.host` 再校验一次（纵深防御）；`needsReload` 加 60s / 3 次令牌桶。
  - 导航归属改为 `ownedBy(url, binding.host)`（精确 host 或子域 + 端口一致），收编候选用
    同一判据；越界立即解绑并记 `bind-escape` 取证。
  - DNR Authorization 规则加 `initiatorDomains`（只给站点自己发起的请求附加 Bearer）；
    `parentDomainOf` 感知公共后缀与托管域，`foo.co.uk` / `x.github.io` 不再被上提到
    `co.uk` / `github.io`。
  - 云端：`hasHostAccess` 在权限 API 异常时改 fail-closed；所有云端请求在唯一出口拒绝
    非 https（仅放行本机回环），避免 Bearer 走明文。
  - Cookie 袋在写入与回放两侧校验名/值形状（token 字符集、禁 CR/LF/`;`、值 ≤ 4096、
    最多 200 条）。
  - 页面层缓存分区从"同 host"放宽到"同注册域"（`app.example.com` 调 `api.example.com`
    也分区），堵住兄弟子域跨账号命中。
  - 日志打码新增"裸 JWT"形状规则：没有 `token=` / `Bearer ` 前缀的令牌（cookie 值、
    裸数组、第三方面板字段）也能被打掉。
  - `xlsx` 0.18.5 → 0.20.3（CVE-2023-30533 原型污染、CVE-2024-22363 ReDoS）。
- **验证**：`npm run typecheck` / `npm run build` 绿；静态门禁 **27/27**（新增
  `verify-frameisolation`：bind 定向、桥来源归属、导航归属、DNR 发起方、云端 fail-closed、
  Cookie 袋校验的回归判据）；`verify-load` **20/20**；`verify-v310`、`verify-defect`、
  `verify-jarhygiene` 需要云端会话（本机未登录，脚本 SKIP 或取不到账号），留待有会话时补跑。

## 4.2.31（2026-11-03）

### 自动填表：值填进了 DOM、平台的表单状态却没收到 ⇒ 偶发「请输入密码」

- **症状**：账号打开后跳到 `/login`，扩展照常填用户名口令并点「登 录」，**偶尔**在密码框
  下方出现红色「请输入密码」，登录不上去；有时重开一次就好。现场截图
  （`tmp/vpn-recon-after-login.png`）：用户名已填、**密码框是空的且红框**。
- **根因**（三步）：① 密码框在同源 `srcdoc` iframe 里，那个 iframe 内的框架要等 hydration
  完才挂 `input` 监听器；② 我们的首次填充早于监听器 ⇒ 派发的 `input` 事件没有监听者，这一次
  写入对平台**永久丢失**（DOM 有值、平台 state 为空）；③ 此后
  `fillPasswordInIframes()` 见"值已相同"就跳过写入，而回读读的是 DOM ⇒ 守卫永远通过，
  点击时 antd 从自己的 state 校验 ⇒ 空 ⇒「请输入密码」。
- **修正**：① `setValue()` 增加 `force`，**input/change 事件无条件派发**（值与目标相同也派
  发）—— 交付的是"填这个动作"，不是"值在不在 DOM 里"；② `fillUsername` /
  `fillPasswordInIframes` / `fillAll` 透传 `force`，点击落地前用 `fillAll(true)` 强制重派
  发；③ 首击加 1500ms 下限，让页面自身框架先挂上监听；④ 观察窗内把"值没进平台"与"凭据被
  拒"分开：DOM 里密码还在**或**错误文案是必填类（`请输入密码` / `不能为空` / `required`）⇒
  `validation-error`，强制重填并重试（最多 3 次，**不占**服务端拒绝配额）；否则才按原逻辑计
  `rejected`。加文案判据是因为真机截图里密码框已被 antd 重渲染清空，只看 DOM 会误判成凭据错。
- **验证**：新增 `tools/verify/verify-autologin-gap.mjs`（7 项，假平台只认"监听器收到的
  值"，密码监听器默认 1200ms 后才挂）。改前实测 **3 项失败**（平台状态没收到密码 / 未登录
  成功 / 出现「请输入密码」，`modelP:""` 而 `domP:"probe-pass"`），改后 **7/7**。
- 记录于 `docs/PITFALLS.md` #55。

## 4.2.30（2026-11-03）

### 输入框翻译：焦点在「我们到之前」就有了 / 在 shadow root 里，也能用

- **症状**：部分页面上点进输入框**什么都不出现**（没有右下角小图标），按 `Ctrl+X`
  **毫无反应**（不弹提示、不复制、不报错）；同一台机器换个页面又完全正常，很容易被当成
  "翻译服务挂了 / 网络不通"。更糟的是：我们没接管这个按键，浏览器执行了**它自己的剪切**
  ⇒ 用户的文字被剪进剪贴板、输入框被清空，而译文根本没产生。
- **根因**（两处，都是"没听见焦点"）：
  ① `translate` 内容脚本在 `document_idle` 注入，而登录页 / 弹窗首个字段 / 聊天框普遍在
  `DOMContentLoaded` 就 `focus()` 了 —— 那次 `focusin` 发生时我们还没有监听器，`targetEl`
  一直是 `null`；而 `onKeyDown` 的门控是 `if (targetEl && …)` ⇒ 整条热键链路**静默失效**。
  ② `FocusEvent.target` 在 Web Component 里只给出 shadow host（真正的输入框在
  `host.shadowRoot.activeElement`）⇒ `isTranslatable(host)` 为 false ⇒ 同样无声。
- **修正**：新增 `deepActiveElement()`（沿 `shadowRoot.activeElement` 往下钻）与
  `focusEventTarget(e)`（`composedPath()[0]`），`onFocusIn` / `onFocusOut` 都改用后者；
  `init()` 末尾主动读一次当前焦点（已是可翻译输入框就立刻认下来并出图标）；`onKeyDown`
  改成**按键那一刻重新判定焦点** —— 自愈，且焦点已离开时不再误译上一个框。
- **验证**：新增 `tools/verify/verify-translate-focus.mjs`（8 项）：自动聚焦页 / shadow 页的
  图标与剪贴板、"焦点不在输入框时不接管 `Ctrl+X`"、普通输入框回归。改前实测 **4 项失败**、
  改后 **8/8**。
- 记录于 `docs/PITFALLS.md` #54。

## 4.2.29（2026-11-03）

### 「添加账号」里的站点 / 盒子选择不再每 3 秒被改回默认值

- **症状**：在「添加账号」表单里选好站点（如 `akso-devops` 之外的某个站点），**每隔几秒**
  会被改回默认值；盒子下拉一样。正在填用户名/密码时选项被换掉，最后可能把账号建到用户
  没选的站点上。离线时不复现。
- **根因**（三处叠加）：① `refreshAll()` 每 3 秒一轮；② 在线态的 `loadAtomicState()`
  **无条件**清空 `lastHostOptions` / `lastBoxOptions`，让"键相同就不重建"的守卫每轮失效
  ⇒ 每 3 秒重建一次 `<select>`；③ 重建后无条件 `value = preferred`（上次提交的站点 → 首选
  站点 → 排序后的第一个），没有"用户当前选的那个还在不在"这一步。
- **修正**：`loadAtomicState()` 不再清这两个 key（它们从数据算出来，数据变了 key 自然变）；
  `fillSiteOptions()` / `fillBoxOptions()` 重建前记住当前 `value`，仍在新区里就保留，只有
  它真没了才退回 `preferred`。
- **验证**：新增 `tools/verify/verify-ui-select.mjs`（假云端 `/api/ui/state` 复现在线态）：
  选第三个站点后采样 11 秒（≥3 个轮询周期），值必须不变、选项集合必须稳定。改前实测值在
  `["cangjie-site…","akso-devops…"]` 之间来回（2 项失败），改后 6/6 通过。
- 记录于 `docs/PITFALLS.md` #53。

## 4.2.28（2026-11-03）

### "迟到 bind"的刷新改为后台决定：导航在途时不再打断用户的跳转

- **症状**：已登录页签里点功能键 / 链接要开新页面时，新页面偶尔退回旧地址（最常见的是
  退回登录页），用户刚点的 URL 被吞掉；重试一次往往又正常，所以一直像"偶发抖动"。
- **根因**：① 壳在"直通模式收到迟到 bind"时自己 `location.reload()`，而这条 reload 打在
  **已提交的旧文档**上 —— 它刷新的是旧文档、把正在提交的那次导航打断（服务端日志：
  `/app-a?who=a` 之后紧跟一次 `/login`）。② 修它时发现 `tabs.onUpdated status='loading'`
  也不可靠：实测 SW 睡眠期这条事件会丢（`tmp/dbg-nav.mjs` 跑出"只有 complete、没有
  loading"），拿它记"导航在途"会漏判。
- **修正**：
  ① 壳不再自己 reload，改发上行消息 `{op:'needsReload', reason}`（`shared/types.ts`
     新增 payload；下行监听语义不变）。
  ② 后台新增 `reloadForRecover(tabId, reason)` 作为**唯一执行点**：判据是同步状态
     `tab.pendingUrl !== tab.url` —— 导航在途 ⇒ 跳过并记
     `recover-skipped{why:'navigating'}`；否则 `tabs.reload` + `recover-reload`。
  ③ 删掉 `navigatingTabs` 那套事件记账（不可靠）与 `debugState().navigating`。
- **验证**：`tools/verify/verify-duplicate.mjs` 扩到 12 项，新增场景 3 / 3b（导航在途注入
  `needsReload` ⇒ 跳过且 URL 不退回；导航结束后注入 ⇒ 真刷新且 URL 不变），全绿。
  `run-all --static` 26/26、`typecheck` / `build` / `check-deps` 通过。
- **判据**：见 `docs/PITFALLS.md` #52。

## 4.2.27（2026-11-03）

### 复制页签丢账号 / 开新页偶发丢登录：`openerTabId` 的语义错 + 收编被云端请求卡住

- **症状**：复制一个已登录账号的页签，复制出来的页签直接落登录页；站点里点按钮开
  新页签偶尔也要重新登录；个别情况下新页签甚至变成**另一个账号**的登录态（串号）。
- **根因（三处，前两处是这次新查出来的）**：
  1. **`openerTabId` 不是"亲缘"，是"打开那一刻的前台页签"**。实测（
     `tools/verify/verify-duplicate.mjs` 与 `tmp/probe-duplicate4/8.mjs`）：
     前台是 B 的页签时复制 A 的页签，新页签的 `openerTabId` 指向 **B**。老实现无条件
     按它继承 ⇒ 前台是别的账号就**串号**；前台没绑定就连候选都没有 ⇒ 页签永久直通
     ⇒ 平台读不到 token（真实 jar / 真实 localStorage 早按规则 4 清干净了）⇒ 登录页。
  2. **收编判定被云端请求卡住**。`onNavigation` 里 `await parallelStore.get()` 成功后
     才落绑定，而候选在 await 之前就已从 `pendingAdoptions` 摘掉 ⇒ 离线/慢网时那段窗口里
     "候选没了、绑定也没落"，壳一直 `hold`，平台 SPA 首屏读到 `null` 就跳登录页；
     同一窗口里 `ensureAdoptionCandidate` 还会按前台页签补登记一个**错账号**候选。
  3. **SW 冷启动窗口**：`registerParallelHandlers()` 第一行 `void restore()` 不 await，
     `bindings` 为空的那几十毫秒里，`adoptFromOpener` / 壳的 `hello` 都会把"有父绑定"
     误判成"没有父绑定"。
- **修正**（`background/core/parallel-session.ts`）：
  ① `adoptFromOpener` 用**创建那一刻 `pendingUrl` 有没有落地**分流：没落地＝站点开窗
    （立刻按 `openerTabId` 登记候选，不拖慢种子下发）；已落地＝复制页签（挂进
    `adoptProbe` 待判 40ms，让 `webNavigation.onCreatedNavigationTarget` 的
    `sourceTabId`、或"同窗口 `index±1` 且 URL 相同"的已绑定邻居来定夺；判不出就
    保持原生 —— **宁可让用户点一下，也绝不串号**）。
  ② 收编改成**先落绑定、再补元数据**：`bindings.set` → `persistBindings` →
    `syncAccountRules` → `pushBind` 一气做完，云端存在性校验**后置**为"真没了才解绑 + 转原生"。
  ③ 新增记忆化 `ensureReady()` 冷启动门，`adoptFromOpener` / `ensureAdoptionCandidate` /
    `onNavigation` / 壳的 `hello` 分支都先 await 它。
  ④ `hello` 在待判期答 `hold`（而不是终局的 `unbound`），壳的 840ms 重试窗才有意义。
  ⑤ `onNavigation` 候选分支取 URL 改用 `pendingUrl || url`（`status=loading` 时 `url`
    偶尔还是旧文档），并给每个静默 return 补上 `diag`。
- **验证**：新增 `tools/verify/verify-duplicate.mjs`（假平台 + 离线快照造两个真账号，
  已登记进 `run-all.mjs` 的 `BROWSER_SCRIPTS`）。三个场景：站点开窗 / 前台是别的账号时
  复制 / 前台未绑定时复制 —— **修复前 3/3 都是"未绑定"，修复后 3/3 绑到源页签的账号**，
  且复制页签读到的是源账号的票据。
- **诊断**：`ql:forensics` 新增 `adopt-probe`（待判登记，带 `pendingUrl`）/
  `adopt-duplicate`（按相邻源页签判定）/ `adopt-duplicate-unresolved`（判不出，保持原生）/
  `adopt-failed`（收编序列抛错）；排查时先看 `ql:diag` 里有没有 `adopt`。

## 4.2.26（2026-10-28）

### 站点自开的新页签：偶尔"账号丢失要重新登录"

- **根因是时序，不是登录过期**。站点自己 `window.open` 开出来的子页签里，壳
  （`content/shield-main.ts`）在 **document_start** 就发 `hello`，而"这是个继承候选"
  的登记排在 `tabs.onCreated` 的 `await parallelStore.get(...)` **之后** —— 两条消息抢
  同一个 SW 唤醒，谁先到没有保证。`hello` 先到就查不到候选，答 `unbound`；壳把
  `unbound` 当**终局**（`settled`），此后即使后台按落地 URL 确认了继承、推来 `bind`，
  也一律被丢掉 ⇒ 页签永久停在"原始页签"：没有命名空间、没有种子，平台读不到 token
  ⇒ 跳登录页。用户看到的就是"用快捷键开好页面后，复制页面 / 点按钮新开的那个页签
  偶尔要重新登录"。
- **五处修正**（`background/core/parallel-session.ts`、`content/shield-main.ts`）：
  ① `adoptFromOpener` **先登记候选再 await**（候选身份在父绑定里，不需要 IO）；
  ② `hello` 兜底 —— 答 `unbound` 之前用页签的 `openerTabId` 补读一次父绑定，能继承就
     当场登记并答 `hold` 让壳等着（只给 `about:blank` / 同 host 的子页签发 hold，
     已经明确要去外域的外链照旧直通）；
  ③ 直通模式收到**迟到 bind** 不再丢弃：置一次 `BOOT_GUARD_KEY` 后刷新重来，新文档的
     `hello` 在 document_start 就拿到种子（守卫防循环，激活后走幂等重灌）；
  ④ 收编落 **登录页** 不再一律判死：账号快照里**还有 token** 时照常收编（种子晚到一步的
     典型形态），已绑定页签落登录页也给 **2 次**重灌种子机会再按 v3.10.4 转原始页签；
  ⑤ ②补登记的候选**自己收尾**：那条 `loading` 事件通常早于 hello 已经触发过，不补一个
     结算点壳会永远 hold 在裸态。约 800ms 起、最多 3 次等 URL 落定，仍拿不到 http(s)
     就按直通放行（绝不"猜着收编"：收编要灌种子，宁可退回原生页签）。
- 附带：候选撤销（账号已删）时补发一条 `unbound` —— 否则壳会一直 hold 到 30s 候选过期。
- 诊断：`ql:forensics` 新增 `adopt-candidate`（`via:'hello'`）/ `adopt-login-landing` /
  `adopt-login-grace` 三种事件，可直接看出"这次是抢到了还是丢了"。

## 4.2.25（2026-10-26）

### 翻译面板：键位文案跟随实际快捷键

- 面板里 **4 处**写死的 `Ctrl+X`（标题、总开关副标题、关闭提示条、「怎么用」键帽）改为从
  `chrome.commands.getAll()` 取**实际键位** —— 用户在 `chrome://extensions/shortcuts` 改键后，
  这些描述会一起跟着变，不再出现"改了键、界面还印着旧键"。
- 内容脚本"请先把光标放进输入框，再按 …"的 Toast 同样改用真实键位：由 SW 与面板的「试一次」
  随消息转发；拿不到键位时退回"再按一次翻译快捷键"，不猜。
- HTML 里保留的 `Ctrl+X` 只作为**无 JS 时的兜底**，运行时一律被覆盖。

## 4.2.24（2026-10-23）

### 生命周期状态轮盘提速

- 状态列表按页签缓存 **30 秒**，重复打开不再重复发 `GetFormInstance` + `GetListByBasicId`；
  切换成功立即失效，避免把旧状态继续标成“当前”。
- 切换成功后的刷新宽限从 **1200ms 降到 300ms**（只为 toast 闪一下），切换后少等约 0.9 秒。
- 增加加载/切换耗时的 debug 日志，后续排障可直接看 `elapsed` / `postMs`。

## 4.2.23（2026-10-23）

### 翻译快捷键

- 翻译快捷键由 `Alt+T` 改为 **`Ctrl+X`**；内容脚本只在光标位于可翻译输入框时接管，
  不把页面其它位置的剪切动作吞掉。

## 4.2.22（2026-10-21）

### Excel 导入：站点 + 账号一次建

- 新增 **Excel 导入**：`.xlsx` / `.xls` / `.csv`，表头固定五项且全部必填：
  **站点名称 / 站点地址 / 用户名 / 密码 / 页签名**。
- 自动创建表中缺失的站点；每个站点自动创建**同名盒子并关联站点**，
  该站点下所有导入账号都存进这个盒子。
- 导入前显示预览：**有问题的行标红并写明原因**（缺字段、坏地址、同名盒子冲突、
  文件内重复、云端已有账号等）；只导入有效行。
- 提供「下载模板」与行级成功/失败结果。

## 4.2.21（2026-10-21）

### 翻译图标：填充 / 复制可切换

- 翻译面板新增 **「点图标时填充输入框」** 开关：
  - **开**（默认，保持旧行为）：点输入框右下角图标 → 翻译并覆盖原框；
  - **关**：点图标 → 翻译并只复制到剪贴板，原输入一字不动。
- `Alt+T` 始终只复制，不受此开关影响。
- 开关关闭时，面板里的标题与说明同步改为「点图标复制译文」，避免界面说一套、行为做一套。

## 4.2.20（2026-10-21）

### 数据同步一致性修复

- **读取不再自动建站**：4.2.19 的 `ensureMissingSites()` 在云端刚删除站点、
  而扩展还持有 5 秒账号缓存时，会把已删除站点重新创建（并推进 revision）。
  现在读取路径只读，删除/改名由云端权威决定，短暂错位由下一轮轮询收敛。
- **账号自带站点地址**：akso-cloud `/api/accounts` 新增 `siteHost` / `baseUrl`；
  扩展不再只依赖另一份 30 秒 TTL 的站点列表来拼平台地址。
- **刷新顺序**：账号刷新后再对账一次盒子，避免旧账号把云端已删除/改名的盒子
  暂时保留成幽灵盒子。
- **数量同源**：站点卡片优先使用云端 `accountCount`，盒子芯片优先使用云端
  `box.count`；离线/首轮才回落到本地账号统计。
- **原子 UI 状态**：优先调用 `GET /api/ui/state`，一次拿到账号/站点/盒子和
  `revision` 后整页替换；旧服务端没有该端点或离线时，自动回落到原来的三次读取。
- **默认云端地址 443**：旧的 `:8443` 垫片地址自动归一为 `https://www.dragonrain.top`。

## 4.2.19（2026-10-21）

### 盒子管理「关联站点」改为选择列表

改前：点击「关联站点」会弹出浏览器 `prompt`，要求用户看编号后**手动输入序号**；
站点一多就不容易看清，输错还会得到「序号不在范围内」。

现在：弹出与「移入盒子」一致的站点选择弹层，直接点站点名称/地址即可关联；
当前站点会高亮，支持取消/Esc/点遮罩关闭。**弹层里没有输入框**，不需要记序号。

同步修改 akso-cloud 控制台的同一功能；两端都按站点 `id` 调
`POST /api/boxes/bind-site`，一个盒子仍然只能关联一个站点。

## 4.2.18（2026-10-20）

**用户实测**：4.2.17 的新标签页地址**仍然没有 `?bid`**。

### 根因：菜单接口那条路在真实账号页签里没返回可用地址

4.2.17 的顺序是「页面 `<a>` 菜单链接 → `/api/platform/Menu/GetUserMenuPermission`
→ 书签原地址」。真实环境里前两步都没拿到带 `?bid` 的地址（菜单接口可能被请求签名/
权限/字段差异拦住），于是落到书签原地址 —— 页面还是只有框架。

### 修法：直接从平台入口 bundle 的静态菜单配置里取 `?bid`

平台的静态菜单配置把
`url: ["/admin/user-mgmt/users/list?bid=3a09ccdd-…"]`
**编译进了同源的 `assets/akso-script-entry-*.js`**。这份文件：

- 同源静态资源，**不需要 token、不需要请求签名、不依赖菜单接口字段**；
- 地址里的 `bid` 就是该部署实际使用的业务对象 id；
- 带 hash 的静态资源可 `force-cache`，取一次即可。

解析顺序改为：
1. 书签本身带 query ⇒ 直接用；
2. 当前页面里 pathname 相同、且 query 含 `bid` 的 `<a href>`；
3. **入口 bundle 文本里匹配 `<pathname>?bid=<GUID>`**；
4. 平台菜单接口（动态/权限菜单兜底）；
5. 书签原地址。

同时把第 2 步收紧为**只认 `?bid=`**，避免把 `?display=` / `?cid=` 之类
不完整的菜单链接当成完整地址。

### 验证

平台真实登录页（同源、无账号）注入构建产物：

```text
entry: .../assets/akso-script-entry-index-c7bb9300.js
len:   7096151
hit:   3a09ccdd-2d7a-dfac-4a59-07a50cb8a2a5
popup: .../login?returnUrl=%252Fadmin%252Fuser-mgmt%252Fusers%252Flist%253Fbid%253D3a09ccdd-…
```

新页签最终 URL 的 `returnUrl` 里已经带 `?bid`；登录态下会直接落到带数据的列表页。

## 4.2.17（2026-10-20）

**用户要求变更**：常用页面跳转要**新开标签页**，不要覆盖原页面。

### 同时暴露的第二个缺陷：新页签的地址少了 `?bid=…`，目标页没有数据

用户实测截图：跳转后地址是 `/admin/user-mgmt/users/list`（无 query），页面只有框架、无数据；
手动从平台菜单进入时地址是 `/admin/user-mgmt/users/list?bid=3a09ccdd-…`，数据正常。
根因是**内置书签只存了 pathname**；这个平台的列表页靠 `bid`（业务对象 id）取数。

### 修法

1. **新页签、原页面不动**：页内浮层用 `window.open(..., '_blank')` 打开；
   `window.open` 带 `openerTabId`，后台 `parallelSession.adoptFromOpener` 会把新页签
   收编成来源页签的账号（平台自己的 `target=_blank` 走的就是这条继承链路）。
   background 的 `favorites.open` 兜底也改回**只开新页签**，不再 `tabs.update` 来源页。
2. **补全菜单地址**：同源书签若只有路径，按顺序尝试
   a. 当前页面里 pathname 相同、且带 query 的菜单 `<a href>`；
   b. 来源页签 MAIN world 调 `/api/platform/Menu/GetUserMenuPermission`，
      扫描菜单 JSON，找 pathname 相同且带 query 的 `linkurl`；
      若 `linkurl` 无 query 但同项有 GUID 的 `objectId`，拼成 `?bid=<objectId>`；
   c. 都没有 ⇒ 用书签原地址。
3. **弹窗手势**：需要异步解析时，先同步 `window.open('about:blank')` 保住用户手势，
   解析完再 `location.replace(完整地址)`；解析失败则回退书签地址。

### 验证

- 新页签探针：原页面 URL 不变、`context.pages()` 从 1 变 2，新页签 URL 为
  `/target?bid=TEST`（由 `favorites.resolve` 返回）。
- `favorites.resolve` 真实扩展探针：本地 mock 菜单接口返回
  `{ linkurl: '/admin/user-mgmt/users/list', objectId: '3a09ccdd-…' }`，
  解析结果为 `http://…/admin/user-mgmt/users/list?bid=3a09ccdd-…`。
- `window.open` 探针：内容脚本打开的新页签 `openerTabId` 为来源页签 id（adoption 可收编）。

## 4.2.16（2026-10-20）

**用户实测**：4.2.15 已经能保持登录态进入目标页，但"进入页面时并不会刷新数据"。

### 根因：`location.assign` 是整页重载，不是平台自己的路由切换

平台的页面是 React Router 的 SPA。整页重载会走**冷启动**路径（从缓存恢复、初始化顺序与
菜单点击不同），不会像点击菜单那样触发目标页组件的挂载与取数。用户要的
"仅仅只是浏览器地址路由发生了改变"其实就是 **SPA 路由切换**。

### 修法：同源书签改用 History API + `popstate`

`content/favorites-overlay.ts` 对同源目标：

1. `history.pushState({}, '', url)`；
2. `window.dispatchEvent(new PopStateEvent('popstate', { state: history.state }))`
   ⇒ 平台路由像点击菜单一样挂载目标页并重新取数；
3. **文档不刷新**，账号 A 的内存态 / 登录态都保留；
4. 900ms 内页面毫无 DOM 反应、地址也没被路由改掉 ⇒ 认定不是 SPA 路由，
   回退 `location.assign(url)` 整页打开（静态文件等）。

★ 实测（平台真实登录页）：点击同源书签后 URL 变为
`/login?returnUrl=%2Fadmin%2Fuser-mgmt%2F...`，而 `load` 事件计数仍为 **1**
—— 路由切换已发生、文档没有重载。

## 4.2.15（2026-10-20）

**用户实测**：4.2.14 仍然会新开一个页签并停在登录页。他提出两点怀疑：
① 直接输入路由地址导致登录信息丢失；② 方向理解错了。

### 结论：方向没错，但 4.2.14 仍把"识别账号"当作前提 —— 这一步失败就会退回新页签

4.2.14 的主路径是「`boundAccountOf(tabId)` 命中 **且** 同源 ⇒ `tabs.update`」。
用户现场命中不了（旧 SW 未重载、或绑定表里没有这个页签的记录），于是落到
`chrome.tabs.create` 兜底 ⇒ 新页签拿到共享 jar（会话卫生刻意清空）⇒ 登录页。
**只要"认账号"这一步可能失败，这条路就还会退回新页签。**

### 修法：同源书签**不经过 background**，由页内浮层直接 `location.assign`

`content/favorites-overlay.ts` 在打开书签时先用 `location.origin` 解析相对路径：

| 目标 | 行为 |
|---|---|
| 与当前页**同源**（用户举的例子） | `window.location.assign(url)` —— **当前页签内导航**，不新建页签，不依赖绑定表 |
| 跨站 | 仍走 `favorites.open` → background 开普通新页签 |

★ 为什么这样就继承账号 A：当前页签本来就是账号 A 的页签。同页签导航保留
`sessionStorage`（若有）、并且壳按 `tabId` 重新握手，`localStorage` 命名空间 /
DNR AUTH / Cookie 回放全部照旧。
★ background 的同源分支也改成**不再要求 `accountId`**（`tabId + 同源` 即导航），
作为旧浮层/其他调用方的第二道保险。

**判据**：账号 A 的页面里按 Alt+1 → 用户管理 ⇒ **页签数量不变**，地址栏变成
`/admin/user-mgmt/users/list?bid=…`，页面仍是账号 A 的登录态；点跨站书签才会新开页签。

## 4.2.14（2026-10-19）

**用户补充**：常用页面跳转仍然不对 —— 他在账号 A 的页面（首页 `/web?display=…`）里打开
「用户管理」，期望的是**当前页签换成新路由**（`/admin/user-mgmt/users/list?bid=…`），
账号 A 的全部信息（登录态 / 页面上下文）都还在，而不是多出一个新页签。

### 常用页面：同源时**在当前页签内导航**

4.2.13 的修复只解决了"身份"（新页签绑定到账号 A），但用户要的是**路由变化**：
新页签会丢掉平台在内存里的页面上下文，看起来仍不是"原来的界面换了个地址"。

⇒ `favorites.open` 现在分三支：

| 来源页签 | 目标书签 | 行为 |
|---|---|---|
| 已绑定账号 A | **同源** | `chrome.tabs.update(来源 tabId, { url })` —— 就地导航 |
| 已绑定账号 A | 同 host 不同 origin（协议/端口变化） | 仍以账号 A 身份开新页签（旧路径兜底） |
| 未绑定 / 跨站 | — | 普通新页签（不硬套账号，避免串号） |

★ 就地导航为什么不会丢身份：绑定表、DNR 规则、壳的存储命名空间全部按 **tabId** 生效，
这个页签本来就是账号 A 的；导航后内容脚本重新握手，`onNavigation` 重新推绑定种子。
★ 判据：在已登录账号的平台上按 `Alt+1` 打开同源书签 ⇒ **页签数量不变**，地址变成书签
路径，页面仍是账号 A 的登录态。

## 4.2.13（2026-10-19）

**用户的八条要求**：① 站点已同步却显示「未同步」；② 去掉「同步到云端」按钮（同步应自动），
并补站点编辑；③ 隐藏「新标签页」；④ 盒子管理不要显示离线未同步提示（同样自动同步）；
⑤ 两端新增站点时由用户选择是否建盒（默认建）；⑥ 常用页面按当前页账号打开；
⑦ Alt+Q 优先跳到当前站点关联的盒子；⑧ 云端身份菜单加「打开 Akso Cloud」。

### ① 站点「未同步」是**假象**，不是同步失败

`refreshSiteNames()` 在 `par.sites` 拿不到数据时把 `cloudSites` / `siteNames` **一起清空**，
而协议注释一直写着「`null` = 没拿到 ⇒ UI 一个字都不动」。3 秒轮询里一次瞬时抖动，
站点列表就退回"只有账号引用"的兜底行 ⇒ 每行 `siteId` 为空 ⇒ 渲染成「未同步」。
⇒ 失败分支改为**保留上一次的列表**；「未同步」标记整体删除。

同时补上"应该同步却没同步"的真解法：账号引用了、云端站点表里没有的 host，
由 `ensureMissingSites()` 在**成功拉到列表之后自动补建**（失败 60 秒内不重试）。
它建盒参数固定 `false` —— 用户没在那个动作里被问过"要不要建盒"。

### ②④ 同步自动执行，盒子不再显示「离线：站点信息未同步」

- 站点卡片去掉「同步到云端」/「更改名称」两个按钮，改成**「编辑」弹窗**
  （名称 / 地址 / 备注，与云端控制台同一条 `PATCH /api/sites/{id}`）。
  改地址会二次确认（它影响该站点下账号下一次打开时的域名）。
  ⇒ 旧的「只改名」协议 `par.renameSite` 随 UI 一起删除（**不留零发送方的死协议**）。
- 盒子详情（`ParBox[]`）每次成功拉取时落一份 `ql:boxDetails` 只读副本。
  离线时用**上一次同步到的状态**渲染，不再显示「离线 / 未同步」文案；
  只有在**从未**拿到过快照时才不给操作按钮。

### ⑤ 新增站点：可选是否同步建盒（默认「是」）

- 服务端 `SiteCreate.createBox: bool = True`，`False` 时**一条 box 记录都不写**；
  两端站点表单都加勾选框（默认勾选，保持原行为）。
- 扩展的 `ensureSite()`（账号创建时为账号补建站点）**显式传 `false`** ——
  那条路径用户没被问过建不建盒，替他建盒子属于未确认的副作用。

### ③ 账号卡片去掉「新标签页」

同账号多页并行仍可用（平台自己的 `window.open` / `target=_blank` 亲子继承），
撤掉的只是那个容易让人以为"又要登录一次"的按钮。

### ⑥ 常用页面跟随当前页的账号

`favorites.open` 从 dispatch 挪到 `onMessage` 前置分流（它需要 `sender.tab`）：
来源页签**已绑定账号**且书签**同站点**时，新页签走 `parallelSession.open(..., {targetUrl})` ——
绑定、种子、DNR 规则照旧安装，只是落地页换成书签地址、且**不下发待登录明文凭证**。
跨域书签仍开普通页签（不把一个不认识的域绑进账号命名空间）。

★ 顺带修掉 `open()` 里一个**注释对、代码错**的分支：`forceNewTab`（再开一个同账号页签）
原先把仍在用的 token / Cookie 快照清掉，随后以 `token=null` 重装规则 ⇒ 两个页签同时失去 AUTH。
现在只有**真的没有活页签**时才废弃残留登录态。

### ⑦ Alt+Q 优先落在当前站点关联的盒子

新增 `par.wheelContext`：后台从 `sender.tab`（浮层）或 `?host=`（小窗）取当前站点，
用云端盒子 + 站点清单匹配 `box.siteId → site.host`。命中时轮盘**从该盒那一页开始**；
当前页已绑定账号且账号就在其中一个候选盒里时优先它。没有候选 ⇒ 默认盒。
宿主 `host` 与站点 host 都过 `hostNoPortOf`（内网带端口形态）。

### ⑧ 「打开 Akso Cloud」

云端身份菜单新增一项，打开 `cloudBaseUrl`（会话回报的实际地址，不写死 8443/443）。

## 4.2.12（2026-10-13）

**用户的四条要求**：① 快捷登录不再自动填账密；② 与 akso-cloud 的账号/站点/盒子管理逻辑不一致；
③ 两端 UI 与页面样式必须一致；④ 站点管理撤销授权相关的一切（"仅增删改，无需关注浏览器是否授权"）；
⑤ 两端显示的数据必须一致。

### ① 自动填充失效 —— 根因有实测证据，不是猜的

本机 Chrome 扩展存储里的 `ql:forensics` 有 **23 条**：

```
{"ev":"autoLoginRejected","reason":"unbound","boundHost":null,
 "senderHost":"tonbridge-config.aksoegmp.com","frameId":0,...}
```

`reason` 全是 `unbound`：内容脚本在 `document_idle` 向后台索取账密时，
**该页签的绑定还没写入** —— 而旧顺序是「`tabs.create` → 再绑 → 再写待登录凭证」，
`tabs.create` 一返回浏览器就开始装载页面，站点越快越容易撞上。
后台按 fail-closed 回 `null`，而内容脚本**拿到 null 就不重试**，整条链路静默结束
（没有异常、没有日志、界面正常）。

**三处修**：

1. `parallel-session.open()` 改序：**先绑账号 → 再取凭据 → 最后才让页签导航**
   （新页签先建成 `about:blank`，绑定与 60 秒 TTL 的待登录凭证落好之后才 `tabs.update`）。
   「复用」那一支也一并补上凭证 —— 页签被登出后重新聚焦时它同样是空的。
2. `content/auto-login.ts` 的 `requestCredentials()` 改成**退避重试**
   （120ms → 3s，总窗 35 秒，短于 60 秒 TTL）。后台的回答是幂等的纯查询，多问几次没有副作用。
3. 跨域 iframe **不再开口索取凭证**（`originMatters()`）—— 后台本来就会拒，
   但那一轮 23 条拒绝里绝大多数来自第三方 iframe，把 120 条环形刷满，
   **真实的失败反而看不见了**。

★ 另外补一道前置检查：`account.siteHost` 为空时 `open()` **直接抛一句可读的错**，
不再让它在三个下游各自静默失败（URL 拼成 `https:///login`、预绑定 host 恒不匹配、
`ensureHostPermission('')` 请求非法模式）。

### ②④ 站点管理：**云端成为唯一权威**，授权从界面消失

改前「站点管理」的列表是**四个来源取并集**：浏览器授权清单 + 本地停用名单
（`ql:blockedHosts`）+ 本地隐藏名单（`ql:hiddenHosts`）+ 云端站点记录/账号引用。
⇒ 它显示的**根本不是云端那个站点列表**：云端删掉的站点只要授权还在就还在，
云端**有**的站点只要没授权就被标成"缺授权"。这就是用户实测到的"两端对不上"。

- 列表改为 `buildSiteRows()` **一处构造**：云端 `GET /api/sites` + 账号引用的兜底；
  `renderSites()` 的签名从三个列表收成一个，授权状态一个字节都不再影响渲染。
- 两个本地名单的**读取方全部删除**，旧数据由 `purgeLegacyHostLists()` 一次性清掉
  （幂等、稳态零写 —— `loadSites()` 挂在 3 秒轮询上）。
- 增站点 = **一次普通的新增**（那 60 行"要不到授权就教用户去 `chrome://extensions`
  手动添加网页"的处理整体删掉）；删除 = **云端那一行的删除**，
  且与网页控制台**同一条两段式路径**：先请求 → 服务端 409 带名单 → 摊开确认 → `force=true`。
- 授权改由 `ensureHostPermission()` 在**用户看不见的地方**处置：登录云端那一次点击里
  一次要通配（`requestWideHostPermission()`，**函数第一句就发起**以保住手势），
  之后一个窗都不再弹。补不上也不拦人 —— 如实说清后果，让用户自己判断。

### 修掉三个顺带的静默缺陷

1. ★★ `deleteSiteOnCloud` 读的是 `accountsDeleted`，而服务端 `sites.py` 返回的是
   **`deletedAccounts`** ⇒ 级联删掉 12 个账号时界面上写"0 个"。两边都不报错。
2. ★★ 服务端的 409（站点下还有账号）**带着 `accountCount` 与 `usernames`**，
   而 `cloudRequest` 把结构化 `detail` 串成一句话塞进 `message` ⇒ 调用方再也拿不到名单。
   ⇒ 现在两个都给：`message` 给人看，`err.detail` 给代码看；`detail` 是对象时
   取它的 `.message` 而不是回落成截断的 JSON 原文。
3. ★★ `CloudDeleteSiteResult` 补上 `blocked` 那一态，并搬到 `shared/types.ts`
   （协议、数据层、UI 指同一个声明）—— `shared/` 里 import `background/` 是分层倒置。

### 顺带修好一条**一直是假绿**的门禁

`verify-log-redaction.mjs` 取 `RuntimeRequest` 联合时，正则结尾写的是 `;\n`，
而 `messages.ts` 是 **CRLF** ⇒ 匹配不上 ⇒ kind 集合恒为空 ⇒
「契约里的每个 kind 都有处理分支」在空集上 `every()` **恒真**。
屏幕上只有三条读起来像"脚本自己坏了"的红（121 → 118）。
⇒ 锚点先 `replace(/\r\n/g, '\n')`，现在 **121/121**。
（同一族的行尾教训在这一轮里出现三次，见 `verify-falsify-permgates.mjs` 的反证 ④ 注释。）

### 判据随功能换向（不是删掉）

- `verify-defectfix.mjs` 的 E 组：旧断言"`loadSites` 里那次 `blockedHosts` 写盘有守卫"
  的锚点已不存在 ⇒ 换成"**`loadSites()` 自身零写盘** + 清理函数有守卫 + 空数组也算已清理"。
- 同文件 H 组：`revokeHost` 已整体删除 ⇒ 换成对 `ensureHostPermission` /
  `requestWideHostPermission` / 捕获阶段监听器的结构断言。
- 两个反证脚本的注入目标跟着换向（`verify-falsify-defectfix.mjs` 的 E、
  `verify-falsify-permgates.mjs` 的 ④）。**反证全部通过**（6/6、11/11）。

★ 记一次最贵的操作失误：按"下一个顶层声明"圈定删除范围时，**区间里夹着
`beginRename` 与 `renameSiteRow` 两个与被删功能无关的函数**，一起被吃掉，
而 `tsc` 只报了两句 `Cannot find name …` —— 读起来像"漏了个引用"，实际是**两个功能被删掉**。
这正是 `AGENTS.md` 规则 18 说的形态；处置是从 HEAD 的备份里逐个恢复并逐个自证。

### 账号管理补齐（与云端逐格对齐）

- **编辑弹窗**取代 `prompt('新的页签名…')`：账号名 / 页签名 / **所属站点** / 盒子 /
  密码 / 备注，六格与 `akso-cloud` 控制台的编辑弹窗**一一对应**。
  ★ 三条从云端照抄的取舍：只在**真的换了站点**时才带 `siteId`；
  密码**留空 = 不改**（不是清空）；**什么都没改就不发请求**。
- **批量删除**改走服务端 `POST /api/accounts/batch-delete`（一次请求、一次推 revision），
  并把**具体是哪些账号**摊开确认。本机侧（关页签 / 摘规则 / 清 token）由新抽出的
  `closeAccountTabs()` 逐个做 —— 那部分本来就该逐个，**云端删除不该逐个**。
- 补上 `ParallelAccount` 此前**丢掉的两个字段**：`siteId`（编辑时无法预选中当前站点
  ⇒ 一保存就把账号挪到别的站点，而用户什么都没改）与 `note`（网页上写的备注在扩展里
  永远看不到）。

### 色彩令牌向 akso-cloud 对齐（**只对齐角色，不动一个色值**）

用户决定：「不要动 akso-pass 的色，akso-cloud 的标准跟着 akso-pass 走」。
⇒ akso-pass 的 `tokens.css` **一个字节都没改**；改动全在 akso-cloud 那一侧
（`--brand-ink` 换成 `--sb-brand-hover`、语义色拆成"填充档 = akso-pass 的值" +
"`-ink` 文字档"、`--panel-2` 换成 `--sb-surface-2`）。

★★ 为什么不能直接照抄那三个语义色（实测数据）：`#22C55E` / `#F59E0B` / `#EF4444`
在白底上只有 **2.28 / 2.15 / 3.76**，而 akso-pass 那边**从不把它们当文字**
（只做圆点、混色底、边框）⇒ 照抄会让 akso-cloud 的徽章与状态文字几乎读不清。
两端的**共同令牌**现在由 `akso-cloud/tools/verify_two_ends_tokens.py` 在
**acceptance 里逐字比对**（**15 项**：颜色 5 + 语义填充 3 + 字号 7），
任何一边顺手调一档都会当场红。

### 字号刻度：18 种取值 → 与 akso-cloud 同一套 7 档

改前本仓**一个字号令牌都没有**，实测 5 个 CSS 文件里 **99 处 `font-size` 字面量、
18 种取值**：`8 / 9 / 10 / 10.5 / 11 / 11.5 / 12 / 12.5 / 13 / 13.5 / 14 / 15 /
15.5 / 16 / 17 / 18 / 19 / 22` —— 相邻两档只差 **0.5px**，人眼分不出来，
却让"这里该用多大"每次都要重新决定。

现在收敛到 `--fs-11 / -12 / -13 / -15 / -18 / -32 / -54`，
**名字与值都逐字等于 `akso-cloud` 的那 7 档**（`test_type_scale.py` 钉着同一组）。

★ 两处记下来免得下一个人"修"它：

1. **`12.5px`（11 处）落到 12px**。这是"12.5 与 13 本来就只差 0.5px"的直接后果 ——
   在被要求"≥2px"的刻度里它只能落在其中一侧，而 12.5 更接近 12。
2. **`--fs-32` / `--fs-54` 本仓没有用到**，留着是为了"两端的刻度是同一套"。
   `verify-css-vars.mjs` 的"定义了没人用"判据因此加了一条**逐条写明理由**的豁免
   （并配了自证：理由文本太短/为空就红）。

★★ 一处**差点静默坏掉**的地方，值得单记：`acct-grid.css` 由
`ui/wheel/grid-style.ts` 生成，而它有**两个消费者** ——
小窗用 `<link>`（`:root` 拿得到），而**三个页内浮层把它内联进宿主页的 Shadow DOM**
（`:root` **拿不到**，`@host { all: initial }` 还会重置）。
⇒ 在那里写没有兜底的 `var(--fs-13)`，**整条声明被丢弃**、字号静默退回继承值，
而 `verify-css-vars.mjs` **抓不到**（它按**页面**的解析链算，而 `wheel.html` 那条链是通的）。
所以那一份的写法是 `var(--fs-13, 13px)`，并有一条判据专门验它带兜底、
且兜底值与令牌值一致。

判据：`tools/verify/verify-type-scale.mjs`（14 条）+ `verify-falsify-typescale.mjs`（**9/9**）。

### 间距刻度：173 处裸 px / 61 种组合 → 与 akso-cloud **同一套 14 档**

改前本仓也**一个间距令牌都没有**，实测 **173 处裸 px 间距声明、61 种数值组合**：
`2/3/4/5/6/7/8/9/10/11/12/13/14/15/16/18/20/22/26/30/34/44/56…`。
现在收敛到 `--sp-0..13`（`2/4/8/12/16/20/24/30/40/48/56/64/80/88`），
**名字与值都逐字等于 `akso-cloud` 的那 14 档**，连**阈值都一样**（75%）。

★ 唯一一档**不属于刻度**的值是 `--sp-hair: 1px`。理由与本轮同一条判断：
`padding: 1px 6px` / `gap: 1px` / `margin: 1px 0 0`（共 13 处）里的 `1px`
**不是留白**，是**描边的另一半**或**视觉重心微调**（往下压一像素对齐基线）。
换成 2px 会让徽章胖一圈、基线歪一像素 —— 而那是肉眼能看出来的。
`akso-cloud` 的注释里写着同一条判断（"1px 不是留白，是描边的一部分"）。

★ 判据因此看的是"间距声明的**绝大多数**在刻度上"，**不是**"零裸 px" ——
后者会逼出"把 1px 改成 2px 只为达标"的假改动。实测本仓现在是 **194/194 = 100%**。

判据：`tools/verify/verify-spacing.mjs`（14 条）+ `verify-falsify-spacing.mjs`（**9/9**）。

### 圆角刻度：两档 + 22 处裸值 → 与 akso-cloud 同一套 **8 / 12 / 16 / 999**

改前本仓的圆角是 `--sb-radius`(10px) / `--sb-radius-lg`(16px) 两档，
外加 **22 处小元件各自写 `5 / 6 / 8 / 9 / 10 / 11 / 13px`** —— 七种取值挤在 5–13 之间，
相邻两档只差 1px（人眼分不出来）。而 `akso-cloud` 那边是 `8 / 12 / 16` 三档 + `999px`。

用户 2026-10-13 拍板「**akso-pass 用 8 / 12 / 16**」⇒ 现在的四档：

| 令牌 | 值 | 角色 | 改前 |
|---|---|---|---|
| `--sb-radius-sm` | **8px** | 徽章、行内代码、键帽、小按钮、导航项 | 5/6/8/9px 混用 |
| `--sb-radius` | **12px** | 按钮、输入、下拉、菜单、网格格 | 10px |
| `--sb-radius-lg` | **16px** | 卡片、弹窗、空态、统计块 | **刻意未变** |
| `--sb-radius-pill` | **999px** | 胶囊与圆 | 裸写 17 处 |

★ 两处刻意的判断，都写进了注释：

1. **卡片 16px 不动** —— 那是用户看得最熟的那个圆角；统一的是它上面与下面的两档。
2. **`50%` 仍然裸写，`999px` 不裸写**。`50%` 不是"圆角多大"，是"**做成圆**"——
   它与元素尺寸成比例，**没有第二个合理值**，令牌化它只是形式主义。
   而 `999px` 是**胶囊弧度**，那是个**具体的设计选择**（可以改成 12px 做成"很圆的矩形"）
   ⇒ 它必须有令牌，否则想调就得搜全仓（原先 5 个文件 17 处）。

判据：`tools/verify/verify-radius.mjs`（12 条）+ `verify-falsify-radius.mjs`（**9/9**）。

★★ **这一轮我自己造过一次不一致，值得写下来。**

把 akso-cloud 的圆角整体上移一档（`6/8/12` → `8/12/16`）时，我顺手把 **6 处**元件
从中间档提到了 16px，理由是"**它们的角色是卡片/面板**"。逐条对到本仓之后，
**只有 1 条成立**（`.site-list .site-card`，两端同名同档）；另外 5 处
（`.box-option` / `.import-panel` / `.batch-bar` / `.created-box` / `.dt-qr-wrap`）
本仓都是 **12px**。

⇒ 也就是说：**我一边在修"两端不一致"，一边造了 5 处新的不一致**，而且它不报错、
要并排看才认得出来（差 4px）。根因是**"角色是卡片"是我看名字猜的**，
而正确的判据是「**对到另一端那个同名规则用的哪一档**」——
**判断会漂，测量不会**。

于是补了一条跨仓判据 `akso-cloud/tools/verify_two_ends_roles.py`：
拿**两端同名**的选择器逐个比档位。它上线后**又抓到 3 处早就存在的**不一致
（`.ac-avatar` 16 vs 12；`.tabs` / `.tab` 圆角矩形 vs **胶囊**）——
那 3 处**不是我改出来的**，是原本就在那儿、靠肉眼发现不了的。

★★ 这一轮还补上了一条**元判据**：`verify-script-roster.mjs` ——
它管的是"**加脚本要同步 `tools/verify/README.md` 那张表**"这条约定本身。
理由是那张表**已经漏收过两次**（`verify-agents-budget.mjs` / `verify-boxsync.mjs`
在盘上跑了很久却从未进表），而那次是**靠人肉对账**发现的；
README 里甚至诚实写着"「脚本清单 vs 本表」的自动比对目前仍然没有"。
★ 它上线后**抓到三次**：第一次是它自己（新脚本自己没进表），后两次是本轮的
`verify-radius` / `verify-falsify-radius`。

★★ 两处**同一形状**的坑，两轮各踩了一次，合起来是一条纪律：

1. **生成物与唯一源**：`acct-grid.css` 是 `grid-style.ts` 的产物。
   直接改产物会被下次 `build` 抹掉，所以两份都要改（产物那份由 `build` 重新生成）。
2. **注入宿主页 Shadow DOM 的那份必须带兜底值**（字号与间距都是）——
   见上一节那条。

★ 还有一条：写"**还剩 N 处裸 px**"这类事后核对时，**必须用与"哪些该换"完全相同的判据**。
我第一版多筛了 `auto` 却**没筛"有没有 px"**，于是 `margin-left: auto` 被算成
"还剩 3 处裸 px"，脚本报了一次**假红** —— 而假红会让人去改**本来正确**的代码。

## 4.2.11（2026-10-13）

**盒子功能与云端对齐：账号页那排芯片只做筛选，盒子的增删改/禁用/关联站点搬进新的「盒子管理」页签。**

> 用户原话：「在账号处，就可以不需要编辑，更名和删除的功能了」
> 「将盒子功能的相关变更也更新到扩展上」

服务端（`akso-cloud`）同一天把盒子做成了**云端权威**并加了能力：`disabled` / `autoDisabled`、
`deletable` / `renameable` / `bindable`、**盒子关联站点**、默认盒锁死（名字是常量、改名 400）。
扩展这边此前是**自己一套**（本地 `ql:boxes` / `ql:defaultBox` / `ql:disabledBoxes`），
于是同一件事有两个来源。这一版把扩展改成"读云端的、写云端的"。

### 三个真缺陷（不是风格问题）

1. ★★ **「＋ 新建盒子」是纯本地的** —— 只 `boxes.push(name)` + 写 `ql:boxes`，
   协议里根本没有 `par.createBox`。而 2026-10-12 起云端名单是权威（对账会剪掉
   "云端没有、账号也没用"的记住项）⇒ 那个盒子在下一次 `loadBoxes()` 就被剪掉：
   **建好了，然后自己消失**，而两边都不报错。
   ⇒ 新增 `par.createBox` → `POST /api/boxes`（**先建盒、再关联站点**：两步分开是因为
   失败语义不同 —— 盒子建成了而关联失败时必须如实说出来，否则用户会再点一次、建出两个）。
2. ★★ **默认盒的改名入口还在** —— 而服务端从同一天起对它**回 400**。
   更坏的是扩展那条路是**本地**改 `ql:defaultBox`：它**看起来成功了**，
   而服务端仍叫「默认盒子」⇒ 上下行两个方向的默认盒翻译（等于默认盒名 ⇒ 空串）
   从此对不上，账号会被归到一个**字面量同名的新盒**里。
   ⇒ 入口按 `renameable` 关掉，`cloud-store.renameBox` 里再拦一层（UI 不是唯一调用方）。
3. ★★ **禁用态只在本地** —— 云端 `box.disabled` 从不读也不写 ⇒ 在网页上禁用的盒子，
   扩展轮盘照旧会切到它。⇒ 读写都走云端（`POST /api/boxes/toggle`），
   **本地那三个键降级为"云端状态的离线缓存"**。
   ★ 这个降级带来一个额外好处：轮盘那两处**各自直读 storage 的独立实现**
   （`ui/wheel/wheel.ts` 与 `content/wheel-overlay.ts`）**一行都不用改**就跟着变成了云端口径。

### 结构：与网页控制台一致

- 「并行账号」页那排 chips **只做筛选**（`全部 / 默认盒子 / 各盒子…`），
  行内操作与「＋ 新建盒子」全部撤掉；
- 新增第 5 个页签**「盒子管理」**：新建（可同时关联站点）/ 改名 / 禁用启用 / 删除 /
  关联站点·改绑·解除关联。**默认盒那一行只有一个「固定」标记**（服务端三个 `*able` 都是 false）；
- 盒子↔站点是**新的一个维度**，与"账号属于哪个站点"互相独立；
- **离线时不给操作按钮**：每个操作都要写到云端，离线时给了也点不动，
   而"点了没反应"会被读成"扩展坏了"。

### 门禁

- 契约改了一处（`par.boxes` 的载荷由"只有盒名"变成盒子对象数组）：SW 与 UI **同一次改**，
  `verify-deadprotocol` 复核每个 kind 都有对端；
- `verify-boxsync`（对账纯函数）**签名未动**、仍然全绿 —— 它管的是"哪些名字存在"，
  与标志位无关；三条反方向约束（离线不剪 / 账号在用的不剪 / 默认盒恒第一）原样保留；
- ★★ **顺手修掉三个"跑了个寂寞"的浏览器回归**：`verify-boxmgmt` / `verify-defbox` / `verify-v310`
  从 **v3.18（2026-10-09）本地数据源废除起就跑不动了** —— 它们靠 `par.create` 造账号，
  而账号现在只存在于云端 ⇒ 那几条 create 失败，脚本崩在下一行的 `acc.id` 上。
  **崩溃的形状看起来像"这次改动弄坏了它"**，而它与改动无关。
  ⇒ `boxmgmt` / `defbox` 重写成**双段式**（结构段永远跑、不需要会话；流程段要
  `AKSO_BOX_LIVE=1` 才碰真实云端数据），`v310` 加了明确的 SKIP 闸门。
  ★ 另：`verify-defbox` 的 D1 原本断言"默认盒**可以**改名"——**判据换向**
  （功能被取消时判据必须换向，否则它会继续为绿、守着一个不存在的东西）。
- 死样式一起删（`.chip-add` / `.chip-act`）：留着它比死代码更坏 ——
  下一个读代码的人会以为那个功能还在。

## 4.2.10（2026-10-12）

**「有账号的站点不能删除」—— 用户补的那条不变式，暴露出我上一版造的洞。**

> 用户原话（补了第二遍，第一次漏了后半句）：
> 「在站点管理中，应该不能够删除有账号数据的站点。（有数据的站点不能删除）。
>   一定要确保，**账号中心中涉及的站点，一定要在站点管理中存在**。」

### 我上一版的洞：做到了"不删云端"，却**把那一行藏掉了**

v4.2.9 的行为是：有账号时**不删云端记录**，但仍然 `hideHost(host)`。
⇒ 那一行从站点管理里**消失**，而账号中心还引用着它
⇒ **恰好破坏了用户要的那条不变式**：账号引用的站点在站点管理里看不到，
于是用户既看不见它，也无法在界面上理解"为什么账号还在"。

★ 两层要求被我当成了**一层**：
| 要求 | 我上一版 |
|---|---|
| ① 不能删（不动云端记录） | ✅ 做到了 |
| ② **那一行必须还在** | ❌ **漏了** |

⇒ 修：**有账号时什么都不做**（不撤销授权、不隐藏、不删云端）——那一行留在原处。
`revokeHost` 里那个 `opts.deleteCloudRecord` 参数也随之**删掉**：它现在只有一个取值，
而"只有一个取值的可选参数"是**假的灵活性**（读代码的人会以为存在另一条路径）。

★ 弹窗说清了**下一步**：列出还有几个账号、解释为什么不能删（账号绑定在站点上）、
并直接给出"现在去「并行账号」吗"的一跳 —— 而不是只说"不能删"。

### 判据：`tmp/verify-delete-site.mjs` 扩到 **33/33**，并**复现了完整用户流程**

| 组 | 断言 |
|---|---|
| **B** | 有账号时点「删除」⇒ **那一行留在原处**、账号数仍是 2、**不发** DELETE、卡片没变成「已停用」 |
| C | 刷新后它仍在（数据没被半删掉） |
| **E** | 删掉账号 ⇒ 站点**变得可删** ⇒ 删掉后**云端也被删**（★ 证明"禁删"不是死路） |

★★ **这一组判据自己出过三次错**，每一次都差点让我去改对的产品代码：

1. **顺序错位**：第一版把"不能删"那组放在**删账号之后** ⇒ 那时账号数是 0 ⇒
   走的是"可删"分支 ⇒ **真正的"有账号禁删"逻辑一次都没被测到**（判据空转）。
2. **选择器错**：账号列表的容器是 `#browser-list`，我写成 `#account-list`
   ⇒ "点了 0 个删除按钮"，而那个 0 被我读成了产品缺陷。
3. **mock 缺写入**：mock 没实现 `DELETE /api/accounts/{id}` ⇒ 界面上删了账号、
   服务端没变 ⇒ 前置条件不成立。**这是第三次踩"mock 必须实现被测流程真正会调用的写入"。**
4. 另外 **G4 一度过宽**：第一版断言"整轮一个 alert 都不能有"，
   而实测出现的那条 `注意：云端同时删掉了该站点下的 2 个账号` 是**该保留**的
   ⇒ 现在只禁用户点名的那一类（"未能回收"），并**显式放行**级联提示。

★ 其余 13 个静态门禁 + 8 套行为判据全绿。

## 4.2.9（2026-10-12）

**四条反馈。三条是真缺陷（其中两条是"看起来能用"的坏），一条我**没能解决**并如实说明。**

> 用户四条原话：
> ①「扩展中更改站点名时，点击保存和取消都没有任何反馈，怀疑功能失效。」
> ②「在扩展的站点管理中，仍然在显示云端域名。」
> ③「在添加站点时，没有弹出授权弹窗。」
> ④「数据同步问题，在扩展中删除站点，云端的站点数据仍然不会被删除。」

### ① 改名「取消」是坏的 —— **只有取消坏，保存是好的**

`beginRename` 的取消/还原路径只 `loadSites()`，而**取消时名字没变** ⇒ `sitesKey` 不变
⇒ `renderSites` **根本不执行** ⇒ 输入框与「保存 / 取消」**永远留在卡片上**。

★ 对照：**保存**那条路径是对的（`renameSiteRow` 里有 `lastSitesKey = ''`）——
所以"保存能用"这件事**发现不了它**，必须**点取消**才能测出来。
⇒ 两条路径现在用**同一个机制**退出编辑态（让缓存键失效，走唯一的渲染路径）。

### ② 云端域名仍显示 —— 比对**漏了端口这一维**

云端地址是 `https://<host>:8443`，而 Chrome 给站点的授权模式**不带端口**：

| 来源 | 值 |
|---|---|
| `new URL(cloudBaseUrl).host` | `<host>:8443` ← 带端口 |
| `originToHost(<那条授权模式>)` | `<host>` ← 不带 |

⇒ 两边**永不相等** ⇒ `isCloudHost()` **永远返回 false** ⇒ 云端域名照旧显示。
⇒ 修：两边都剥端口再比（本地 `hostNoPort`，**刻意不从 `background/core/tab-rules.ts`
import** —— `ui/` 不 import background 是本仓有意的分层）。

### ③ 添加站点仍不弹授权窗 —— 这次给了一条**能真正做完**的路

v4.2.7 修掉了"手势被 `await` 吃掉"，但**仍然不弹窗**。据 PITFALLS #44 的实验，
最可能是：内容脚本声明了全站匹配 ⇒ Chrome 认为该 host **已被覆盖** ⇒
请求一个已被覆盖的 host 时**不弹窗、直接 resolve**。

⇒ 现在**先 `contains()` 探一次**：
· 已覆盖 ⇒ **不请求**，直接当作已授权往下走（"手动添加站点后它就能用"这个诉求在两种
  情况下都成立，而不是只在弹窗那条路径上成立）；
· 未覆盖 ⇒ 才发请求。
★ 若都没成，则给一条**用户已经验证可行**的路：把要填的模式**复制到剪贴板** +
一键打开本扩展的设置页，让用户手动「添加新网页」。
★ **根因仍未证实**，状态与 #45 一样保留为"未证实"。

### ④ 删除站点云端不删 —— 两个成因，**都不是我先前猜的那个**

我先前怀疑"云端 host 带端口、UI 传来的不带端口 ⇒ 精确匹配失败"。**实测不成立**：
`hostOfUrl` 保留端口，而**站点列表的键也来自同一个 `hostOfUrl`** ⇒ 本来就是同一个字符串。
⇒ 我为那个猜想写的"剥端口回落"**没有任何判据能变红**，**已删除**
（本仓对无判据防御的态度见 PITFALLS #30）。

真正的原因是另外两条，都已修：
1. **v4.2.7 修的**：`needsGrant` 那一态只 `hideHost` 就 `continue`，**根本走不到删云端的代码**
   —— 而"新加的站点"多半正是"零账号 + 未授权"（判据 E3 抓到）。
2. **v4.2.9 修的**：站点列表把**云端自己**那条记录也算了进来（`isCloudHost` 漏了端口维）。

### 判据

| 套件 | 结果 | 本轮新增 |
|---|---|---|
| `tmp/verify-sitename-ui.mjs` | **36/36** | **K 组**：点「更改名称」进编辑态 → 点「取消」/ 按 Esc **必须退出**（K2/K4）。★ 反证过：拿掉 `lastSitesKey` 失效 ⇒ K2 当场红，症状与用户截图一致（输入框留着、按钮还是保存/取消） |
| `tmp/verify-twotier.mjs` | **28/28** | B7b 加固成 5 条：带端口 / **不带端口的主机名**都必须不出现；★ 并加了**反方向**一条（平台站点 `127.0.0.1` **必须保留** —— 过度过滤同样是缺陷） |
| `tmp/verify-delete-site.mjs` | **26/26** | **H 组**：host 含端口的云端记录也必须删得掉（E3 之外再钉一条路径） |

★ 其余 13 个静态门禁 + 6 套行为判据全绿。

### ★★ 三个"判据自己出问题"的记录（本轮真正的收获）

1. **台架自己制造了一个生产里不存在的碰撞。** 两个台架都把**云端与平台站点设成同一个
   主机名**（`127.0.0.1:8443` vs `127.0.0.1`）⇒ 剥端口之后两者相等 ⇒ **平台站点被当成
   云端域名过滤掉**，于是 D2 从 3 行掉到 2 行、D7 报"不符"。
   ⇒ 修的是**台架**（云端用 `localhost`、平台用 `127.0.0.1`，更贴近生产），
   而不是放宽产品逻辑。**"台架伪装的缺陷"本轮出现了三次。**
2. **反证时发现一处假绿**：把 `deleteSiteOnCloud` 的回落删掉，H3 **照样绿** ——
   因为原来的样本（`granted.example`）是精确匹配的 host，**那一支从来没被走到**。
   ⇒ 这直接导致我判定"那段回落没有判据"，并把它删掉。
3. **我的结构体检器报了一次假红**（`depth=1`），差点让我去改一个**语法正确、能跑通**的文件。
   根因：它把模板串**整段跳过**（含 `${}` 表达式）⇒ 表达式里的花括号全被吃掉。
   ⇒ 修的是体检器。**假红会让人去改对的代码**，这条判据记在 #43 补记里。

## 4.2.8（2026-10-12）

**不再弹「授权未能回收」的提示** —— 那个框不改变任何结果，只让人重读已知的事。

> 用户原话：「可以，你别再弹"未能回收"的提示了。」

### 去掉它是对的，不只是"少一次点击"

1. **它不改变结果** —— 用户看完点确定，权限照样还在。它唯一的"作用"是让人重读一遍
   他已经知道的事（而上一轮正是**他自己**在 `chrome://extensions` 里发现的）。
2. ★ **它出现在每一次删除上** —— 于是"删除"这个动作长期带着一个吓人的框，
   用户会开始**避免用它**。这是规则 27 的同类：**噪音会让功能被绕开**。
3. **它的信息是可自查的** —— 站点卡片上就写着「已停用」，权限现状随时能在
   `chrome://extensions` 看到。可自查的事不该用模态框拦人。

⇒ 现在：**功能照做**（进停用名单，改头规则立刻不再对它生效）、
**痕迹留到通道**（`log.warn`，进诊断包）、**不打断用户**。

★ 留痕**不能省**：否则"删了但权限还在"变成静默事实，而它是排障时要看的。

★ 顺带记一个我自己的错：第一版我在 UI 里顺手写了 `diag(...)` —— 那是 background 的函数
（`parallel-session.ts` 里的环形埋点），UI 上下文没有它，`tsc` 直接报
`Cannot find name 'diag'`。UI 的日志经 `shared/log.ts` 进 `appLogs`，诊断包里同样看得到。

### `revokeHost` 里**保留**的两个 alert（都不属于用户抱怨的那类）

| 场景 | 为什么保留 |
|---|---|
| 云端记录**没删掉**（`offline`） | 这是**本机删了、云端还在** —— 不说的话用户换台电脑会看到它又出现，而那时他无从知道原因 |
| 云端**级联删掉了账号** | 级联删除是静默的。服务端特意把它作为返回值给出来（它的注释写明"必须如实告诉调用方"），这里必须转达 |

★ 两者都**罕见**，且都是"不说用户就会困惑"的信息 —— 与"每次都弹、且不改变结果"不同。

### 判据：`tmp/verify-delete-site.mjs` 扩到 **21/21**（新增 G 组）

"不弹窗"这件事有**两种破法**，所以两层都要钉：

| 断言 | 钉什么 |
|---|---|
| G1 | 锚点没漂（自证前提：取到的函数体有 4704 字符） |
| **G2** | **静态**：源码里"授权未能回收"不再用 `alert`（防**以后有人加回来**） |
| G3 | 那条失败**仍然留痕**（`log.warn` + 文案还在）—— 防"为了不弹而顺手删掉留痕" |
| **G4** | **运行时**：整轮删除操作里**没有** `alert`（只允许用户自己点的 `confirm`） |

★ 其余 13 个静态门禁 + 9 套行为判据全绿。

## 4.2.7（2026-10-12）

**三条反馈：① 添加站点应直接授权（根因是手势被 `await` 吃掉）② 删除站点要同步删云端 ③
删除后浏览器层授权残留（**Chrome 的限制，如实说明**）。**

> 用户三条原话：
> ①「正常添加站点时，站点默认是未授权状态，我认为，既然手动添加了站点，就应该直接授权。」
> ②「当我在扩展中添加了一个站点时，云端也会同步增加一个站点，但是当我删除一个站点时，
>    云端不会删除站点。」
> ③「虽然在扩展的管理页看起来是删除了，但是在扩展的设置处，站点依然存在，且当我删除站点时，
>    也会弹出无法根除的提示。此时需要我在浏览器的扩展管理处，手动点击移除，才能彻底移除
>    一个站点的授权。」

### ① ★★ 根因：`permissions.request` 之前有一个 `await`，手势被吃掉了

用户答"**根本没弹窗**"。读代码发现：表单提交里先 `await writeSchemeHint(...)`，
**然后**才发 `permissions.request` —— 而紧挨着的注释写着"必须在用户手势里最先发起"。
**注释是对的，代码没做到。** 一次 `await` 之后用户手势就没了，`request` 在扩展页里
**静默失败**（不弹窗、不抛错、返回 false，被 `catch(() => false)` 变成一个普通的 `false`，
与"用户点了取消"不可分）⇒ 用户看到的现象正是"添加成功了，但站点是未授权"。

⇒ 修：**先同步发起 `request`（拿住 promise），再 await**；并且**不只信返回值** ——
再 `contains()` 实查一次确认授权真的生效，不生效就明确报出来（而不是静默变成"缺授权"）。

### ② 删除站点现在会同步删云端那条记录

云端 `DELETE /api/sites/{id}` 早就存在（akso-cloud `sites.py:181`），缺的是扩展这边没调。
⇒ 补上 `cloudStore.deleteSite()` + `par.deleteSite` 消息 + SW 处理 + UI 接线。

★ **服务端那条 DELETE 会级联删掉该站点下的所有账号** ⇒ 刻意做成"看账号数决定"：
| 情况 | 本机 | 云端 |
|---|---|---|
| 还有账号 | 删（撤销授权 + 落标记） | **保留**，并在确认框里说清"请先删账号" |
| 零账号 | 删 | **一起删** |

★ 返回值做成**三态**而不是布尔：`deleted`（云端也干净了）/ `missing`（云端本来就没有）/
`offline`（**本机删了、云端还在** —— 这一条必须说，否则换台电脑它又出现）。
服务端回报的 `accountsDeleted` 也如实转达（级联删除是静默的）。

### ③ 浏览器层授权残留：**这是 Chrome 的限制，不是扩展能修的**

用户实测并给出了证据：`chrome://extensions` → 详情 →「网站访问权限」里那个站点仍在，
**手动点「移除」才能彻底去掉**；而扩展调用 `permissions.remove()` 得到
`You cannot remove required permissions`。

★ **我试图用实验确定"为什么算必需"，但两次都拿不到授权**（headless 里
`permissions.request` 不落定，而 Chrome 也**不会**自动授予 manifest 里声明的可选权限
—— 我一度以为会，被实验否掉了）。⇒ **根因我仍未证实**，已如实记在 `docs/PITFALLS.md` #45，
**没有**把它写成结论。
★ 能确证的只有：**扩展侧回收不掉、Chrome 侧手动能移除**。所以文案改成
"请在 `chrome://extensions` 里移除"这条**用户已经验证可行**的路径，
而不是继续承诺"代码会帮你回收"。

### 判据

`tmp/verify-delete-site.mjs` 扩到 **17/17**，其中本轮新增：
| 断言 | 抓到了什么 |
|---|---|
| **E3** 零账号站点删除时**发出** `DELETE /api/sites/{id}` | ★ **抓到我自己的一个真缺口**：`needsGrant` 那一态原来只 `hideHost` 就 `continue`，**根本走不到删云端的代码** —— 而"新加的站点"多半正是"零账号 + 未授权"，即用户报的主要场景 |
| **C3** 还有账号时**不**删云端记录 | 防止将来有人改成无条件删 —— 那会**静默删掉用户的账号** |
| E0 | 自证前提（那个站点确实是零账号，否则 E3 测的不是那条路径） |

★ 其余 13 个静态门禁 + 9 套行为判据全绿。

### ★★ 本轮修的一个**判据自身的缺陷**（`verify-defectfix`）

给 `revokeHost` 加对象参数后，H 组两条断言报"不符" —— **而代码是对的**。
根因：`functionBody()` 辅助函数取的是"锚点之后的第一个 `{`"，而那个 `{` 落在了
**参数的类型注解** `{ deleteCloudRecord?: boolean }` 上 ⇒ 取到的"函数体"只有 89 个字符。
⇒ 改为**先配平圆括号跳过参数表**，再找体的 `{`。
★ 这类假红最坏的后果是**判据被人为放宽**（规则 17 的同类），所以修的是辅助函数而不是断言。

## 4.2.6（2026-10-12）

**「删除」现在真的会删掉那一行** —— 并修掉两个我上一版留下的坑（单向陷阱 + 死参数）。

> 用户纠正我的方向，原话：
> 「你的方向有偏差，我要的不是取消授权，而是删除，例如站点 tonbridge-config.aksoegmp.com，
>   假设我有一个账号是用的是该站点，我也授权了该站点，现在我那个账号了，我现在删除了那个账号，
>   但是该站点仍然在授权列表里面，这就很不合理。当然，也存在个别情况，当第一次添加该站点时，
>   是没有创建账号的，需要注意这种特殊情况。」

### ① 为什么"删了账号它还在"是**必然**的（不是 bug，但体验不合理）

站点列表由**三个来源的并集**构成：有浏览器授权的 + 被停用的 + **被云端站点记录或本地账号引用的**。
账号删了、云端记录也没了，但**浏览器授权还照着** ⇒ 它当然还在。

⇒ 所以"删除站点"必须把**这一行的所有来源都去掉**。`revokeHost` 结尾现在会落一个
**"已删除"标记**（`ql:hiddenHosts`），并且 `renderSites` 从 `referenced` 里排除它 ——
**这才让"删除"名副其实**（v4.2.4 我把文案改成「取消授权」是因为当时它只做得到那一步；
用户指出要的是删除，于是补上了这一步，文案回到「删除」）。

### ② ★★ 我自查发现的真缺陷：**`hiddenHosts` 只加不减 ⇒ 删除是单向陷阱**

`hideHost` 只 `add`，而 `renderSites` 会跳过名单里的 host
⇒ **删掉一个站点之后，即使重新授权，它也永远不会再出现**。

★ 而用户点出的那个边界情况（"第一次添加该站点时，是没有创建账号的"）**正走这条路**：
先授权、后建账号 —— 如果先删过一次，这条路就被自己堵死了。

⇒ 新增 `unhideHost()`，**凡"授权成功"的地方都解封**（两处：站点管理表单提交、
卡片上的「授权」按钮）。反过来：**只有"用户显式删除"才写这个名单**。

### ③ 我一度想加一个**没人读的参数**，自己删掉了

我本来给 `hideHost` 加了 `opts: { silent?: boolean }`，想表达"`revokeHost` 调它时不该再弹窗" ——
写完后发现**没有任何地方会读它**（`revokeHost` 那条路径本来就不弹窗，它只在**撤销失败**时弹）。
⇒ 删掉。**一个"存了但没人读"的参数正是本仓记过的那类假接口**
（`docs/PITFALLS.md` #30："接口摆在那里 ≠ 它被接上了"）—— **没用的参数比没有参数更坏**，
它会让下一个读代码的人以为存在一条静默通路。

### 删除的三种状态现在都给「删除」，且都保证"这一行消失"

| 状态 | 按钮 | 动作 |
|---|---|---|
| 有授权（正常） | **删除** | 撤销授权 + 落删除标记 |
| 有授权但被停用 | 恢复使用 | 解除停用（另一个动作，不混在一个按钮上） |
| **没有授权**（含零账号） | **删除** | 只落删除标记（没有权限可撤） |

★ 删除**不看账号数量** —— 零账号的站点走同一条路径（用户点出的边界情况）。

### 判据：`tmp/verify-delete-site.mjs`（新增，**14/14**）

把用户的场景**逐步复现**，每一步都断言：

| 组 | 断言 |
|---|---|
| A | 站点的两种态都在（已授权 / 缺授权） |
| B | 删掉账号后站点行仍在（这是"必然"，也是用户觉得不合理的那一点） |
| C | **删掉站点 ⇒ 这一行真的消失** |
| D | **刷新后不复活**（"删了没用"的第二种成因） |
| E | **零账号**的站点也能删（边界情况） |
| F | **重新授权 ⇒ 解封并回到列表**（证明删除不是单向陷阱） |

★ 其余 12 个静态门禁 + 8 套行为判据全绿（`verify-site-grant` 12/12、`verify-sitename-ui` 32/32、
`verify-twotier` 26/26、popup 16/16、结构契约 13/13 …）。

### ★★ 写这条判据时踩的坑（都是"台架伪装成产品 bug"，连踩两次）

1. **漏了给 mock 云端 host 授权** ⇒ 所有云端消息返回 `ok:false`，
   理由写得很清楚："扩展尚未获得 `https://127.0.0.1:8443` 的访问授权"。
   **那不是产品缺陷，是台架少了一步** —— 真机上这条授权由设备流里的
   `permissions.request` 拿到，而我在台架上直接注入 `ql:auth` 绕过了它。
   ⇒ **台架绕过了真机的哪一步，就必须在台架上把那一步补回来。** 我为此白跑了两轮。
2. **mock 服务端只读** ⇒ "重新添加"之后云端仍然没有那条站点记录，站点行自然回不来，
   而那个失败看起来像"我的解封逻辑有问题"。第一版我还把 F 组写成只断言"没把页面搞坏"
   —— 那种弱断言**证明不了"能回来"**，而"能回来"恰恰是真缺陷所在。
   ⇒ **mock 必须实现被测流程真正会调用的那部分写入。**

★ 另外：`chrome.permissions.request` 在 headless 里**不落定**，会让"授权成功后有没有解封"
这件事测不出来 ⇒ 给 `request` 打桩（记录 origins + 返回 true，断言后还原），
这样测的才是**产品逻辑本身**而不是"headless 手势能不能过"。

## 4.2.5（2026-10-12）

**第 5 项（去掉 manifest 的通配声明）经实测**推翻前提**，决定不做** —— 并记下这次误判。

> 我此前断言：`<all_urls>` 是 `optional_host_permissions: ["*://*/*"]` 那条声明让
> Chrome 把"所有网站"当成可选项、由用户勾出来的。
> ⇒ **这个因果是错的。** 我用真台架做了对照实验（三个变体，逐个读
> `chrome.permissions.getAll()`），结果是：

| 变体 | `content_scripts.matches` | `optional_host_permissions` | `getAll().origins` |
|---|---|---|---|
| A 现状 | `<all_urls>` | `["*://*/*"]` | `["<all_urls>"]` |
| **B 收窄内容脚本** | `https://narrow.example/*` | `["*://*/*"]` | **`["https://narrow.example/*"]`** |
| C 只留可选通配 | `<all_urls>` | `["*://*/*"]` | `["<all_urls>"]` |

⇒ **`<all_urls>` 是 `content_scripts[].matches` 派生出来的**，与那条 optional 声明**无关**：
只有收窄内容脚本才让它消失；去掉 optional 声明**毫无影响**（B 是唯一改了而结果变了的变体）。

### 因此本轮**不做**第 5 项，`manifest.json` 保持原样

理由有两条，都必须说清：

1. **做了没有效果** —— 它解决不了 `<all_urls>`，也解决不了用户报的"删站点弹框"。
   用户那个问题的真因是另外两处（见 4.2.4）：**云端域名混进站点管理** ＋ **「授权」按钮是死代码**。
2. **它动的是权限面** —— 为一个没有效果的改动去改权限声明，是净负收益。

★ 而 `<all_urls>` **在本扩展里是必需的**：内容脚本要注入用户访问的**每一个页面**
（浮动翻译图标、`Alt+T`、自动填表都靠它）。要让它消失就得放弃"任意网页都能翻译"，
那是产品决策，不是清理项。

### ★ 一条**未验证**的事，如实记录

在 `<all_urls>` 存在时，`chrome.permissions.remove({origins:[具体 host]})` 能否**单独移除**某个 host ——
本台架**判定不了**：headless 里 `request` 在那种状态下不落定，拿不到"可移除"的前提。
⇒ 已记「**未验证**」，**没有**把它写成通过。
间接证据（用户提供的日志）：`standard-val` 曾出现在 `getAll()` 里、后来又消失 ⇒ 看起来能移除。

### 判据与产物

| 判据 | 结果 |
|---|---|
| `tmp/probe-allurls-source.mjs` —— 三变体对照，**B 是唯一让 `<all_urls>` 消失的** | 结论明确 |
| `tmp/probe-remove-under-allurls.mjs` —— 如实报「无法判定」（未验证） | 前提不成立 |
| `tmp/verify-injection-no-optional.mjs` —— 内容脚本仍注入普通网页（`__QL_SHIELD_INSTALLED__` 存在） | ✔ |
| 其余静态门禁 + 行为判据 | 全绿（`verify-load` 20/20 等） |

★ 教训记入 `docs/PITFALLS.md` **#44**：**"某个宽泛权限是从哪来的"必须做对照实验，
不能靠读 manifest 推断。** 我读 manifest 得出的结论**看起来完全合理**（有通配声明 +
有通配授权，因果显然），而它是错的 —— 代价是差点按错的原因去改权限面。
另一条同样值钱：**Chrome 会把"内容脚本匹配范围"报告成宿主权限**，
所以"权限清单"与"扩展要访问什么"**不是一回事**。

## 4.2.4（2026-10-12）

**「授权」按钮是死代码 + 云端服务域名混进了站点管理 + 按钮说了它做不到的事。**

> 用户第三轮反馈，原话：
> ①「点击删除后，仅仅是显示取消授权」
> ②「我也没有发现你增加了一键授权的动作」
> ③「当从云端同步账号时，站点并不会直接同步过来，但是账号数据中存储得有站点数据，
>    所以要打开没有授权过的账号时，才会弹窗授权，才会增加到站点管理。若账号数据压根
>    都没有这个站点，但是有陌生站点在站点管理中无法删除的话，我认为这是很滑稽的事」

### ① ★★ 「授权」按钮**从未渲染过**（上一版是死代码）

上一版加的 `needsGrant` → 「授权」按钮，条件是这个站点**不在停用名单、也没有浏览器授权**。
而渲染循环遍历的是 `[...hosts, ...blocked]` —— **"缺授权"的站点两个都不在**（`hosts` 只收
有浏览器授权的、`blocked` 只收被停用的）⇒ **那一态永远到不了**，按钮等于没写。

⇒ 数据源补齐为三个：**有授权的 + 被停用的 + 有云端站点记录或本地账号引用的**。

★★ 这正是用户第 ③ 条描述的场景：**云端同步下来的账号引用了某个站点，而那个站点从没在
本机授权过**。补齐之后那些站点会出现在列表里，并带一个能真正发起 `permissions.request`
的「授权」按钮 —— 用户不必再"靠打开账号碰运气触发浏览器弹窗"。

### ② 云端服务自己的域名混进了「站点管理」

`grantedHosts` 是直接映射浏览器权限清单来的，而扩展为**访问云端 API** 申请过云端那条
origin（`CLOUD_ORIGIN_PATTERN`）⇒ **云端自己的域名进了站点管理**，成了一张"没有账号可加、
又删不掉也不该删"的卡片（删了扩展就登不上云端账号库了）。用户说"很滑稽"，判断是对的。

⇒ 新增 `isCloudHost()`：**与云端服务同源的 host 一律不算"并行账号的站点"**，
在站点卡片与「添加账号」的站点下拉**两处**都过滤掉。

★ 附带修掉一个更实际的问题：**它原来还会出现在「添加账号」的站点下拉里** ——
用户可能真把某个平台账号建到云端域名上，而那永远不会工作。

★ 依赖顺序写进了注释与判据：`isCloudHost` 读 `cloudBaseUrl`，而它由 `loadCloudState()` 填；
`refreshAll()` 里那个调用**排在 `loadSites()` 之前**是**功能前提**（调换后过滤静默失效）。

### ③ 按钮文案改回「取消授权」（承诺与效果一致）

用户那句"**仅仅是**显示取消授权"点出了真问题：**按钮承诺"删除"，做到的却是"取消授权"**，
于是用户期待列表里少一行、而实际只是它变成"已停用"。

⇒ 文案改成「**取消授权**」—— 那是这个动作**唯一诚实的名字**：站点记录在云端，
扩展**删不掉**它；扩展能做的只有"撤销浏览器授权 + 本地停用鉴权改写"。
"我就是不想再看到这一行"这个诉求由「不再显示」承接（`needsGrant` 分支）。

### 判据

| 判据 | 结果 |
|---|---|
| `tmp/verify-site-grant.mjs`（新增）—— 专门造出"有云端记录但浏览器层没授权"这一态：卡片出现 / 徽标「缺授权」/ **有「授权」按钮** / 不给「恢复使用」/ 给「不再显示」/ 点它真的发起 `permissions.request` 且只要该 host | **12/12** |
| `tmp/verify-twotier.mjs` 新增 B7b —— 云端 host 不出现在站点卡片、站点下拉、任何站点类节点 | **26/26** |
| `tmp/verify-sitename-ui.mjs` D5 跟随文案改为「取消授权」 | **32/32** |
| `verify-defectfix` G/H 组 + `verify-falsify-permgates`（11/11 反证） | OK |
| 其余静态门禁 | 全绿 |

★ **写这轮的判据时抓到两件我自己的错**：
1. 第一版 `verify-twotier.mjs` 的 B7b 用 `page.innerText.includes('127.0.0.1')` 判
   "页面里不出现云端域名" —— 而台架里**合法的平台站点恰好也叫 `127.0.0.1`**（云端是
   `127.0.0.1:8443`，两者本来就不同）⇒ **假红**。改成只比站点类节点的文本。
2. B7b 为了让卡片渲染而切到了「站点管理」面板，把后面的 B8（断言"初始只显示第一个面板"）
   带红了 ⇒ 判据之间会**互相污染状态**，必须先切回去。
3. 又一次在注释里写了带通配的 origin ⇒ `verify-css-vars` 的块注释配平**当场报红**
   （33/34）—— 上一轮刚立起来的判据这次真的拦住了一次（**第七次**踩同一个坑，
   但这次没进产物）。

## 4.2.3（2026-10-12）

**修"浏览器里授权了、卡片却说未授权"** —— 授权健康缓存没有任何人监听浏览器侧的变化。

> 用户实测反馈：「当用户新登录进扩展时，站点授权是不会显示站点的，只有使用快捷登录了，
> 浏览器才弹出来是否需要授权的提示，授权过后页面能够正常快捷打开…… 但是在账号管理页的
> 卡片上，该站点下的账号仍然显示未授权已暂停。」
> 用户随后提供了控制台输出作为证据：`getAll()` 里**确实有**该 host 的授权，而卡片仍显示未授权。

### ① 根因：`enforcement` 缓存只被"自己人"清

「未授权 · 已暂停」读的是一个**内存缓存**：

```ts
// parallel-session.ts:123
const cached = enforcement.get(host);
if (cached !== undefined) return cached;   // ← 一旦缓存了 false，就再也不查
```

而清它的原来**只有两处**：SW 冷启（`restore()` 里的 `clear()`）与 UI 主动发 `par.grantChanged`。
**用户在浏览器里授权走的是"快捷登录时 Chrome 自己弹的窗"，不经过扩展 UI 的
`permissions.request`** ⇒ 不发那条消息 ⇒ 缓存里那个 `false` 永远留着。

⇒ 修：监听 `chrome.permissions.onAdded` / `onRemoved`，两者都
**清缓存 + `parallelSession.restore()`**。

★ 为什么**必须**同时调 `restore()`：清缓存只让**显示**变对；而**已装上的 DNR 改头规则**
仍留在会话里 —— 收回授权后那意味着"没权限了却还在改写鉴权头"。`restore()` 是唯一会按
`isEnforceable` 重新门控规则与 token/Cookie 快照的地方。**只清缓存是半个修复，而它看起来完全正常。**

### ② 「缺授权」与「已停用」必须分开（原来是合成一句话）

原来一个 `isBlocked` 把两种原因合成「已暂停」，于是用户**看不出该点哪个按钮**。现在：

| 状态 | 含义 | 动作 |
|---|---|---|
| `paused` | 有授权，但在 Akso Pass 里停用过 | 「恢复使用」 |
| `needsGrant` | 不在停用名单，**浏览器层就是没授权** | 「**授权**」（原来没有任何入口） |
| 正常 | —— | 「更改名称 / 删除」 |

★ **新增「授权」按钮**：用户报的循环依赖是"站点没账号 ⇒ 站点管理里看不到它 ⇒ 只能等
快捷登录时那次弹窗"，而那次一旦被忽略就**再也回不到授权**。这个按钮打破它。
授权请求仍然排在用户手势里**最先**发起（AGENTS §2）。

★ 新增 `ql:hiddenHosts`（**与 `ql:blockedHosts` 刻意分开**）：隐藏一个"从未授权过"的站点
不该顺带给它写上"已停用"—— 那会让它将来被重新授权时冒出一个**看不懂的提示**。
两个不同的意图共用一个存储位就会互相冒充（`docs/PITFALLS.md` #30 的同族）。

### ③ 残留判定不再被"扩展自己的声明"弄真

```ts
// 改前（parallel.ts revokeHost）
origins.filter((o) => originToHost(o) === displayHost || o.includes('*://*/*'))
```

那个通配项**正是 manifest 里 `optional_host_permissions` 的声明本身** ——
它**恒定出现**在 `getAll().origins` 里（`originToHost` 对它是 `null`，所以前半永远匹配不上、
后半却总是为真）⇒ **判据恒真** ⇒ **删任何站点都判"未能回收"并弹框**。

⇒ 现在只问"**这个 host** 是否仍被覆盖"，并**单独识别 `<all_urls>`**（用户手动选中
"在所有网站上"会得到它）—— 那是**另一件事**，必须如实说明，不能和"回收失败"混成一句。

### ④ `isEnforceable` 的通配分支

它**本来就把停用名单排在通配分支之前**（`L149` 先查 `blockedHosts`），所以顺序是对的。
本轮把它写进判据钉住（`verify-defectfix` H 组），防止将来有人调整顺序时把它弄反。

### 判据

| 判据 | 结果 |
|---|---|
| `verify-defectfix` 新增 **G 组**（两条监听 + 清缓存 + `restore()` + 失败留痕）与 **H 组**（残留判定不得恒真 + 按 host 归属 + 识别宽泛授权） | **OK** |
| `tools/verify/verify-falsify-permgates.mjs`（新增，已入库）—— 四条注入各自如期变红 | **11/11** |
| `tmp/falsify-comment-balance.mjs` —— 删掉注释开头标记 ⇒ 块注释配平判据红 + `tsc` 也红 | **6/6** |
| 其余 13 个静态门禁 + 6 个行为判据 | 全绿 |

### ★★ 本轮最值得记的一件事：**我自己的判据先假绿，后假红**

`verify-css-vars` 的"块注释配平"是上一轮新加的，而它在**这一轮连续暴露三个问题**：

1. **假绿**：我在 `parallel.ts` 写注释时又丢了一个注释开头标记（**第六次**），
   `tsc` 报了 **10 个错**，而这条判据**报 34/34 全绿**。根因：本仓 JSDoc 大量用**反引号**
   标行内代码，而扫描器在**注释内部**也把反引号当模板串起点 ⇒
   `` `ui/**` `` 里的注释开始标记被当成真注释（深度虚增）、通配 URL 模式的结尾被当成
   注释结束（深度虚减）—— **两种错互相抵消**，最终凑巧回到 0。
2. **假红**：改成"注释内部不认引号"后，3 个文件被误报。查下来是**它们自己写的注释**
   里含带通配的 URL 字面量（`service-worker.ts` 两处、`parallel-store.ts` 一处）。
   ⇒ 那些是**该改的注释**，不是判据该退让的地方。
3. **又一次假绿（反证的注入本身失效）**：我第一次反证用
   `indexOf('/**\n   * 站点清单')`，返回 **-1**，而 `slice(-1+2)` = `slice(1)`
   —— **悄悄删掉了文件第一个字符**，"注入"等于没发生，而我把"没红"读成了判据假绿。

⇒ 三条都已处置：扫描器改为"注释里一切都是文本"、注释里的通配字面量改成文字描述、
反证脚本增加"**注入必须自证**"（锚点找到 + 内容真的变了）。

## 4.2.2（2026-10-12）

**账号中心两级导航栏 + 站点卡片 + 未登录遮罩；弹窗收窄为纯启动器。**

> 用户第五轮 5 条要求。其中 **③④ 是结构性改动**（不是加功能），所以单开一个版本号 ——
> 把"重排了页面骨架"混在小版本里，会让"升级后界面完全变了"这件事没有对应的记录点。

### ① 弹窗不再承载账号库管理与登录入口

删掉三块：`#open-vault`（登录云端账号库）、`#identity`（身份区 + 同步/退出菜单，
**与账号中心页头重复**）、文案里的"并行管理页"。
⇒ 弹窗只剩三件事：**这是什么（品牌）· 现在什么状况（统计）· 去哪儿（打开管理页）**。

★ 判据是**反向**的（`tmp/verify-popup.mjs` 16/16）：删除功能的缺陷形态是**静默回来** ——
逐条断言"没有 `#open-vault`、没有 `#identity`、`role="menu"` 数量为 0、整页文字里不出现
'登录'/'同步数据'/'退出账号'"。顺带清掉 **154 行死 CSS**（`.identity*` 全家 + `.launch.secondary`）。

### ③ 账号中心：一级 + 二级导航栏

```
一级导航栏： [导入数据][导出数据][导出诊断] [2 账号][0 在线][1 盒子]   ← 左对齐
                                          [张三 ▾] 或 [登录]          ← 右对齐
二级导航栏： [并行账号] [添加账号] [站点管理] [常用页面]               ← 切换功能块
```

原先把四块内容**全摞在一页**（`.bottom-grid` 两栏），现在一次只显示一块
（`role="tabpanel"` + `hidden` + `.is-active`）。
★ 面板选择**跨刷新记住**（`ql:parallelTab`）—— 这一页有 `setInterval(…, 3000)` 的刷新循环，
不记的话用户在"站点管理"填到一半会被弹回第一块，而那看起来像"点了没生效"。

### ④ 站点管理改卡片式 + 按钮统一成「删除」

三件事各占一个明确的视觉位置：**站点名称**（主标题）· **站点域名**（等宽、次要色）·
**账号数量**（数字大、单位小，独立一列而不是混在说明句里）。

★ 按钮文案按用户要求统一成「**删除**」，但**动作仍然是撤销浏览器授权**（不是删云端记录）
—— 所以确认框把这个区别说清了，否则"删除"会让用户以为账号数据没了。

### ⑤ 未登录：二级导航栏**及以下**模糊 + 遮罩 + 提示

`#tabbed` 加 `.is-locked` ⇒ `.tabs` 与 `.pane` 一起 `blur(3px)` + `pointer-events:none`，
遮罩显示「**请登录账号后启用服务**」与「登录」按钮。

★ 两个实现细节是踩出来的：
1. **遮罩必须是 `.tabbed` 的子元素、不能是它的 `::after`，且模糊只能加在 `.tabs`/`.pane` 上** ——
   `filter` 作用于**整个子树**，加在 `.tabbed` 上会把遮罩里的提示文字一起模糊掉。
2. **二级导航栏必须在 `.tabbed` 内部** —— 用户原话是"二级导航栏**及以下**"，
   第一版我把它放在了外面，于是未登录时标签仍然清晰可点。

### 同步改动：akso-cloud 网页端

`renderSites()` 用**同一套类名与同一套意图**改成卡片（两端说的是同一条站点记录，
长得不一样会让人以为是两种东西）：`.site-card` / `.site-card-name` / `.site-card-domain` /
`.site-card-count` / `.site-actions`。

### 判据

| 判据 | 结果 |
|---|---|
| `tmp/verify-popup.mjs` — 两种登录态下账号库管理与登录入口**都不存在** + `.hidden` 在弹窗样式链里仍可用 | **16/16** |
| `tmp/verify-twotier.mjs` — 一级导航栏左/右分区几何、二级导航栏切换、**未登录锁住且标签点不动**、退出后锁回来 | **23/23** |
| `tmp/check-account-center-structure.mjs` — 栈式标签配平 + 58 个 id 契约 + 两级导航要件 | **13/13** |
| `tmp/verify-sitename-ui.mjs` — 站点卡片三要素、按钮契约、改名全流程 | **32/32** |
| `akso-cloud` `tests/` 全套 + **`tools/falsify-site-cards.mjs`（10/10 反证）** | **250 passed, 1 skipped** |

★ 三处**我自己的错**，都不是功能缺陷，但都值得记：
1. **`beginRename` 在卡片化后静默返回** —— 它按 `.meta` / `.alias` 找节点，而卡片里叫
   `.site-card-name` ⇒ 点「更改名称」**什么都不发生、也不报错**（守卫 `return` 了）。
   判据（E0"出现就地输入框"）当场抓到。同类漏改在 akso-cloud 还有一处：
   `fadeOutThen(b.closest('.site-row'))` ⇒ 删除动画静默不播。
   ⇒ 教训：**改类名必须两处一起查**（结构层 + 交互层），而 `querySelector` 找不到时
   返回 `null` 而不是抛错。
2. **`page.evaluate` 不共享 Node 作用域** —— 我写 ``() => document.querySelector(`[data-tab="${name}"]`)``，
   `name` 是 Node 侧的变量 ⇒ 浏览器里抛错，而那个错被"返回对象少一个字段"掩盖成
   `aria: null`，看起来像"属性没设置"。⇒ 参数必须**显式传进去**。
3. **判据的方向要跟着代码结构走** —— 加了两级导航后，站点卡片默认**不在当前面板里**
   （`display:none`），旧判据点不到它；而未登录时遮罩会 intercept 点击（那是**设计如此**）。
   ⇒ 测试顺序必须是：先验锁 → 登录 → 切面板 → 验卡片。

### ★ 判据抓到的一个真缺陷：改名后「添加账号」的下拉不更新

跑到 **30/32** 时暴露出来的（不是测试的毛病，是实现的两份缓存**失效时机不一致**）：
改完站点名后**站点卡片更新了，而 `#p-host` 的选项仍显示旧名字**。

| 渲染路径 | 缓存键 | 改名后 |
|---|---|---|
| `renderSites` | `lastSitesKey`（**已含** `siteNames`） | ✅ 重渲染 |
| `fillSiteOptions` | `lastHostOptions`（它的 key 是在**上一次**调用时用**旧** `siteNames` 算的） | ❌ 比对"没变化" ⇒ 不重建 |

⇒ 修法：`loadSites()` 里既然判定 `siteNames` 变了（走进了重渲染那一支），
就顺手 `lastHostOptions = ''` 让下拉缓存失效。放在那一处而不是散在各调用点 ——
**任何**让 `siteNames` 变化的路径都会经过它。修后 **32/32**。

★ 这条值得单独记：它**不报错、不影响站点卡片、只在"添加账号"那一块显示一个旧名字** ——
用户很可能把它当成"改名没生效"，而改名其实早就成功了。


### 顺带修掉一个 **HEAD 里就存在**的 HTML 缺陷

`.tabbed` 的栈式配平检查发现 `parallel.html` 末尾有**两个孤立的 `</div>`**
（旧"合并上传确认"弹窗的闭合标签 —— 弹窗本体早已删掉、闭合标签留了下来）。
多出来的闭合标签**不报错**，只会让解析树与人的预期错位。已删。

## 4.2.1（2026-10-12）

**翻译范围澄清与两处边界修正：翻译**不限于**多开的平台站点 —— 浏览器里能打开的普通网页都可以。**

> 用户要求"翻译功能不必局限于多开的网站，只要是浏览器中打开的页面都可以"。
> ★ **范围本来就没有被限制**：`content_scripts` 一直是 `matches: ["<all_urls>"]`，
>   内容脚本内也没有任何站点/宿主判断（本轮**实测**确认）。所以这条要求不需要"放开"，
>   需要的是把**真实边界**测出来写清楚，并把"看起来没生效"的两处体验问题修掉。

### 实测出来的**能力矩阵**（跑出来的，不是文档承诺）

| 场景 | 结果 |
|---|---|
| `https` / `http` 普通页 | ✅ 可用 |
| 同源 iframe 内的输入框 | ✅ 可用（`all_frames: true`） |
| `<input>` text / search / email / url / tel / 未指定 type | ✅ 可用 |
| `<input type="password">`、`<textarea>` | ✅ 可用 |
| `contenteditable`（含 `role="textbox"`、含 `<p>` 的富文本） | ✅ 可用 |
| **`chrome://` 内部页、Chrome 应用商店** | ❌ **浏览器安全边界**：Chrome 不向这些页面注入**任何**扩展脚本（与本扩展无关） |
| **`file://` 本地文件** | ⚠️ 需在扩展详情里手动开启「允许访问文件网址」 |
| PDF 查看器 | ⚠️ 能注入，但通常没有可聚焦的输入框 ⇒ 提示"请先把光标放进输入框" |
| `<input type="checkbox/radio/number/…">` | 刻意不支持（见下） |

### 修正

| # | 问题 | 修法 |
|---|---|---|
| 1 | **`<input type="number">` 出图标却必然失败**：number 框**不可能含中文**（浏览器拒收非数字字符），却给了图标、白跑一次 API，报的还是"结果仍为中文，引擎未能正确识别源语言"——用户无从理解"为什么数字框翻译失败" | 把 `number` 加进 `EXCLUDED_INPUT_TYPES`（与 checkbox/radio 同类）：**不出图标、不占一次调用** |
| 2 | **`chrome://` / 应用商店上按 `Alt+T` 完全静默** ⇒ 用户只会理解为"功能坏了" | 面板「试一次」对这类页给出可理解说明："当前是浏览器内部页/应用商店 —— 浏览器不允许任何扩展在这里注入，换个普通网页试"；`file://` 与"页面在扩展加载前就打开"也各有专条提示 |
| 3 | 焦点不在输入框时提示过短，读起来像"操作失败" | 改成可执行的下一步："请先把光标放进输入框（网页上的文本框/多行框/富文本都可以），再按 Alt+T" |

### 用户第二轮反馈（同日，v4.2.1 内）

| # | 要求 | 落点 |
|---|---|---|
| 1 | **logo 换成 Akso 的 logo** | 侧栏原来是**我用 CSS 画的锥形渐变环** —— 那是我自己造的形状，不是品牌标识。改为 `<img src="assets/Icon48.png">`（即 `logo-master-422.png` 的派生产物）。★ 用 `Icon48` 而不是 `logo-master`：后者是图标派生链的**源文件**，构建刻意不发进包 |
| 2 | **把已登录账号信息移到右边** | `#cloud-account` 原先夹在"帮助气泡"与"导出数据"之间 —— 它是**身份信息**却和工具按钮混在一排。页头改为两区：`.head-left`（气泡 + 账号）/ `.head-right`（导出/导入/诊断 + 统计，贴右边缘）。判据：`stats` 右边缘距视口 ≤ 80px |
| 3 | **站点管理支持自定义站点名称**（要求 akso-pass 与 akso-cloud 都改） | ★★ **云端无需改动** —— 实测 `site` 表早有 `name` 列（`db.py:134`）、`/api/sites` 早有完整 CRUD（`SitePatch.name` 上限 120）、`site_public()` 与 `vault/snapshot` 都返回它。**缺口在扩展侧的传输层**：`renderSites(hosts: string[])` 只拿得到 host，名字在中途就被丢了。⇒ 补 `par.sites` / `par.renameSite` 两条消息 + `parallelStore.listSites/renameSite`，站点行显示**自定义名为主标题、域名作副标题**（域名是账号绑定的身份键，不能只显示别名），并加就地编辑 |

### 判据

- `npm run typecheck` exit 0；`npm run build` BUILD_OK；`npm run check-deps` DEP_OK
- 静态门禁全绿：`verify-load` **20/20**、`verify-css-vars` **32/32**、`verify-brand` **10/10**、
  `verify-agents-budget` **11/11**、`verify-log-redaction` **121/121**、
  `verify-forensics-redaction` **25/25**、`verify-defectfix` OK、`verify-user-docs` **7/7**
- 行为侧（临时脚本，未入库）：真实 `Alt+T` → 读剪贴板 **5/5**；元素矩阵 **13 行逐条核对**
  （每格**独立开页**并记录**实际获得焦点的元素**）

**第二轮新增的判据**（均可复现，且已验证会红）：

| 判据 | 结果 |
|---|---|
| `tmp/verify-sitename.mjs` — `par.sites` 带 name / 改名发出 `PATCH {name}` / **不含 `baseUrl`** / 空名回落成 host | **7/7** |
| `tmp/verify-sitename-ui.mjs` — 行渲染自定义名 + 域名副标题 / 「改名称」就地编辑 → 云端收到 PATCH → 列表刷新 → 编辑态退出 | **10/10** |
| `tmp/assert-account-head.mjs` — 页头两区分开、统计贴右、logo `<img>` 存在且 ≥20px | 4/4（反证：去掉 logo ⇒ 第 ④ 条变红） |

★ 两处我自己的失误已纠正，都不是功能缺陷：
① 第一版 UI 判据用 `page.$('#site-list .site-row button')` 抓到了**第一行**（mock 云端里没有的 host）⇒ 改名必然失败，而我把这个失败读成了"功能没实现"。判据必须**指名到行**。
② 第一版用 `window.prompt` 做改名输入 —— 它**写不出可靠判据**（只能靠 dialog 事件间接驱动），而"判据不可写"在本仓等于"这条路径不会被验"。改成**就地输入框**（Enter 保存 / Esc 取消 / 失焦保存）。

  （每格**独立开页**并记录**实际获得焦点的元素** —— 第一版把 13 个元素放同一页顺序测，
  `checkbox` 那格的结果**无法归因**，已重做）

★ 顺带纠正我自己的一处误判：第一版矩阵里 `password` 报失败，重做后**实测可用** ——
那是同页顺序测试的串扰，不是缺陷。（"归因不明的失败"不能当结论用。）

### 用户第三轮反馈（同日，v4.2.1 内）

| # | 要求 | 落点 |
|---|---|---|
| 1 | 添加站点时就能填名称；**留空则自动用站点地址填充**；显示时**同时显示名称与地址、突出名称** | 站点表单加 `#s-name`；提交时 `name = 输入值 或 host`（用 `host` 而不是用户原样输入 —— 粘 `https://a.com/x` 时不该把整串当名字）；站点行以**名称为主标题、地址为副标题** |
| 2 | 添加账号时**按站点名称选**（站点多了才认得出来） | `#p-host` 的选项文案从 `host` 改成 `名称（host）`；`value` **仍是 host**（账号绑定的是它，不能换）；`fillSiteOptions` 的缓存 key 加入 `siteNames` —— 否则改名后下拉不更新 |
| 3 | "打开并行管理页" → **"打开管理页"**；去掉常驻的登录按钮；**popup 的 logo 也要换** | 文案改；登录按钮改成**按登录态显示**；popup 的 `.brand-ring` 同样换成 `assets/Icon48.png`（上一轮我只改了侧栏，**漏了 popup**） |
| 4 | 点已登录账号图标 → **"退出账号" / "同步数据"** | 新增身份区 + 覆盖式菜单（走 `cloud.state` / `cloud.sync` / `cloud.logout`） |
| 5 | 退出账号时**自动清除缓存的账号数据** | `cloud.logout` = 清令牌 + `clearSnapshot()`（只读快照）+ `invalidateCloudCache()`。**云端一条记录都不动** —— 用户是"退出登录"，不是"注销账号" |
| 6 | 未登录时出现**"登录"按钮** | 与 3 同一条：`#open-vault` 未登录才显示 |

**新增判据**（均可复现）：

| 判据 | 结果 |
|---|---|
| `tmp/verify-popup.mjs` — 两种登录态的 DOM 断言 + `.hidden` 在 popup 样式链里可用 + 同步真的打了云端接口 + 退出后 `cloudAuth`/`cacheMeta` 双清空 | **15/15** |
| `tmp/verify-sitename.mjs` 扩展 D/E 组 — `upsertSite` 对**不存在**的站点先建再写名；空名回落 host | **11/11** |
| `tmp/verify-sitename-ui.mjs` 扩展 F/G 组 — 下拉显示 `名称（地址）` 且 `value` 仍是 host；站点表单有名称框且提示留空口径 | **15/15** |

★ 本轮又踩到两个**同族**的坑，都不是功能缺陷：
① **`.hidden` 在 `popup.css` 里不存在** —— popup 只引 `theme.css` + `popup.css`，不引 `panel.css`。
   我新增的 `#identity` / `#identity-menu` / `#open-vault` 全靠它做显隐；不定义就会**三个元素同时可见**。
   这是 PITFALLS #41 的同族形态（样式缺失不报错），所以补了一条判据**直接探测 `.hidden` 是否生效**。
② **身份菜单压住了主按钮** —— 弹窗只有 328px 宽、内容排得满，菜单锚在按钮下方就会盖住
   "打开管理页"。改成**覆盖式**（面板右下、`position:absolute`），不改动 `.pop` 的流式布局。
   这条是**看截图**发现的 —— 当时 DOM 断言全绿。

### 用户第四轮反馈（同日，v4.2.1 内）—— ★ 两条是**我上一轮做错了位置/条件**

| # | 用户报的现象 | 真因 | 修法 |
|---|---|---|---|
| 1 | 想在页头那块账号上点出「退出账号/同步数据」 | ★ **我把菜单只做在了扩展弹窗里** —— 用户在账号中心页头点不出来 | `#cloud-account` 从 `<span>` 改成可点 `<button>`，挂同一个菜单（`cloud.state` / `cloud.sync` / `cloud.logout`） |
| 3 | "退出账号功能并未生效" | ★ **和 1 是同一件事**：菜单不在他点的地方。功能本身是对的（popup 里实测 15/15） | 同上；**并补上界面反馈**：退出后清掉页面上的账号列表并重渲染 —— 否则退出后界面仍显示上一个账号的 9 个账号，看起来就像"没生效" |
| 2 | 站点名称**无法更改、出现报错** | ★ **按钮的承诺与它能做到的事不一致**：站点的名字存在云端，而只在浏览器里授权过、云端没有记录的站点（`127.0.0.1` 之类），改名必然以"云端找不到站点"失败 —— 按钮却照样显示 | 云端没有该记录时，按钮改成「**添加到云端**」（走容忍不存在的 `par.upsertSite`）；报错文案补上"下一步该点哪个按钮" |
| 2 | 名称要能从地址**截取** | 服务端建站时把 `name` 填成**完整 host**（`sites.py:150` 的 `body.name.strip() or host`）⇒ "name 非空"≠"用户起过名" | 新增共用的 `deriveSiteNameFromHost`：`tonbridge-config.aksoegmp.com` → `tonbridge-config`；`www.dragonrain.top` → `dragonrain`；IP 字面量整串保留 |
| 2 | 名称上方再显示"通桥医疗"这类名字 | —— | 口径落在**显示名**上：用户把名称设成 `通桥医疗` 就是它，没设就是从地址截取。副标题始终是完整域名（账号绑定的身份键，不能只显示别名） |

**新增/扩展判据**：

| 判据 | 结果 |
|---|---|
| `tmp/verify-sitename-derive.mjs` — 推导规则 8 例（含 `www.`、IP、端口、localhost、空串）+ snake_case/词典识别回归 | **13/13** |
| `tmp/verify-sitename-ui.mjs` 扩展 D/H/I/J 组 — **逐行**核对按钮（云端无记录 ⇒ 必须是「添加到云端」）、页头身份菜单可点且含两项、推导名显示、**在账号中心点退出后 `cloudAuth`/`cacheMeta` 双清空且页头账号块消失** | **32/32** |

★ 修完这一轮顺手**修好了一条被我弄坏的判据**：`verify-falsify-logredaction` 第 ⑫ 条
（孤儿 id 双向一致性反证）的锚点写的是 `#cloud-account` 那一行 HTML，我把 `<span>` 改成
`<button>` 后它**如实报"锚点没找到"**（22/23）。⇒ 锚点已同步更新，并注明
"改 `parallel.html` 这一行必须同步改这里"。**它红了是对的 —— 那正是反证该有的行为。**

## 4.2.0（2026-10-12）

**合并 `Akso Instant Translate`（输入框即时翻译）进 akso-pass，并按用户要求重构为「图标可选 + `Alt+T` 取译文到剪贴板」，设置面板迁入新的多页管理外壳。**

> 用户 2026-10-12 下达的 6 条调整：① 核心仍是翻译；② 浮动图标改为**可选项**；
> ③ 新增快捷键：光标在输入框内时翻译其中文为英文（沿用原扩展的命名规范格式），
> **结果只写剪贴板、不回填原框**；④ 翻译成功的页面内反馈保留；
> ⑤ 合并为一个扩展；⑥ 废弃原 popup 设置面板，管理页改成**侧栏导航的两页**
> （账号中心 / 翻译面板），设置项**全量迁移**。

### 新增

| 文件 | 职责 |
|---|---|
| `shared/engines.ts` | 4 路免费引擎（TranSmart / 有道 / MyMemory / Lingva）+ 自动模式赛马与三级兜底。**放 shared 而不是 content** —— 引擎适配器约 8 KB，只在 background 跑，放 content 等于给每个页面白送 8 KB（规则 10） |
| `shared/snake-case.ts` | 命名规范转换 + 汉字残留校验。**两个消费方共用一份**（background 落地、面板实时预览） |
| `shared/translate-settings.ts` | 翻译设置的类型/默认值/读写/**越界修正**（`normalizeTranslationSettings` 是纯函数，可直接判据） |
| `shared/translate-stats.ts` | 使用统计（`storage.local`；只统计**成功**；保留 90 天 / 12 个月） |
| `content/translate.ts` + `.css` | 页面内浮动图标（可选）+ `Alt+T` + Toast。**幂等守卫、`ql_` 前缀 id、绝不写页面 storage** |
| `ui/translate/*` (html/css/ts) | 翻译面板（15 语言 / 5 引擎卡 / 命名规范实时预览 / 统计 / 合规告知 / 快捷键真实键位） |
| `ui/sidebar.css` | 侧栏导航外壳（两个页面**共用一份**） |
| `ui/panel.css` | 管理页共享外壳样式（**从 `parallel.css` 程序化搬出**，见下） |

### 改动

| # | 改动 | 为什么 |
|---|---|---|
| 1 | `manifest.json`：新增 `translate-input` 命令（`Alt+T`）、第 5 个 content script、版本 4.2.0 | 快捷键必须注册在 `commands` 里，否则 `chrome.commands.onCommand` 永远不触发 |
| 2 | 侧栏导航（`ui/sidebar.css`）同时改 `parallel.html` 与 `translate.html` | 用户要求"不要追加在账号页后面，要单独起页 + 侧栏" |
| 3 | `parallel.html` 移除页头 `.brand` 与 `#ver-chip`（移到侧栏页脚） | 侧栏已有品牌区；两个同 id 元素会让 `getElementById` 只拿到第一个，**第二个永远不更新**（静默） |
| 4 | `parallel.ts` 新增 `nav-online` 赋值 | 侧栏要显示在线数。★ 同一个数字两处显示**必须同一处赋值**，否则两处给出不同的数而"哪个是真的"无人能判 |
| 5 | `service-worker.ts`：翻译消息分支 + `Alt+T` 命令转发 | `chrome.commands.onCommand` **只在 SW 触发**，页面收不到 ⇒ 必须 SW 转一手 |
| 6 | `build.mjs`：`entryPoints` +2；**修 `copyUiStatics` 的隐含前提**；**补 `copyContentStatics`** | 见下「顺带修掉的两个构建缺陷」 |
| 7 | `verify-load.mjs`：自有页面清单加入翻译面板，并**反向核对清单与源码 html 一一对应** | 手写清单漏登记 = 新页面**从不被试装**，而校验**照样全绿** |

### ★★ 顺带修掉的两个构建缺陷（都不是翻译功能引入的，是它**照出来的**）

| # | 缺陷 | 根因 | 判据 |
|---|---|---|---|
| 1 | `copyUiStatics` **依赖"第一个条目是目录"** | 它只在遇到子目录时 `mkdirSync`。v4.2.0 在 `src/ui/` **根层**加了 `panel.css`，字母序 `panel.css` < `parallel` ⇒ 先拷文件而 `dist/ui` 不存在 ⇒ `ENOENT`，**构建整体失败** | 把 `src/ui/` 根层第一个条目换成文件，构建仍须成功 |
| 2 | **`content_scripts[].css` 从未进包** | `copyExtensionStatics()` 只拷 `assets/` 与 `ui/`，没有任何一步拷 `src/content/*.css`。v4.2.0 第一次让 content script 引用 css，缺口才暴露 | `dist/` 里必须存在 `manifest.content_scripts[].css` 的**每一个**文件 |

★ 缺陷 2 的形态与本仓规则 35（「manifest 合法 ≠ Chrome 装得上」）同族：
它只在**装载时**报"找不到文件"，而 `npm run build` 是绿的。

### 判据

- `npm run typecheck` exit 0；`npm run build` BUILD_OK；`npm run check-deps` DEP_OK
- `verify-load` **20/20**（新增"新页面必须登记"1 条 + 翻译面板的开页与无错误 2 条）
- `verify-css-vars` **28/28**、`verify-brand` **10/10**、`verify-agents-budget` **11/11**、
  `verify-deadprotocol` OK、`verify-user-docs` **7/7**
- 产物核对：`manifest` 引用的文件**零缺失**；用户 6 条要求**逐条在 `dist/` 里有落点**（12/12）

### ★★ 用户实测反馈后的三处修复（同日，v4.2.0 内）

用户在真实浏览器里试过之后报了三件事，**两类根因、三处修复**：

| # | 用户原话 | 真实根因 | 修复 |
|---|---|---|---|
| 1 | "翻译功能没有生效" | **不是链路坏**（实测 5/5 全通），而是**产物是垃圾**：自动模式赛马里「网易有道」走的是**网络释义**接口，返回词条 —— `行动措施` → `take action /measures /steps to do sth`。而它通常**更快**，于是 `Promise.any` 把词典结果当赢家，用户拿到一串带 `/` 与 `to do sth` 的文本，界面还提示"✅ 已翻译" | 新增 `looksLikeDictionaryEntry()`；自动模式里拿到词典释义**主动 reject**，判据从"谁先返回"改成"**谁先返回可用结果**"；手选有道时明确报错并指路（PITFALLS #42） |
| 2 | "logo 不对" | 侧栏品牌环被写成了**纯色圆点**（`background: var(--sb-brand)` + 带边框），把原来的**锥形渐变环**降级了 | 改回与 `panel.css` 的 `.brand-ring` **同形态**的 conic-gradient 环，仅按侧栏收窄尺寸 |
| 3 | "页面按钮杂乱无序、毫无逻辑、根本无法配置" | **`translate.html` 漏了一行 `<link href="../panel.css">`**。那一行提供 `.wrap` / `.block` / `.block-head.row` / **`.hidden`** / `.desc` / `.stat` —— 缺了它等于整页**外壳样式一条都没加载**。三处"看起来毫不相干的布局缺陷"（提示条常显 / 开关掉行 / 保存条压住卡片）其实是**同一个缺失的 link**；而 `verify-css-vars` 当时**全绿**，因为它 `if (!existsSync(p)) continue;` 把缺文件静默跳过了（PITFALLS #41） | 补回 link；**顺带重排了面板信息层级**（总开关置顶放大 → 怎么用 → 命名规范 → 高级折叠 → 统计 → 保存条，并新增"试一次"按钮）；`cssChain()` 增加 `missing[]` 并落成判据"每个 `<link>` 都必须指向存在的文件"（反证：探针页面当场变红） |

★ 另修：`translate.html` 里 `#engine-hint` 是**孤儿 id**（HTML 有、TS 零引用），
被 `verify-log-redaction` 的孤儿标记判据抓到（规则 20）—— 去掉 id。
**我自己的契约核对早就列出了它，我却挥手放过了**：判据给了结论，我没读。

### ★ 已知代价（诚实标注）

- **每帧注入体积 38.5 KB → 60.9 KB**（`content/translate.js` 18.2 KB + `translate.css` 4.1 KB）。
  其中 **5.7 KB（31%）是 `getLogger` 打码通道** —— **刻意不省**：本仓规则 3/21 要求
  日志必须走打码通道，而翻译功能手上是**用户任意文本**（可能就是敏感字段）。
  省掉它就把"凭据/内容不入日志"的机制降级成约定。
- **剪贴板是跨账号共享资源**：写入系统剪贴板对 `akso-pass` 的"账号间零共享"是一条
  **显式例外**（剪贴板无法按 tab 隔离）。功能上无害（用户主动发起），但**必须写进文档**，
  否则以后有人会把它当成"第八个平面漏了"。
- **翻译内容出境**：请求直发腾讯 / 有道 / MyMemory / Lingva。已在翻译面板用醒目提示告知
  （用户 2026-10-12 确认"内部工具、可用公网引擎"）。

## 4.1.4（2026-10-12）

**修复：自动登录的「试次」记账口径 —— 中止的轮次白吃机会、且观察窗期间无人重填。**

> ★ 用户报障："模拟输入账密 + 点击登录有时登不上（密码还没填完就点了登录）"。
> 本轮**只修其中可复现的那一半**；"空密码提交"的确切成因**尚未实证**（见文末诚实标注）。

### 根因（PITFALLS #39）

`auto-login.ts::runTopFrameFlow` 里 `attempts++` 与 `lastClickAt = now` 发生在**调度**那次
点击的时刻，而那次点击还能在 500ms 后被齐备/回读中止（`click-aborted`）。两个后果叠加：

| # | 后果 |
|---|---|
| 1 | **被中止的轮次白吃一次试次** ⇒ 4 次中止就停手，而扩展**一次都没点过** |
| 2 | **观察窗被提前打开** ⇒ `attempt()` 在 `Date.now() - lastClickAt < 3500` 分支直接 `return`，而 `fillAll()` 在那个 return **之后**才被调用 ⇒ 这 3.5 秒里**没有任何一次重填**，密码框一直空着 |

### 改动（`src/content/auto-login.ts`，单文件）

| # | 改动 | 为什么 |
|---|---|---|
| 1 | 记账点搬进 500ms 回调，且放在**齐备 + 回读 + 按钮可用**三项都通过之后；`attempts` 改名 `posts`（= 服务端实际收到几次提交）；reason 改名 `max-posts` | 试次必须记在"结果真的发生"上。★ 防无限循环靠 `deadline`（30s 硬界），**不是**这个上限 ⇒ 挪动它不影响兜底 |
| 2 | 点击回调加 `clickPending` 防重入 | MutationObserver 与 800ms 轮询此前没有互斥，两次点击可能同时挂起 |
| 3 | 用户「点按钮」与「改凭据」**分离**：前者**让位不抢**（仍观察服务端反馈），后者才硬停手 | 此前两者都置 `takenOver` ⇒ 用户在填充完成前手点一下，自动流程就**永久退出**，之后密码没填、校验报错、再点也无效 |
| 4 | 按钮消失时把**用户点击**也算"已交付" | 此前只认 `posts > 0` ⇒ "用户自己点成功了"会被当成"还没交付"而空跑到 30s |
| 5 | 点击落地前补查按钮 `disabled` | 与齐备/回读检查同一族：能当场读到的就不要再猜 |

### 判据

- `npm run typecheck` exit 0；`npm run build` BUILD_OK；`npm run check-deps` DEP_OK
- `verify-log-redaction` **121/121**、`verify-forensics-redaction` **25/25**
  （事件载荷新增 `posts` / `userClicked` 字段，必须确认不泄凭据）
- `tmp/verify-authorace.mjs`（本轮新增，**临时脚本，未入库**）：基线产物与修复产物
  各自独有的标记逐条核对 —— **六条按预期区分**（判据不是恒真断言）

### ★★ 诚实标注（本轮最贵的教训在验证侧，不在代码侧）

- **"空密码提交"没有实证。** 当前实现里回读与点击是**同一次同步执行**，中间没有可插入的
  窗口 ⇒ 用 mock 平台构造"读通过、POST 时值已失效"的场景**试了三种构造全部失败**
  （定时器清值 / 整段 `srcdoc` 重挂 / 挂钩 `value` setter 均未命中）。真机上仍需一份
  `ql:forensics` 诊断包才能定位（口径见 `docs/FEASIBILITY-SSO-QUICKLOGIN.md` §7.1）。
- **三次"反证不变红"里，前两次是空转。** `git show HEAD:… > 文件` 的写入没有在构建前生效，
  于是拿去跑的"旧实现"**逐字节等于修复版**；另一次静态判据用正则 `/posts\+\+/` 去证"新增"，
  而它被 `attempts++` **子串满足**。⇒ 已落成两条纪律：**跑反证前先断言基线产物含旧标记、
  不含新标记**；**静态判据的每个词都要带词边界**。详见 `docs/PITFALLS.md` #39 的「推广」。
- **回归门禁 `verify-fillrhythm` / `verify-autologin` 在本机跑不动**（`par.create` 需要
  真实云端账号库，`cloud-store.ts:557`）。用干净档案直接跑会在 `par.create` 处
  `Cannot read properties of undefined` —— 与 4.1.3 记录的同一环境限制。
  ⇒ **这两条门禁本轮未通过，属"未验证"，不是"已通过"。**

### 顺带发现（未修，不在本轮范围）

- `content/auto-login.ts` 末尾的 `sb:autoLogin` 监听器，全仓**没有任何发送方**
  （`CONTENT_MESSAGE.autoLogin` 只有那一处 `===` 比较，无 `sendMessage` 发送它）
  ⇒ 该分支是活的但**不可达**。
  ★ 我一度据此写成"`verify-defectfix` 的 B 组锚点落空、一直在空转" —— **那是错的**：
  我只 grep 了 `content/`，而 `service-worker.ts` 里同样含这两个字符串，B 组实测
  **3/3 通过**。教训同本轮主题：**"我看到的是全部"与"我看到的是我搜过的那部分"不是一回事。**

## 4.1.3（2026-10-12）

**排查 Edge 卡死报告的准备工作：让"平面补丁没装上"这件事可见 + 纠正一处未验证的文档声明。**

> ★ **本次不修任何用户可见的行为**，也不声称解决了 Edge 卡死 ——
> **根因尚未找到**（缺崩溃转储）。本次只做两件"下次能定位"的事，
> 以及一件"别再误导人"的事。

### 背景：Edge 卡死报告（未定位）

用户报告"扩展装到 Edge 上，打开账号时卡死 / 闪退"。实测（Edge 155，干净 profile）：

| 检查 | Edge 155 | Chrome（对照） |
|---|---|---|
| 扩展 SW 启动 | ✅ 7ms | ✅ 25ms |
| 从扩展页面发消息 | ✅ 253ms | ✅ 325ms |
| 打开真实站点 | ✅ 5.2s | 6.3s |
| **渲染进程崩溃** | **无** | 无 |
| 9 个用到的 API | ✅ 全部可用 | — |

⇒ **干净环境下未复现**。所以本次**不给结论**，只装好"下次能取证的装置"。

★ 排查中我自己下过一个**错结论**（"Edge 上扩展收不到消息"）—— 补了对照组后发现
Chrome 同样失败，说明是我的探测方式有问题（SW 给自己发消息不回环）。
已作废并记入 `docs/PITFALLS.md` **#37**。**教训：没有对照组的"没反应"证明不了任何东西。**

### 改动

| # | 改动 | 为什么 |
|---|---|---|
| 1 | `patch()` **记账**：每个 `+key` / `-key` 进 `patchLedger`，激活后经桥上报，落 `ql:forensics` 的 `shieldPatch` | `patch()` 遇到不可配置的内建属性时**完全静默** ⇒ "隔离开着但那一层没生效"与"一切正常"在诊断上无法区分。这是本项目最贵的失效形态（表现为"平台抽风"而非报错） |
| 2 | `docs/USER-MANUAL.md` 的 Edge 说明：从"Edge 同样支持"改成"**未经完整验证 + 已知卡死报告 + 怎么取崩溃证据**" | 代码里**零处 Edge 验证**，而文档在教用户装载 ⇒ 出问题时用户先怀疑自己。**未验证的支持声明本身就是缺陷** |
| 3 | `docs/PITFALLS.md` 新增 **#37**（无对照组的结论不可用）与 **#38**（`patch()` 静默跳过） | 前者是判据纪律（我差点把错结论写进文档），后者是真实缺陷（**未修**，现只做到"可被看见"） |

### 判据

- `npm run typecheck` exit 0；`npm run build` BUILD_OK
- `verify-defectfix` / `verify-acct-grid` / `verify-deadprotocol` / `check-deps` 全绿
- `verify-agents-budget` **11/11**（坑数 36 → 38 已同步到 `AGENTS.md`）
- `run-all.mjs --browser` **18/29**，与改动前**逐条一致** ⇒ 无回归
  （失败的 11 个全部依赖 `par.create` / `par.open`，即需扩展已登录云端的真实环境 —— 见 #37）

### 仍未做（诚实标注）

- **Edge 卡死根因未找到。** 需要：`edge://crashes/` 的 `EXCEPTION_` 码，或
  `eventvwr.msc` 里的 `Application Error` 记录。
- **`patch()` 仍然不重试、不降级、不告警** —— 现在只是"可被看见"，不是"被解决了"。
- **一个待评估的高风险面**：`content_scripts` 是 `document_start` + `all_frames: true`，
  4 个脚本合计 **37.2 KB / 每帧**（其中 `shield-main.js` 19.6 KB 在 MAIN world 打补丁）。
  Edge 为 subframe 起更多进程 ⇒ 帧多的页面上代价更高。**收窄 `all_frames` 会动到
  自动填表主链路（密码框在同源 `srcdoc` iframe 里），必须先读懂再改，故本次不动。**

## 4.1.2（2026-10-12）

**另外两个轮盘也改为定尺网格；并修掉"切到空盒子后滚轮失效"的死角。**

用户在真机上测出两个问题，本次一并处理：

| # | 问题 | 根因 | 处置 |
|---|---|---|---|
| 1 | 生命周期状态（Alt+W）与常用地址（Alt+1）**仍是旧环形** | v4.1 只改了账号轮盘，那两个走的是 `ring-wheel.ts`（另一套渲染器）；`favorites-core` 里**同样有 `n > 10` 的截断** | 两者都改为定尺网格；删除 `ring-wheel.ts` |
| 2 | **切到空盒子后滚轮失效** | 滚轮守卫写成了"**这一页有没有内容**"——而空页"没内容可滚"**不等于**"不许切页"，于是用户**被困在空页里出不来** | 抽出 `wheelIntent()` 纯函数：空页 / 不足一屏 / 已滚到边界 ⇒ **一律切页** |

### 一、统一到一份内核

| 文件 | 角色 |
|---|---|
| `ui/wheel/item-grid.ts` | **唯一的定尺网格内核**（5 列 × 4 行 = 20 格、占位格、滚轮语义、空态、页脚） |
| `ui/wheel/grid-core.ts` | 账号适配层（运行态文字、盒子分页口径） |
| `ui/wheel/status-core.ts` | 状态适配层（当前状态高亮） |
| `ui/wheel/favorites-core.ts` | 书签适配层（标出将打开的域名） |

★ 三个适配层都**只放各自特有**的东西，排版/交互/滚轮**共用一份** ⇒ 改一处三处生效。

### 二、★★ 样式源统一（顺手消灭一处长期重复）

网格要给**四个表面**用，而注入方式天然不同：小窗用 `<link>`（要 `.css` 文件），
三个页内浮层在 **Shadow DOM** 里**只能内联**。此前是各写一份 ⇒ **漏一条就少一块样式且不报错**。

现在：`ui/wheel/grid-style.ts` 是**唯一源**，`scripts/build.mjs` 构建时把它写成
`acct-grid.css` 供 `<link>` 引用，浮层直接 `import` 同一个字符串
⇒ **同一份字节，不可能漂移**。判据逐字节比对两者。

★ 顺带删掉：`wheel-overlay.ts` 里**整段抄了一遍**的外壳样式（120 行）、
`ring-wheel-style.ts` 的环形样式、以及 `wheel-core.ts` 里**已无使用者**的径向原语
（`polar` / `sectorPath` / `radialText` / `el` / `SIZE` / `C` / `R_OUT` / `R_IN`）。
留着它们的代价不是几行，而是**让人以为还有地方在画环**。

### 三、新增/升级判据（`verify-acct-grid.mjs`）

```
① 源码：无 slice(0,N) 截断；buildSectorWheel / buildRingWheel / 径向原语 全部零命中
② 样式：acct-grid.css == grid-style.ts 常量（逐字节）；dist 与源一致；
        三个浮层都引用**共用常量**且无第二份内联样式
③ wheelIntent 纯函数 7 个边界用例：★ 空页双向都必须判 'page'
④ 运行期：18 项 → 18 格；26 项 → 全部进 DOM 且可滚动；行数恒 4；槽位恒 20；
        8 与 18 项首格几何逐项相同；★ **真机滚轮：通桥 → 空盒子 → 内网**（不再被困）
```

★★ **写这条判据时我又错了两次**（都记在注释里）：
① 位置比较最初用 `getBoundingClientRect().top`，而判据在同一个 body 里连续渲染 4 次、
它们**纵向堆叠** ⇒ 视口坐标当然不同 ⇒ 假红；
② 注入滚动意图判定最初**无条件 `preventDefault()` 才判意图** ⇒ 意图为 `'scroll'` 时
原生滚动已被禁掉 ⇒ "让列表自己滚"永远不成立（静默失效）。
⇒ 同一条教训第三次：**判据红了先怀疑量法与顺序，再怀疑结论**。

### 四、用户手册同步

`docs/USER-MANUAL.md` 的第八章整节重写（原文还在讲"一圈最多 10 个 / 中心 Hub /
右侧 120° 弧轨道"，**与现状相反**）；快捷键表补上 Alt+W / Alt+1；
"已知边界"里那条"单盒最多展示 10 个"改成"超过 20 个需滚动"。

### 五、门禁

```
npm run typecheck / build / check-deps   → 全绿（构建会生成 acct-grid.css）
verify-acct-grid                         → OK（四组，含真机滚轮场景）
verify-user-docs                         → 7/7
verify-load                              → 17/17
全量 17/17 判据通过
```

> ⚠️ 仍**未做真机点击验收**（账号/状态/书签数据都依赖云端或真实平台）——
> "点一下真的切过去了"须人工走一遍。这次请顺带验**空盒子滚动**那个场景。

## 4.1.1（2026-10-12）

**单盒按 20 个定尺：5 列 × 4 行，槽位恒定。**

### 一、为什么能定尺

小窗固定 **720×760**（`service-worker.ts` 的 `WHEEL_W/H`，内容区约 704 宽）⇒
**5 列 × 4 行 = 20 格**一屏放得下、**不需要滚动**。而单盒上限按 20 设计 ⇒
网格几何可以写死，不再"按账号数自适应"。

### 二、改了什么

| 项 | 改前（4.1.0） | 改后 |
|---|---|---|
| 槽位数 | 随账号数变化（18 个 = 18 格） | **恒为 20**，不足补**占位格**（虚线、不可点、无角标、不进 tab 序） |
| 行高 | `min-height: 62px`（内容撑） | **`grid-auto-rows: 74px`** 固定 ⇒ 账号名长短不影响格高 |
| 列宽 | `minmax(0,1fr)` | 不变（随容器均分，5 列） |
| 间距 | 7px | 8px（配合固定行高） |
| 标题栏 | `18 个账号 · 第 1/2 盒` | **`18/20 个 · 在线 10 · 盒 1/2`**（容量口径 + 在线数） |
| 滚动 | `max-height: 62vh` | `66vh` —— ★ **保留为安全网**：万一某盒超过 20 个，溢出是**滚动**而不是被裁掉 |

★ **分母取 `max(20, 实际数)`**：某盒真有 26 个时写 `26/26` 而不是 `26/20`
—— 后者会读成"超编了"，而实际是"这盒确实有 26 个，网格滚动显示"。

### 三、这一版真正的收益

**几何稳定。** 8 个账号与 18 个账号的**首格尺寸、位置、行数逐项相同**
（实测 `[139, 73, 2]` 两者一致、行数都是 4）⇒ 切换盒子时**不会整页重排**，
视线不需要重新找位置。这是"定尺"相对"自适应"的全部意义。

### 四、判据（不变量，已进 `verify-acct-grid.mjs`）

```
① 槽位总数恒为 20（cells + slots == 20）
② 行数恒为 4
③ 正好 20 个时不出现占位格
④ ★ 8 个与 18 个的**首格几何逐项相同**
⑤ 26 个时全部进 DOM 且可滚动（绝不截断）
⑥ 标题栏容量口径形如 `N/20 个 · 在线 M`
```

★★ **写 ④ 时判据自己错了一次**：我原本用 `getBoundingClientRect().top` 比位置，
而判据在同一个 body 里连续渲染 4 次（8/18/20/26），它们**纵向堆叠**
⇒ 视口坐标当然不同 ⇒ **假红**（报"几何随账号数变了"）。
改用**相对容器**的 `offsetTop` 后才是真判据。教训同 `PITFALLS #35/#36`：
**判据红了先怀疑输入与量法，再怀疑结论。**

### 五、门禁

```
npm run typecheck / build / check-deps        → 全绿
node tools/verify/verify-acct-grid.mjs        → RESULT: OK（四组）
node tools/verify/verify-load.mjs             → 17/17
全量 17/17 判据通过
```

> ⚠️ 仍**未做真机点击验收**（账号数据走云端，验证档案里为空）——
> "点一个账号真的切过去了"须人工走一遍。

## 4.1.0（2026-10-12）

**账号选择器由「环形轮盘」改为「网格平铺」——直接消掉两条结构性痛点。**

### 一、为什么要换（两条痛点同源）

| 痛点 | 机理 | 性质 |
|---|---|---|
| **只显示 10 个** | `WHEEL_MAX = 10` 是**硬上限**，超出直接 `slice(0, 10)` **丢弃**，只在 Hub 写一行"仅显示前 10 个" | 实现选择（可修） |
| **文字随位置倾斜** | 径向标签必须沿切线 `rotate(mid)`，左半侧再翻 180° ⇒ 用户要先"找到角度"再"辨认文字" | **极坐标的固有属性**（不可修） |

★ 第二条有研究背书：径向菜单的固有劣势就是"能放在圆周上的选项数量有限"
（Založa 等 2024）；其舒适区约在 **8 个以内**。而网格是**水平扫读** ⇒
既不需要旋转视角，也不需要截断。

### 二、改了什么

| 文件 | 变更 |
|---|---|
| `ui/wheel/grid-core.ts` | **新增**：网格渲染器（`buildAccountGrid`）。**全部账号都渲染**，超出改为**滚动**；账号色竖条 + 运行态文字；标题栏（‹ 盒名 · 计数 ›）+ 页码点 + 数字键角标 |
| `ui/wheel/acct-grid.css` | **新增**：网格样式（小窗 `<link>` 引入） |
| `ui/wheel/wheel-core.ts` | **删除** `SectorWheelOpts` / `buildSectorWheel` / `WHEEL_MAX`（约 204 行）。**保留**几何原语（`SIZE`/`C`/`R_OUT`/`R_IN`/`polar`/`sectorPath`/`radialText`/`el`/`truncate`）——**实例状态轮盘仍在用** |
| `ui/wheel/wheel.css` | 删除整套环形样式（`.sector-*` / `.box-track` / `.box-node*` / `.hub-*`，约 175 行）+ 新增网格样式引用 |
| `content/wheel-overlay.ts` | 环形内联样式 → 网格内联样式（Shadow DOM 拿不到 `<link>`，**必须两处都有**）；提示文案同步 |
| `ui/wheel/wheel.ts` | 只改一行：`buildSectorWheel` → `buildAccountGrid` |

★★ **两个调用点（小窗 / 页内浮层）的调用方式没变** —— 盒子即一页、数字键 1-9/0、
滚轮/点击切盒、`emptyAction`、`.in` 入场类名**全部保留**。
**实例状态轮盘（Alt+W）这次没有改**，仍是环形 —— 两个轮盘现在用不同布局。

### 三、行为差异（用户可见）

| 场景 | 改前 | 改后 |
|---|---|---|
| 一个盒子有 14 个账号 | 只看到 **10** 个，其余**静默丢失** | **14 个全部可见** |
| 一个盒子有 30 个账号 | 只看到 10 个 | 30 个全在 DOM，**装不下则滚动**（账号都够得到） |
| 账号名文字 | 沿环倾斜，左右相反、上下近竖排 | **全部水平** |
| 第 11 个及以后 | 无法选中（根本没渲染） | **可点击选中**；数字键只覆盖前 10 个，页脚**明说**这件事 |
| 状态 | 小圆点（在线/离线） | **文字**：在线 ×N / 待登录 / 离线 / 未授权·已暂停 |

★ **为什么数字键只覆盖前 10 个**：键位只有 `1-9` + `0`。这是**刻意的取舍** ——
宁可少一个快捷方式，也**不静默丢账号**；并且把边界写在界面上，不让用户自己猜。

### 四、新增判据

`tools/verify/verify-acct-grid.mjs`（**真起 Chromium**）：
① 源码不得再对账号列表 `slice(0, N)`、`WHEEL_MAX`/`buildSectorWheel` 必须已清除；
② **两份样式类名集合必须一致**（小窗 CSS vs 浮层内联 —— 漏一条就少一块样式）；
③ 运行期：**18 个账号必须渲染 18 格**、第 18 个必须在 DOM 里、数字键角标恰好 10 个、
页脚明说边界、账号名**零旋转**；**30 个时全部进 DOM 且装不下可滚动**。

★★ 这条判据只能靠**计数**：截图里少 8 个账号，人眼不一定数得出来（它们本来被排成环形）。

### 五、门禁实测（本机 Node 24.19.0）

```
npm run typecheck                              → 0 错误
npm run build                                  → BUILD_OK
npm run check-deps                             → 0 幽灵依赖
node tools/verify/verify-acct-grid.mjs         → RESULT: OK（含 18/18 与 30/30 计数）
node tools/verify/verify-load.mjs              → 17/17（真起 Chromium --load-extension）
全量静态判据 + 浏览器判据 17/17 全绿
```

★ 另外做了两次**真机视觉核验**（非自动化）：真起 Chromium 打开
`chrome-extension://<id>/ui/wheel/wheel.html`，确认
① 页面初始化出 `.acct-grid`，标题栏/空态都在，**无未捕获错误**，
② **旧环形的类（`.sector` / `.hub-bg` / `.box-track`）零残留**。

> ⚠️ **未做真机点击验收**：账号数据走云端（v3.18 起 `par.list` 需云端授权），
> 验证档案里必然为空 ⇒ **"点一个账号真的切过去了"这件事仍须人工走一遍**。
> 上面的 18/18 用的是合成数据渲染真实模块，验的是**渲染**，不是数据链。



**清理死协议（8 处），并把"死协议"这件事变成一条**能红的判据**。**

起因是 4.0.1 的审计列出一批"有定义、有处理分支、**没有任何人会走到**"的协议。
它们**不报错、`typecheck` 与 `build` 全绿**，只是永远不被走到 ——
而读代码的人会以为存在一条真实通路。

### 一、删了什么（每项都给了判据）

| 项 | 连带删除 |
|---|---|
| `site.grants.list` / `site.grant.add` / `wheel.toggle` | `messages.ts` 的 3 组 kind/响应类型 + `dispatch` 的 3 个 case |
| `cloud.auth`（标了 `@deprecated` 却零发送方） | `exchangeDeviceCode()`（`cloud-store.ts`）+ SW 的 import 与 case |
| `CloudMergeReport` | 仅类型（产生它的 `cloud.migrate` 早随 v3.18 删除） |
| `registerAuthHandlers()` | **整块闭包**：`MENU_ID` / `hostPattern` / `writeGrants` / `grant()` / `grantCurrentTab()` / `extractHost()` —— 连带那个**从未注册**的右键菜单与 `add_current_site` 快捷键监听 |
| `okOf()` | `send.ts` 里对 `Result` 的 import（`noUnusedLocals` 会抓到） |

★ 删完后 `verify-deadprotocol` 实测：**26 → 25 个 kind，零死协议**。
★ **活的东西一件没动**：`siteAuth.list()`（备份导出在用）、`toggleAccountWheel`（Alt+Q 在用）、
`siteKey` / `readGrants` / `probeScheme` / `parseSiteInput` 全部保留 —— 按**规则 18** 与 HEAD 逐行对照确认。

### 二、新增判据

| 脚本 | 内容 |
|---|---|
| `tools/verify/verify-deadprotocol.mjs` | **双向查**：每个 kind 能否报出**发送方**、每个上行 op 能否报出**处理分支**。只出现在定义文件 ⇒ 类型孤儿；只出现在定义 + 处理文件 ⇒ 零发送方 |
| `tools/verify/_lib/strip-comments.mjs` | ★ **字符串感知**的注释剥离器（公共件，不是判据） |

### 三、★★ 两个"判据自己错了"的坑（都已立档）

清理过程中门禁红了两次，**两次都不是代码错了**：

1. **`PITFALLS #35` —— 注释剥离器吃掉了活代码。**
   非贪婪块注释正则**会跨字符串字面量**匹配：`parallel.ts` 里的模板串含注释起始符，
   让它以为注释从此开始，一路吃掉 **3082 字符**活代码 ⇒ 死协议判据把**有发送方**的
   `data.import` 报成"零发送方"（**假红**）。⇒ 抽出字符串感知的剥离器，两个脚本改接。
   **判据的输入被污染时，它比没有判据更坏** —— 没有判据时你知道自己不知道；
   判据错时你会去改一个没坏的东西。

2. **`PITFALLS #36` —— `git stash` 把 18 个文件的 LF 改成 CRLF。**
   为验证"某个浏览器回归的失败是不是我造成的"，我 `git stash` 一次跑基线再 `pop`。
   本仓 `core.autocrlf=true` 且**没有 `.gitattributes`**，而仓库里两种行尾并存
   ⇒ `pop` 把 18 个 LF 文件全变成 CRLF：`git diff` 从 ~600 行膨胀到"每行都改了"，
   而 `verify-log-redaction` 的抽取正则因为要找 `;` + **LF** 而匹配失败 ⇒ **三条判据假红**。
   ⇒ `tmp/fix-eol.mjs` 按 HEAD 的原始 blob 逐文件对齐；18 个文件全部恢复。

★ 两条的教训相同：**判据红了先怀疑输入，再怀疑结论。**

### 四、那个"不是我造成的"失败（本次顺带证明）

`verify-defect.mjs` 崩在 `par.create` 返回 `undefined`。我用 `git stash` 把代码退回
**未改动的 HEAD** 跑同一条脚本 —— **同样崩在同一行** ⇒ 它是**既有的环境依赖问题**
（v3.18 起 `par.create` 要求云端授权，而验证档案里没有云端账号），
**不是本次改动引入的**。该脚本需要单独修（给它一条不依赖云端的路径），**本次未动**。

### 五、门禁实测（本机 Node 24.19.0）

```
npm run typecheck                              → 0 错误
npm run build                                  → BUILD_OK
npm run check-deps                             → 0 幽灵依赖
node tools/verify/verify-load.mjs              → 17/17（真起 Chromium --load-extension）
静态判据 15/15 全绿（含反证脚本 23/23、3/3、4/4、5/5、6/6）
node tools/verify/verify-deadprotocol.mjs      → RESULT: OK（25 kinds + 11 ops 零死协议）
```

> ⚠️ `verify-defect.mjs` / `verify-jarhygiene.mjs` 等**浏览器回归需要云端授权或真实环境**，
> 本机跑不通 —— 上面那条"17/17"是**装载冒烟**，它**不覆盖**登录/列表/盒子/设备流。
> 删协议这类改动**改变了消息面**，所以仍建议人工走一遍：打开账号 → 自动填表 →
> **备份导出**（它用到 `siteAuth.list()`，是本次唯一受影响的活跃路径）。

## 4.0.1（2026-10-12）

**修六个"修好之后 `typecheck` 与 `build` 照样全绿"的缺陷，并给每条配上**能红的判据**。**

起因是按「功能完整性 / 可维护性」两个维度对全仓做了一次审计：
本次修的全部不是类型错误，而是**两个事实不一致**、**走了补丁版 API**、
**文案指向不存在的控件**、**静默失败**这四类 —— 它们共同的危险是**没有信号**。

### 一、修了什么

| # | 缺陷 | 根因（一句话） | 位置 |
|---|---|---|---|
| 1 | `par.open` 恒返回 `reused: false` | 正确值在函数开头**已算过一次**（给 forensics），`return` 处又写了一遍字面量 ⇒ **同一事实两个来源** | `core/parallel-session.ts` |
| 2 | 叛逃清扫 `nsWipeShared()` **一个库都没删过** | 它读的 `indexedDB.databases()` / `caches.keys()` **已被本扩展打了补丁**（剥掉 ns 前缀）⇒ `startsWith(ns)` 恒 false；而补丁版 `deleteDatabase()` 还会**再加一次**前缀 | `content/shield-main.ts` |
| 3 | 明文账密对绑定页签内**任意 iframe** 可见 60 秒 | `sb:autoLoginRequest` 只校验 `sender.tab.id`、**不校验 frame**，而 `auto-login.js` 是 `all_frames: true` | `background/service-worker.ts` |
| 4 | 四处报错文案指向**已废除的"数据源"控件** | v3.18 删了数据源切换，文案未同步 ⇒ 用户按提示**找不到任何入口** | `cloud-store.ts` ×3、`parallel.ts` ×1 |
| 5 | 管理页**每 3 秒无条件写一次磁盘** | `loadSites()` 由 `setInterval(…, 3000)` 驱动，而它每次都 `storage.local.set({ql:blockedHosts})` | `ui/parallel/parallel.ts` |
| 6 | `send()` 把 `undefined` 交给调用点 ⇒ `refreshAll()` 中途抛错、页面停在半旧状态 | 既不读 `chrome.runtime.lastError`、也不设超时；无接收端时回调收到 `undefined` | `ui/send.ts` |

★ 修 #3 时**刻意没有一刀切 `frameId === 0`**：目标站的**密码框就在同源 `srcdoc` iframe 里**
（`auto-login.ts` 文件头），而 `<all_urls>` 不注入 `about:srcdoc` ⇒ 一刀切会打断自动填表主链路。
⇒ 判据改为**来源域匹配**（frame 的 origin host 必须等于该页签绑定的站点 host），
两侧都过 `hostNoPortOf`（内网站点带端口），取不到 origin 时 **fail-closed**。

### 二、顺带接上两条**断了的上行**

- `journalRollbackDone`：壳**一直在发**，后台**从来没有处理分支** ⇒ 叛逃回滚的"完成"在取证里完全不可见。已补 `forensics` 分支。
- 新增 `nsWipeSharedDone` 回执：清扫此前**完全静默**，而"清掉了 0 个"与"清扫根本没生效"
  在取证里**长得一模一样** —— 这正是缺陷 #2 能藏这么久的原因。

### 三、新增验证资产（这是本次的重点）

| 脚本 | 内容 |
|---|---|
| `tools/verify/verify-defectfix.mjs` | 上述六个缺陷的**回归判据**（静态、秒级）。六组断言，逐条写明"拆掉什么它会红" |
| `tools/verify/verify-falsify-defectfix.mjs` | ↑ 的**反证 6/6**：把仓库复制到 `tmp/`，逐个注入"修复前"的写法，要求**变红且红在对的那一节**；真实工作区**从未被改动** |

★★ **写这两条判据的过程本身就是一次教训**，四处错误**全部表现为"判据绿"或"报出不存在的缺陷"**：

1. **读到自己的注释**：断言扫全文件，而被修复说明里**逐字引用了旧写法**（`reused: false`、
   `indexedDB.databases()`）⇒ 断言被自己的说明文字喂饱。**六组里有两组**栽在这上面。
2. **范围截断**：用 `/\n\}/` 取函数体收尾，而 `loadSites` 里**有缩进为 0 的内部块**
   ⇒ 取到的"函数体"截断在第一个内部块，**守卫在截断点之后** ⇒ 判据报"没有守卫"（假红）。
   后改为**花括号配平**，且**必须在未剥注释的原文上配平**（`stripComments` 会跨字符串字面量误吃真实代码）。
3. **锚点不唯一**：`String.replace` 只改第一处，而我的锚点短语在文件里出现两次
   ⇒ 注入落在不相干的字符串上，判据"没变红"被误读成"判据恒真"。现 `poke()` 会**数出现次数**，不是 1 就明确失败。
4. **范围没划到函数体**：`send()` 的断言扫全文件，而注入的做法是把旧实现**另起一个函数名**放回文件里
   ⇒ 字符串仍在，断言照样绿。现改为**限定在 `send` 的函数体内**。

⇒ 这四条与规则 23 同源：**判据的范围没划对，结论必然是错的 —— 而且错得像是发现了缺陷。**

### 四、文档同步（规则 12 / 27 / 34）

- `docs/PITFALLS.md`：新增 **#32**（同一事实被算两次）、**#33**（补丁后 API 的两副面孔）、
  **#34**（废功能时只删了使用方 ⇒ 死协议）⇒ **31 → 34 条**。
- `docs/RULES.md` 规则 30 追加**对偶方向**（"协议在、没人发"）与实测清单。
- `tools/verify/README.md`：**补收两个在盘上却从未进表**的脚本
  （`verify-agents-budget` / `verify-boxsync`）；修正 `verify-icons` 的 `39/39 → 42/42`；
  脚本数 `24 → 26`；并写明"数量以 `run-all.mjs --list` 为准"。
- `AGENTS.md` / `run-all.mjs`：删掉写死的"跑全部 **12** 个"（实际 26），改为指向 `verify:list`；
  订正"每个脚本都真起 Chromium"这句（**只有浏览器回归真起**，其余是纯静态秒级）。

### 五、门禁实测（本机 Node 24.19.0）

```
npm run typecheck                              → 0 错误
npm run build                                  → BUILD_OK（11 入口）
npm run check-deps                             → 0 幽灵依赖
node tools/verify/verify-defectfix.mjs         → RESULT: OK（六组）
node tools/verify/verify-falsify-defectfix.mjs → 6/6 反证通过（真实源码未被改动）
node tools/verify/verify-boxsync.mjs           → RESULT: OK
node tools/verify/verify-log-redaction.mjs     → 121/121
node tools/verify/verify-falsify-logredaction.mjs → 23/23
node tools/verify/verify-forensics-redaction.mjs  → 25/25
node tools/verify/verify-falsify-forensics.mjs    → 3/3
node tools/verify/verify-icons.mjs             → 42/42
node tools/verify/verify-falsify-icons.mjs     → 4/4
node tools/verify/verify-user-docs.mjs         → 7/7
node tools/verify/verify-falsify-userdocs.mjs  → 5/5
node tools/verify/verify-css-vars.mjs          → 22/22
node tools/verify/verify-brand.mjs             → 10/10
node tools/verify/verify-agents-budget.mjs     → 11/11
```

> ⚠️ **未做真机验收**：本次全部判据都是**静态**的，它们只能证明"写法还在"，
> **不能证明**"凭据真的只交给了本站点的 frame""清扫真的删掉了库"。
> 那两件事需要真起 Chromium + 真实云端/内网环境 ⇒ **仍须人工走一遍**
> （登录 / 自动填表 / 一个账号登出后重开的叛逃处置）。

> **尚未处理（已知的死协议）**：`site.grants.list` / `site.grant.add` / `wheel.toggle`
> 有 handler 却**零发送方**；`CloudMergeReport` 是类型孤儿；`okOf()` 零调用点；
> `registerAuthHandlers()` 全仓无调用点（⇒ 右键菜单「将当前站点添加为会话站点」从未注册）。
> 清单与判据写在 `docs/PITFALLS.md` **#34**。删除时按**规则 18** 与 HEAD 逐行对照。


## 4.0.0（2026-10-11）

**更名：`quick-login` → `akso-pass`；品牌名 `QuickLogin` → Akso Pass。** 主版本号（3.17.1 → 4.0.0）的依据不是改名本身，而是 3.18 已完成、本次才随版本号固化下来的**本地数据源整体废除**（见 §6）：一个被移除的能力 + 一个更名后的对外标识，按语义化版本都属于"不兼容变更"。

### 一、改了什么

| 类别 | 内容 |
|---|---|
| 展示名 | `manifest.json`：`name` → `Akso Pass · 多账号并行`、`short_name` → `Akso Pass`、`action.default_title` → `Akso Pass · 多账号并行`；`ui/popup/popup.html` 与 `ui/parallel/parallel.html` 的 `<h1>` → `Akso Pass` |
| 包标识 | 根 `package.json` 的 `name` → `akso-pass`、`description` → `Akso Pass：…（七平面隔离 + 账号轮盘）`（原文写「六平面」，实测为 **7** 个平面，见 `docs/CODEBASE_OVERVIEW.md` §Architecture）；**`package-lock.json` 顶层两处 `name` 同步**（否则 `npm ci` 报 lock 与 package.json 不一致） |
| 版本号三处 | `package.json` / `packages/extension/manifest.json` / `src/shared/constants.ts` 的 `EXT_VERSION`：`3.17.1` → **`4.0.0`**（本仓规则 7） |
| 产物命名 | `.gitignore`：新增 `akso-pass-*.zip`；**保留** `quicklogin-*.zip`（旧包仍在磁盘上，删规则会让它们变成待入库文件） |
| 用户可见字符串 | 备份文件名 `quicklogin-backup-*.json` → `akso-pass-backup-*.json`、诊断包 `quicklogin-diag-*.json` → `akso-pass-diag-*.json`、设备自报名 `Chrome 扩展 · QuickLogin` → `Chrome 扩展 · Akso Pass`、导入报错与停用提示里的品牌名 |
| 文档 | `README.md`（品牌 + 「六平面」→「七平面」并补上漏掉的 **平面 1.5 广播**）、`docs/*.md`、`AGENTS.md`、源码注释；跨仓引用 `akso-vault` → `akso-cloud`（兄弟仓库同期更名，**仅改仓库标识，不改历史叙事**） |

### 二、刻意**没有**改（契约，动一条就是破坏）

| 契约 | 位置 | 为什么不能动 |
|---|---|---|
| `manifest.json` 的 `"key"` | `packages/extension/manifest.json` | 扩展 ID 由它派生 —— 改了等于换一个扩展，用户已装的实例、已授权的站点全部脱钩 |
| **`'quicklogin-backup'`** | `background/service-worker.ts`（×2）、`shared/messages.ts`、`ui/parallel/parallel.ts` | **备份文件格式标识**。它是**文件格式契约**，不是品牌名：改了之后**用户按旧版本导出的备份就再也导不进来** |
| 消息协议前缀 | `ql:*` / `par.*` / `ql:log` / `ql:diag` / `ql:cloudAuth` 等 `LOCAL_KEYS` | 已落盘的用户数据（会话、诊断环形缓冲、授权痕迹）以这些键寻址 |
| `manifest.json` 的 `commands` 键名 | `quick-wheel` / `quick-status` / `quick-favorites` | 用户可能已在 `chrome://extensions/shortcuts` 为这些**键名**自定义过快捷键 |
| `tools/verify/**` 的断言 | 全部验证脚本 | **只改注释与消息字符串里的品牌名，不动任何断言的期望值与条数** |

### 三、门禁实测（本机 Node 24.19.0 / npm 11.17.0）

```
npm run typecheck                        → 0 错误
npm run build                            → BUILD_OK
npm run check-deps                       → 0 幽灵依赖
node tools/verify/verify-load.mjs        → 17/17（真起 Chromium --load-extension）
node tools/verify/verify-log-redaction.mjs → 121/121
node tools/verify/verify-user-docs.mjs   → 7/7
node tools/verify/verify-css-vars.mjs    → 22/22
node tools/verify/verify-brand.mjs       → 10/10
node tools/verify/verify-icons.mjs       → 42/42
```

★ **更名最危险的正是 `verify-load.mjs`**：`manifest.name` / `short_name` 是 Chrome 装载时真正解析的字段，写错（长度、非法字符、与 `key` 冲突）会让扩展**静默装不上**，而 `manifest.json` 的 JSON 依然合法、`check-dist.mjs` 依然绿。⇒ 改名后必须真起浏览器装载一次。

## 3.17.1（2026-10-08）

**排障：Alt+W 唤不出状态轮盘 —— 修 3 处「让故障无法被看见」的缺陷。**

用户报告 Alt+W 无反应。逐段核对实现链路（manifest 命令 → `onCommand` 分发 → `toggleStatusOverlay`
→ `executeScript` 注入 → 浮层挂载）后确认**链路本身是对的**，但沿路有三处缺陷会把真实原因藏起来：

1. **`flashBadge` 在 SW 里用了 `window.setTimeout`**（既有缺陷，v3.13 时代就在）：
   `ServiceWorkerGlobalScope` 没有 `window` → 抛错且被紧邻的 `catch` 吞掉 →
   **角标文本设上去之后永远清不掉**。这直接毁掉了「按键到底有没有到达后台」这条最关键的现场判据。
   改为裸 `setTimeout`。
2. **活动页签查询口径不一致**：账号轮盘用 `{ active: true, lastFocusedWindow: true }`（可用），
   而 v3.15/v3.16 新增的两块轮盘抄了已删除的 `togglePagesOverlay` 的 `currentWindow: true`。
   MV3 的 SW 不属于任何窗口，`currentWindow` 语义不稳（可能查不到页签 → 静默什么都不做）。
   两块新轮盘统一改为 `lastFocusedWindow`。
3. **注入失败完全静默**：`catch {}` 让「命令没绑 / 站点未授权 / 受限页」三种情况在用户眼里
   都是「按了没反应」。现在角标给信号：`—` = 当前页不是普通网页；`⊘` = 注入被拒（该站点未授权）。

**另新增现场判据**：SW 启动时调用 `chrome.commands.getAll()`，把**本机实际生效的快捷键**
写进 `ql:forensics`（`commands: quick-wheel=Alt+Q | quick-status=(未绑定) | …`）——
诊断包里一眼可见，不必再猜。

> **根因提示（Chrome 平台行为，非代码缺陷）**：`suggested_key` 只在扩展**安装**时登记，
> 改 manifest 后「重新加载扩展」**不会重绑**。本会话已有实证：v3.15.0 把 `quick-pages`
> 从 Alt+W 挪到 Alt+E 后，用户按 Alt+W 唤出的**仍是旧功能**——说明 Chrome 保留了旧绑定、
> 也没给新命令 `quick-status` 登记 Alt+W。
> 处置：在 `chrome://extensions/shortcuts` 手动为该命令指定 Alt+W，或卸载后重新加载扩展。

> **验收**：`npm run typecheck` 0 错误、`npm run build` BUILD_OK；
> 产物 `dist/background.js` 中 `window.setTimeout` 命中数 **0**（修复前为 1）。

## 3.17.0（2026-10-08）

**移除配置页监听与主体名页签标注（`page-monitor` 模块整体删除）。**

用户表示这两项都不需要。它们同属 v3.11.0 引入的「配置页监视」能力，本次连同其整条数据链一并拿掉：

| 删除项 | 说明 |
|---|---|
| `background/core/page-monitor.ts` | 整个文件删除（L1 路由分类器、名称表、`applySubject`、`ingestNames`、`tabs.onUpdated` 监听器） |
| 桥上行 `pageNames` | `content/shield-main.ts` 的**名称型 API 嗅探**（`NAME_API_RE` / `extractNamePairs` / `reportPageNames`）与 `BridgeUpPayload` 的 `pageNames` 分支一并删除 |
| `parellel-session` 的 `pageNames` 分发 | `handleBridge` 里对应分支删除 |
| `ql:pageNames` | 存储键随模块消失，存量数据不再读写 |
| 启动装载 | `service-worker.ts` 不再调用 `registerPageMonitorListeners()` |

### 保留：页签名 = 标签标题（核心能力未受影响）

`page-monitor` 只是**额外覆盖**了标题；账号页签标题原本就由独立链路维护，未动：

- `parallel-session.ts` 自己的 `applyTitle()`（`setTabTitle` MAIN 注入 + `sb:setTitle` 消息）——
  在 `open` / `refreshTitle`（改名）/ 收编 / `restore` 四处调用；
- `content/title-hook.ts` 收到 `sb:setTitle` 后持续维持标题（防 SPA 重写）。

**行为差异**：标题从「`账号别名 · 主体名·类型`」回到「`账号别名`」——
即 `添加并行账号` 表单里写的「页签名」原样作为标签标题。

### 顺带修掉一个既有缺陷：重复出网

`shield-main.ts` 的名称嗅探为了给名称表喂数据，会对命中白名单的 GET **再发一次请求**
（`nativeFetch` 被调用两次，第一次的返回值只用于 `clone()` 读取后丢弃）。
该嗅探随本次移除一并消失，**这条重复请求不复存在**（此前记录在 `docs/CODEBASE_OVERVIEW.md` 风险 C13）。

> **验收**：`npm run typecheck` 0 错误、`npm run build` BUILD_OK；产物中
> `BasicObjectDetail` / `GetUserMenuPermission` / `MenuGroup/QueryList` / `pageNames` / `ql:pageNames`
> 命中数均为 0；构建入口与产物文件列表已无 `pages-overlay`。
> ⚠️ 未在真实浏览器中人工验收。

## 3.16.0（2026-10-08）

**移除「最近配置页」；新增「常用页面」书签轮盘（Alt+1）。**

### 一、移除「最近配置页」（v3.11.0 引入，整体删除）

用户报告「按 Alt+W 弹出的仍是最近配置页」，且明确要求去掉该功能。连同它一起删掉的还有整条链路：

- 命令 `quick-pages`（建议键 Alt+E）从 `manifest.commands` 删除；
- `content/pages-overlay.ts` 文件删除，构建入口一并移除；
- 协议 `pages.recent` / `pages.jump` 与类型 `RecentPageEntry` 删除；
- `page-monitor.ts` 里的 MRU 记录（`recordRecent`）、`recentForTab()`、`jumpCurrentTab()` 删除；
- 存储键 `ql:recentPages` 与常量 `RECENT_PAGES_MAX` 删除（存量键不再读写，留在 storage 里不影响功能）。

> **保留**：`page-monitor.ts` 的 **L1 路由分类器 + 名称表 + 复合页签标题**（`账号别名 · 主体名·类型`）。
> 那是「页签标注」能力，与「最近配置页」是两件事，本次未动。

**若按 Alt+W 仍弹出旧浮层**：说明浏览器还挂着上一版的命令绑定。请在 `chrome://extensions` 对本扩展点「重新加载」；
仍不行就到 `chrome://extensions/shortcuts` 看该扩展的快捷键列表（`quick-pages` 应当已经消失）。
命令的 suggested_key 只在扩展加载时登记，改完 manifest 必须重新加载才生效。

### 二、新增「常用页面」书签轮盘（Alt+1）

来源：同事「阿克索配置助手 v2.1.0」评审的 **D1**（`docs/COLLEAGUE-EXT-REVIEW.md`）。与已移除的 MRU 的分工：
**MRU = 「我刚去过哪」（自动记录），书签 = 「我常去哪」（用户显式维护）**。

- 新命令 `quick-favorites`（建议键 **Alt+1**）→ 页面内浮层，与状态轮盘同款外壳；
- 悬停预演「将打开「名称」」→ 点击在新标签页打开，数字键 1-9/0 快选，Esc / 点遮罩关闭；
- 内置默认 6 条平台常用管理页（用户管理 / 角色列表 / 工作流 / 菜单 / 视图 / TraceLog），开箱即用；
- **可在管理页「常用页面」卡片里编辑**：每行 `名称,路径`（英文逗号 / 中文逗号 / 制表符均可），
  路径支持相对路径（`/admin/…`，拼到当前站点 origin）或完整网址；另有「恢复默认」。
- 编辑器**刻意不进 3 秒轮询**——那是用户正在输入的框，轮询回写会冲掉正在敲的内容。

> 同事默认列表里的第 7 条「文件布局」带了他们环境专属的 `form-layout/edit?id=dea246e4-…`，
> 换环境必然 404，故未收录；需要的话在管理页自己加一行即可。

### 三、配套重构（避免制造重复实现）

- 新增 `ui/wheel/ring-wheel.ts`：状态轮盘与书签轮盘共用的**单环轮盘渲染内核**
  （几何 / 扇区 / 编号 / 径向文字 / 空态 / 单元素退化 / Hub 三行）。`status-core.ts` 与
  `favorites-core.ts` 退化为薄适配层。抽出来的原因很直接：两块轮盘除数据外完全同构，
  复制两份等于把评审里点出的「同一段逻辑多处维护」问题再制造一遍。
- 新增 `ui/wheel/ring-wheel-style.ts`：两块浮层共用的样式表（此前各写一份）。
- 账号轮盘（`wheel-core.ts`）**行为零改动**，只是把几何原语导出（`polar`/`sectorPath`/`el`/
  `radialText`/`truncate` 与 `SIZE`/`C`/`R_OUT`/`R_IN`）供内核复用。

> **验收**：`npm run typecheck` 0 错误、`npm run build` BUILD_OK；产物含 `content/favorites-overlay.js`，
> 不含 `content/pages-overlay.js`；`manifest.commands` 为 3 条（Alt+Q / Alt+W / Alt+1）。
> ⚠️ 状态轮盘与书签轮盘均**未在真实浏览器中人工验收**，视觉与交互待确认。

## 3.15.0（2026-10-08）

**新增：实例状态轮盘（Alt+W）—— 在对象实例页一键查看并切换生命周期状态。**

功能来源：同事的「阿克索配置助手 v2.1.0」评审（见 `docs/COLLEAGUE-EXT-REVIEW.md` 的 B3「状态列表」+ B4「一键改状态」）。
只融合这两项，其余功能点按评审结论搁置。

- **快捷键换位**：`quick-status` 取 **Alt+W**；原「最近配置页轮盘」（v3.11.0 的 `quick-pages`）让位到 **Alt+E**，功能不删。两者都可在 `chrome://extensions/shortcuts` 自改。
- **呼出即用**：在任意**对象实例页**按 Alt+W → 页面内无框浮层（Shadow DOM，与账号轮盘同款视觉：同 viewBox、同扇区/编号/径向文字类名族）；扇区 = 该实例的全部生命周期状态，当前状态以品牌色高亮 + 圆点。
- **点即执行（不弹二次确认）**：悬停扇区时 Hub 预演「将把「当前」改为「X」」，点击即调 `POST /api/openapi/v1.0/Object/status/{instanceId}/{code}`；成功 → toast「已切换为「X」，正在刷新页面…」→ 1.2s 后由后台刷新该页签；失败 → 红色 toast 并**保持浮层打开**，可改选重试。数字键 1-9 快选，Esc / 点遮罩关闭。
- **非实例页给空态**：URL 里没有 `bid`/`id` 时浮层显示「当前页面不是对象实例页」，不再报一堆网络错误。
- **接口链路**（两步，均带 BFS 容错解析，服务端包装层级变了不会立刻失灵）：
  `POST /api/platform/Layout/GetFormInstance` 挖 `lifecycle.id` → `GET /api/config/lifecycle/Status/GetListByBasicId?basicId=` 取状态数组；
  `/web/view?mid=` 页面 objectId 缺失时先用 `GET /api/platform/UserView/GetViewList?menuId=` 反查（评审的 B7，B3 的前置）。
- **平台知识**：URL 的 `bid`=objectId、`id`=instanceId；真实地址可能被百分号编码进 `__iframe=` 参数里，已做解码（评审的 F4）。

### 三处与同事实现**有意不同**的地方（评审 §四 逐条记录的坑，这里都不踩）

1. **请求一律在目标页签的页面主世界发出**（`chrome.scripting.executeScript({world:'MAIN'})`），而不是后台 `fetch`：
   DNR 的 AUTH/COOKIE 规则条件含 `tabIds:[tabId]`，后台请求没有 tabId ⇒ 拿不到本账号 Bearer、也没有 Cookie 回放，会读到共享 jar（跨账号）。走页面世界还顺带吃到 MAIN 壳的 `_qlck` 缓存分区，避开「状态列表命中上一个账号缓存」这条既有泄漏通道。
2. **绝不读 `document.cookie` 取 token**：Cookie 虚拟化补丁打在 MAIN world 的 `document` 上，ISOLATED 世界读到的仍是真实 jar（会话卫生会驱逐身份键 ⇒ 常为空，甚至是他账号残留）。身份交给 DNR 补，本功能不碰任何凭据。
3. **成功判定不猜**：同事实现是「响应体里没有 message 就算成功」，于是 200 + 非 JSON 的网关拦截页会被当成成功并刷掉页面。这里把「非 JSON 响应」单列为失败并如实报出；状态项缺 `code` 时**直接拒绝**，不会像同事实现那样兜底拿 `name` 当 code 发出去。

> **验收**：`npm run typecheck` 0 错误、`npm run build` BUILD_OK（构建产物含 `content/status-overlay.js`）。
> ⚠️ **平台接口与字段名未经真机验证**：`GetFormInstance` 的 `lifecycle.id` 位置、状态项字段名、当前状态字段名均沿用同事实现的形态并做了 BFS 容错；`PUT`/状态码语义以首次实测为准。

## 3.14.1（2026-10-07）

**设备授权改用 RFC 8628 设备流，取代「网页出码、人抄进应用」。**

- 登录云端账号库不再需要用户手抄授权码：`POST /api/auth/device-start` 取回批准页 URL + userCode，扩展直接 `chrome.tabs.create` 打开批准页（**URL 由服务端拼好，扩展不自己拼**），页面侧单循环按服务端下发的 `interval` 轮询 `POST /api/auth/device-poll`，批准后令牌当场落库。**用户一个字都不用抄。**
- `deviceCode` 是换令牌的凭据，**只活在 `cloud-device.ts` 的模块内存**：不进 DOM、不进 storage、不进日志、不回传页面；任何终态或用户取消一律置 null（进程重启即遗忘，这也是服务端 `consumed` 状态存在的原因）。
- 取消 = 世代号 +1 + 唤醒当前一拍，请求返回后再比对一次世代号——**请求期间点取消，令牌绝不会落盘**（否则"取消"就是摆设）。
- 四种终态（denied / expired / consumed / unknown）文案互不相同；**不认识的 status 直接停轮询并报错**，不当作 pending 空转。
- 展示名与头像取自 device-poll 的 `user` 字段，**纯展示、不参与任何鉴权判断**——「头像没取到于是登录失败了」这类荒唐事被结构性排除。
- 「本地 → 云端」切换确认弹窗新增「不再提示」勾选（`ql:skipSwitchConfirm`），并在数据源 `?` 帮助气泡尾部提供**反悔通道**（「已关闭切换确认 · 重新开启」）：没有反悔通道的"不再提示"会把当时并不知情的用户锁死。
- 旧的 `cloud.auth`（手抄授权码 → `/api/auth/device-token`）标记 `@deprecated` 但**予以保留**：端点在服务端还在，删掉这条路径等于替别人做决定。

> **版本号补记**：云端子系统的两次提交（`f62d162` / `d7d66db`）落地时三条版本来源未同步、CHANGELOG 亦未记。3.14.0 / 3.14.1 两条为事后补写，三处版本号（根 `package.json`、`manifest.json`、`src/shared/constants.ts` 的 `EXT_VERSION`）已对齐至 `3.14.1` —— 代码注释中出现的 v3.14 / v3.14.1 即指这两条。

## 3.14.0（2026-10-07）

**数据源切换（本地 ↔ 云端）+ Akso Vault 云端账号库。**

- 管理页新增「本地 / 云端」分段控件；云端账号库走 `https://www.dragonrain.top:8443`（Akso Vault），Bearer 会话，15s 超时。
- **门面模式**：`parallel-store` 保持 **10 个方法签名不变**，按 `ql:dataSource` 分发到 `localStore` / `cloudStore`；两套实现由同一个 `ParallelStore` interface 约束，另有 `cloudStoreContract` 作**编译期同形证明**（少一个方法、签名漂了当场编译不过）。三个调用点一行未改，`localStore` 实现体**逐字节未动**。
- **切换不删数据**：本地 IndexedDB 原样保留，切回本地只改一个布尔标记；云端模式下唯一读本地库的地方是迁移那一次 `db.accounts.list()`。缺省 `local` ⇒ 老用户零迁移、行为与改动前完全一致。
- **失败不静默回落**：`dataSource === 'cloud'` 且网络/授权失败时**一律抛可读错误**，绝不偷偷返回本地旧数据——那会让用户以为在看云端、实际是本地旧数据。401/403 清 `cloudAuth` 但**数据源仍留 'cloud'**，由界面提示「登录已过期，请重新登录」（宁可空窗，也不静默切回本地让人以为账号没了）。
- **合并迁移有两道不可省的核对**（`cloud-migrate.ts`）：① 服务端回报的 `received` 必须等于本地条数；② 云端账号总数必须 ≥ 本地条数。两关都过才写 `dataSource = 'cloud'`——**HTTP 200 不等于数据进去了**（服务端 merge 存在「某条账号因 site_id 不存在被静默跳过」的形态）。核对不过即中止，**本地数据一个字节都没动**。空库也照走核对，不设"跳过"分支。
- 冲突规则：**updatedAt 新的赢**；历史记录缺 `updatedAt` 一律按 `createdAt` 兜底。本地取不到明文口令的账号**计数上报后仍照传**（跳过它会让 `received` 对不上本地条数，核对点就失去意义）。
- 云端缓存：`list()` 5 秒短 TTL、站点/盒表 30 秒——**MV3 的 SW 随时会被回收，不假设内存常驻**；写操作后立即失效重拉，**时间线以服务端为准**，不做本地推测。
- 盒子语义对齐服务端：服务端把「未归盒」对外翻译成默认盒的名字，故下载时 `默认盒名 → 无 box 字段`、上传时 `无 box/默认盒名 → ''`。盒子重命名到空串只能走「删盒 + 盒内账号归默认盒」那一支（服务端 rename 的 target 不接受空串）。
- 配套 UI：数据源 `?` 帮助气泡（讲清本地/云端/切换代价，带 aria 与点外关闭）、云端登录态胶囊（头像 + 展示名）、登录过期提示条、忙碌标记、合并确认弹窗；popup 增加「登录云端账号库」次级入口。

> **验收**：`npm run typecheck` 0 错误、`npm run build` BUILD_OK（版本号对齐至 3.14.1 后复跑确认）。
> ⚠️ **云端子系统尚未在真实浏览器中人工验收**——SW 侧 harness 与页面侧 harness 均未入库，视觉与交互待人工确认。

## 3.13.2（2026-09-10）

**修复：AUTH 改头规则扩展到全资源类型（与 COOKIE 规则同宽）——3.13.1 只补 `main_frame` 仍 401 的教训。** `<a download>` 属性发起的下载请求在 DNR 里经常归型为 **`other`**（因发起方式而异），只补 main_frame 覆盖不全。现 AUTH 与 COOKIE 同用 `ALL_MATCH_TYPES`，下载请求无论归型为 main_frame / other / xmlhttprequest 均携带 Bearer。安全边界不变：`tabIds + requestDomains` 双重锁死。**配套取证**：绑定页签的 401/403（任何类型）与主框架/下载类 4xx-5xx 响应全量写入 `ql:diag`（URL/host/归型/是否覆盖域）——下次诊断包直接可读失败请求，不再依赖症状推断。

## 3.13.1（2026-09-10）

**修复：纯 Bearer 鉴权平台（内网/VPN 站）的文件下载 401。** 用户诊断包实锤（10.100.0.105）：该平台登录不写任何身份 Cookie（jar 共 0，快照仅 12B cookietest），身份完全走 Authorization Bearer——而 AUTH 改头规则的 resourceTypes 不含 `main_frame`，低代码平台的导出接口是**主框架下载导航**（Chrome 下载管理器直启），请求不带 Bearer → 401 → Chrome 显示「请先登录相关网站再尝试下载」。云端平台下载接口认 Cookie 会话（回放覆盖）故无此症。修复：AUTH 规则 resourceTypes 增加 `main_frame`——作用域仍被 `tabIds + requestDomains` 双重锁死（跨域 SSO 跳转不在 requestDomains 内不会被附加头；同域静态资源带 Bearer 无副作用）。顺带加固：`parentDomainOf` 对 IP 字面量（全数字段内网站点）返回原 host，不再拼出 `'0.105'` 这类无意义父域。

## 3.13.0（2026-09-09）

**根本原则加固：亲子继承收编推迟到 URL 确认 + 「最近页面」收敛到绑定页签。**

- **亲子继承收编加固**（v3.9.6 引入的 `adoptFromOpener` 此前在 `onCreated` 立即收编——此时目标 URL 尚未落地）：新页签先登记为**收编候选**（不发种子、不装规则、不写命名空间），首次真实导航落地后按目标 URL 判定——授权域内（host 或 `*.父域`）→ 正式收编（此刻才发种子/装规则/记基线）；**授权域之外或登录页 → 丢弃候选**，页签保持原生（种子/规则/命名空间零接触）。候选 30s 未导航自动放弃并通知壳回直通；hello 对候选返回 `hold`（壳保持等待，不置 settled）。
- **「最近页面」收敛到绑定页签**（修复越权：v3.11 的页面监视挂在所有页签的 `tabs.onUpdated` 上，会记录**未使用扩展打开**的网页）：`page-monitor` 全部入口（导航记录 / 名称嗅探 / MRU 查询 / 跳转）首检**绑定表**，未绑定页签零记录零标注；`pages.recent`/`pages.jump` 对未绑定页签返回空。功能保留待后续按需求重新打磨。
- 配套：`BridgeDownPayload` 新增 `hold` 应答；移除「最近页面」未实现部分的越权面（保持监听器骨架与分类器，供后续修复重启该功能）。

## 3.12.3（2026-09-09）

**修复：快捷登录 → 登录成功 → 退出账号 → 关闭页签 → 再次快捷登录失败（v3.12.2 取证实锤定位，用户诊断包贡献）。**

- **现场证据**（用户导出的 forensics/diag）：三次快捷登录中，失败的那次在点击登录后出现 `captureToken 拦截异账号 token（身份主体变更）`——**页面写入的新登录 token 被身份护栏拒绝记录**，快照卡死旧 token → AUTH 规则强制回放旧 token → API 全 401 → 前端踢回登录页 → 反复点击登不上；再关页重开时命名空间 token 已被上次登录覆盖为新值 → 新登录成「首捕」→ 正常（解释「第二次就好了」）。
- **根因**：平台 token 载荷含**每次签发都重新生成的 `AuthCode`**（GUID），不在身份护栏的时效字段排除集里 → 同账号「登录轮换」的稳定载荷必然不同 → 被误判为异账号。触发链：关页签时命名空间 localStorage 的 `__auth_token__` 未清（快照清了、页面存储没清）→ 重开时平台读到残留 token 自动续用（嗅探捕为「首捕」）→ 用户再次登录的新 token 被护栏拦截。
- **修复一**：`jwtStableIdentity` 时效字段集加入 `authcode/authCode/AuthCode`——同账号轮换放行，异账号（nameidentifier 不同）仍拦截（叛逃防护不变）。
- **修复二**：bind 种子在**无快照 token 时显式清空命名空间残留 `__auth_token__`**（种子空值语义）——登录页从干净状态开始，不再有「残留 token 自动续用 → 轮换被拦」的触发链。

## 3.12.2（2026-08-29）

**登录失败现场取证（诊断基建）：**

- **自动填表逐事件取证**：auto-login 全流程（启动/填充状态变化/每次点击/提交前中止原因/服务端拒绝/让位原因）逐事件上报 `ql:forensics` 环形缓冲（120 条，**密码绝不入日志**）——「点击登录登不上」的每一次尝试都有了黑匣子。
- **生命周期取证**：open（复用/新建/是否清残留）/ 登出 / token 捕获（首次/轮换）/ 登录态终结 / 身份叛逃处置逐事件入缓冲。
- **管理页「导出诊断」按钮**：一键导出诊断包 json（版本 + 账号脱敏清单 + 盒子 + 规则状态 + ql:diag + ql:forensics），自动复制到剪贴板并下载文件——用户无需学任何调试知识即可把完整现场发给开发者。
- **新增 `docs/DIAG-GUIDE.md`**：手把手诊断教学（三条路线：一键导出 / Service Worker 控制台 / Network 面板看登录请求；含复现协议与名词小抄，细致到每一次点击）。

## 3.12.1（2026-08-29）

**修复：快捷登录 → 登录成功 → 退出账号 → 关闭页签 → 再次快捷登录仍失败（v3.12.0 未覆盖到位的毒源）。**

- **根因（链路重放定位）**：登出只清了快照与 token，**命名空间里的 Cookie 袋（`__ql_cookies__`）仍保留上一会话的陈旧 Cookie**。重开登录绑定时 `applySeed` 只把 token 同步进袋、袋中其余陈旧项原样复活：①页内 `document.cookie` 读到陈旧会话；②袋回流（v3.10.6）把陈旧值**回灌进新鲜网络快照** → 登录 POST 带着上一会话的 Cookie → 服务端拒绝 → 反复点击登不上。
- **修复（袋权威同步）**：bind 载荷新增 `bag`（账号 Cookie 快照的非身份键权威视图）；壳在激活/幂等重绑时**把袋整体重置为该视图**（保留种子写入的 token），再灌种子——登出/过期场景袋被清空、免密/复制场景袋 = 当前快照。「页面的 document.cookie 视图」与「网络回放」从此同源，陈旧袋无法复活。

## 3.12.0（2026-08-29）

**架构修正：登录态生命周期跟随页签（用户定夺的范式转变）。**

> 背景诊断：扩展无法感知「用户未登出但凭证已过期/被服务端轮换」——关闭页签后重开时走「免密直达」，把**已死的 token 种子与旧 Cookie 回放**灌进新页签 → 页面失效自检跳登录 → 登录 POST 带着过期会话 Cookie → 反复点击登不上。记住的登录态只在「有活页签」时可靠；无活页签时的记忆 = 丑态之源。

- **免密直达收窄为「复制语义」**：`par.open` 新建页签时，仅当该账号**存在其它活绑定页签**（token 活性由活页签背书）才直达根路径；否则一律进入**登录页 + 自动填表**（账号密码已存，无需手输），并废弃残留快照（token/Cookie/authUser）。
- **最后页签关闭 = 登录态终结**：`unbindTab` 检测到账号无剩余绑定页签时，清空 token/Cookie/authUser 快照，并按写入者归属清扫 jar 中由绑定页签写入的该账号 Cookie（原生页签写入不动，v3.11.1 原则延续）。下次打开 = 干净登录页。
- **身份护栏防误判**：`authUserIdentity` 提取失败（非标准字段/JSON 原文）时返回 null——`__auth_user__` 叛逃判定改为**双侧提取成功才比对**，修复「原文含时间戳差异 → 同账号登录被误判叛逃 → 解绑重载踢回登录页」（点击登录登不上的强候选之一）。
- **保持不变**：存储命名空间隔离、AUTH 实时回放、Cookie 动态快照（活页签期间的下载票据）、亲子继承（复制页签稳定身份）、自动填表（登录页免手输）。
- **语义**：管理页/轮盘的「打开」= 无活页签时走登录页自动填表（短暂）；「新标签页」在有活页签时 = 同账号复制（免密）。账号「在线」= 存在绑定页签。

## 3.11.1（2026-08-29）

**根本原则落地：扩展只能影响扩展打开的网页，不得以规则/能力影响原有网页。** 全量审计后修复三处违规：

- **会话卫生归属化（核心修复）**：v3.10.2 的 Cookie 驱逐/清扫此前**不区分写入者**——同账号「原生登录」（原始页签手输登录）写入真实 jar 的会话 Cookie 与快照对撞即被驱逐/清扫，**扩展破坏了原生登录态**。现引入**写入者归属追踪**：观察型 `webRequest` 记录每条 `Set-Cookie` 所在响应的 tabId 是否绑定（`cookieAttribution`，上限 800 条修剪）；`evictJarCookie` 与 `sweepLoginCookiesFromJar` 仅作用于「绑定页签写入」的 Cookie——原生页签的网络写入归属为 unbound、原生页签的 JS 写入不产生网络事件（无归属），一律保留。
- **遗留免密切换路径不再清空真实 jar**：`clearLoginState` 移除 `chrome.cookies.remove({domain: host})` 全 host 清除（连带杀死原始页签原生登录态）；仅保留扩展打开页签内的 localStorage 清理。
- 保持不变（设计确认）：DNR 规则全部带 `tabIds` 作用域（天然不影响其它页签）；亲子继承（v3.9.6，用户明确要求）保留——继承页签进入登录页自动转原始的护栏（v3.10.4）继续兜底。

> 决策点（保留现状，待定夺）：亲子继承使「平台自己 window.open 的页签」也进入账号隔离作用域。若按最严格解释（只有 par.open 打开的页签才受影响）需移除继承，将回退 v3.9.6 修复的弹窗编辑串号。

## 3.11.0（2026-08-28）

**新增：配置页监听 · 最近 5 个 · 主体名页签标注 · 跳转轮盘**（可行性调研 `docs/FEASIBILITY-RECENT-PAGES.md` 五类页面映射实测闭环后落地）。

- **名称仓库**：MAIN 壳嗅探白名单名称型 API（`BasicObjectDetail`/`GetWorkflowBasic*`/`GetUserMenuPermission`/`MenuGroup/QueryList`/`UserView/GetView`）响应，抽取 `名称↔ID` 对经桥上行；background 合并进 `storage.session` 的 `ql:pageNames`（host → guid→name 扁平表；fetch 走 clone 异步读、XHR 挂 load，只读不阻塞）。
- **页面分类器（L1）**：`tabs.onUpdated` 解析五类路由 → `{页面类型, 后缀, guid}`：`/web?display=`（对象工作区）、`/web/view?mid=&cid=`（业务菜单）、`/admin/config/basic-objects/edit/*?id=`（对象配置）、`/admin/config/lifecycle/<guid>`（生命周期配置）、`/admin/config/workflow/edit?id=`（工作流配置）。
- **主体名解析**：guid 精确命中（含工作流列表 API 全量预缓存）；生命周期页走「加载窗口候选」（详情类 API 最新名称，60s TTL）；未命中先显示 `<类型> · <guid 前 8 位>` 占位，名称到达**原地升级标题**。
- **页签标题**：复合形态 `账号别名 · 主体名·类型`（如 `lyl · 项目号·对象`），经既有 title 管线（executeScript 权威写 + title-hook MutationObserver 维持）。
- **最近 5 MRU**：`storage.local` `ql:recentPages` 按 host 分组、容量 5、同页面去重置顶；条目带来源账号别名（仅展示，不影响账号决策）。
- **跳转轮盘**：新命令 `quick-pages`（建议 `Alt+W`），页面内无框浮层（与账号轮盘同机制：Shadow DOM + 幂等开关），竖排列表（类型徽标配色 + 主体名 + 来源账号 + 相对时间），点击 / 数字键 1-5 = **当前标签页跳转**（tabId 不变 → 账号绑定、六平面隔离规则无缝延续）。

## 3.10.9（2026-09）

**修复：内网 http 站点（VPN/aTrust 环境）打开即失败——scheme 硬编码 + 失败零感知双重缺陷。**

- **根因（真实环境实测实锤：aTrust VPN + `http://10.100.0.105`，实测网络层完全正常、手动登录流畅）**：`open()` 与 `switchAccount()` 硬编码 `https://${siteHost}`——内网 http 站点（443 不开放）打开即落 chrome-error 页 → content script 不可注入 → 自动登录全流程死亡；且扩展无失败感知（无 `webNavigation.onErrorOccurred`），`par.open` 仍返回 ok:true——「系统装死」。**暴露原因**：内部验证套件的模拟平台全部为 https 形态，http 形态从未进过测试矩阵。
- **修复一（scheme 数据化，用户零维护）**：`ParallelAccount`/`Session` 增加 `scheme` 字段（缺省 https 兼容存量）；打开 URL、`cookies.getAll`（preJar 基线/差集清扫/登录快照）全部跟随账号协议。scheme 的确定全自动三层：①添加站点支持**粘贴完整 URL**（解析 scheme 存 hint）；②无 hint 时 **SW 自动探测**（fetch https 3s → http 3s，安全偏好 https）；③**打开失败自学习**——`webNavigation.onErrorOccurred` 捕获 scheme 类错误（SSL_PROTOCOL_ERROR/CONNECTION_REFUSED/RESET/EMPTY_RESPONSE）→ 翻转协议写回账号档案 → 原页签重开（15s 防抖防循环，新增 `webNavigation` 权限，纯观察）。用户全程无感，管理页可查看。
- **修复二（真实环境验证闭环）**：以真实内网环境完成三段式体验——网络侦察（80 通/443 不通）→ 扩展失败复现（chrome-error + diag「完成」）→ patch 验证（自动登录一次成功、token 捕获、快照/回放体系在 http 站点全部正常）。

> 验证：tmp/verify-httpscheme.mjs **10/10**（双服务器模拟：http://127.0.0.1:80 + https://qllocal.test:443@127.0.0.2 构造「纯 http 站点 443 无服务」真实形态——A 探测直选/B 默认 https 失败自学习翻转+写回/C https 不误伤）+ 七套回归全绿（v310/impgrant/jarhygiene/defect/autologin/dynsnap/fillrhythm）。
> 测试基建坑：node https 的 SNI 拒绝未阻断握手（默认证书兜底应答），改用双地址绑定（127.0.0.2:443）才构造出「443 无服务」；模拟 token 必须为 JWT 三段式（captureToken 拒收非 JWT）。

## 3.10.8（2026-08-29）

**实测缺陷修复两则（Cookie 快照的登录前窗口与归属盲区）：**

- **修复：登出→关闭页签→再次快捷登录失败（反复点击登录按钮登不上）**。根因：登出分支清空 Cookie 快照后，`mergeCookieSnapshot` 的「未登录不维护快照」门禁把**登录前窗口**内站点下发的全部凭据材料（WAF 会话票据 `HWWAFSESID`、防机器人 Cookie）一并丢弃 → 登录 POST 以**完全无 Cookie 的裸态**发出 → 被 WAF/服务端拒绝/挑战（无 antd 错误元素时 v3.10.7 的失败感知不触发，表现为「反复点击就是登不上」）。这是 v3.10.6「正常登录环境用的是活的 jar」教训在登录前窗口的翻版。修复：**移除 token 门禁，登录前窗口同样维护快照并热更新回放**（身份键过滤已有、无跨账号风险），登录请求与原生浏览器等价；`mergeBagIntoSnapshot` 的 pre-token 暂存分支并入同一引擎。
- **修复：另一页面的下载被拒（v3.10.6 的残留归属盲区）**：① `webRequest` 响应的 `tabId<=0`（Service Worker 内 fetch / 下载管理器重试 / 预取）此前直接丢弃——**当前恰好只有一个已绑定账号时归属给它**（多账号并存仍无法判定，维持丢弃）；② `Content-Disposition: attachment` 的响应若来自覆盖域（[host, *.父域]）之外，写入诊断埋点（`ql:diag`）标明「下载响应来自未覆盖域」——现场可定位是否需要扩展覆盖策略（不自动向第三方域回放账号 Cookie，避免泄露面扩大）。
- **缓解：袋回流节流 300ms → 120ms**——「页内写票据 → 立刻下载」的竞态窗口压缩 60%。

> 已知边界（不变）：无页签且多账号并存的响应仍无法归属；覆盖域之外的下载不受账号 Cookie 保护（原生 jar 行为）。现场排查：`chrome://extensions` → Akso Pass → Service Worker 控制台查看 `ql:diag`，或用 v3.10.x 的诊断脚本核对回放值。

## 3.10.7（2026-08-29）

**修复：首次登录偶发「密码还没填充完就提交了登录」（报密码错误，且之后点击登录无效）**——用户的猜测正确：账密填充节奏与点击提交的节奏出现了竞争。

- **根因一（v3.10.5 引入的回归，主因）**：自愈式重构把「用户名/密码/按钮三者齐备才点击」的门槛弄丢了——`fillUsername()/fillPasswordInIframes()` 改为返回 boolean 但 attempt 只调不用。密码 iframe 未就绪（`contentDocument` 为空/`srcdoc` 文档未解析完）时照样调度点击 → **空密码/半填充提交** → 服务端报「密码错误」。
- **根因二（放大器）**：800ms 轮询的填充延迟窗口——密码框就绪后最多 800ms 才填，用户在这个窗口手动点击就撞上半填充状态。
- **根因三（二次伤害）**：服务端已拒绝（报错）后自愈逻辑仍盲目重试点击，与用户手动重试竞争，可能触发平台验证码/锁定 → 「账号密码已填充仍不能登录」。
- **修复（节奏五重门控 + 失败让位）**：
  - **齐备门槛**：任一字段填充失败（iframe 未挂载等）→ 本轮绝不进点击流程，等下一轮；
  - **提交前回读**：点击前校验 username/password 的 DOM 值与凭证一致（受控组件状态必须已落地，否则推迟）；
  - **节奏加速**：MutationObserver + iframe `load` 事件即时触发填充（密码框挂载即填，不再等 800ms），压缩「表单可见但未填完」的窗口；
  - **用户点击 = 接管信号**：trusted 点击任何按钮立即让位（含已排程的自动点击；自动点击自身的 click 是合成事件不会误触）；
  - **失败感知让位**：点击后观察期内出现 antd 风格错误提示（message/alert/表单校验错误）→ 容忍一次重填重试（防半状态提交），再错即停止——盲目重试无意义且可能触发锁定。

> 验证：tmp/verify-fillrhythm.mjs 9/9（模拟平台四场景：A 密码 iframe 延迟挂载→首提交晚于挂载且密码完整；B 服务端拒绝+页面中途清值→重填后再提交成功；C 扩展首击被拒后用户点击成功→扩展让位不追加；D 服务端连续拒绝→最多一次重试后停止）+ 六套回归全绿（v310/impgrant/jarhygiene/defect/autologin/dynsnap）。

## 3.10.6（2026-08-29）

**修复：快速登录（虚拟环境）无法下载文件，正常登录可以**——Cookie 回放快照是「登录时点的静态照片」，登录后建立的身份材料全部缺失。

- **根因（用户实测鉴别：同账号双环境对比排除账号权限差异后实锤）**：绑定页签每条出站请求的 `Cookie` 头被 DNR 规则整体替换为**登录那一刻的快照**，而快照在捕获 token 后再无任何更新机制。登录之后建立的三类凭据全部进不了回放：①服务端后续 `Set-Cookie`（会话轮换/下载票据）只落真实 jar；②页内 JS `document.cookie` 写入只进 Cookie 袋（jar 不可见，页面自己读得到——所以前端权限 UI 显示正常、真正下载出站才被拒）；③无页签请求（下载管理器重试/续传）连页签作用域规则都不匹配。正常登录环境用的是活的 jar，所以能下载；「有些人可以全部下载」= 那些账号的下载鉴权只依赖登录时点就有的 Cookie 或走 Bearer 头（token 回放本来就是实时的）。
- **修复（快照动态化）**：
  - **响应捕获**：观察型 `webRequest.onHeadersReceived`（新增 `webRequest` 权限，MV3 允许；仅观察不改写）按 tabId 归属账号，`Set-Cookie` 实时并入快照——新增/值更新/作废指令（`Max-Age=0`/过期 `expires`）三种语义都处理，变化才持久化+热更新回放规则；仅吸收本站响应，第三方 iframe 的 Cookie 不入快照；无页签请求无法归属，文档化为已知边界；
  - **袋回流**：MAIN 壳的 `document.cookie` 写入（袋全量，300ms 尾沿节流）经桥实时上报并入快照——页内 JS 写入的票据/凭据从此进回放；叛逃回滚冻结后不上报（回滚值不得覆盖账号快照）；token 捕获前的页内写入暂存，登录快照时与 jar 全量合并；
  - **加固**：DNR `requestDomains` 剥离端口（DNR 语义不含端口，siteHost 带端口时规则会静默失效）。
- **配套诊断**：多账号并发共享真实 jar 的 Cookie 无法逐账号归属（`cookies.onChanged` 无 tabId），身份类 Cookie 的 jar 驱逐（v3.10.2）不变；非身份 Cookie 落 jar 后在下次写入时按快照对驱逐，短时残留只影响其它页签出站多带一枚陌生票据，服务端按会话签名校验会拒绝，风险可控。

> 验证：tmp/verify-dynsnap.mjs 6/6（本地 443 自签 https 模拟平台：登录时点快照/登录后票据实时进回放/轮换/作废移除/页内写入袋回流）+ 五套回归全绿（v310/impgrant/jarhygiene/defect/autologin）。
> 注意：测试基建发现——`isEnforceable` 用 `*://host/*` 做 contains 查询，manifest 静态 host_permissions 必须用 `*://` scheme（`https://` 不匹配导致规则静默不装，验证假阳性）。

## 3.10.5（2026-08-29）

**修复：快速登录停在登录页、点登录按钮无反应（需刷新重输才能登录）**——自动登录的提交是「一次性点击」，首次点击若落在框架未就绪/表单状态未落地的时刻就会失败，且流程永不重试。

- **根因**：`runTopFrameFlow` 填表后只 `submit.click()` 一次（`submitted` 标志），点击前不校验表单状态、点击后不验证登录是否推进——首次点击被吞（框架未就绪/校验未过/iframe 重渲染清值）则整个流程死掉，用户怎么点都没反应，只能刷新重输；
- **修复（自愈式提交）**：①点击后仍在登录页 → 3.5 秒观察期后**重填再点**（最多 4 次，防御 iframe 重渲染清值——每次点击前先回填）；②表单校验未过（按钮禁用）时等待而非空点；③按钮消失（登录成功跳转）自动收尾；
- **接管让位**：用户一旦手动改写凭据字段（键入 username/password 或清空改写，覆盖 srcdoc iframe 内密码框），自动流程立即停止并让位，绝不覆盖用户输入；
- **接管判定修正**：勾选协议是自动流程自身动作（其 input 事件在扩展上下文 `isTrusted` 可为 true——Chrome 对扩展的 `element.click()` 如此），只有凭据输入框（text/password）的 trusted 输入才视为用户接管。

> 验证：tmp/verify-autologin.mjs 5/5（模拟「handler 迟到 1.5s 绑定」的登录页：首次点击无反应后自愈重试成功/提交时表单值完整/重试≤4 次不连点轰炸/用户键入后自动流程让位）+ 四套回归全绿（v310/impgrant/jarhygiene/defect）。

## 3.10.4（2026-08-29）

**修复：继承页签手输网址登录 B 仍污染 A（用户二轮实测）**——3.10.3 的叛逃护栏在真实平台失效，A 被渐进污染（先名字/详情变 B 权限还是 A，刷新后权限也变 B）。

- **根因**：JWT 身份护栏按**具体 claim 名**（uid/sub/username 等）提取身份——真实平台 token 的身份字段名各异，逐 claim 提取全部落空 → 两侧均为 null → 护栏放行 → `captureToken` 把 A 的快照 token 静默换成 B 的；
- **修复一（claim 名无关比对）**：改用「剥离时效字段（exp/iat/nbf/jti/sid 等）后的**整个 payload** 规范化比对」（键序无关）——同账号 token 轮换稳定载荷相同、异账号必然不同，不再依赖任何字段名；
- **修复二（继承页签进登录页即转原始）**：亲子继承页签（`adopted` 标记）导航到登录页时，**在用户输入账密之前**自动解绑 + 重载转回原始页签——B 的登录从原生状态开始，与 A 完全隔离；配置弹窗场景（非登录 URL）的继承不受影响；账号自己页签的会话过期重登不受影响；
- token 写入叛逃处置（3.10.3）保留作兜底（原始绑定页签内直接异账号登录）。

> 设计语义（与用户期望一致）：快捷登录页签与外部页签**互不干扰**——继承页签一旦被用户带去登录页，即视为独立浏览器；同账号轮换、异账号叛逃、原生登录三条路径都有护栏。
> 验证：8/8（tmp/verify-defect.mjs：弹窗继承保持/登录页自动转换/原生登录隔离/轮换不误判/叛逃兜底/快照护栏/重开即愈）+ 三套既有回归全绿。

## 3.10.3（2026-08-29）

**修复：绑定页签内登录另一账号导致双向身份污染（用户实测复现）**——轮盘登录 A 后，新开页签（平台 window.open 带 opener → v3.9.6 亲子继承绑定为 A）手输网址登录 B：B 的 token/user 写进 **A 的持久化命名空间**、captureToken 把 A 的快照 token 换成 B 的 → A 页显示 B 的名字/A 的权限、B 页显示 A 的详情、关光页签重开也不恢复。

- **身份叛逃检测**：绑定页签写入 `__auth_token__` 且 JWT 身份主体（uid/sub/username 等 claim）与账号现 token 不同、或 `__auth_user__` 用户主体变更 → 判定页签被用户「征用」为原始浏览器；
- **叛逃处置（原始登录与快速登录互不冲突原则）**：①回滚该页签本页会话对命名空间的**全部写入**（MAIN 壳新增写入日志 journal，逐键恢复到页签打开前，含 Cookie 袋）；②清扫该账号命名空间的 IDB/CacheStorage（叛逃会话写入的他人缓存）；③治愈快照（清除被污染的 authUser；token 由 JWT 身份护栏保证未被替换，authHeader 嗅探通道同拦）；④其余绑定页签重灌种子；⑤解绑 + 重载 → 页签转为**真正的原始页签**（B 的会话在真实 jar 原生成立，不顶任何账号）；
- **打开即愈**：免密直达时清零 authUser 并以种子空值清空命名空间残留键，由页面重鉴权后重写——历史污染一次重开即恢复显示；
- **迟到 bind 应答护栏（MAIN 壳）**：passthrough（已判 unbound）状态下收到迟到的旧 bind 应答直接忽略——修复竞态下账号种子被灌进真实裸层（会话泄漏回原始页签，正是顶号死循环的入口）。

> 已污染的存量账号（本版本前产生）请删除后重新添加一次。
> 验证：叛逃全链路 8/8（tmp/verify-defect.mjs：继承复现/叛逃重载/解绑/快照护栏/命名空间回滚/治愈/原生写入隔离/重开即愈）+ v3.10.0/3.10.1/3.10.2 全量回归绿。

## 3.10.2（2026-08-29）

**修复：原始登录与快速登录互相顶号（用户反馈）**——快速登录账号 A 后，用户 Ctrl+T 新开原始页签手动登录新账号 B，A 被站点挤下线。

- **机制**：绑定页签登录时响应 `Set-Cookie` 不经拦截直接落入**真实 Cookie jar**（DNR 只改写出站请求头）；此后原始页签出站时带着的就是 A 的会话 Cookie——站点按会话轮换逻辑「新登录作废旧会话」，A 的服务端会话被作废；
- **对策（会话卫生三层防线）**：真实 jar 从此**永不留存扩展账号的会话 Cookie**——原始页签天然匿名，原始登录=全新会话，互不顶号；扩展页签完全依赖快照回放，行为不变：
  1. **preJar 基线**：`open()`/弹窗继承建页签前记录登录前 jar；
  2. **差集清扫**：快照首捕时移除「本次登录新写入」的 Cookie（保留登录前已存在的原始会话）；
  3. **onChanged 持续驱逐**：凡是 (name,value) 命中任一账号快照对（或 `__auth_token__` 命中任一账号 token）的写 jar 行为立即移除，覆盖后续请求重新 Set-Cookie 的重入；
- 基线缺失（SW 重启）时保守跳过清扫，只靠驱逐兜底，绝不误杀用户的原始会话。

验证：jar 卫生 5/5（tmp/verify-jarhygiene.mjs：清扫/基线保留/重入驱逐/原始新会话存活/快照正常）+ v3.10.0 回归 + v3.10.1 导入回归全绿。

## 3.10.1（2026-08-29）

**修复：导入后账号永远显示「未授权·已暂停」：**

- 根因一：`permissions.request` 排在文件解析/确认/导入消息等多次 `await` **之后**调用，用户手势链已失效 → 请求抛错被 `catch {}` **静默吞掉**——授权从未发生，提示也从不出现；
- 根因二：`statusOf` 同步裸读授权健康缓存，`undefined`（SW 冷启缓存未暖）也误判为未授权；
- 对策：站点授权请求**前置到确认后立即执行**（手势最强处），失败明确弹窗告知「请在添加授权中补授」；`grantChanged` 无论授权成败都发送以对齐缓存；`statusOf` 仅在「明确缓存为 false」时判未授权，未知态不再误报。

验证：授权失败路径 3/3（导入成功 + 明确告警 + 状态如实，tmp/verify-impgrant.mjs）+ v3.10.0 全量回归 10/10。

## 3.10.0（2026-08-29）

**修复：**

- **致命：单页签登出导致全部账号同步退出**——平台经 `BroadcastChannel`（origin 级跨页签共享）广播登出事件，所有账号的页签一并收到。新增**平面 1.5**：`BroadcastChannel` 频道名加账号命名空间前缀，同账号多页签互通、跨账号互不可闻（storage 事件因键名已带前缀天然安全）；
- 空默认盒在轮盘无法到达——升级为正式行为「空默认盒自动禁用」（见下）。

**轮盘：**

- 侧弧**高亮节点旁显示盒子名**（径向外侧白描边标签，随节点滑动整体迁移，viewBox 加宽避让）；
- **盒子支持禁用**：chips 悬停出现 ⏸/▶；禁用盒不进轮盘（即使盒内有账号），管理页照常可用；**空默认盒自动禁用**；禁用名单随盒子重命名/删除联动；
- 轮盘（小窗+浮层）新增 **3s 指纹轮询**：盒子/账号/禁用变化即时联动，未变化不重绘（不打断滑动动画），浮层关闭时清理定时器。

**管理页：**

- **删除盒子两步弹窗**：确认删盒后，盒内有账号时选择「确定=连同账号一并删除（含页签）/取消=账号移入默认盒子」；
- **一键导出/导入**（头部按钮）：导出 JSON 备份（授权站点 + 账号加密凭证 + 加密种子 + 盒子配置）；导入端用文件种子解密、**以本地种子重加密**入库（跨设备可迁移，明文密码不落盘、不进文件），同站同名账号去重跳过，导入后在手势内一次性请求站点授权。批量添加账号功能保留不变。

验证 10/10（tmp/verify-v310.mjs）。

## 3.9.6（2026-08-29）

**修复致命缺陷：站点自开页签的账号身份继承（opener 亲子绑定）：**

- 低代码平台在编辑中点配置按钮弹出**新页签**（`window.open`/`target=_blank`）时，此前该页签无 tabId 绑定——六个隔离平面全部失效（无 Bearer 改写、无 Cookie 回放、MAIN 壳无种子不激活），导致跳登录页/串号/403；
- 现在 `chrome.tabs.onCreated` 检测 `openerTabId` 已绑定的弹窗，**自动继承源账号**：写入绑定表 + 装该账号 AUTH/COOKIE 规则 + 推送种子 + 标题角标随迁；弹窗套弹窗链式继承；
- **授权域护栏**：绑定页签漫游到其它未授权 http(s) 域 → 自动解绑摘规则，防种子/身份头外漏（同时封堵既有「绑定页签手动改址」的泄漏面）；
- 手动 Ctrl+T 新页签（无 openerTabId）不继承，保留有意脱离的口子；`noopener` 弹窗无法识别 opener，退化为旧行为；
- 验证 5/5（tmp/verify-adopt.mjs）：同站弹窗继承、异域护栏解绑、手动页签不继承、原页签保持、弹窗 SPA 读 `__auth_token__` 得到账号身份。

## 3.9.5（2026-08-29）

**轮盘盒子指示重做——右侧 120° 固定轨道 + 节点：**

- 原「整圈进度弧」替换为**轮盘右侧固定 120° 装饰轨道**（半径 254 / 粗 3.5 / 蓝紫绿渐变，全周期恒定不变）；
- 轨道上均匀分布**实心节点，节点数 = 盒子总数**；当前盒子的节点高亮（品牌蓝 + 白描边 + 外发光、放大），其余节点灰色半透明弱化；
- **切换动效**：滚轮/点击切盒时，高亮节点沿轨道从上一节点**平滑滑动**到下一节点（WAAPI 三关键帧：起点→弧上中点→终点，280ms），循环切换与回绕均平滑；
- **单盒场景**：轨道保持完整弧形，仅 1 个高亮节点位于弧正中（3 点钟方向），无滑动；
- 移除旧进度弧的 dasharray 过渡与 CSS 变量管线；小窗页与页面浮层两形态同步。

## 3.9.4（2026-08-29）

**新功能：默认盒子可重命名：**

- 默认盒子 chip 悬停出现「✎」（无「✕」，仍不可删除）：改名后未归盒账号即时显示新名称，**不改任何账号的 box 字段**（保持「未归盒 = 默认盒」不变量）；
- 新账号（表单/批量导入不选盒子）自动落入改名后的默认盒子；**轮盘**（独立小窗与页面浮层）同步显示新名称；
- 与其它盒子重名时拒绝并提示（避免归属歧义）；
- 实现：`ql:defaultBox` 存储键 + `groupPagesByBox(accounts, defaultBoxName?)` 参数化；列表 diff key 纳入 defaultBox、`refreshAll` 先取盒子配置再渲染（修复改名后首绘滞留旧名的时序缺陷）；移入默认盒改为清除 box 字段（历史遗留的字面量「默认盒子」box 字段可在界面中作为普通盒删除）。

## 3.9.3（2026-08-29）

**扩展图标焕新：**

- 全新品牌图标：蓝底渐变圆角方块 + **三段彩环扇区**（白 / 青绿 / 琥珀，取自账号配色系）+ 白色中心 Hub 与品牌蓝圆心——呼应 Alt+Q 账号轮盘的产品签名；16px 下轮廓依然清晰；
- 重制 `assets/Icon16/48/128.png`（Chrome 无头渲染 512px 母版 + 高质量降采样，四角透明圆角、像素级校验）。

## 3.9.2（2026-08-29）

**新功能：盒子管理（重命名 / 删除）：**

- **盒子重命名**：盒子 chips 悬停浮现「✎」——盒内账号随迁到新名；输入已存在的盒子名 = 并入该盒子（二次确认）；当前筛选视图跟随跳转。
- **盒子删除**：盒子 chips 悬停浮现「✕」——空盒直接删；非空盒删除前确认（提示 N 个账号将回到「默认盒子」），账号自动回归默认盒子。
- **默认盒子受保护**：作为未归盒账号的回退锚，不提供重命名/删除入口。
- 新消息 `par.renameBox` / `par.deleteBox`；`parallelStore.renameBox/clearBox`（账号级随迁落库）；盒子 chips 改为 DOM 构建（消除 innerHTML 注名风险）。

**项目收束（不影响扩展产物）：**

- 移除遗留本地引擎时代源码：`packages/engine/`、`packages/shared/nm-protocol.ts`、`src/background/nm-client.ts`（自 v2.4 起无调用方）；`scripts/build.mjs` 不再打包引擎。
- 移除取证/研究工具链：`tools/e2e/`（harness/peek/analyze-events/rule-probe/fix-verify/ui-check）、`research/idb-permissions/`（驱动器 + 5 份报告）；相关结论已沉淀于 `docs/PROJECT-STATUS.md`，完整历史见 git。
- 清理陈旧构建包 `Akso Pass-v3.7.2.zip` 与引擎时代设计文档；依赖瘦身（移除 better-sqlite3 / chrome-remote-interface / playwright 相关 devDeps）。
- 新增用户手册 `docs/USER-MANUAL.md`。

## 3.9.1（2026-08-29）

**实测缺陷修复：**

- **修复「新建的空盒子在轮盘里切换不到」**：轮盘分页此前只包含有账号的盒子；现把管理页记忆的盒子清单（`ql:boxes`）中的空盒子补到页尾，空盒页中心提示「该盒子暂无账号 · 滚轮或点击 Hub 切换盒子」。
- **修复「移入盒子没有关联实际盒子」**：自由文本 prompt 替换为**盒子选择弹窗**——列出实际存在的盒子（带账号计数、单选高亮），也可输入新盒子名自动创建；卡片单个移动与批量移动共用该弹窗。
- **未授权页兜底轮盘放大**：独立小窗 600×632 → 720×760，页面轮盘容器 560px → 660px，扇区更大更易点选。

## 3.9.0（2026-08-29）

**盒子收纳 + 批量管理 + 轮盘 Hub 切盒：**

- **并行账号按盒子收纳**：账号新增 `box` 字段（缺省「默认盒子」）；管理页盒子筛选 chips（全部 / 各盒子 + 计数）、卡片「移入盒子」、表单盒子下拉、`＋新建盒子`（`ql:boxes` 记忆空盒子）；新消息 `par.moveBox`。
- **批量管理**：批量模式下卡片出现勾选框，工具条支持**删除所选**与**批量移入盒子**；账号卡新增「批量导入」：每行 `页签名,账号名,密码`（CSV/TSV）或 JSON 数组，批量导入到所选站点与盒子。
- **轮盘 Hub 切盒**：单环显示「当前盒子」的账号（≤10 个）；**滚轮 / 点击 Hub 循环切换盒子**；外圈细进度弧（品牌渐变）指示当前盒子序位；Hub 显示盒子名与「在线/总数」汇总；数字键作用于当前盒子。
- **轮盘配色**：扇区按账号色低饱和着色（`color-mix`），悬停加深 + 描边/序号随账号色；不再是纯白。
- **修复**：管理页布局改为流体宽度（`max-width` 放宽 + 卡片栅格 auto-fill + 底部双卡 auto-fit），最大化浏览器后不再留失衡空位；**修复 3s 轮询全量重建 DOM 导致的界面闪烁**（列表/站点/chips/下拉全部改为数据 diff 守卫，无变化不重绘）。

## 3.8.0（2026-08-29）

**三处 UI 浅色重构（功能逻辑不变）：**

- **并行管理页 → 浅色工作台**：品牌环形标 + 实时统计（账号/在线数）头部；双栏布局（账号卡片栅格 + 侧栏「添加账号 / 站点管理」）；账号改为彩色头像卡片（在线绿点、状态徽标浅色化、操作按钮组）；空态虚线卡与引导文案。
- **弹窗精简 + 美化**：移除「账号选择轮盘」「授权当前站点」两个按钮（轮盘走 Alt+Q 快捷键、授权在管理页完成）；保留唯一主操作「打开并行管理页」；新增实时统计条（账号/在线/授权站点数）与品牌头。
- **账号轮盘 → 扇形环**（独立小窗与页面浮层同款）：无边框完整圆形，按账号数均分扇区（至多 10 个，超出中心提示），每扇区显示**页签名（径向排布）+ 序号徽章 + 在线状态绿点**；中心 Hub 显示汇总（在线数/总数）或空态提示；交互为**悬停高亮扇区 → 点击切换**（数字键 1-9/0 快选保留）；移除窗口控制按钮与旧「头像辐条」布局；共享渲染核心 `ui/wheel/wheel-core.ts`。
- 其它：独立小窗默认尺寸放大以适配环形（600×632）；`theme.css` 设计令牌扩充（柔和多层阴影、圆角分级、输入聚焦环）。

## 3.7.2（2026-08-28）

**修复真实环境复现的「管理员权限被分发覆盖」：登录快照剔除身份类 Cookie。** 用户实测（本地 Chrome，1 管理员 + 2 普通页签 + 一个**绕过扩展的普通登录页签**同时在线）复现权限串号，而 E2E 隔离环境无法复现。根因：普通/未接管页签没有 Cookie 虚拟化保护，其登录态 `__auth_token__` 直接写入**真实 jar**；3.6 的登录时点快照经 `chrome.cookies` 读取 jar 时会把它一并打包，回放后该账号的请求 = Bearer 是自己、Cookie 里却背着别人的身份 → 平台按 Cookie 认证的端点直接认了 jar 残留身份。修复：快照与回放双侧过滤 `IDENTITY_COOKIE_BLACKLIST`（`__auth_token__`/`__auth_user__`/`__device_fp__`），只回放 WAF 会话对等非身份 Cookie；回放侧过滤使**存量已污染快照无需重新登录即自愈**。另：`isEnableSingleDeviceLogin:False`（平台 JWT 实测值）排除了单设备互踢假说。

## 3.7.1（2026-08-28）

**修复 3.7.0 回归实测缺陷：移除 IDB「历史库清扫」。** 复现症状：关全部 → 先 A 后 U，U 正常，但回到 A 后「管理端点不进、刷新后菜单消失」。根因：passthrough 标签页（bind 未及，ns 为空）的库无前缀，被其它标签页激活时的清扫 `deleteDatabase` 命中；该删除被活动连接阻塞挂起——标签页刷新时连接关闭，删除立即执行，库凭空蒸发。隔离后旧库已是无人读取的孤儿，清扫无害也无益，整体移除。另：E2E 台架新增 **CDP `IndexedDB` 域全量取证**（浏览器真实存储视图，绕过页面补丁，Worker 建库可见），检查点自动 dump 全部库/仓/键/样本。

## 3.7.0（2026-08-28）

**第六隔离平面：IndexedDB 命名空间**（E2E 台架实锤的泄漏根因修复）。取证链：平台前端把 **`isAdmin` 标志位与全量菜单树**缓存在 origin 级共享 IndexedDB 库 `DBFetch`（键 = URL 哈希、无账号维度）；免密恢复登录的标签页直接消费上一账号写入的条目——先管理员后普通用户 → 普通用户读到 `ADMIN=TRUE` + 130KB 管理菜单（象限「U 获得管理员」）；反向则管理员被精简菜单同化。该层完全绕开存储/Bearer/Cookie/HTTP 缓存/SW 五平面。对策：`indexedDB.open/deleteDatabase` 按账号前缀化（`__ql_ns_<accountId>__`，与存储平面同命名空间）、`databases()` 剥前缀回显、激活时清扫历史无前缀共享库（毒源）。已知残余：Web Worker 内开的 IDB 不受主世界补丁（待观测）。台架可复现验证：`npm run e2e`，探针现按「len+SHA1+isAdmin 位」判定级 dump DBFetch。

## 3.6.1（2026-08-28）

**修复（E2E 台架实测发现）：3.6 的 Cookie 登录快照从未执行。** token 首次捕获可能经 authHeader 出站嗅探通道（早于 `__auth_token__` 写入事件），而快照触发只挂在 storageWrite 分支——首捕后同一 token 再写入被去重跳过，快照永远错过登录时点，所有绑定标签始终运行在 `cookie=剥离` 模式。现把快照触发内聚到 `captureToken`（首捕即触发，双通道覆盖）。诊断：`applyBinding` 应出现 `cookie=回放<N>B` 而非 `剥离`。

## 3.6.0（2026-08-28）

**策略级修正（对齐 SessionBox 类产品的稳定核心）：Cookie 从「剥离」升级为「按账号回放」。**

此前 3.0 起的策略是剥离绑定标签页的出站 Cookie（基于「该站为纯 Bearer、服务端不看 Cookie」的结论）。四象限实测证明该前提不成立——平台至少存在一层依赖 Cookie/服务端会话亲和的鉴权，剥离使这类请求降级为匿名，与共享 jar 的先后顺序叠加产生了全部四种症状。SessionBox 类产品从不让标签页「无凭证」出请求：每个会话持有独立 Cookie 罐并持续回放。本版在 MV3 约束下实现等价机制：

- **登录时点全量快照**：账号 token 首次捕获（= 登录刚完成、真实 jar 恰为该账号会话）时，经 `chrome.cookies` 采集**含 HttpOnly 在内**的全量站内 Cookie 存入账号档案（此前 HttpOnly 对页面脚本不可见，Cookie 袋天然缺失）；
- **DNR Cookie 规则 set 回放**：绑定标签页所有出站请求的 Cookie 头由「remove」改为「set 本账号快照」，服务端始终看到一致会话身份；快照为空（未登录过）时保持剥离兜底；页内登出清空快照回到剥离；
- **父域覆盖**：AUTH/COOKIE 规则的 requestDomains 扩展为 [host, 父域]（DNR 语义含全部子域），网关/接口子域请求不再漏网；
- `open()` 绑定时即同步规则与回放值——复开标签页从第一刻起就是完整身份（症状①的冷启动半残窗口消除）。

**已知取舍**：快照仅在登录时点采集一次（此后真实 jar 会被后续登录污染，不可再作数据源）；若服务端在会话中经 Set-Cookie 轮转会话标识，该账号需重新登录刷新快照（JWT 主体不受影响）。

## 3.5.0（2026-08-28）

**重要修正：3.3 的缓存分区在 Chromium 上从未生效。** DNR `redirect.urlTransform` 是 Firefox 专属字段，Chromium 会以 `Unexpected property` 拒绝整个 updateSessionRules 批次（原子失败），3.3 的 CACHE 规则实际一条都没装上。本版重构该平面并新增第五平面：

- **缓存分区移至页面层**：MAIN 壳补丁 fetch/XHR，对同源 GET 幂等追加 `_qlck=t<tabId>`（tabId 由 bind 载荷携带；已含参数则跳过）。POST/PUT 与跨域不受影响；DNR 中已移除 CACHE 规则族。
- **第五平面：Service Worker / Cache Storage 封控**（SW_SHIELD_ENABLED）：拦截 `navigator.serviceWorker.register`（站点 SW 在网络栈内自建缓存、完全无视 DNR 改头与 `_qlck` 分区）；注销既有注册；`CacheStorage.prototype` 的 open/keys/has/delete 按账号命名空间键控、`match` 一律 miss 回落网络。这是「四象限泄漏」候选一（站点级 SW 缓存）的直接防线。
- 新增 `docs/CODEBASE_OVERVIEW.md` 代码库导读；E2E 台架扩容并新增 analyze-events / fix-verify / rule-probe 三个取证工具。
- 修复 shield-main 一个未用变量导致的类型检查失败。

## 3.4.0（2026-08-28）

**针对实测四象限症状的针对性加固 + 诊断工具化：**

- AUTH 改写范围扩展到 **sub_frame**（iframe 内嵌文档）：症状「管理端按钮可见但点不进、重开恢复」的候选解释之一是低代码平台把控制台放在 iframe 里——iframe 文档请求此前既无 Bearer（改写未覆盖）也无 Cookie（3.0 起剥离），服务端按匿名拒入；父层菜单数据走 XHR 所以按钮渲染正常。第二类事实「首次进入半残/刷新即好」同样符合冷启动窗口内的匿名请求。
- 主框架（main_frame）导航仍刻意不改写，避免影响静态资源与 SSO 跳转语义。
- 缓存分区规则保持开启；如仍有残余串号，使用诊断脚本定位下一层（站点 Service Worker / 设备指纹服务端绑定）。

### 诊断脚本（出现坏状态时，在对应标签页 DevTools Console 粘贴）

```js
copy(JSON.stringify({
  tokenPayload: (() => { const t = localStorage.getItem('__auth_token__'); if (!t) return null;
    try { return JSON.parse(atob(t.split('.')[1])); } catch { return t.slice(0, 24) + '…'; } })(),
  deviceFp: localStorage.getItem('__device_fp__'),
  authUser: (() => { try { return JSON.parse(localStorage.getItem('__auth_user__') || 'null'); } catch { return null; } })(),
  cookieView: document.cookie,
}, null, 2))
```

同时看 Network 面板一条权限/菜单类 GET 请求：确认 Query 里是否有 `_qlck=t…`、Size 列是否显示 `(ServiceWorker)` 或 `(disk cache)`。二者对照即可判定泄漏层。

## 3.3.0（2026-08-28）

**核心修复（实测「权限泄露方向跟随第一个登录的账号」）——第四平面：HTTP 缓存分区：**

- 根因定位：浏览器 **HTTP 缓存按 URL 存取且全 profile 共享、不区分凭证**。低代码平台把权限树/菜单等接口做成可缓存 GET，第一个登录账号的响应被缓存后，后续其他账号请求同 URL 直接命中缓存——请求不出浏览器，前三道防线（存储虚拟化/Bearer 改写/Cookie 剥离）全部无效。管理员先登录 → 普通用户看到管理员数据；普通用户先登录 → 管理员菜单被剥离。与实测症状完全一致。
- 修复：每个绑定标签页新增第三条 DNR 规则 —— 该站所有 GET XHR 的查询串自动追加常量参数 `_qlck=t<tabId>`，把共享缓存按标签页硬性分区（同标签内键稳定不影响缓存收益；跨标签必然不同键）。POST/PUT 写操作不受影响。
- 若服务端对未知 query 参数敏感，可在 `tab-rules.ts` 顶部将 `CACHE_PARTITION_ENABLED` 置 false 一键回退。
- 轮盘浮层未出现的说明（非故障）：页面内浮层注入要求扩展对当前站点有授权；未授权页面按设计降级为独立小窗。

### 升级注意

测试前关闭所有旧并行标签并重新打开（旧标签没有新规则）。另注意：本扩展修的是**本地呈现层串号**；若平台服务端存在真实的越权响应（以某凭证返回他人数据），需向平台方反馈——真正的权限边界必须在服务端强制。

## 3.2.0（2026-08-28）

**轮盘去壳 —— 默认无框浮层（按用户要求「只显示轮盘」）：**

- Chrome 扩展 API 无法去掉原生窗口边框，因此更换实现路径：普通网页上快捷键现在直接**在当前页面里铺开轮盘浮层**——毛玻璃暗色遮罩 + 圆角面板，没有任何系统窗口边框；再按一次快捷键 / Esc / 点遮罩关闭，选择后面单自动消失；
- 浮层与 3.1 独立版**同款视觉**：渐变环 Hub、SVG 连线、错峰入场、在线徽点、数字徽章；
- 打开期间锁定页面滚动、屏蔽对页面输入框的按键劫持（仅当焦点在输入控件时放行按键）；
- 降级链调整为：页面浮层 → （chrome:// 等受限页）独立小窗 → 标签页。独立小窗 UI（3.1）保留为兜底形态。

## 3.1.0（2026-08-28）

**轮盘 UI 全面重做（交互逻辑不变）：**

- 椭圆自适应布局：账号数变化时半径自动调整，≥9 个自动进入密集模式（头像/标签缩排），不再挤成一团或溢出窗口；
- 视觉：渐变环中心 Hub（在线时呼吸光环）、SVG 精确连线、错峰弹性入场动画、头像彩色光晕 + 右下角在线状态徽点、深色胶囊标签内嵌数字快捷键徽章；
- 头部实时统计「N 个账号 · M 个在线」；底部快捷键提示条 `<kbd>` 样式化；右上角悬停关闭按钮；
- 新空态卡片：「去并行管理页添加」一键直达。

## 3.0.0（2026-08-28）

**核心修复（实测「新增页签后旧用户权限信息又串了」）——网络平面 v3，第三道防线：**

- **出站 Cookie 头全量剥离**：真实 Cookie jar 是全标签页共享的，最后登录者的 `Set-Cookie` 会污染所有标签；凡靠 Cookie（而非 Bearer 头）鉴权的请求都会被服务端认成「最后登录者」。现对每个绑定标签页安装第二条 DNR 规则：该站**全部资源类型**的出站 `Cookie` 头一律移除 —— jar 对绑定标签完全隐身。目标站为无状态 JWT 设计（服务端不看 Cookie），剥离安全；页面自身取数走 Bearer 改头 + Cookie 袋虚拟化。
- 至此三重防线：① localStorage/cookie 存储虚拟化 ② Authorization 强制改写 ③ 出站 Cookie 剥离。

**轮盘双机制（快捷键顽固失效的最终方案）：**

- 新增**页面内浮层兜底**：弹窗窗口创建失败时，向当前 https 页面注入 Shadow DOM 浮层轮盘（幂等开关、Esc/数字键）；仍失败才降级为普通标签页；
- **角标现场诊断**：按快捷键若工具栏图标闪现 `→`，证明命令已到达当前版本后台（键位无冲突）；扩展重新加载后短显 `v3.0`，无需打开任何界面即可确认新代码已生效。

**授权管理改语义为「停用」（Chrome 拒绝回收授权的功能层解法）：**

- Chrome 的 `permissions.remove` 无法回收 required 权限（实测报错 *You cannot remove required permissions*）。现改为尽力回收 + **本地停用名单兜底**：被停用站点不再安装任何改头/剥离规则，列表红字显示「已停用」，可一键恢复使用；彻底回收仍指引 chrome://extensions 详情页手动收窄。
- 账号徽标新增「未授权 · 已暂停」状态（`enforcementOff`），网络平面健康状态对用户可见。

### 升级注意

1. 移除重装扩展后，确认卡片 **3.0.0** 且图标闪过 `v3.0` 角标；
2. 按你的 Ctrl+Shift+Q：图标闪 `→` = 键位通；未闪 = shortcuts 页键位未绑定到本版本；
3. 重测串号场景（见下）。

## 2.9.0（2026-08-28）

**实测缺陷修复：**

- **修复「站点管理无法移除授权」**：Chrome 的 `permissions.remove` 要求模式串与当初授予的原始字符串完全一致。现改为遍历 `permissions.getAll()` 返回的原始授权串逐个精确删除；删除后校验残留，若被更宽泛的通配授权（如 `*://*/*`）覆盖则弹窗说明并指引到 Chrome 扩展详情页手动收窄。全通配行（`*://*/*`）不再渲染为无意义的站点行。
- **修复快捷键仍打开旧 parallel 页**：取证确认当前后台键盘路径已不含 parallel.html 引用（旧版受限页兜底逻辑的驻留代码所致）。提供三重保险：
  1. 弹窗新增「账号选择轮盘」按钮（消息触发同一窗口逻辑），快捷键失效时始终可用；
  2. 新增 `wheel.toggle` 消息通道；
  3. 见下方「升级注意」的彻底清理步骤。
- 站点下拉为空的禁用项在构造时不再触发告警噪音（保持既有行为不变）。

### 升级注意（本次必须执行）

1. 在 `chrome://extensions` 点击 Akso Pass 的**移除**按钮，然后重新「加载已解压」选择 dist 目录——彻底清掉旧版本驻留的服务工作进程与键位注册；
2. 打开 `chrome://extensions/shortcuts`，找到「Akso Pass · 多账号并行 → 打开账号选择轮盘」，手动设置为 **Alt+Q**（若显示为空或仍是旧组合键）；
3. 重测快捷键与移除授权两个场景。

## 2.8.0（2026-08-28）

- **新增账号的站点改为下拉选择**：选项直接来自「站点管理」的真实授权清单；默认选中上次使用的站点（本地记忆 `ql:lastParHost`），无历史时优先默认站点。下拉为空时提示先去站点管理授权。
- **修复站点行「并行账号」计数脱节**：原实现站点清单与账号清单各自独立渲染、互不等待，计数停留在空快照上永远显示「暂无并行账号」。现统一装载顺序（先账号后站点）、账号数据每次刷新后同步重渲染站点行。
- **轮盘快捷键可靠性加固**：
  - 建议键位从 `Alt+Shift+Q` 改为 **`Alt+Q`**——`Alt+Shift` 是 Windows 输入语言切换的系统级组合，会吞掉/干扰扩展快捷键（此前表现为按键行为异常）；
  - 命令触发加 300ms 去抖，防系统连击导致「开又秒关」；
  - 弹窗创建失败时自动退化为普通标签页打开轮盘（保证任何环境下功能可达）。
  - 注意：键位修改需在 `chrome://extensions/shortcuts` 里确认实际生效值；若已手动自定义过，Chrome 会保留你的设置而不采用新建议键。

## 2.7.0（2026-08-28）

**修复实测串号缺陷（lyl 标签页首页名仍为 lyl、但个人信息与权限变成 T0601 的混合态）：**

- **新增 `document.cookie` 完全虚拟化**（关键修复）：该站登录后服务端经 `Set-Cookie` 把 token 副本写进全标签页共享的真实 Cookie jar，v2.6 未隔离此通道 —— 绑定标签页激活后，cookie 读改写入本账号命名空间的「Cookie 袋」（`__ql_cookies__`），真实 jar 永不再被读取；袋随命名空间内 `__auth_token__` 的增删改实时同步。
- **bind 载荷携带快照种子**：后台在 hello 应答与主动推送中一并下发该账号的 token/身份/指纹快照，MAIN 壳激活瞬间静默直灌命名空间——启动竞态窗口从「等页面回捕」收敛为零依赖。
- 两处泄漏通道（共享 cookie、无规则裸奔请求）至此全部封堵；配合 DNR 按标签改头形成三重防线。

### 升级注意

- 现存真实 Cookie jar 里残留最后一次登录（T0601）的副本：对绑定标签无影响（已虚拟化）；如需绝对干净可在目标站退出一次登录或清除站点 Cookie 后重新按账号打开。

## 2.6.0（2026-08-28）

- **轮盘唤起点解除限制**：快捷键轮盘从「向当前页面注入浮层」改为**独立扩展弹窗窗口**——浏览器任意位置（含 chrome:// 页、新标签页、扩展页）按 `Alt+Shift+Q` 都能唤起；在当前普通窗口内居中弹出，再次按键 = 关闭（幂等开关），失焦自动收起。在线账号优先排列。
- **并行管理页新增「站点管理」区块**：直接读取浏览器的真实站点权限清单（非自记账本），展示每个已授权 host 及其下并行账号数；支持「添加并授权」（输入 host 即弹出 Chrome 授权框）与「移除授权」（撤回后该站点的鉴权头改写立即失效）。

## 2.5.0（2026-08-28）

- **新增「账号选择轮盘」快捷键**：默认 `Alt+Shift+Q`，在当前页面弹出全屏轮盘，账号以彩色头像辐条均布、状态配色环标识在线情况；点击头像 / 数字键 `1-9` 直达对应账号标签页，`Esc` 或点空白关闭；同一页面再次按快捷键 = 关闭轮盘。受限页（chrome:// 等）自动退回并行管理页。
  - Chrome 平台限制：快捷键**无法由扩展程序代码指定**，如需修改请到 `chrome://extensions/shortcuts` 自定义（manifest 中已带建议键位）。
- **并行表单新增「添加」按钮**：位于「添加并打开」左侧，仅保存账号信息（页签名/账号名/密码）不开新标签页；后续从列表或轮盘打开。

## 2.4.0（2026-08-28）

**清理 2.1 时代遗留 UI（实测反馈：弹窗 / 站点管理 / 引擎区块 / 反复报错的事件日志）：**

- **弹窗重做为轻量启动器**：移除旧「免密切换会话」的站点下拉、会话表单与会话列表；仅保留「打开并行管理页」与「授权当前站点」（显示当前站点授权状态），底部版本号保留。
- **移除旧「站点管理」options 页**：manifest 去掉 `options_page`，删除 `src/ui/options/`；站点授权改为弹窗一键或并行页添加账号时内联完成。
- **并行管理页移除全部引擎区块**（新增引擎实例账号 / 引擎实例列表 / 事件日志，及引擎状态徽标）——纯浏览器模式成为唯一模式。
- **后台移除本地引擎依赖**：不再加载 NM host 连接器与重连循环（此前引擎未安装时每 5 秒探测失败、错误日志反复刷新的直接根源）；manifest 移除 `nativeMessaging` 权限。
- **移除旧会话模型入口**：右键菜单「将当前站点添加为会话站点」与 `Ctrl+Shift+E` 快捷键（manifest 去掉 `contextMenus` 权限与 `commands`）；`session.*` 消息接口保留但无 UI 调用（兼容残留数据）。

### 升级注意

- 本次为减法更新，功能无新增；重新加载扩展后请关闭并从弹窗重开并行页。
- 若需要本地引擎多开实例能力，请回退 2.3.0 及以下版本（该能力自此版本起从扩展 UI 中移除）。

## 2.3.0（2026-08-28）

纯浏览器多账号并行（不依赖本地引擎）：

- 新增「双平面隔离」并行模式：
  - 网络平面：DNR session 规则按标签页改写 `Authorization: Bearer <token>`（`background/core/tab-rules.ts`）；
  - 存储平面：MAIN world 壳将绑定标签页 localStorage 重定向到 `__ql_ns_<accountId>__` 命名空间 + ISOLATED 桥中继（`content/shield-main.ts` / `shield-bridge.ts`）；
  - 编排层：tabId↔accountId 绑定表、token 捕获→规则自动同步、标签生命周期清理（`background/core/parallel-session.ts`）。
- 新增 `ParallelAccount` 数据模型（IndexedDB v2 `accounts` store）：**页签名**（自定义标签标题，实时改名）、**账号名**、**密码**（AES-GCM 加密落库）。
- 并行管理页重做：顶部显性版本徽标；「新增并行账号」为主视图（host 预填目标站）；打开/聚焦/新标签页/改页签名/删除；在线状态徽标。
- 引擎多开区块降级为可选：未安装本地引擎时自动隐藏。
- manifest 权限新增 `declarativeNetRequestWithHostAccess`（配合既有站点动态授权，无新增安装警告）；新增两个 document_start 内容脚本（ISOLATED 桥 + MAIN 壳）。

### 升级注意

- 从旧版加载升级后，需在 `chrome://extensions` 点击刷新按钮，并**手动刷新所有已打开的目标站点标签页**，新的内容脚本才会注入。
- IndexedDB 版本 1 → 2 自动迁移，旧「免密切换」会话数据不受影响。

## 2.2.0

Monorepo 化 + 本地引擎（NM host / SQLite / spawn 多开实例）与并行管理页雏形。

## 2.1.0

单账号免密快速切换稳定版：登出→自动填表登录→标签标题改写为账号名。

# akso-pass · 多账号并行

纯浏览器 Chrome MV3 扩展：在**同一个浏览器窗口**内，对内部低代码平台（`tonbridge-config.aksoegmp.com`，无状态 JWT Bearer 鉴权）**并行在线多个账号**。每个账号一个独立标签页，账号间呈现层与网络层全链路隔离；账号轮盘（Alt+Q / Ctrl+Shift+Q）一键切换，账号与口令由**服务端**加密存放（必须登录云端账号库）。

## 它解决什么问题

该平台的登录态是多份共享资源的叠加（localStorage、Cookie jar、HTTP 缓存、IndexedDB、Service Worker、BroadcastChannel），同 origin 多账号天然互相污染——「先开谁，谁的身份分发给别人」。Akso Pass 用**七平面隔离**逐层切断：

| # | 平面 | 机制 | 实现位置 |
|---|---|---|---|
| 1 | 存储 | localStorage 重定向到 `__ql_ns_<accountId>__` 命名空间；`document.cookie` 虚拟化为账号「Cookie 袋」 | `content/shield-main.ts` |
| 1.5 | 广播 | `BroadcastChannel` 命名空间化（同源所有页签共享频道；`storage` 事件因键名前缀天然安全） | `shield-main.ts` |
| 2 | AUTH | DNR 按 tabId 强制改写 `Authorization: Bearer <token>`（xhr / websocket / sub_frame，host+父域） | `background/core/tab-rules.ts` |
| 3 | COOKIE | 出站 Cookie 头**按账号回放**（登录时点经 `chrome.cookies` 采集含 HttpOnly 的全量快照，身份类键过滤；空快照回退剥离） | `tab-rules.ts` + `parallel-session.ts` |
| 4 | CACHE | 同源 GET 请求追加 `_qlck=t<tabId>`，共享 HTTP 缓存按标签硬分区（页面层实现——Chrome DNR 无 `urlTransform`） | `shield-main.ts` |
| 5 | SW/Cache | 拦截站点 `serviceWorker.register` + 注销既有注册；`CacheStorage` 按账号命名空间键控 | `shield-main.ts` |
| 6 | IndexedDB | `indexedDB.open/deleteDatabase/databases()` 按账号前缀化（平台把 `isAdmin`+菜单树缓存在共享 IDB，是四象限串号的直接载体） | `shield-main.ts` |

> 平面编号沿用 `docs/CODEBASE_OVERVIEW.md` 的权威口径（存储 / **1.5 广播** / AUTH / COOKIE / CACHE / SW·Cache / IDB 共 **7** 个）。

> 历史教训：v3.3 的 CACHE 平面曾用 DNR `redirect.urlTransform` 实现——该字段 Chrome 从未支持（Firefox 专属），且 `updateSessionRules` 是原子批量，导致同批 COOKIE/AUTH 规则全部被拒、网络平面全死。v3.5 起改为页面层实现 + **逐条安装降级**。

## 安装

**用发布包（推荐，对方不需要 Node.js）**：解压 `akso-pass-<版本>.zip` →
`chrome://extensions`（Edge 为 `edge://extensions`）→ 打开「开发者模式」→
「加载已解压的扩展程序」→ 选**含 `manifest.json` 的那一层**。
逐步说明见 [`docs/INSTALL.md`](docs/INSTALL.md)。

**从源码装**：`npm install && npm run build`，然后加载 `dist/`。

## 打包与发布

```bash
npm run pack                 # = node scripts/pack-release.mjs：先 npm run build，再打 release/ 下的包
npm run pack -- --no-build   # 跳过构建，直接打现有 dist/
node scripts/pack-release.mjs --check release/akso-pass-4.6.7.zip   # 只验包
```

产物固定三件，命名与 tag 与 akso-workbench 一致：

| 项 | 规则 |
|---|---|
| 包名 | `akso-pass-<version>.zip`（解压后根层**直接**是 `manifest.json`、`background.js`、`content/`、`ui/`、`assets/`、`INSTALL.md`） |
| 校验 | `akso-pass-<version>.zip.sha256`（`<sha256>  <文件名>`） |
| 清单 | `release/latest.json`（`format: akso-pass-latest`），发布时拷进 akso-cloud 的 `web/downloads/akso-pass/latest.json` |
| tag | `v<version>`，Release 资产传 zip + `.sha256` + `latest.json` |

脚本会校验四处版本一致（根 `package.json`、`dist/manifest.json`、`src/shared/constants.ts` 的 `EXT_VERSION`），
并拒收 `*.ts`、`*.map`、`package.json`、`node_modules/`、`src/`；还会逐条核对 `manifest.json` 引用的文件都在包里。

> **发布需要用户明确指令**：没被要求「打包 release」时不建 tag、不发 Release、不改 akso-cloud 下载清单，只 patch +1 并构建 `dist/`。

## 开发

```bash
npm install        # 安装依赖
npm run build      # esbuild → dist/（三处版本号保持一致）
npm run check      # 幽灵依赖门禁 + tsc --noEmit
npm run verify:list            # 列出回归脚本
node tools/verify/run-all.mjs --static   # 静态回归（秒级，不需要浏览器）
```

**更新代码后务必在扩展卡片点「重新加载」**（Chrome 会缓存扩展 Service Worker 脚本，直接重启浏览器也可能复用旧脚本）。

## 文档索引

| 文档 | 内容 |
|---|---|
| [`docs/INSTALL.md`](docs/INSTALL.md) | **安装说明**：解压包怎么装、怎么升级、常见问题 |
| [`docs/USER-MANUAL.md`](docs/USER-MANUAL.md) | **用户手册**：安装、功能入口与操作说明（含截图） |
| [`docs/PROJECT-STATUS.md`](docs/PROJECT-STATUS.md) | **现状快照**：隔离平面总表（历史对照）、版本里程碑、安全边界 |
| [`docs/SECURITY.md`](docs/SECURITY.md) | **安全模型**：资产、信任边界、控制矩阵、残余风险与验证入口（v4.2.32） |
| [`docs/CODEBASE_OVERVIEW.md`](docs/CODEBASE_OVERVIEW.md) | 代码库导读：架构、关键模块、数据流、约定、风险 |
| [`CHANGELOG.md`](CHANGELOG.md) | 版本明细（含每轮缺陷的根因定位过程） |
| [`docs/BROWSER-ONLY-MULTILOGIN-RESEARCH.md`](docs/BROWSER-ONLY-MULTILOGIN-RESEARCH.md) | 历史调研：纯扩展多账号并行的方案论证与先例（v3.4 时代） |
| [`packages/extension/docs/DESIGN.md`](packages/extension/docs/DESIGN.md) | 历史设计文档（v2.1 免密切换时代；其「无法并行」结论已被推翻） |

## 已知边界

- **主动提权方向无法在客户端根治**：把普通用户抬成管理员需「接管服务端应答」，客户端篡改会导致白屏（无回退渲染路径，已实证）。真正的权限边界应在平台服务端（管理侧读接口未过滤、单设备登录未启用），建议向平台方反馈。
- **Web Worker 内打开的 IndexedDB** 不受主世界补丁（待观测）。
- Cookie 快照仅登录时点采集一次；若服务端在会话中轮转会话标识，该账号需重新登录刷新快照（JWT 主体不受影响）。
- 轮盘页面浮层需站点授权；未授权站点按设计降级为独立小窗。
- 上述每一项的补偿控制、**哪些是有意接受而不是漏修**、以及攻击面假设，见 [`docs/SECURITY.md`](docs/SECURITY.md)。

---

版本号约定：根 `package.json`、`packages/extension/manifest.json`、`src/shared/constants.ts` 的 `EXT_VERSION` 三处必须一致。

> **更名说明（2026-10-11）**：本项目由 `quick-login` 更名为 `akso-pass`，品牌名 `QuickLogin` → **Akso Pass**，版本 4.0.0。历史条目中的旧名保留不动。

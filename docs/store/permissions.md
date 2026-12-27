# 权限逐项理由（Version 4.9.20）

来源：`packages/extension/manifest.json`。以下理由可直接改写进 Dashboard 的「权限理由（Permission justification）」；每条都只说明一个权限的**具体用途**与**最小范围**，避免只写「为了正常工作」。

## `permissions`

| 权限 | Dashboard 理由（可直接粘贴） | 代码里的实际用途 / 范围 |
|---|---|---|
| `tabs` | 多账号工作台需要枚举已打开的账号标签页、识别每个标签页对应的账号并在切换时激活/复用该标签页；还用于在用户点击账号后新建并绑定标签页。没有此权限无法在标签页级别隔离和切换账号。 | `parallel.ts` 通过 `chrome.tabs` 查找/创建/激活账号标签页，读取标题判断绑定关系；`parallel-session.ts` 跟踪账号所属 tab。 |
| `cookies` | 为每个账号隔离平台 Cookie：登录后复制/维护账号专属 cookie jar，并在切换账号时向已授权站点写回该账号的 cookies；退出或删除账号时清理其专属 Cookie。只处理用户已授权并绑定的账号站点。 | `background/core/parallel-session.ts`（cookie 读写/清理，约 350 行起）；真实 cookie jar 不保存扩展账号的会话，会话保存在内存/session。 |
| `storage` | 保存扩展的界面设置、云端登录状态、账号库只读快照、可选 DeepSeek API Key、翻译历史设置与录制索引。均使用 `chrome.storage.local` / `chrome.storage.session` 的扩展自有存储，不注入页面。 | `shared/constants.ts` 的 storage key；`cloud-store.ts`、`llm-settings.ts` 等。 |
| `webRequest` | 识别已授权站点登录请求的响应状态，以便在自动登录后确认登录是否成功、更新标签页标题；不读取或上传无关请求正文。 | `parallel-session.ts` 的 `onHeadersReceived` 监听器（约 1809 行起）；只处理当前账号标签页及已授权 origin 的请求。 |
| `declarativeNetRequestWithHostAccess` | 仅对用户已授权的站点、且只对关联的账号 tabId 安装会话级 DNR 规则，按账号重写 Cookie/请求头等会话相关字段，防止同源账号互相串号。不会安装全局规则。 | `background/core/tab-rules.ts`；规则使用 `tabIds` 限定当前标签页。 |
| `webNavigation` | 跟踪页面跳转与登录重定向：把新开的账号标签页绑定到账号、识别网页登录页以触发自动填表，以及完成钉钉 OAuth 回跳后把授权结果交回扩展。只在扩展自身的受控标签页/已授权站点上处理。 | `parallel-session.ts`（新窗口/导航绑定）、`cloud-dingtalk.ts`（OAuth 回调）、`service-worker.ts`（错误页）。 |
| `activeTab` | 自动截图的「录制当前页签」只在用户点击扩展图标时由浏览器授予当前页签的临时访问，用于截图和采集点击/输入步骤；不申请全站常驻访问。 | `shot-capture` 消息、`shot` 页面与 popup 的录制按钮；授权在用户手势内发起。 |
| `scripting` | 在用户已授权的站点上运行隔离/自动登录/翻译等脚本；在执行前通过可选主机权限或 activeTab 的用户授权取得该页 access。 | `content-scripts` 注册、`scripting.executeScript`（自动填表/翻译控件/页面调试辅助等）。 |
| `alarms` | 扩展启动后及每隔 6 小时检查 Akso Cloud 上的 Akso Pass 更新清单，以提示用户有新版本可用；只用于扩展更新检查，不采集数据。 | `update-manager.ts` 注册 `update-check` 周期 alarm；`profile.ts` 手动检查仍可用。 |

## 主机权限（host permissions）

| 声明 | 理由 |
|---|---|
| `https://www.dragonrain.top/api/*` | Akso Cloud 账号库 API：登录、账号/站点/盒子/项目配置与云端凭据服务的调用。 |
| `https://www.dragonrain.top/downloads/akso-pass/*` | 读取 Akso Pass 的公开更新清单 `latest.json`，判断是否有新版本、获取版本说明和更新包信息。 |
| `https://jizi-1345427022.cos.ap-shanghai.myqcloud.com/*` | 仅在用户点击「下载并更新」并已登录 Akso Cloud 后，从云端返回的短时签名地址下载更新 ZIP；不访问其它对象。 |

## 可选主机权限（optional_host_permissions）

| 声明 | 理由 |
|---|---|
| `*://*/*` | 仅作为**可选申请范围**（Chrome 的可选主机权限必须写成宽松模式），不会静默授予。登录后用户在个人中心点击「一键授权所有站点」，扩展在该点击手势中直接调用 `chrome.permissions.request({origins:['*://*/*']})`，由浏览器弹窗明示确认 http/https 访问；未完成该授权时也可在轮盘选择账号时按具体 site origin 申请。授权后仍只对已同意隐私告知且已添加的站点动态注册页面脚本，新增站点或账号无需再次授权。不授权时不会读取/改写业务站点，也不会注入内容脚本。用户可随时在浏览器扩展设置中撤回。 |

> 说明：`*://*/*` 是审核时最容易引起追问的一项。建议在 Dashboard 的权限理由中如实写出「optional host permission, not granted by default; requested directly from the user's click on 'Authorize all sites at once' via chrome.permissions.request (or per-origin from the account wheel when not yet granted); content scripts are dynamically registered only for user-added, consented sites」。不能写成扩展默认拥有全站访问。

## 其他 manifest 字段

| 字段 | 值 / 理由 |
|---|---|
| `manifest_version` | 3（Chrome Manifest V3；CSP `script-src 'self'; object-src 'self'`） |
| `minimum_chrome_version` | 110；代码构建目标为 `chrome110`。 |
| `content_scripts` | 默认不注册任何站点常驻脚本；用户同意隐私告知并完成站点授权后，才由 `chrome.scripting.registerContentScripts` 按需注册与**已添加站点**匹配的脚本（全站可选权限只决定能否访问，不等于向所有站点注入）。 |
| `web_accessible_resources` | 只向已授权页面暴露翻译控件/样式等本地静态资源；不暴露可远程加载的脚本。 |
| `commands` | `Alt+Q` 账号轮盘、`Alt+W`（可选状态快捷键）、`Alt+1` 常用页面、`Ctrl+X` 取译文（仅在翻译面板；用户可在浏览器设置中改键）。 |
| `key` | 本地开发版 `dist/manifest.json` 带有固定公钥；默认 `npm run pack` 的 `stage()` 会移除 `key`，商店上传包不含它。站外自更新包由 `npm run release` 以 `pack --keep-key` 生成，**必须保留 `key`**；否则更新重载后扩展 ID 变化，`chrome.storage.local` 中的数据会丢失。 |
| `update_url` | 不写；Chrome Web Store 安装版仍走商店更新。4.9.20 的站外解压版另有个人中心自更新（见下）。 |

## 远程代码与审核员备注

- **4.9.20 含自更新（请勿选 Remote code: No）**：扩展启动及每 6 小时从 `https://www.dragonrain.top/downloads/akso-pass/latest.json` 检查新版本；发现新版在扩展图标显示 `NEW` 角标并在个人中心展示。用户点击「下载并更新」后必须选择当前加载的解压目录（验明其中 `manifest.json`、`background.js` 与运行包一致），再登录 Akso Cloud 换取短时 HTTPS 地址，下载并校验更新 ZIP（大小、SHA-256、版本号、manifest/入口、路径与 CRC）；更新卡片显示下载、校验、写入、重新加载四阶段进度条与实时文件进度。写入该目录、清理旧文件并替换入口后，弹窗提示用户确认「重新加载扩展」并刷新已打开的业务页面，确认后才调用 `chrome.runtime.reload()`（也可选择稍后）。更新包来自云端，不能在「Remote code」问卷中声明不使用远程代码。清单仅靠 HTTPS 域名真实性，无独立离线签名；写盘失败没有完整事务回滚。
- 除自更新外，扩展不动态执行其它远程 JavaScript，不使用 `eval` / `new Function`；CSP 仅允许 `'self'`。账号库、翻译结果与更新清单是数据；翻译内容仅作为数据发送，绝不作为代码执行。
- **Chrome Web Store 核查提示**：CWS 远程代码政策可能把上述自更新视为不被允许；提交 4.9.20 前先向平台确认，或单独提供不含自更新与相关权限的商店构建。
- 如审核员要求解释为何权限出现警告标签：`tabs`/`cookies`/`webRequest`/`webNavigation` 是多账号会话隔离与切换所必需，删除会直接破坏核心功能；`host_permissions` 已压缩到只列自己的 Akso Cloud 域名，其它站点全部走可选授权。

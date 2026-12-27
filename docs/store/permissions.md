# 权限逐项理由（v4.9.29）

来源：`packages/extension/manifest.json` 与对应源码。以下理由可直接粘贴到 Chrome Web Store Developers Dashboard 的 **Permission justification**，以及 Microsoft Edge Partner Center 隐私页的**权限理由**。每条要说明“做什么、何时触发、范围多大”。

## `permissions`（安装时授予）

| 权限 | 可直接粘贴的理由 |
|---|---|
| `tabs` | 多账号工作台需要枚举和识别账号标签页、在用户点击账号后新建或激活对应标签页，并把标签页绑定到账号以维持标签标题和会话归属。没有此权限无法进行标签页级多账号切换与管理。 |
| `activeTab` | 当用户点击扩展图标并选择“录制当前页签”时，临时访问当前页签以采集页面截图和点击/输入步骤。只用于用户明确触发的操作。 |
| `scripting` | 在用户已明确同意隐私告知并授予访问权限的站点上，运行账号隔离辅助、自动填表、翻译或操作录制脚本；也用于在授权页签内读取或设置界面状态。未授权站点不会注入页面脚本。 |
| `cookies` | 为已授权站点上的多个业务账号维护彼此隔离的登录 Cookie：切换时保存/恢复对应账号的 Cookie 集合，退出或删除账号时清理所属 Cookie。只处理用户已授权站点与已绑定账号标签页。 |
| `storage` | 保存扩展的界面设置、云端登录令牌、账号库只读快照、站点授权记录、可选的翻译设置与 API Key，以及本机录制索引。使用扩展自有存储，不写入业务网站页面。 |
| `webRequest` | 只观察已授权站点账号标签页的响应头，用于识别登录响应并更新自动填表结果和标签页状态；不读取响应正文、不拦截或修改请求、不向第三方发送。 |
| `declarativeNetRequestWithHostAccess` | 只对用户已授权的站点、只对已绑定的账号标签页安装会话级 DNR 规则，在会话隔离时重写请求头或 Cookie 标识，防止同源账号串号。规则用 tabIds 限定，不做全局网络拦截。 |
| `webNavigation` | 跟踪受控账号标签页的导航、重定向、新开目标与浏览器错误页，从而把标签页绑定到账号、识别登录页触发自动填表并恢复正确导航状态。只在扩展管理的标签页或已授权站点上使用。 |

## 主机权限（host permissions）

| 声明 | 可直接粘贴的理由 |
|---|---|
| `https://www.dragonrain.top/api/*` | 访问 Akso Cloud 自有账号库 API：登录与令牌刷新、同步项目/站点/盒子/账号配置，以及按需获取账号登录信息。只连接该固定 HTTPS 域名下的 `/api/*`。 |

## 可选主机权限（optional_host_permissions）

| 声明 | 可直接粘贴的理由 |
|---|---|
| `*://*/*` | 仅声明“用户可选授权”的范围，不代表默认拥有全站访问。Akso Pass 要操作的是用户自己的多个业务站点，无法预先枚举其域名。默认不申请访问任何业务站点；用户可在个人中心阅读原生提示后主动点击“一键授权所有站点”，由扩展在该用户手势内调用 chrome.permissions.request 并由浏览器弹窗确认；也可在打开具体账号或使用账号轮盘时只申请该站点 origin。未授权时不会向该站点注入内容脚本或读取页面。用户可在浏览器扩展设置或扩展的站点管理中随时撤回。 |

英文（适用于英文审核界面）：

```text
`*://*/*` declares the optional host-permission range only; it is NOT granted by default. Akso Pass operates on the user's own business web apps, whose domains cannot be enumerated in advance. No site access is requested until the user explicitly chooses to grant it: either by clicking "Grant all sites" in Profile and confirming the browser permission prompt, or by granting one specific site origin while opening an account or using the account switcher. Without a grant, no content scripts are registered or injected on that site. Grants can be revoked in browser extension settings at any time.
```

## 其它 manifest 字段

| 字段 | 当前值 / 说明 |
|---|---|
| `manifest_version` | 3；Manifest V3。 |
| `minimum_chrome_version` | `110`。Edge 同样基于 Chromium 110+。 |
| `content_scripts` | 静态 manifest 中不声明任何常驻内容脚本；只有用户同意隐私告知并完成相应站点授权后，才通过 `chrome.scripting.registerContentScripts` 按授权站点动态注册。 |
| `content_security_policy.extension_pages` | `script-src 'self'; object-src 'self'`；不允许远程脚本。 |
| `commands` | `Alt+Q` 账号轮盘、`Alt+W` 状态轮盘（取决于页面能力）、`Alt+1` 常用页面、`Ctrl+X` 输入框取译文；按键可在浏览器扩展快捷键页调整。 |
| `key` | 仅本地开发 `dist/manifest.json` 用于保持开发环境扩展 ID；`npm run pack` 的商店上传包会移除 `key`。 |
| `update_url` / `alarms` / `downloads` | 均未声明/不适用；扩展内没有版本检查、下载更新包或自行安装入口，更新仅由商店分发。 |

## 远程代码声明

- 两个商店均选择 **“否，我没有使用远程代码 / No, I am not using remote code”**。
- 打包产物由 esbuild 生成，CSP 仅允许 `'self'`。源码与 `dist/` 中检索不到 `eval(`、`new Function`；没有远程脚本加载、动态代码求值、混淆或远程安装器。
- 云端/翻译接口返回的是 JSON 数据（账号库、译文）而非可执行代码；翻译结果只作为文本显示或写入用户选择的剪贴板，不执行。
- 审核相关基线：没有 `update_url`、`alarms`、`downloads`、`identity`、`sidePanel` 等额外权限；`optional_host_permissions` 只在用户手势中申请。推荐保留在 Dashboard 可见的这份权限理由，不要只写“核心功能需要”。

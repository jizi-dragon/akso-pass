# Akso Pass · Chrome Web Store 上架材料

适用版本：**4.9.18**（2026-12-25）

分发方式：**Unlisted（不公开列出，仅持链接者可安装）**，免费。更新统一由 Chrome Web Store 分发。

本目录是提交 Chrome Web Store 用的文案、问卷草案与截图。产品事实以源码、[`USER-MANUAL.md`](../USER-MANUAL.md)、[`INSTALL.md`](../INSTALL.md) 与线上[隐私政策](https://www.dragonrain.top/privacy/akso-pass)为准。

## 交付索引

| 文件 | 用途 |
|---|---|
| [`上架说明.md`](上架说明.md) | **提交时打开这一份直接复制粘贴**：按 Dashboard 字段汇总的文案、权限理由、隐私问卷与审核员说明 |
| [`listing.md`](listing.md) | 商品名称、简介、详细描述、单一用途的展开说明 |
| [`permissions.md`](permissions.md) | 权限逐项理由、权限声明、远程代码声明 |
| [`data-disclosure.md`](data-disclosure.md) | 隐私实践问卷建议、Limited Use 声明、数据流说明 |
| [`reviewer-notes.md`](reviewer-notes.md) | 给审核员的测试步骤模板（提交前必须补齐测试账号） |
| [`submission-guide.md`](submission-guide.md) | 提交操作顺序、上传前核对、需要开发者本人完成的事项 |
| [`screenshots/`](screenshots/) | 5 张 1280×800 截图，顺序可直接按文件名使用 |
| [`promo-440x280.png`](promo-440x280.png) / [`promo-1400x560.png`](promo-1400x560.png) | 可选商店宣传图（小图 / 宽幅 Marquee），按 Dashboard 是否提供该栏位使用 |

## 本轮已完成

- **自更新已移除**：不再检查扩展版本、下载更新包、显示更新角标/横幅/弹窗；权限移除 `alarms` 与 `downloads/*`。升级统一走 Chrome Web Store，商店版本为 **4.9.18**。
- `npm run pack` 生成官方命名的 **4.9.18** 商店安装包（构建产物）与 `release/akso-pass-4.9.18.zip.sha256`、`release/latest.json`；**上传 Dashboard 的只有一个文件：`release/akso-pass-4.9.18.zip`**。
- 5 张 **1280×800** 实测界面截图 + 2 张可选宣传图（440×280 / 1400×560）。截图来自加载真实 `dist/` 的隔离测试配置，使用合成演示数据，不含真实账号/凭据/站点。
- 线上隐私政策：<https://www.dragonrain.top/privacy/akso-pass>，生效日期 **2026-12-25**；DeepSeek API Key 保存在 `chrome.storage.local`、更新/重载/重启后仍保留。4.9.18 仅移除自更新入口，不新增数据收集。
- 文案、权限理由、数据披露问卷草案、审核员步骤模板与可复制总表已同步到 4.9.18。

## 提交前仍需开发者本人确认（不能由助手代办）

1. **Google 账号与开发者注册**：登录 Chrome Web Store Developer Dashboard、一次性注册费、发布者身份验证、两步验证。
2. **审核测试账号**：按 [`reviewer-notes.md`](reviewer-notes.md) 填入一个可供 Google 审核员登录的 Akso Cloud 测试账号，以及一个已授权的测试站点/业务账号。Akso Pass 的账号库核心功能需要 Akso Cloud 登录；没有测试凭据审核员可能无法完成核心流程验证。
3. **对问卷和声明作最终确认并提交**：数据披露、Limited Use 承诺、地区、价格（免费）等必须由账号持有人确认后提交。助手已填写可直接粘贴的草案，但不能代替本人作法律声明或点击最终提交。

## 提交前需要知道的风险

- **Visibility 选择 Unlisted**：不是 Public；不要把链接公开发布到无关渠道，只发给拿到链接的用户。
- **单一用途**：主功能是多账号隔离工作台，翻译是默认关闭的可选辅助。若审核员认为两者不属于同一用途，可另出商店构建隐藏翻译入口（需同步隐私问卷），当前包保留可选翻译。
- **权限范围**：`optional_host_permissions: ["*://*/*"]` 只作为用户主动添加/打开站点时通过 `chrome.permissions.request` 申请具体 origin 的入口，不代表默认拥有全站访问；账号库依赖远端服务，商店页面应明说需要 Akso Cloud 账号。
- **升级清理**：4.9.18 首次启动会清理旧版留在 `chrome.storage.local` 的 `ql:updateState` 及遗留角标；不含用户数据，也不影响登录与 Key。

## 相关命令

```powershell
npm run typecheck
npm run build
node tools/verify/run-all.mjs --static
npm run pack
```

> `npm run release`（COS 上传、改下载清单）是站外分发流程，不在 Chrome Web Store 上架提交范围内。

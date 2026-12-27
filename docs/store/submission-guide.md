# Chrome Web Store 提交指南（v4.9.20）

> **重要：4.9.19 起已恢复扩展内自更新，当前 v4.9.20 增加更新进度条与完成确认弹窗（个人中心下载更新包，确认后重载），与 4.9.18 的「无自更新 / 无远程代码」口径不同。** Chrome Web Store 将下载并执行更新包视为远程代码；提交 4.9.20 前请先确认政策，或另出不含自更新的商店构建。本页以下有关 Remote code 的旧文字已更正；现有旧版上传包不适用于 4.9.20。
>
> 2026-12-25 整理。Developer Dashboard 的菜单名称会随版本变化，但流程基本一致；如遇界面更新，按字段含义对应使用。**直接复制用的字段在 [`上架说明.md`](上架说明.md)。**

分发方式：**Unlisted**（不公开列出，仅拿到链接者可安装），免费。更新由 Chrome Web Store 分发。

## A. 助手已经完成

- [x] 代码与文档版本统一为 **4.9.20**；个人中心自更新显示四阶段进度条，写入完成后弹窗提示用户确认重新加载并刷新业务页面，可选稍后；`alarms`、下载清单与 COS 主机权限沿用 4.9.19。
- [x] typecheck / build、`tools/verify/verify-update.mjs` 与全量静态验证通过；当前仅本地构建 `dist/`，**尚未执行 `npm run pack`**、未生成 4.9.20 ZIP，未上传或发布到云端。
- [x] `akso-cloud/web/privacy-akso-pass.html` 已提交（commit `a914a6e`）并同步到生产，线上隐私政策生效日期为 2026-12-25；4.9.20 不新增数据收集。
- [ ] 确认分发方向并完成 `npm run pack`，才上传新生成的 4.9.20 包；仓库里的 `release/akso-pass-4.9.19.zip` / `4.9.18.zip` 都是旧构建，不能代替新包。
- [x] 5 张商店截图（1280×800）与可粘贴的 listing / 权限理由 / 隐私问卷草案；新增 [`上架说明.md`](上架说明.md) 作为唯一复制页。

## B. 提交前只有你能做的

### 1. 开发者账号

1. 打开 <https://chrome.google.com/webstore/devconsole>，用你的 Google 账号登录。
2. 若是第一次发布：完成发布者验证（显示名称、联系邮箱验证、可能的身份确认）和一次性开发者注册费（金额以页面为准）。
3. 开启 Google 账号两步验证（Dashboard 会提醒）。

### 2. 准备审核测试资料（最重要）

按 [`reviewer-notes.md`](reviewer-notes.md) 把 `{待填写}` 替换为真实可用的：
- 一个仅供审核的 Akso Cloud 账号（建议独立、可重置）；
- 一个审核员可以打开并登录的业务测试站点与账号。

**不要把真实密码写入仓库、聊天或截图**；只在 Dashboard 的 reviewer notes 或密码共享处填写。测试数据应尽量少、与个人主账号分开，审核结束后可修改密码。

### 3. 新商品上传

1. Dashboard →「新增项目 / New item」→ 在确认自更新政策合规并执行 `npm run pack` 后，上传生成的 `release/akso-pass-4.9.20.zip`（不要上传旧包、源码目录或未打包目录）。
2. **Store listing（商品详情）**：逐项粘贴 [`上架说明.md`](上架说明.md) 的商品名称、简短说明、详细说明、单一用途；类别选 Productivity；语言中文（简体）；隐私政策 URL 用 <https://www.dragonrain.top/privacy/akso-pass>。
3. **Graphic assets（图片素材）**：上传 `docs/store/screenshots/` 下 5 张图（1280×800）。若 Dashboard 要求截图顺序：01 账号中心 → 02 盒子管理 → 03 添加账号 → 04 翻译 → 05 自动截图。不要在截图里放真实数据。
   - 可选宣传图：`docs/store/promo-440x280.png`（小宣传图）、`docs/store/promo-1400x560.png`（宽幅 Marquee）；Dashboard 显示对应栏位时可直接上传。
4. **Permissions / 权限理由**：从 [`上架说明.md`](上架说明.md) 的「权限理由」复制每项；重点解释 `tabs`、`cookies`、`webNavigation`、optional host 的明示授权（登录后「一键授权所有站点」或按站点授权），以及 `alarms`、发布清单和 COS 下载主机。
5. **Privacy practices（隐私实践）**：按 [`上架说明.md`](上架说明.md) 的「隐私实践问卷」复制并勾选；Limited Use 声明全部确认。**4.9.20 含自更新，不能选「不使用远程代码 / Remote code: No」**；先确认政策，或提供不含自更新的商店构建再选。
6. **Distribution（分发）→ Visibility（可见性）**：选 **Unlisted（不公开列出）**；免费；选择你要发布的国家/地区。
7. **Reviewer notes**：粘贴 [`上架说明.md`](上架说明.md) 的「给审核员的说明」；`{待填写}` 的真实测试账号只留在 Dashboard，不入库。
8. 通读确认后点「提交审核 / Submit for review」。第一次审核可能需要数天；留意 Dashboard 邮件。

### 4. 上传前最后过一遍

- [ ] 已确认 4.9.20 自更新与远程代码政策相容（否则提供商店专用构建）；上传的才是对应的新包，不是旧 4.9.18 包、源码或手改 zip。
- [ ] 隐私政策 URL 可公开打开且免登录。
- [ ] 截图/listing/reviewer notes 不含真实账号、口令、邮箱或客户名称（截图使用合成演示数据）。
- [ ] Dashboard 的 Visibility 是 **Unlisted**，不是 Public；价格免费。
- [ ] `{待填写}` 的审核账号已补到 Dashboard 表单里。
- [ ] Permissions 框已包含 `alarms`、`https://www.dragonrain.top/downloads/akso-pass/*`、`https://jizi-1345427022.cos.ap-shanghai.myqcloud.com/*` 的理由；权限声明来自 4.9.20。

## C. 审核反馈时的快速处置

- **被问“为什么需要 tabs / cookies 等”**：直接引用 [`上架说明.md`](上架说明.md) 的逐项理由；不要只回答“核心功能所需”。
- **被问 optional host `*://*/*`**：强调是可选范围、不默认授予：登录后由用户点击「一键授权所有站点」，扩展在点击手势里直接调用 `chrome.permissions.request`，由浏览器弹窗确认；未授权时也可按站点申请。页面脚本仍只对已同意且已添加的站点动态注册，没有静态全站 content_scripts。
- **被问更新机制**：如实说明 4.9.20 的个人中心有扩展内自更新：启动/每 6 小时检查清单，用户点下载并选择安装目录后下载经校验的更新包，页面显示四阶段进度条，写入完成后弹窗提示用户确认重新加载扩展、刷新已打开的业务页面。不得回答「扩展不下载或执行远程代码」；如审核不接受，另出商店构建。
- **被质疑单一用途**：可另出商店构建隐藏翻译入口；当前包保留默认关闭的可选翻译。需重新 bump 版本、重新 build/pack，并同步问卷。
- **被质疑缺测试账号**：补充 reviewer notes（不要改代码）后重新提交说明。
- **被质疑隐私披露不全**：对照 `data-disclosure.md` 中的本地处理说明与线上隐私政策；若 Dashboard 新增类别，以界面口径补充。

## D. 提交后不要做

- 不要手工改 release zip、sha256 或最新版本清单。
- 不要运行 `npm run release`（那是站外自动分发用的 COS 上传/更新清单流程，不在本次商店上架范围内）。
- 不要把 Dashboard 密码、验证码、审核账号密码写进仓库或截图。

## E. 官方链接

- Developer Dashboard：<https://chrome.google.com/webstore/devconsole>
- Chrome Web Store User Data FAQ：<https://developer.chrome.com/docs/webstore/program-policies/user-data-faq>
- 权限政策：<https://developer.chrome.com/docs/webstore/program-policies/permissions>
- 远程代码政策：<https://developer.chrome.com/docs/webstore/program-policies/mv3-requirements>
- 隐私政策（已上线）：<https://www.dragonrain.top/privacy/akso-pass>

# Chrome Web Store 提交指南（v4.9.24）

> 2026-12-25 整理。Developer Dashboard 的菜单名称会随版本变化，但流程基本一致；如遇界面更新，按字段含义对应使用。**直接复制用的字段在 [`上架说明.md`](上架说明.md)。**

分发方式：**Unlisted**（不公开列出，仅拿到链接者可安装），免费。更新由 Chrome Web Store 分发。

## A. 助手已经完成

- [x] 代码与文档版本统一为 **4.9.24**；更新统一由 Chrome Web Store 分发，扩展内不含版本检查、下载更新包或自动安装入口。Alt+Q 轮盘支持 A/D 循环切换项目、W/S 仅在当前项目内循环切换盒子。
- [x] 重新 typecheck / build / pack，并跑相关验证（详见 `npm run pack` 与最终回复中的验证摘要）。
- [x] `akso-cloud/web/privacy-akso-pass.html` 已提交（commit `a914a6e`）并同步到生产，线上隐私政策生效日期为 2026-12-25；4.9.24 不新增数据收集。
- [x] `npm run pack` 只生成官方命名发布物：`release/akso-pass-4.9.24.zip` 与 `release/akso-pass-4.9.24.zip.sha256`，不生成自更新清单。**上传 Dashboard 的只有一个文件：`release/akso-pass-4.9.24.zip`**。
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

1. Dashboard →「新增项目 / New item」→ 上传 `release/akso-pass-4.9.24.zip`（确保是本地刚打的包，不是仓库源码目录或旧 zip）。
2. **Store listing（商品详情）**：逐项粘贴 [`上架说明.md`](上架说明.md) 的商品名称、简短说明、详细说明、单一用途；类别选 Productivity；语言中文（简体）；隐私政策 URL 用 <https://www.dragonrain.top/privacy/akso-pass>。
3. **Graphic assets（图片素材）**：上传 `docs/store/screenshots/` 下 5 张图（1280×800）。若 Dashboard 要求截图顺序：01 账号中心 → 02 盒子管理 → 03 添加账号 → 04 翻译 → 05 自动截图。不要在截图里放真实数据。
   - 可选宣传图：`docs/store/promo-440x280.png`（小宣传图）、`docs/store/promo-1400x560.png`（宽幅 Marquee）；Dashboard 显示对应栏位时可直接上传。
4. **Permissions / 权限理由**：从 [`上架说明.md`](上架说明.md) 的「权限理由」复制每项；重点解释 `tabs`、`cookies`、`webNavigation` 与 optional host 的授权方式。可选全站权限仅在用户主动点击「一键授权所有站点」后由浏览器弹窗确认，也可按站点单独授权。本版不含 `alarms` 或更新下载主机权限。
5. **Privacy practices（隐私实践）**：按 [`上架说明.md`](上架说明.md) 的「隐私实践问卷」复制并勾选；Limited Use 声明全部确认；`Remote code` 选择「不使用远程代码」。
6. **Distribution（分发）→ Visibility（可见性）**：选 **Unlisted（不公开列出）**；免费；选择你要发布的国家/地区。
7. **Reviewer notes**：粘贴 [`上架说明.md`](上架说明.md) 的「给审核员的说明」；`{待填写}` 的真实测试账号只留在 Dashboard，不入库。
8. 通读确认后点「提交审核 / Submit for review」。第一次审核可能需要数天；留意 Dashboard 邮件。

### 4. 上传前最后过一遍

- [ ] 上传的是 `release/akso-pass-4.9.24.zip`，不是旧包、不是源码，也没有手动改 zip。
- [ ] 隐私政策 URL 可公开打开且免登录；4.9.24 不新增数据收集。
- [ ] 截图/listing/reviewer notes 不含真实账号、口令、邮箱或客户名称（截图使用合成演示数据）。
- [ ] Dashboard 的 Visibility 是 **Unlisted**，不是 Public；价格免费。
- [ ] `{待填写}` 的审核账号已补到 Dashboard 表单里。
- [ ] Permissions 框里没有 `alarms` / 更新下载主机的旧理由残留；权限声明来自 4.9.24。

## C. 审核反馈时的快速处置

- **被问“为什么需要 tabs / cookies 等”**：直接引用 [`上架说明.md`](上架说明.md) 的逐项理由；不要只回答“核心功能所需”。
- **被问 optional host `*://*/*`**：强调这是 Chrome 可选主机权限的声明范围，不是默认访问。用户可在个人中心点击「一键授权所有站点」主动申请全站可选授权，也可在打开账号/使用 Alt+Q 时逐站点申请；两者都需浏览器弹窗确认，且没有全站常驻 content_scripts。
- **被问更新机制**：说明更新仅由 Chrome Web Store 分发，扩展内无版本检查、下载或自动安装入口，不含 `alarms` 或远程执行代码。
- **被质疑单一用途**：可另出商店构建隐藏翻译入口；当前包保留默认关闭的可选翻译。需重新 bump 版本、重新 build/pack，并同步问卷。
- **被质疑缺测试账号**：补充 reviewer notes（不要改代码）后重新提交说明。
- **被质疑隐私披露不全**：对照 `data-disclosure.md` 中的本地处理说明与线上隐私政策；若 Dashboard 新增类别，以界面口径补充。

## D. 提交后不要做

- 不要手工改 release zip 或 sha256。
- 主分支只保留 Chrome Web Store 出包流程，不包含云端上传或更新清单发布脚本。
- 不要把 Dashboard 密码、验证码、审核账号密码写进仓库或截图。

## E. 官方链接

- Developer Dashboard：<https://chrome.google.com/webstore/devconsole>
- Chrome Web Store User Data FAQ：<https://developer.chrome.com/docs/webstore/program-policies/user-data-faq>
- 权限政策：<https://developer.chrome.com/docs/webstore/program-policies/permissions>
- 远程代码政策：<https://developer.chrome.com/docs/webstore/program-policies/mv3-requirements>
- 隐私政策（已上线）：<https://www.dragonrain.top/privacy/akso-pass>

# Akso Pass · Chrome Web Store 上架材料

> **4.9.19 起恢复扩展内自更新（用户明确要求），当前 4.9.20 增加更新进度条与完成确认弹窗**。本目录原有「无自更新 / 无远程代码」口径只适用于 4.9.18；当前扩展会从云端下载更新 ZIP、写入用户选择的解压目录，并在用户确认后调用 `chrome.runtime.reload()`。Chrome Web Store 将下载并执行更新包视为远程代码；4.9.20 **不能**沿用「Remote code: No」的声明。上架前请先确认政策，或另外提供不含自更新的商店构建。以下上架内容仍需按该事实复核，不能直接提交。

当前开发版本：**4.9.23**（2026-12-27，修复 Alt+Q 在未授权站点时的授权链路，并新增登录后「一键授权所有站点」；页面脚本仍只注册到已添加的站点。仅站外自更新分发，不发布正式 Release，也不作为已过审的商店更新）

分发方式：如获准上架，仍按 **Unlisted**（不公开列出，仅持链接者可安装）、免费；商店安装版的更新由 Chrome 分发。站外解压版另有 4.9.23 的个人中心自更新。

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

## 当前事实与风险（4.9.20）

- **自更新已恢复**：启动和每 6 小时检查 `latest.json`，发现新版时显示更新提示与 `NEW` 角标。用户在个人中心点击「下载并更新」→ 选择当前加载的解压目录 → 登录云端换取短时下载地址 → 校验 ZIP 的大小、SHA-256、版本、路径与 CRC → 写新文件、清理旧文件 → 替换 `manifest.json`、`background.js`。更新卡片显示下载、校验、写入、重新加载四阶段进度条与实时文件进度；写入完成后先弹窗提示「重新加载扩展」和「刷新已打开的业务页面」，用户确认后才调用 `chrome.runtime.reload()`，可点「稍后」。没有登录不会下载；失败不会重载。
- 权限恢复 `alarms`、`https://www.dragonrain.top/downloads/akso-pass/*`、`https://jizi-1345427022.cos.ap-shanghai.myqcloud.com/*`；原 `api/*` 与 optional host 还在。
- **远程代码风险**：扩展会下载并在用户选定的本地目录执行云端更新包。更新清单依赖 HTTPS 域名真实性，没有独立离线签名，写盘失败没有完整事务回滚。这与商店「不使用远程代码」政策存在直接冲突；`上架说明.md`、`permissions.md`、`data-disclosure.md` 等已据此纠正，**不要再用 4.9.18 的 No 声明提交 4.9.20**。
- 5 张 **1280×800** 实测界面截图 + 2 张可选宣传图仍可用；均为 4.9.18 合成演示数据，未含 4.9.20 更新面板。
- DeepSeek API Key 仍保存在 `chrome.storage.local`，更新/重载/重启后保留。
- 4.9.23 仅用于站外自更新分发，**不要作为 4.9.18 商店包的增量更新提交**。它把未授权站点的 Alt+Q 权限申请放回轮盘窗口的点击手势内，新增登录后经浏览器明示确认的「一键授权所有站点」，并完善权限失败诊断；4.9.22 的功能（未登录不显示更新内容、下载前强制刷新云端清单）保持。

## 提交前仍需开发者本人确认（不能由助手代办）

1. **先确认分发方式**：若坚持 Chrome Web Store，请先向平台确认 4.9.20 的自更新是否符合远程代码政策，或另做不含自更新的商店构建（需 bumped 版本、重建验证与诚实问卷）。
2. **Google 账号与开发者注册**：登录 Chrome Web Store Developer Dashboard、一次性注册费、发布者身份验证、两步验证。
3. **审核测试账号**：按 [`reviewer-notes.md`](reviewer-notes.md) 填入一个可供 Google 审核员登录的 Akso Cloud 测试账号，以及一个已授权的测试站点/业务账号。Akso Pass 的账号库核心功能需要 Akso Cloud 登录；没有测试凭据审核员可能无法完成核心流程验证。
4. **对问卷和声明作最终确认并提交**：数据披露、Limited Use 承诺、地区、价格（免费）等必须由账号持有人确认后提交。助手已填写可直接粘贴的草案，但不能代替本人作法律声明或点击最终提交。

## 相关命令

```powershell
npm run typecheck
npm run build
node tools/verify/run-all.mjs --static
node tools/verify/verify-update.mjs
npm run pack
```

> `npm run release`（COS 上传、改下载清单）是站外分发流程，不在 Chrome Web Store 上架提交范围内。

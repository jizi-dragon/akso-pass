# 谷歌 Chrome Web Store / Microsoft Edge 加载项分步提交指南（v4.9.29）

整理日期：2026-12-28。材料均已放在 `docs/store/`；上传包在 `release/akso-pass-4.9.29.zip`（以 `npm run pack` 实际输出为准）。

## 0. 先准备（两店共用）

1. 拥有 Chrome Web Store 开发者账号（需要开发者注册，费用与验证要求以 Dashboard 实时页面为准）及 Microsoft Partner Center 账号；建议发布者使用公司账号并准备支持邮箱 `753696108@qq.com`。
2. 准备**审核专用普通账号**（非管理员），账号内创建 1 个演示项目、1–2 个盒子、关联站点和已保存账号；密码与其他演示凭据填在审核说明里，不写进本仓库。
3. 确认演示站点在审核网络可达、验证码不阻塞核心体验；测试数据不要包含任何真实客户/个人数据。
4. 在干净 Chrome / Edge 中用审核账号走一遍[审核员测试说明](reviewer-notes.md)；确认帮助中心隐私 URL `https://www.dragonrain.top/privacy/akso-pass` 可匿名访问且内容与当前实际提供方一致。

## 1. 生成上传包（仓库根 `akso-pass`）

```powershell
npm ci
npm run build
npm run check
npm run pack
```

`npm run pack` 会验证版本、manifest 引用与包结构，产出 `release/akso-pass-4.9.29.zip` 和 `.sha256`。也可用 `npm run pack -- --no-build` 在刚构建通过后打包。**不要**把本地 `dist/` 直接压成 zip 上传（开发 `key`、旧文件等不应进商店包）；不要在商店 Dashboard 之外创建 GitHub Release 或上传发布物，除非你本人明确要进行对外 Release。

## 2. Chrome Web Store 提交流程

1. 打开 [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole)，完成开发者账号入驻（邮箱验证、发布者资料、可能的身份/付款验证）。
2. 点击 **New item / 新增商品**，上传 `release/akso-pass-4.9.29.zip`。上传后确认页面显示版本 `4.9.29`、Manifest V3；处理任何静态包 warning（无阻塞错误才进入下一步）。
3. **Store listing / 商品详情**：
   - Name、Short description、Detailed description：从[listing.md](listing.md)中文粘贴。当前 `manifest.json` 的 description 已经是同一句 80 字符短说明；若旧 item 已存在且描述不一致，先在后台修改并确认保存。
   - Icon、Screenshots：使用 `docs/store/chrome-icon-128.png`（如该字段要求上传）与 `docs/store/screenshots/01-accounts.png` 到 `05-profile.png` 五张，按顺序。
   - Promo tiles：`promo-440x280.png`、`promo-1400x560.png`（可选；要求写“宣传图可直接用”）。
   - Category 选 Productivity，Language 中文（简体）；Website 和 Privacy policy URL 见 listing。Support email 填 `753696108@qq.com`。
   - 如要仅内部使用：Visibility 选 **Unlisted**；如要商店公开搜索，选 Public 并检查运营方是否可接受公开审核。
4. **Privacy practices / 隐私权规范**：按 [data-disclosure.md](data-disclosure.md) 勾选真实处理的数据类别与有限使用目的。不要勾广告/出售/信用评估；远程代码选 **No**；数据加密传输填 Yes（HTTPS）；隐私政策 URL 填 `https://www.dragonrain.top/privacy/akso-pass`。
5. **Permissions justification / 权限理由**：按 [permissions.md](permissions.md) 逐条粘贴；尤其 `optional_host_permissions` 的 `*://*/*` 理由要说明是 optional、不默认授予、只对用户明确授权的业务站点生效。单选“使用远程代码：否”。
6. **Test instructions / 测试说明**：把[reviewer-notes.md](reviewer-notes.md)中已替换好真实审核账号/演示站点的那段粘到 Reviewer notes（根据后台字段长度如有限制则保留第 1–4 关键步骤）。如界面有 Test account 专用字段，按页面要求填写账号口令；不要把口令写到 Store listing 公共文案。
7. 点 **Submit for review / 提交审核**。常见状态：Pending review → In review → Published / Rejected；保留 Submission ID 与审核邮件。若被拒，不要立刻重复上传同包，先按拒绝理由和[合规检查与调整建议](合规检查与调整建议.md)对应调整。

## 3. Microsoft Edge Partner Center 提交流程

1. 打开 [Microsoft Partner Center（Edge 扩展）](https://partner.microsoft.com/dashboard/microsoftedge/overview)，用 Microsoft 账号登录并完成发布者注册（可能需要验证）。
2. 新建 Edge submission，进入 **Packages** 上传同一个 `release/akso-pass-4.9.29.zip`。确认 Manifest V3、版本 4.9.29 被识别，无阻塞 error。
3. **Store listing / 商店详情**：
   - 短描述来自包内 `manifest.json` 的 description；如后台可编辑，与[listing.md](listing.md)一致。
   - Description：粘[listing.md](listing.md)完整中文详细说明（>250 字符）。语言、类别（工作效率）按页面实际可选项填写。支持邮箱 `753696108@qq.com`，官网 `https://www.dragonrain.top`。
   - Logo（必需）：上传 `docs/store/edge-icon-300.png`（300×300，1:1）。
   - Screenshots：上传 `screenshots/` 五张 1280×800 PNG（≤6 张）。
   - Small promotional tile（可选）：`promo-440x280.png`；Large promotional tile（可选）：`promo-1400x560.png`。
   - 可选搜索词：`多账号`、`多开`、`账号管理`、`自动填表`、`翻译`。
   - Availability：仅内部/获链接用户安装选 **Hidden**；公开搜索选 Public。具体选项名称以后台页面为准。
4. **Privacy / 隐私**：按[data-disclosure.md](data-disclosure.md)的 Edge 部分填写权限理由、数据收集/使用/共享、是否用于广告/信用评估、远程代码声明；隐私 URL 用 `https://www.dragonrain.top/privacy/akso-pass`。
5. **Test instructions / Notes for certification**：粘[reviewer-notes.md](reviewer-notes.md)英文或中文章节（替换审核账号和演示站点后）。若 Partner Center 对可见性字段另有 review notes 字数限制，优先保留“审核账号 → 打开账号 → 授权站点 → Alt+Q → 退出登录”的路径。
6. 提交并等待认证报告。拒绝/警告按具体条款处理；素材或隐私/权限问题先修文档/线上隐私页，产品功能争议按合规文件方案调整。

## 4. 提交前最终人工核对单

- [ ] 两店上传同一个 zip，`manifest.json` 版本 `4.9.29`，`npm run pack` 自检通过。
- [ ] Chrome 的 short description 与当前 `manifest.description` 一致（80 字符）；详细说明不含旧版“已移除浏览器授权登录”等过期承诺。
- [ ] 隐私政策 URL 公网 200，匿名可见；网站/支持邮箱真实可达；如果翻译商/数据存储地变了，线上隐私页、data-disclosure、审核说明同步。
- [ ] 至少 1 张、至多 6 张 1280×800 截图；Edge 300×300 Logo；Chrome/Edge 图标均为 PNG，无透明边过界或旧版本号。
- [ ] 审核普通账号可登录、非管理员、演示数据足够、密码有效期覆盖审核周期；未把真实密码写进公开文档或 commit。
- [ ] Chrome Dashboard 的单用途、权限理由、Limited Use、远程代码、数据类别与文案一致；Edge 隐私页同样填写完整。
- [ ] 公开 listing 前确认公司同意公开分发；仅内部使用则坚持 Unlisted/Hidden。
- [ ] 提交后保留 Submission ID、截图、提交时间和材料版本；收到结果后记录到上架台账/Release 记录，不自行把“已上传”说成“已上架”。

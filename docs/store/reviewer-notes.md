# 审核员测试说明（Reviewer notes，v4.9.29）

> 使用方式：把下面中文（或英文）整段粘贴到商店的“测试说明 / Notes for certification”。**先将 `{{...}}` 替换为你为审核准备的专用普通账号和可公开访问的测试站点；不要把真实口令写进本仓库或截图。**
>
> 建议为审核准备一个有效期足够的**普通用户账号（不是管理员）**，账号内放 1–2 个演示项目、盒子、站点与账号。商店审核员需要走通核心功能；只看截图不能验证登录/同步。若站点仅内网可达，应在提交前说明并准备可访问的演示环境，否则核心功能可能无法被审核。

## 中文（可直接粘贴）

```text
Akso Pass 是浏览器多账号隔离工作台。审核专用普通账号（非管理员）：

登录邮箱：{{人工填写：审核专用邮箱}}
登录密码：{{人工填写：审核专用密码}}
云端入口：https://www.dragonrain.top
演示站点：{{人工填写：可公开访问的测试站点 URL；如无可不填，见第4步说明}}

这份审核账号是普通用户（不是管理员），因此左侧只会出现账号中心、翻译面板、自动截图和个人中心，不会出现仅管理员可见的“管理台”。账号已预置演示数据：1 个演示项目、2 个盒子，以及至少 1 个已填好的站点和业务账号。若你的环境里数据为空，可点击“账号中心 → 添加账号”自行创建。使用“添加账号”时选择预置站点和盒子，填写页签名、账号名、密码，点击“仅保存”即可（测试环境请使用无敏感信息的示例凭据）。

一、首次启动与隐私同意
1. 从 chrome://extensions（Edge 为 edge://extensions）确认 Akso Pass 4.9.29 已启用。
2. 点击工具栏中的 Akso Pass 图标打开管理页面。首次启动会显示隐私与授权说明；这是多账号扩展必需的数据处理告知，请点击“同意并继续”进入扩展。此步骤仅在首次启动出现。
3. 点击左侧“个人中心”，在登录卡片使用上面的审核账号登录。登录后右侧显示“已登录”，并能看到云端同步的账号库。

二、核心功能：多账号隔离与切换
4. 点击左侧“账号中心”。在“并行账号”页可以看到项目、盒子和账号卡片。点击不同项目/盒子会切换筛选；点击卡片上的“打开”会在新标签页打开对应预置站点，并把标签页标题标为该账号的页签名。若准备了可访问的站点，可重复打开两个已保存账号：每个账号在独立标签页中维护 Cookie、localStorage、缓存与登录状态，切换不会互相顶掉。业务站点只接受有效凭据；预置测试账号可能已过期，页面打开本身已可验证多账号标签页隔离。
5. 按 Alt+Q 可打开“账号轮盘”，按 项目 → 盒子 → 账号 选择并打开；按 Alt+1 可打开常用页面。Alt+Q 是全局命令，若快捷键被其它程序占用，可在 chrome://extensions/shortcuts（Edge：edge://extensions/shortcuts）调整或点击工具栏图标操作。
6. 在“盒子管理”页可展开项目查看盒子；调整排序后会自动保存。这里的盒子/账号顺序与 Akso Cloud 同步，列表仅显示当前账号实际拥有的项目，不显示已移除的“全部”。

三、授权与自动填表
7. 首次打开账号或使用账号轮盘时，浏览器会提示是否允许访问该站点。请选择“仅此站点/允许”以体验；授权只作用于你确认的站点。扩展没有默认全站访问权限。也可以在个人中心点击“一键授权所有站点”并在浏览器弹窗中确认（仅在需要跨多个业务站点时使用）。
8. 回到“账号中心”，对已存在且站点可访问的账号点击“打开”。扩展会在已授权站点尝试用云端保存的凭据自动填表。为了安全，扩展不会绕过验证码、二次验证或目标网站的访问控制；若站点故意要求附加验证，请按站点自身流程完成。在卡片菜单“查看密码”按提示操作前，需要再次验证 Akso Cloud 登录密码，这是防止他人在你离开电脑后查看凭据的保护。

四、可选功能（默认关闭，不影响核心体验）
9. 点击“翻译面板”。顶部开关默认关闭；开启后，在已授权页面把光标放进输入框，按 Ctrl+X，会取选中/当前文本进行翻译并复制译文，原文不会被覆盖。也可开启“点图标复制译文”。目标语言可在高级设置选择。翻译仅在您主动按键/点击时向所选翻译服务发送该输入框文本，不读取或上传整页内容。此可选功能若仅查看界面，无需配置任何 API Key。
10. 点击“自动截图”。这是一个可选、默认停用的本地录制工具。只有当您点击扩展图标并选择“录制当前页签”后才开始采集当前页签的截图、点击和输入步骤；再次点击“停止录制”后可在扩展内回看并导出图文手册。它不会后台自动录制、不向云端上传。本次审核无需录制，可不启用。

五、只读/无副作用验证
11. 点击“个人中心 → 账号安全”可修改云端密码（不会要求明文保存到本地）；点击右上角“退出登录”会清除本机登录状态与账号库缓存，云端账号数据仍保留。退出后回到登录卡片，可重新登录。
12. 权限申请时机：tabs/脚本/存储等用于多账号管理；访问具体业务站点仅在您授权后；翻译默认关闭；自动截图默认关闭且需要点击录制。未点击录制、未按 Ctrl+X 触发翻译时，不会向第三方发送页面文本。

其他信息
• Akso Cloud 访问域名：https://www.dragonrain.top（固定自有 HTTPS API）。
• 隐私政策：https://www.dragonrain.top/privacy/akso-pass
• 支持邮箱：753696108@qq.com
• 扩展不收费、无广告、无第三方分析 SDK，不使用远程代码；全部界面和数据入口在扩展内。
```

## English (copy-paste)

```text
Akso Pass is a browser workspace for running multiple accounts with isolated sessions.

Dedicated reviewer account (regular user, NOT an administrator):
Email: {{FILL IN: reviewer email}}
Password: {{FILL IN: reviewer password}}
Cloud site: https://www.dragonrain.top
Demo website: {{OPTIONAL: publicly reachable test site URL}}

Because the reviewer account is a regular user, the management console is intentionally not shown; only Accounts, Translator, Auto Screenshot, and Profile appear. The account includes sample data (projects, boxes, sites and saved accounts). If your environment is empty, click Accounts → Add account to create one.

1. Installation and consent
Open chrome://extensions (or edge://extensions for Edge), verify Akso Pass 4.9.29 is enabled, then click the Akso Pass toolbar icon. On first launch a privacy and authorization notice is shown. Accept it to continue. This consent screen is shown once on first launch.

2. Sign in
In the left navigation click Profile. Sign in with the reviewer account above. After login the status shows signed in and the synced account library is available.

3. Core feature — isolated account tabs and switching
Click Accounts. Use the project and box chips to filter. Click Open on a saved account card to open that account in a new tab, where the tab title is the account's custom title. Opening two saved accounts demonstrates that each tab keeps its own isolated cookies, storage and session while the other stays signed in. The sample business site and its saved credentials are for review only; real third-party sites may require their own normal login/MFA.
Press Alt+Q to open the account switcher (Project → Box → Account), or Alt+1 for common pages. If another application occupies the shortcut, change it at chrome://extensions/shortcuts (edge://extensions/shortcuts). The toolbar action can be used instead.

4. Permissions and autofill
When you open an account or use the account switcher, the browser asks for access to that specific site. Grant it to try autofill. No business-site access is granted by default. In Profile you may optionally choose "Grant all sites" and confirm the browser prompt; this is only for users who need several business sites.
Return to Accounts and click Open on an account whose site is reachable. Akso Pass tries to fill the saved credentials on the authorized site. It never bypasses a site's login, CAPTCHA or access controls. Viewing a saved password from the account menu additionally requires the Akso Cloud login password again.

5. Optional features — both are off by default
Translator: Open Translator from the left navigation. The top switch is off by default. When enabled, place the caret in an input on an authorized page and press Ctrl+X to fetch a translation of the selected text into the clipboard without replacing the original text. A translation request is sent only after your explicit key press or click, and only the selected input text is sent to the chosen translation provider. No API key is needed just to inspect the UI.
Auto Screenshot: This local recording tool is inactive until you explicitly click the extension icon and choose "Record current tab". While recording, it collects screenshots and click/input steps from that tab. Stop the recording to review or export a handbook locally. It does not record in the background and does not upload recordings to the cloud. It is not required for this review.

6. Sign out
Profile → Log out clears the local login state and cached account library while keeping the cloud account data. You can log in again with the reviewer account.

Privacy and contact
Akso Cloud API: https://www.dragonrain.top (HTTPS only).
Privacy policy: https://www.dragonrain.top/privacy/akso-pass
Support: 753696108@qq.com
The extension is free, contains no ads or third-party analytics SDK, and executes no remote code.
```

## 提交前人工检查

- [ ] 将 `{{...}}` 全部替换；不要把真实密码保存进仓库或提交到公开工单。
- [ ] 用该账号在一台干净 Chrome 上按上面步骤走通登录 → 账号中心 → 打开账号 → Alt+Q → 退出登录；在 Edge 上重复一次。
- [ ] 如果审核方所在网络无法访问你的业务站点，准备公开演示站点或写明限制；只提供内网地址很可能导致“无法测试核心功能”的审核反馈。
- [ ] 若你最终移除了翻译或操作录制功能，同步删除本说明对应小节后再提交。

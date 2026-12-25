# akso-pass · 多账号并行

[![version](https://img.shields.io/badge/version-4.9.18-informational)](#安装)

纯浏览器扩展（Chrome / Edge，MV3）：在同一个浏览器窗口里同时在线多个内部低代码平台账号。每个账号一个独立标签页，账号之间存储、Cookie、请求头、缓存、Service Worker 与 IndexedDB 全链路隔离；账号轮盘（Alt+Q / Ctrl+Shift+Q）一键切换。账号与口令由服务端加密保管。

## 功能概述

| 能力 | 说明 |
|---|---|
| 多账号并行 | 一个窗口里同时开多个账号，各自独立登录态，互不串号 |
| 账号轮盘 | 快捷键唤出轮盘，点一下就切到对应账号的标签页 |
| 自动填表登录 | 打开平台登录页时按云端账号库自动填充并提交，可在隐私同意后关闭 |
| 翻译（可选，默认关闭） | 主动开启并同意隐私政策后，页面文本一键翻译（Ctrl+X 取译文），支持 DeepSeek（自带 Key）/网易有道/MyMemory |
| 自动截图（可选） | 点击扩展图标后仅录制当前页签，使用 activeTab 临时授权，不申请全站常驻权限 |
| 账号库 | 账号、站点、盒子由云端统一维护，本机只缓存元数据快照；口令不下发到普通页面 |
| 更新 | 通过 Chrome Web Store 分发和更新；扩展内不再提供自更新入口 |

## 安装与首次使用

1. 解压 `akso-pass-<版本>.zip`（解压后应能直接看到 `manifest.json`）。
2. 打开 `chrome://extensions`（Edge 为 `edge://extensions`），打开「开发者模式」。
3. 点「加载已解压的扩展程序」，选择**含 `manifest.json` 的那一层目录**。
4. 首次安装会打开《隐私告知与授权》页，阅读并同意后，页面隔离脚本才会启用；不同意的功能保持关闭。
5. 在不含敏感输入的普通站点中打开账号中心，按提示登录 Akso Cloud，再为**具体站点**授予访问权限。
6. 固定扩展到工具栏。需要翻译时到「翻译面板」单独开启；需要录制时点扩展图标，选择「录制当前页签」。

升级时替换文件后在扩展卡片点「重新加载」。逐步说明与常见问题见 [`docs/INSTALL.md`](docs/INSTALL.md)。

## 权限与隐私

- 默认**不注册任何页面内容脚本**，翻译、悬浮图标与点图标回填默认关闭。
- 站点访问只按你逐个添加的 origin 申请，不再申请 `<all_urls>` 或旧版全站通配常驻权限。
- 在未授权站点按 **Alt+Q** 呼出账号轮盘并选择账号时，会先弹出该站点的访问授权申请；允许后等价于已授权，继续打开并自动填充，拒绝则取消。
- 仅 Akso Cloud API 域名是必选主机权限；录制只用点击图标时的 activeTab。
- 云端登录授权令牌与可选的 DeepSeek API Key 保存在本机扩展存储（`chrome.storage.local`，不参与浏览器账号同步）：云端令牌关闭再打开浏览器仍保持登录，DeepSeek Key 在扩展更新、重新加载或重启浏览器后仍保留；退出账号、授权失效、点「清除 Key」、撤回同意或卸载扩展时清除。平台账号令牌、翻译历史、待填写的临时登录凭据仍只存扩展内存会话（`chrome.storage.session` 或 Service Worker 内存），关闭浏览器即失；不落盘，升级时会迁移并清理旧副本。
- 翻译内容会直接发送给所选第三方翻译引擎；自动截图内容仅保存在本机并可由您删除。
- 完整隐私政策：<https://www.dragonrain.top/privacy/akso-pass>

## 更多

用户手册见 [`docs/USER-MANUAL.md`](docs/USER-MANUAL.md)，安全边界见 [`docs/SECURITY.md`](docs/SECURITY.md)，Chrome Web Store 上架材料见 [`docs/store/README.md`](docs/store/README.md)，开发规则见 [`AGENTS.md`](AGENTS.md)。

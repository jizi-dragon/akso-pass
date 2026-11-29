# akso-pass · 多账号并行

[![version](https://img.shields.io/badge/version-4.7.0-informational)](#安装)

纯浏览器扩展（Chrome / Edge，MV3）：在同一个浏览器窗口里同时在线多个内部低代码平台账号。每个账号一个独立标签页，账号之间存储、Cookie、请求头、缓存、Service Worker 与 IndexedDB 全链路隔离；账号轮盘（Alt+Q / Ctrl+Shift+Q）一键切换。账号与口令由服务端加密保管。

## 功能概述

| 能力 | 说明 |
|---|---|
| 多账号并行 | 一个窗口里同时开多个账号，各自独立登录态，互不串号 |
| 账号轮盘 | 快捷键唤出轮盘，点一下就切到对应账号的标签页 |
| 自动填表登录 | 打开平台登录页时按云端账号库自动填充并提交，可用开关关闭 |
| 翻译 | 页面文本一键翻译（Ctrl+X 取译文），支持整句与短词两种输出 |
| 账号库 | 账号、站点、盒子由云端统一维护，本机只缓存快照；口令不下发浏览器 |
| 更新检查 | 扩展内检查新版本并提示下载 |

## 安装

1. 解压 `akso-pass-<版本>.zip`（解压后应能直接看到 `manifest.json`）。
2. 打开 `chrome://extensions`（Edge 为 `edge://extensions`），打开「开发者模式」。
3. 点「加载已解压的扩展程序」，选择**含 `manifest.json` 的那一层目录**。
4. 固定扩展到工具栏，登录云端账号后即可使用。

升级时替换文件后在扩展卡片点「重新加载」。逐步说明与常见问题见 [`docs/INSTALL.md`](docs/INSTALL.md)。

## 更多

用户手册见 [`docs/USER-MANUAL.md`](docs/USER-MANUAL.md)，安全边界见 [`docs/SECURITY.md`](docs/SECURITY.md)。

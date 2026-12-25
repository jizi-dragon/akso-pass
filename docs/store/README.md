# Akso Pass · Chrome Web Store 上架材料

适用版本：**4.9.17**（2026-12-25）

本目录是提交 Chrome Web Store 用的文案、问卷草案与截图，不改变产品行为；产品事实仍以源码、[`USER-MANUAL.md`](../USER-MANUAL.md) 与线上[隐私政策](https://www.dragonrain.top/privacy/akso-pass)为准。

## 交付索引

| 文件 | 用途 |
|---|---|
| [`listing.md`](listing.md) | 商品名称、简介、详细描述、单一用途说明 |
| [`permissions.md`](permissions.md) | 权限逐项理由、权限声明、远程代码声明 |
| [`data-disclosure.md`](data-disclosure.md) | 隐私实践问卷建议、Limited Use 声明、数据流说明 |
| [`reviewer-notes.md`](reviewer-notes.md) | 给审核员的测试步骤模板（提交前必须补齐真实测试账号） |
| [`submission-guide.md`](submission-guide.md) | 提交操作顺序、上传前核对、需要开发者本人完成的事项 |
| [`screenshots/`](screenshots/) | 5 张 1280×800 截图，顺序可直接按文件名使用 |
| [`promo-440x280.png`](promo-440x280.png) / [`promo-1400x560.png`](promo-1400x560.png) | 可选的商店宣传图（小图 / 宽幅 Marquee），按 Dashboard 是否提供该栏位使用 |

## 本轮已完成

- 线上隐私政策更新并验证：<https://www.dragonrain.top/privacy/akso-pass>，生效日期 **2026-12-25**；已写明 DeepSeek API Key 保存在 `chrome.storage.local`、更新/重载/重启后仍保留。
- `npm run pack` 已生成官方命名的 4.9.17 商店安装包（构建产物）与 `release/akso-pass-4.9.17.zip.sha256`、`release/latest.json`。
- 配齐 5 张 **1280×800** 的实测界面截图 + 2 张可选宣传图（440×280 / 1400×560）。截图来自加载真实 `dist/` 的隔离测试配置，使用合成演示数据，不包含真实账号/凭据/站点。
- 完成提交文案、权限说明、数据披露问卷草案与审核员测试步骤模板。

## 提交前仍需开发者本人确认（不能由助手代办）

1. **Google 账号与开发者注册**：登录 Chrome Web Store Developer Dashboard、一次性注册费、发布者身份验证、两步验证。
2. **审核测试账号**：按 [`reviewer-notes.md`](reviewer-notes.md) 填入一个可供 Google 审核员登录的 Akso Cloud 测试账号，以及一个已授权的测试站点/业务账号。Akso Pass 的账号库核心功能需要 Akso Cloud 登录；没有测试凭据审核员可能无法完成核心流程验证。
3. **对问卷和声明作最终确认并提交**：数据披露、Limited Use 承诺、地区分发、价格（免费）等必须由账号持有人确认后提交。助手已填写可直接粘贴的草案，但不能代替本人作法律声明或点击最终提交。

## 提交前需要知道的两个审核风险

- **内置更新提示**：扩展仍有「检查更新 / 下载更新包用于重载」入口（不会自动下载或执行远程代码）。若审核员指出更新机制与商店分发冲突，推荐准备「商店构建」关闭更新检查/下载入口，只保留商店更新。当前为保持行为一致尚未改动产品代码。
- **单一用途**：主功能是多账号隔离工作台，翻译是默认关闭的可选辅助。若审核员认为两者不属于同一用途，商店构建可同时隐藏翻译入口（需另出构建，并同步隐私问卷），当前未改动。

其他提醒：`optional_host_permissions: ["*://*/*"]` 必须在权限说明里讲清「只在用户主动添加/打开某个站点时通过 `chrome.permissions.request` 申请该 origin」；`akso-pass` 的账号库依赖远端服务，商店页面应明说需要 Akso Cloud 账号，避免“承诺离线可用”的误导。

## 相关命令

```powershell
npm run typecheck
npm run build
node tools/verify/run-all.mjs --static
npm run pack
```

> 打分 / 发布脚本 `npm run release`（COS 上传、改下载清单）与打标签不在本次提交材料范围内。

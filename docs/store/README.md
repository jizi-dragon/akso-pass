# akso-pass 上架材料包（v4.9.29）

> 更新于 2026-12-28。适用于 Chrome Web Store 与 Microsoft Edge 加载项商店。材料按照当前 `4.9.29` 的真实 UI 和代码重整；旧版浏览器授权登录/钉钉 OAuth/自动更新下载说明已失效，不应再用于提交。

## 先读哪份

| 文件 | 用途 |
|---|---|
| [上架说明.md](上架说明.md) | 一页总览：需要上传哪些文件、三件必须人工补齐的事项、合规结论。**从这里开始。** |
| [listing.md](listing.md) | 可复制的中文商店名称、简短说明、详细说明、单一用途声明、Edge 搜索词。 |
| [permissions.md](permissions.md) | 逐项权限理由（`permissions`、host、optional host 的 `*://*/*` 解释）及远程代码/最小权限声明。 |
| [data-disclosure.md](data-disclosure.md) | Chrome Privacy practices 与 Edge 数据使用问卷逐项对应，含第三方翻译、保存/删除与人工核对。 |
| [reviewer-notes.md](reviewer-notes.md) | 可粘贴的中英文审核员测试说明；粘贴前替换审核账号、密码、演示站点占位符。 |
| [合规检查与调整建议.md](合规检查与调整建议.md) | 两个商店的上架符合性核对：已通过的技术项、仍需人工的项，以及单一用途/权限的退回风险和对策。 |
| [submission-guide.md](submission-guide.md) | 两店逐步提交流程、最终人工核对单、常见被拒后处理顺序。 |

## 可直接上传的素材

都在本目录，按下表找到即可；上传扩展包同时使用仓库 `release/akso-pass-4.9.29.zip`（pack 生成，详见根 `release/`）。

| 文件 | 尺寸/格式 | 用途 | 状态 |
|---|---|---|---|
| `release/akso-pass-4.9.29.zip` | ZIP（扩展包） | Chrome / Edge 上传包 | 由 `npm run pack` 生成；包内含根层 `manifest.json`、`dist/`，无开发 key |
| `chrome-icon-128.png` | 128×128 PNG | Chrome 商店图标（若页面要求上传） | 由带透明画布的母图缩放，已留约 16 px 透明边距；未改 manifest 小图标/右键图标 |
| `edge-icon-300.png` | 300×300 PNG | Edge 商店 Logo（必填） | 300×300、1:1 |
| `screenshots/01-accounts.png` | 1280×800 PNG | 账号中心：项目/盒子筛选与并行账号卡片 | 当前 UI，演示数据为虚构示例 |
| `screenshots/02-box-manage.png` | 1280×800 PNG | 盒子管理：项目与盒子排序 | 当前 UI（展开首个项目） |
| `screenshots/03-add-account.png` | 1280×800 PNG | 添加账号弹窗：站点、盒子、页签名与凭据 | 当前 UI，真实站点字段为空/示例选项 |
| `screenshots/04-translate.png` | 1280×800 PNG | 翻译面板（可选、默认关闭的统一开关界面） | 当前 UI |
| `screenshots/05-profile.png` | 1280×800 PNG | 个人中心：云端身份、账号资料与权限提示 | 当前 UI；普通用户不显示管理员“管理台” |
| `promo-440x280.png` | 440×280 PNG | Chrome/Edge 小促销图（可选） | 已更新版本号与文案，文字可读 |
| `promo-1400x560.png` | 1400×560 PNG | Chrome Marquee / Edge 大促销图（可选） | 已用最新账号中心截图重做 |

### 图标与截图处理说明

- `chrome-icon-128.png` 和 `edge-icon-300.png` 来自带透明通道的品牌母图，而不是把带白底/紧贴边缘的旧 `assets/Icon*.png` 直接放大；因此四周有透明安全边距。打包后本地开发用的 manifest key 会被移除。
- 截图使用 `tmp/capture-store-shots.mjs` 以 1280×800 视口从最新构建捕获：`screenshots/01-accounts.png` 至 `05-profile.png` 同一次会话；示例数据用 `example.com` 和“演示用户/演示项目”等虚构值。**不得**用旧截图或含真实姓名/邮箱/令牌的截图替代。
- 商店页面可能有不同的字段名称与顺序（如 Chrome "Store listing"、Edge "Store listing"），以 Dashboard / Partner Center 实时页面为准。图片规格若有变更，以商店官方最新要求为准重新导出。

## 提交前最重要的提醒

1. **审核账号不能留空**：`reviewer-notes.md` 里的 `{{...}}` 必须由你人工填入专用普通账号、密码和（若需要）可访问的演示站点 URL。不要把这些真实信息提交到仓库。
2. **单一用途风险（翻译/自动截图）**：它们是默认关闭但对扩展整体是额外的可选工具。当前包未擅自删除它们，已如实披露并建议定位为核心多账号工作台；如果审核以单一用途退回，按合规文档做 Store Lite 构建。
3. **可选主机权限较宽**：`optional_host_permissions: *://*/*` 仅在用户手势中请求，且需浏览器弹窗确认；若审核要求更严格的最小权限，优先移除“一键授权所有站点”，只保留逐站点授权。
4. **仅内部使用**：建议 Chrome Unlisted、Edge Hidden；仍需审核。外部公开上架请先完成公司审批、商标与隐私政策法务确认。

# Agent 状态卡 · akso-pass

> 这是给下一次任务用的**短入口卡**，规则仍以 [`AGENTS.md`](../AGENTS.md) 为准。
> 目的：新会话先看这里和 `git status`，不重新全仓审计。只维护稳定的定位、命令与已确认事实；
> 版本号以 `package.json` 为准，不在这里抄数字。

## 先做什么

1. 读 `AGENTS.md` 的规则索引与“改哪跑哪”；源码分五层：`background / content / ui / shared / storage`，
   都在 `packages/extension/src/`。
2. 看 `git status --short --branch` 与本卡，只读本次需求涉及的文件。入口定位直接看
   `packages/extension/src/` 五层（background / content / ui / shared / storage），
   踩坑查 [`PITFALLS.md`](PITFALLS.md)。
3. 先 `npm run check:fast`，再跑与改动匹配的脚本；不要一上来跑全量浏览器。

## 验证分层（由快到全）

| 层 | 命令 | 用途 |
|---|---|---|
| L0 秒级 | `npm run check:fast` | `check_deps + tsc --noEmit`，改几行先跑它 |
| L1 目标脚本 | `npm run build` 后 `npm run verify -- --only <名字>` | 只跑相关静态或浏览器脚本；先构建，避免旧 dist |
| L2 静态全量 | `npm run verify:static` | 不启动浏览器的回归；最终候选前跑一次 |
| L3 浏览器全量 | `npm run verify:browser` | 真正起 Chromium/Edge 的回归；最终候选跑一次 |
| 最终门禁 | `npm run check:full` | `check + build + 全部验证`；每个候选版本只跑一次 |

验证输出在 `tmp/verify-run-*.log`；失败时先看日志/截图/控制台，一次归因并批量修完再重跑，
不要逐个文案或样式小问题重跑整条浏览器回归。

云账号相关的浏览器回归统一走 `tools/verify/_lib/browser-fixture.mjs` 的真实登录夹具
（`prepareSignedInPass` + `MockCloud`），不再手工伪造 token。改动云端响应结构或
`MockCloud` 后，先跑秒级的 `npm run verify:cloud-contract`（真实 `akso-cloud` 与
`MockCloud` 的状态码/字段形状契约），再跑目标浏览器脚本。夹具约定见
`tools/verify/README.md`「真实登录夹具」。

## 当前稳定事实（2026-12-28 核对）

- 产品形态：Chrome MV3 扩展，构建入口 `scripts/build.mjs` → `dist/`；`dist/` 不入库、不手改。
- 消息契约在 `src/shared/messages.ts`；本地存储键在 `src/shared/constants.ts` 的 `LOCAL_KEYS`；
  服务端会话入口在 `src/background/core/cloud-account.ts`，账号状态在 `cloud-store.ts`。
- 个人中心 `src/ui/profile/profile.{html,ts,css}` 已承载：云端邮箱密码登录、钉钉扫码登录、
  邮箱验证码找回密码（公司邮箱限定 + 验证通过后才显示新密码步骤）、个人资料、账号明文密码查看
  （先向云端复核登录密码）。4.10.6 起扩展内不再提供管理员控制台：管理后台已迁至 akso-cloud 的 `/admin`
  （`https://www.dragonrain.top/admin`），原 `ui/profile/admin-panel.ts`、`ui/sidebar-admin.ts`、
  `background/core/cloud-admin.ts` 及相关消息已删除。
- 不再提供浏览器授权/设备流登录 UI；设备流后端接口仅保留兼容旧集成。
- 账号切换键位：A/D 当前项目内循环盒子，W/S 跨项目循环；`tools/verify/verify-acct-grid.mjs` 等覆盖。
- 更新路径：登录后个人中心「软件更新」走扩展内自更新（云端 `latest.json`、下载校验写入后确认重新加载），
  相关入口在 `src/background/core/update-manager.ts`、`src/ui/profile/update-panel.ts` 与 `scripts/release.mjs`，
  核心回归是 `tools/verify/verify-update.mjs`；不通过应用商店更新。
- 版本同步用 `node tools/bump.mjs <old> <new>`；无用户明确发布指令时只 patch +1、只构建本地 dist。

## 减少重复审计

- 改前只定位入口与调用点；已在本卡确认的事实不重复全仓搜索。
- 新增长期事实时更新本卡（只写稳定信息）；需求临时状态、改动文件、验证记录写在本次交付说明，
  不把流水账塞进本卡。
- 未获明确 Release 指令时，不动 `自更新备份` 参考分支、不打包、不发布。

<!-- ui-impact: minor -->
<!-- ui-approval: not-required -->
<!-- ui-prototype: none -->

## 复用契约

本 change 的前端改动只有一个**既有页面的新状态**，不新增页面、组件、图标或主题变量：

| 场景 | 复用什么 | 新增什么 |
| --- | --- | --- |
| 本地库初始化中 | 应用首屏既有的加载/骨架容器与排版 | 一段状态文案 + 阶段名（`pg_initdb` / `pg_start` / `pg_database` / `migrate`） |
| 初始化完成 | 既有进入流程 | 无 |
| 初始化失败 | 既有错误页与「重试」 | 日志路径一行（正文级文案，不是新组件） |

- 文案：「正在准备本地数据库（首次约 10–30 秒）」，阶段用一句人话，例如「初始化数据目录…」「启动数据库…」「建库…」「升级表结构…」。
- 不引入进度条百分比：阶段不可精确量化，百分比是假精度（`standard/frontend/interaction.md`：不给假的可操作感）。
- 无动效、无新色值；沿用既有 `loading` 态的视觉。
- 桌面壳侧零 UI 改动：不新增 splash 页、不改揭窗门与失败页。

## 验收

| 场景（复用契约表） | 验收方式 | 证据 |
| --- | --- | --- |
| 本地库初始化中：启动屏文案与阶段名 | 组件测试 + headless Chromium 截图 | `front/app/composables/useDatabaseStartup.test.ts`；`ui-verification/report.md` A-1（`startup-screen-desktop.png` 1440x900、`startup-screen-mobile.png` 390x844） |
| 初始化完成：自动进入应用 | 组件测试 + 用户实机验证 | 同上测试文件（ready 后自动进入）；`ui-verification/report.md` A-2（Windows 桌面包：关窗无残留、重开数据在） |
| 初始化失败：失败页带日志路径 | 壳单测 | `desktop/shell/src/main.rs` 的 `early_exit_reports_last_stage_and_event_log_path`；真窗口见 `ui-verification/report.md` A-3 |

## 依据

`proposal.md` 头部 `ui-impact: minor` → 本 change 必经 `ui-design.md`，按「复用契约」档填写（无原型、无需用户审批）。

<!-- complexity: complex -->
<!-- ui-impact: none -->
<!-- intent: pinned -->
<!-- diagrams: full(切换有严格的先后：全局包条目和本地代码不能同时存在，否则同名扩展会加载两份；哪些文件从包最新版来、哪些留项目版本、哪些桩要退役——画出来才不漏) -->

## Why

用户 2026-12-01 实测：pi-harness 独立包「拉了坨大的，根本没法用」，不再维护，只维护当前项目的 harness。可现在 Syntopica **没有自己的 `.pi/extensions/`**——12 个扩展全靠全局装的本地路径包，`scripts/harness/` 26 个脚本里 21 个是转发桩。包一停更，项目就悬在一个没人维护的目录上；注入、门禁、事实库记账随时跟着断。

## What Changes

- **共用代码搬回项目**：以 pi-harness 最新提交 `b49f330` 为行为基线（比删除前的 `025ee92b` 多了几个修复与清理），目录结构参照 `025ee92b`：12 扩展 + 18 lib + 通用脚本 + 测试落到 `.pi/extensions/` 与 `scripts/harness/`，替换 21 个转发桩。
- **项目专属文件留项目版本**：巡检两件、constraint-coverage、test-assets、browser-leak-guard、systemd 单元、`lib/config.sh`；`split-spec-family` 两边都已退役，不恢复。
- **包专属部分不带**：包根推导改回仓根、金丝雀测试改本地夹具、包绊线不接；通用 `from: package` 兼容分支保留（不扩大改动）。
- **带回包侧两个修复**：`b8225ef`（`harness.checks` 不再被判 unknown-key）、`f05c967`（doc-impact / check-standards 读配置，缺项明确提示或跳过，不凭空报失败）。
- **配置**：`.pi/project.json` 脚本与 selector 来源切回 `repo`，删三个冗余 override，保留两个巡检命令与 `harness.checks`；`.pi/extensions/` 入 git。
- **撤全局包**：`~/.pi/agent/settings.json` 移除 `../../software/pi-harness` 条目（全局文件，需用户在场）；`~/software/pi-harness` 目录封存不删。退役 `scripts/harness/lib/pkg.sh` 与 `stub.smoke.sh`。
- **文档手改三处**：`AGENTS.md`、`docs/reference/harness/pi-extensions.md`、`docs/reference/开发执行规范.md` 里「扩展由包提供 / 全局安装」改回「项目内」。两个 skill、CI、`scripts/dev/`、Makefile 没有包引用，不动。
- **切换顺序**：同一提交窗口内先撤包条目、再落本地代码与配置，中间不 `/reload`；切换后 `systemctl --user restart pi-web` 一次（会打断在跑的子线程，时点由用户挑）。
- **不做**：不改任何扩展 / 门禁 / 脚本行为；不砍脚本、不删 smoke。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `harness-package`: 「包与消费方的边界」「包根与包内布局」「版本与升级」「消费方最小可用」四条整体退役（REMOVED）
- `harness-hook-resolution`: 「脚本基准根与解析顺序」改回以仓根为基准（MODIFIED）
- `harness-project-profile`: 「项目布局配置的读取与回落」不再区分包 / 消费方（MODIFIED）

## Impact

- **搬入**：`.pi/extensions/`（12 ts + `lib/` 18 ts + `tests/`）、`scripts/harness/` 通用脚本与 smoke——来源 `~/software/pi-harness` HEAD；明细见本 change `explore-findings.md`。
- **配置**：`.pi/project.json`（入库）、`~/.pi/agent/settings.json`（全局，不入库）。
- **文档**：`AGENTS.md`、`docs/reference/harness/pi-extensions.md`、`docs/reference/开发执行规范.md`。
- **运行**：切换后所有 pi 会话在下一次 reload / 重启改用本地扩展；已加载旧代码的会话在内存里照常跑，桩脚本因包目录封存不删仍可解析。
- **下游**：`add-intent-pin-checkpoints` 的代码落点改为项目内，本 change 归档后更新它的 tasks。

# Tasks

## 1. 实现

- [x] 1.1 `logPolicyDecision` 搬进 `if (next >= EDIT_STREAK_LIMIT && !st.editWarned)` 块
- [x] 1.2 新增 `isArtifactPath(path)`：匹配 `openspec/changes/**/*.md` / `docs/**/*.md` / `AGENTS.md` / `.pi/settings.json` / `.pi/model-chains.json`
- [x] 1.3 `edit` 分支入口处 `if (isArtifactPath(path)) return;`——不计数、不提醒、不记账
- [x] 1.4 头部注释补两条设计纪律（制品路径排除的边界 / 记账与提醒同步）

## 2. smoke（ISS-06 欠账一并补）

- [x] 2.1 新建 `.pi/extensions/tests/router-discipline.smoke.cjs`，断言覆盖：
  - ISS-06 原有 6 条（读大文件 / 连续 edit / 换文件重置 / 豁免静音 / 空理由 exit 2 / 不阻断）
  - 本次新增 4 条（制品不触发 / 原型仍触发 / 第 4 次不重复记账 / 第 5 次仍只 1 条）
- [x] 2.2 注册进 `run-smoke.sh`
- [x] 2.3 `bash .pi/extensions/tests/run-harness-smoke.sh` exit 0，router-discipline 24/24；全家桶无红（台账里 `block-target-only-names` 已是 fixed@4c0bd6a8，之前的「1 红」是旧信息）

## 3. review

- [x] 3.1 派 `change-review` 审（6 条，4 Medium：R-1 原型目录 md 被误排除是真伤，账本里有真实样本）
- [x] 3.2 处置 6 条（R-1 修 glob + 加归一化；R-4 补两处 ISS-06 文档欠账）

## 4. 归档

- [x] 4.1 九项门禁全绿
- [ ] 4.2 执行归档命令
- [ ] 4.3 `openspec validate --specs` 全过

## 5. 测试

| 验证点 | 方法 | 期望 |
| --- | --- | --- |
| 记账数 = steer 数 | 探针对同一路径 edit ×5，数 `logPolicyDecision` 调用 | 恰好 1 次 |
| 制品不触发 | 探针 edit `openspec/changes/x/tasks.md` ×5 | 0 次 nudge、0 次记账 |
| docs 不触发 | 探针 edit `docs/reference/a.md` ×3 | 0 次 |
| 原型仍触发 | 探针 edit `openspec/changes/x/ui-prototype/index.html` ×3 | 1 次 nudge |
| 源码仍触发 | 探针 edit `backend-go/internal/x.go` ×3 | 1 次 nudge |
| 边界：`.pi/extensions/x.ts` | 探针 edit ×3 | 1 次 nudge（`.pi/` 下只排除两个 json） |
| 边界：`openspec/specs/x/spec.md` | 探针 edit ×3 | 1 次 nudge（main spec 不在排除内） |
| read 提醒不受影响 | 探针 read `docs/reference/开发执行规范.md` 无 limit | 1 次 nudge |

## 6. 文档

<!-- doc-impact: harness=扩展记账时机与排除规则 -->

- `.pi/extensions/router-discipline.ts`（1.x）
- `docs/reference/harness/pi-extensions.md`：**ISS-06 欠账**——没有 router-discipline 条目，本次补一条（扩展全景表 + 记账口径）
- `docs/reference/开发执行规范.md:164` 附近（主线程纪律 / 豁免命令处）：补一句「制品路径不计 streak」
- `openspec/specs/router-discipline/spec.md`（随归档同步）

## 7. 验证

- [x] 7.1 §5 八项全过（smoke 32 条断言覆盖；review R-3 后补：绝对路径剥 cwd ×4、./ 与 ../ 归一化、原型目录 md 计数、子目录 AGENTS.md 计数、扩展源码计数、read 不受制品排除影响、制品 edit 不重置源码 streak）
- [ ] 7.2 真实会话验证：**归档后新会话**里连改 `tasks.md` 3 次，不出现提醒（扩展只在会话启动时加载，本会话验证不了；下个会话顺手验）

## 8. 验收

- [x] A 账本行数 = 真实 steer 数（smoke：第 3 次记 1 条，第 4、5 次不重复）
- [x] B 主线程写制品不再被提醒（tasks.md ×5 / docs ×3 / AGENTS.md ×3 / settings.json ×3 / 绝对路径 ×4 / ./ 与 ../ 归一化 全部 0 提醒）
- [x] C 真正的调试循环仍被提醒（原型 html / 原型 md / main spec / 子目录 AGENTS.md / 扩展源码 / 后端源码 各 ×3 → 1 提醒）
- [x] D ISS-06 的 6 条验收首次有了永久 smoke（32 条断言，注册进 run-harness-smoke.sh）

> 补档声明（2026-12-02，confirm-board-mount-by-corroboration 归档时顺带）：本 change 无 flow 影响——doc-impact 域为 harness（harness/pi-extensions.md），不触及 docs/reference/flow/ 任何业务域文档。E 段溯源检查只认 flow / none 两档，此声明使其按「无 flow 影响」豁免，语义与原 doc-impact 声明一致，不改任何原制品内容。

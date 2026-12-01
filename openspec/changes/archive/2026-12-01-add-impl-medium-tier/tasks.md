# Tasks：impl-medium 档

## 1. 档位定义

- [x] 1.1 新建 `.pi/agents/impl-medium.md`：frontmatter（name / description / display_name / tools / load_skills / load_extensions / codemode / enabled / thinking: high / model: step-5/step-5），提示词写清「错了一眼看不出来→抬 heavy」的边界与交付纪律

## 2. 模型路由与降级链

- [x] 2.1 `.pi/settings.json` **不**新增 `impl-medium` 条目（钉死靠 `.pi/agents/impl-medium.md` 的 frontmatter；`agentOverrides` 在当前 pi-web 整包未被引用，review R-3 实测）
- [x] 2.2 `.pi/model-chains.json` 加 `impl-medium` 链：`step-5/step-5` → `commandcode/deepseek/deepseek-v4.1-flash:max`；`_说明` 补 403 `real_name_required` 按鉴权类换链
- [x] 2.3 heavy 满额时 medium 接棒（thinking 抬 `max`）写进 AGENTS.md / 开发执行规范 / spec scenario / 两个 impl 档提示词

## 3. 规范同步（三处文档 + 一句文案）

- [x] 3.1 `AGENTS.md`「子线程角色档」表加 medium 行，五档措辞改六档
- [x] 3.2 `docs/reference/开发执行规范.md`：角色→agent 映射表加行、分工判据表「实现」行改三档、降级边界表补 403、子线程最小集 `impl-*` 保持通配
- [x] 3.3 `docs/reference/harness/pi-extensions.md` 角色档段落同步为六档（顺便改正白名单说法：实际只有 `explore`/`plan`/`change-review`/`ui-design`）
- [x] 3.4 `.pi/extensions/router-discipline.ts` 提醒文案点名三档，并同步 `.pi/extensions/tests/router-discipline.smoke.cjs` 的断言

## 4. 测试

- [x] 4.1 `bash .pi/extensions/tests/run-harness-smoke.sh` 全绿（含 router-discipline 与 ui-design-gate smoke）
- [x] 4.2 `bash scripts/harness/check-standards.sh` 通过（371 通过 / 0 失败）
- [x] 4.3 探针派发：未实名时 403 `real_name_required`（按链换 `commandcode/deepseek/deepseek-v4.1-flash:max` 成功）；**用户完成实名后再次探针成功**，impl-medium 经 step-5 正常干活

## 5. Review

- [x] 5.1 派 `change-review` 审本 change 的制品与落地文件（配置/spec/文档一致性），意见按 High/Medium/Low 处置后建 `review.md`（9 条已全部处置，见处置台账）

## 6. 验证

- [x] 6.1 `bash scripts/harness/archive-readiness.sh add-impl-medium-tier` 九项全绿
- [x] 6.2 `bash scripts/harness/doc-impact.sh verify openspec/changes/add-impl-medium-tier` 通过
- [x] 6.3 `openspec validate add-impl-medium-tier` valid；`bash scripts/harness/review-trace.sh` 建账 9 条

## 7. 文档

<!-- doc-impact: none(纯 pi harness 档位定义与派发纪律，无业务 flow / api / db 影响；改了 docs/reference 的 harness/执行规范两篇内部规范) -->

- `docs/reference/harness/pi-extensions.md`：角色档段改六档 + 钉死层（frontmatter）+ 403 语义 + heavy 兼底
- `docs/reference/开发执行规范.md`：角色→agent 映射表加 medium 行、分工判据表、钉死档段、降级边界表补 403、档位选择行
- `AGENTS.md`：角色档表 + 降级语义 + heavy 兼底一句

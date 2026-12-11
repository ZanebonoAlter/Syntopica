<!-- stage: implement -->
<!-- constraint-domains: home-pipeline -->

# fix-home-dock-retry-pill · 任务

## 1. 药丸回归格头 → G1 G2

- [x] 1.1 `HomeEngineCard.vue`：`.engine-head` 改 `grid-template-columns: auto minmax(0,1fr) auto`，把 `AppButton.engine-retry` 从卡片绝对定位挪进格头第三列；删 `top/right` 与 `.home-engine-card:has(.engine-retry) .engine-hint` 补偿规则（验证：`HomeForegroundDock.test.ts` 断言药丸的 `parentElement` 是 `.engine-head`）
- [x] 1.2 窄卡保名：`@container engine (max-width:172px)` 下 `.engine-head:has(> .engine-retry) .engine-avatar { display: none }`、`.engine-retry__word { display: none }`（验证：单测设容器宽度语义后的标记断言——`.engine-avatar` 存在但该规则生效由样式字符串断言覆盖，卡名文本 `打标引擎` 完整）
- [x] 1.3 装饰层不吃指针：`.engine-line` / `.engine-flow` / `.engine-hint` / `.engine-counts` 加 `pointer-events: none`（验证：`HomeForegroundDock.test.ts` 读 SFC 源断言该规则存在，防回退）
- [x] 1.4 `HomeMap.vue` 的 `retryQueue` 成功分支用响应顶层 `message` 调 `notify.success`（验证：`HomeMap.test.ts` 断言 toast 文案为「已重试 5 个失败任务」）

## 2. 契约写回 → G1 G2

- [x] 2.1 delta spec（`specs/home-pipeline-map/spec.md`）：失败徽章位置改「格头右端」+ 命中测试可达 MUST + 窄卡隐藏头像；新增 Requirement「重试结果的可见反馈」；补「1440 与 1920 两档卡名 MUST 不出现省略号」+ Scenario「宽卡药丸带全称不挤卡名」（验证：`openspec validate fix-home-dock-retry-pill` → valid，仅余 1 条字数超长 warning）
- [x] 2.2 `docs/reference/flow/home-pipeline.md` 前景坞段的失败徽章位置描述同步（验证：grep「骑在加工线」零命中）

## 3. 测试 → G1 G2

- [x] 3.1 `front/app/features/home/components/HomeForegroundDock.test.ts`：结构守卫 + 点击 + 窄卡 + 横向预算数值守卫（180px 身份列 ≥ 64px / 120px 同口径）（验证：`cd front && pnpm exec vitest run app/features/home --maxWorkers=2` 全绿 294 条）
- [x] 3.2 `front/app/features/home/components/HomeMap.test.ts`：成功提示（验证：同命令跑该文件全绿）

## 4. 文档

<!-- doc-impact: flow -->

- [x] 4.1 同步 `docs/reference/flow/home-pipeline.md` 前景坞段与变更溯源表（验证：`bash scripts/harness/doc-impact.sh verify openspec/changes/fix-home-dock-retry-pill` 通过）

## 4b. review 修复（R-1～R-9）→ G1 G2

> 审查台账 `review.md`；9 条全部处置完毕

- [x] 6.1 R-1：`HomeMap` 改读顶层 `response.message`、兜底改「重试请求已完成，请查看队列结果」、队列 API 返回类型收成 `ApiResponse<void>`、单测按真实回包形状覆盖 5 / 0 / 缺文案
- [x] 6.2 R-2：容器断点 149→172px；三位数走 `compactPill` 只留「N ⟳」（`aria-label` 仍全称）
- [x] 6.3 R-3：头像隐藏改 `.engine-head:has(> .engine-retry) .engine-avatar`，无药丸窄卡保留头像 40×40
- [x] 6.4 R-4：结构守卫锁三支列模板、药丸规则禁 `position/top/right`、四层 `pointer-events`、172px、条件头像、三位数预算算式
- [x] 6.5 R-5：delta spec MODIFIED 恢复未授权删除的队列与日报条款（`aria-label` 全称、失败不回滚、`MUST NOT 进入 stationAlerts()`、`MUST NOT 改变顶栏 N`、poll 未对账不判未配）
- [x] 6.6 R-6：`proposal.md` 补 `diagrams: none(...)` 声明
- [x] 6.7 R-7：spec / UI 契约 / 验收注释统一为「头像、身份块中线」口径
- [x] 6.8 R-8：flow 重试路径改为实际存在的两个端点
- [x] 6.9 R-9：5.2 typecheck 命令补 `cd front &&`

## 5. 验证

- [x] 5.1 `cd front && pnpm lint`（期望零错误）
- [x] 5.2 `cd front && NODE_OPTIONS=--max-old-space-size=3072 pnpm exec nuxi typecheck`（期望通过；R-2 实测 EXIT=0、`error TS` 零命中）
- [x] 5.3 `cd front && pnpm exec vitest run app/features/home --maxWorkers=2`（期望全绿）
- [ ] 5.4 端到端实机：请求半边已实跑 pass（R-1 轮 A-3：点一次 → `POST "/api/tag-queue/retry"` 200，`failed 5→0`、`pending +5`）；toast 现场文案未捕获（库内 `failed=0`、给 94 条 pending 造失败不可行，见 report U-1），由真实回包形状单测覆盖。待下次出现真实失败时补一次现场 toast 截图即勾选

### 验证证据

- [x] 真实回包形状的单测：顶层 `message` 的 5 / 0 文案、缺文案兜底、失败数字不回滚
- [x] 边界宽度守卫：149 / 149.5 / 150 / 172 / 173px 与三位数（身份列可用宽 ≥64px）
- [x] `openspec validate fix-home-dock-retry-pill`

### 目标对账

- G1：到了
- G2：到了

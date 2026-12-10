<!-- stage: implement -->
<!-- constraint-domains: reading, ai-summary, content-enrichment, scheduler -->

# add-feed-auto-translate 阶段

| 项 | 值 |
| --- | --- |
| 当前阶段 | implement |
| 上次推进 | 2026-12-09 用户拍板后规划制品重写完成（intent / diagrams / 伪代码 / 五份 delta spec，validate --strict 通过）；同日用户「派发子线程开始干活」进入实现：第一波后端数据层 + 前端并行，第二波后端翻译服务 / 队列（依赖第一波模型） |
| 备注 | 域声明比 proposal 多 `content-enrichment`、`scheduler`：入队点、译文状态机、暂停判据与 worker 注册落在两域红线内。按开发执行规范 §13「stage.md 只增不减、不改 proposal」补在本文件 |
| 进度 2026-12-10 上午 | **三波实现全部落地并经主线程核验**（tasks 1.x / 2.x / 3.x / 5.x 已勾；`go build ./...`、`go vet ./...`、受影响包 `go test`、全量 `golangci-lint`（0 issues）全 0；6.2 testcontainer 迁移用例 + 真库只读核对通过；6.3 前端 84 tests 通过；6.4 域外红已登记）。**代码审查已完成**：`review.md` 10 条（R-1 High / R-2 R-3 Medium / R-4～R-10 Low）**全部已修复**（R-1 补四组共 31 个后端用例 + 前端 WebSocket 订阅用例；R-2 前端改走详情重取；R-3 回显判定加规范化与无汉字兜底；R-4～R-8 后端边界；R-9 清死状态；R-10 制品对齐），`review-trace.sh` 退出 0。**部署已完成**：`pnpm build` 0 + `deploy-frontend.sh` 成功（后端 PID 599922，health / 首页 200，迁移 `20261209_0001` + `20261210_0001` 生效、外键 `fk_translation_jobs_article` 存在）。**UI 实机取证第一轮已出**（`ui-verification/report.md` + 21 张 PNG，临时库 + 临时后端实例、真库零写入）：A-1 / A-2 / A-3 / A-6 **pass**，**A-4 fail**（能力路由页说明被 CSS 截断，「文章翻译」不可见）、**A-5 fail**（⋯ 菜单「内容源」分段整个没渲染，用户无法切回原文；进行中不转圈）——根因是 `AppDropdownMenu` 只暴露 `#item` 而 items 用 `slot: 'source'/'action'/'error'`，被 `@nuxt/ui` 的 slot 分发绕过，且单测 mock 与真实分发不一致。**在跑**：修 A-4 / A-5 的前端线程（`01a25dc7-c80f-…`）。**其后**：派 impl-light 跑 UI 复验轮（delta 轮，报告补 `### R-<N>` 轮次账）→ ui-review → 勾 8.x / 填 `### 目标对账`（G1～G3 现为「待验」）→ `archive-readiness.sh` 全绿 → 汇报部署影响。**注意**：`front/app/assets/iconify-subset.json` 与别的 change 共用，commit 时单独确认；feed 更新接口实际是 `PUT`；`backend-go/internal/topicgraph/**`、`admin/scheduler/job_daily_report*`、`front/app/features/home/**` 等是别的 change 的脏文件；真库现状 87229 篇文章全 `incomplete`、0 个源开开关；监听 :5100 的后端是 `go run`（PID 599922，09:51 起）；**本机模型服务不可达**（`10.11.12.111:8080` connection refused，健康门未就绪），真实翻译无法在本机发生，UI 取证走临时库种子数据 |

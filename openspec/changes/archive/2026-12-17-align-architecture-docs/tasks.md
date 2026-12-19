<!-- doc-impact: architecture, standard -->

# tasks.md — align-architecture-docs

## 1. 文档对齐 → G1

- [x] 1.1 `docs/reference/architecture/overview.md`：按 design 口径补 discovery/dataenrichment/datasources 三域与 internal/platform/docs 目录树；校正调度器归属与清单/指向 `flow/scheduler.md`、AI 路由归属、偏好画像归属、部署两容器与 5100 静态托管、Otel 已退役；删废弃路由引用、修死链与陈旧前端树。
- [x] 1.2 `docs/reference/architecture/map.md`：加归属列，AI 路由/定时任务保留索引并标基础设施/横切；删已删方法卡文件、修 firecrawl 入口、删不存在 e2e 文件、补 B1/B2 后入口与 dataenrichment scheduler 来源。
- [x] 1.3 `docs/reference/standard/backend/package-layout.md`：澄清 L1 白名单由 flow 头推导；补三层结构与根包文件例外登记；platform 25 子包 + `internal/archtest/`；B1/B2 措辞改待 C2；保留注入章节标题与守门数字不动。
- [x] 1.4 `docs/srs/architecture-evolution/ARCHITECTURE.md`：仅更新 `establish-performance-baseline` 状态一行；九域目标表不动。

## 2. 测试 → G2

- [x] 2.1 docs-only 不跑 Go/前端测试；用只读命令复核事实基线（`ls backend-go/internal`、`ls backend-go/internal/platform`、runtime.go 调度器注册、depguard nolint 计数）并检查文档内链接目标存在。

## 3. 文档 → G1 G2

- [x] 3.1 更新 `docs/reference/architecture/overview.md`、`docs/reference/architecture/map.md`、`docs/reference/standard/backend/package-layout.md`、`docs/srs/architecture-evolution/ARCHITECTURE.md` 四份文档；`git diff --name-only` 仅这四份 + 本 change 制品，不碰其它会话脏文档与 flow/runtime/API 文档。

## 4. 验证 → G1 G2

- [x] 4.1 跑 `bash scripts/harness/check-standards.sh --change align-architecture-docs` 与 `bash scripts/harness/doc-impact.sh verify openspec/changes/align-architecture-docs`，归档门禁全绿后 `openspec archive align-architecture-docs`；docs-only 无部署/无手动操作。

# Backend Agent Guide

遵循根 `AGENTS.md` 的所有规则。以下为后端特有差异。openspec change 执行走 `docs/reference/开发执行规范.md` §0.6 标准编排流程。

> **权威源声明（方案 B，防孤立）**：后端代码规范、包结构、domain 白名单、lint/测试配置的**唯一权威源**在 `docs/reference/standard/backend/`。本文件只保留 agent 秒级要看到的**红线速查**，每节末尾给 `→ standard/xxx.md` 深链。规范有出入时以 standard/ 为准。

## Commands

```bash
go mod tidy  &&  go run cmd/server/main.go
golangci-lint run ./...  &&  go vet ./...
go test ./...  &&  go build ./...
# Single: go test ./internal/admin/scheduler -run TestName -v
```

> AGENTS.md 约定：日常验证**只跑本次修改影响的包**，不跑全量。

## 红线速查（Anti-Patterns — 硬禁）

- ❌ `router.go` 里写业务逻辑
- ❌ Handler 直接访问 DB（绕过 service/repository）
- ❌ `panic` 处理错误
- ❌ handler 文件放 domain 根包（必须在 `handler/` 子包）
- ❌ 绕过 `wire.go` 对外暴露符号（外部需要就加 re-export）

→ 完整 Anti-Patterns：`docs/reference/standard/backend/package-layout.md`

## 包结构红线（统一三层）

```
internal/<domain>/
├── routes.go    # 路由注册（app/router.go 调用）
├── wire.go      # 单例初始化 + 对外 re-export
├── handler/     # Gin handler（package handler）
├── service/     # 业务逻辑（package service）
└── repository/  # 数据访问（package repository）
```

- 根包**只**放 `routes.go` + `wire.go`
- **Domain 白名单**：`admin` / `reader` / `tagmanagement` / `topicgraph` / `dataenrichment`（新增 domain 必须先登记）

→ 完整结构 + 白名单表 + Anti-Patterns：`docs/reference/standard/backend/package-layout.md`

## 关键约定速查

- 路由在 `internal/app/router.go`；业务逻辑在 `internal/<domain>/service/`
- PostgreSQL + pgvector，Docker 镜像 `pgvector/pgvector:pg18-trixie`
- Handler 响应：`gin.H{"success": bool, "data"|"error"|"message": ...}`
- JSON struct tag `snake_case`；错误 `fmt.Errorf("...: %w", err)`；禁止 `panic`
- 导入顺序：stdlib → 空行 → 第三方 → 空行 → 本地
- 命名 PascalCase 导出 / lowerCamelCase 私有；包名简短
- 校验参数再碰 DB，错误早返回
- 日志复用 `internal/platform/logging`，避免裸 `log.Printf`

→ 完整代码规范：`docs/reference/standard/backend/code-style.md`

## AI 调用记录红线

- 🛑 **所有 LLM 调用必须经 `airouter.Router.Chat` / `Router.Embed`**，禁止直接打 `/chat/completions`——绕过 airouter = 绕过日志 = 不可观测
- 每次 AI 调用的 `AICallLog` 必须记：`operation`（业务名）、完整 `prompt`、`response`、`token_usage`、`latency`、`success`
- 编排类（日报管线、未来的 agent loop）多次调用必须共享 `session_id`，否则无法重建一次编排的全过程
- 现状缺口：日报等现有功能只存了响应摘要，**prompt 完全不记**——这是"看不见 prompts"的根因，需按规范排期补齐

→ 完整规范 + 已接入功能清单 + 补齐跟踪表：`docs/reference/standard/backend/ai-logging.md`

## 测试与 Lint

- 测试：标准 `testing` + `testify`，`*_test.go` 与源同包，偏好表驱动
- 集成测试：testcontainer pgvector（`testutil.SetupTestDB`，需 Docker）
- 🛑 **DSN 安全红线**：`testutil` 无默认 DSN、不读环境变量，禁止重引入「默认数据库连接」（历史事故曾清空业务数据）
- Lint：`golangci-lint run ./...`（配置 `backend-go/.golangci.yml`）

→ `docs/reference/standard/backend/testing.md`（含 DSN 红线全文）、`docs/reference/standard/backend/lint.md`

## 存储与 IO（树莓派单机）

- 唯一持久盘是 SD 卡，数据库、日志、前端产物全在上面
- **红线量是「每次 IO 服务时间」，不是写吞吐**：事故实测 12ms → 143ms 时磁盘繁忙度只有 28.9%
- checkpoint 的 `write=` 是匀速节流窗口，不能当卡顿证据；看 `sync=` 与 wall 是否超 `checkpoint_timeout`
- 越线排查、明确不该做的三件事（调小 `max_wal_size` / `synchronous_commit=off` / 拿 `autovacuum_count=0` 当证据）

→ `docs/reference/standard/backend/storage-io.md`

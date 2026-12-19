<!-- intent: pinned -->
<!-- ui-impact: none -->
<!-- diagrams: none(纯文档对齐，无架构/状态机变化) -->

# align-architecture-docs · proposal

## Why

架构整改 C4：`docs/reference/architecture/overview.md`、`docs/reference/architecture/map.md`、`docs/reference/standard/backend/package-layout.md` 与 `docs/srs/architecture-evolution/ARCHITECTURE.md` 对「业务域清单」「调度器归属」「AI 路由归属」等现状说法不一致，且含已删除文件/路由/死链（2026-12-17 只读盘点，见 change intent）。读文档的人会被误导，约束注入源 `package-layout.md` 也需口径校正。

## What Changes

- `overview.md`：补 `discovery`/`dataenrichment`/`datasources` 三域说明；校正调度器框架（`platform/scheduler/`）与 job 定义/注册归属、偏好画像归 discovery、AI 路由归基础设施；刷新目录树、platform 25 子包、调度器清单/指向 `flow/scheduler.md`；删已废弃路由引用、Otel 已退役、部署/端口现状、2 条死链与陈旧前端树。
- `map.md`：表加「归属」列；「AI 调用路由」「定时任务」补基础设施/横切定位与真实入口；删已删除方法卡文件引用、修正 firecrawl 入口与非存在 e2e 文件；补 B1/B2 后的 `maintenance.go`/`stale_reset.go` 入口。
- `package-layout.md`：澄清 L1 白名单实际由 flow 头部 `doc-impact-applies` 推导；补三层结构与根包文件例外登记；platform 清单/`internal/archtest/` 更新；B1/B2 措辞改待 C2；**不动**「Domain 三层结构（统一约束）」标题与机器守门数字。
- `ARCHITECTURE.md`：仅把 `establish-performance-baseline` 状态从拟定改为已立项/implement 中；目标九域表不动。
- 可选（验证辅助）：把 `overview.md` 加入 `.pi/project.json` 死链扫描 `navigationFiles`；不改其它配置。

## Capability

`architecture-docs-alignment`：四份架构/规范文档的现状口径一致性与范围边界。

## Impact

docs-only：零代码/数据库/接口/前端行为变化；不部署、不跑测试。用户打开文档读到的是与 2026-12-17 代码一致的现状；无需手动操作。

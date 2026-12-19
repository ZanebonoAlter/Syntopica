<!-- complexity: complex -->
<!-- ui-impact: major -->
<!-- intent: pinned -->
<!-- constraint-domains: ai-summary -->
<!-- diagrams: full(跨三层长任务：下载状态机 + 预检/推荐/落库/拉起的多分支失败回退，需要 state/sequence/flow 三类图，见 design-diagram.md) -->

## Why

全新安装的 Syntopica 在 AI 模型页只有一句「还没有供应商」，用户得自己查哪个量化模型能用、去哪下、下到哪、显存能开多大上下文、启动命令怎么写、地址怎么填——六个环节全是手工，没有一个能在界面里完成。本 change 在 AI 模型页空配置状态下提供一条「本地模型引导」：后端从 ModelScope 下载两个固定的量化模型（Qwen3-Embedding-4B Q6_K 做嵌入、Qwen3.5-4B UD-Q6 做对话）并展示进度，探测显存/内存推荐上下文（读不到可手填），一键生成两条本地供应商配置与启动命令（8080 / 8081），复用既有「自动拉起本地模型」机制把它们跑起来。调研事实见 `research.md`，代码事实见 `explore-findings.md`。

## What Changes

- **AI 模型页新增「本地模型引导」子视图**（`/settings?section=ai-providers&setup=local`）：空态卡片是入口，有供应商时工具栏也有入口；四步：环境预检 → 内存与上下文 → 下载 → 配置并启动；刷新/关页再开都能还原进度。
- **环境预检**：检测 `llama-server`（PATH 或数据目录约定路径，可手填路径；缺失则停在第一步给安装指引，不替用户安装）、模型目录剩余空间（不够拦截）、ModelScope 可达性、8080/8081 端口占用（提醒）。
- **显存/内存探测与上下文推荐**：NVIDIA → AMD → 统一内存（按系统可用内存估算并标注）→ 手填；按「两个模型都驻留」口径给对话模型推荐上下文（公式与代入表见 research.md C 节），嵌入模型固定 8192；推荐值可改，内存不足只提醒不拦。
- **后端下载器**（新包 `internal/platform/localmodel`）：固定 manifest（两个仓库/文件/字节/sha256）；HTTP Range 断点续传到 `$SYNTOPICA_DATA_DIR/models/<namespace>__<model>/`，sha256 流式校验；串行队列（嵌入先、对话后）；支持暂停/继续/取消；进度经既有 WS hub 广播 + 状态端点；状态落 `ai_settings`，后端重启后中断的下载标为已暂停。
- **配置并启动**：生成两条供应商（`openai_compatible`，`http://127.0.0.1:8080/v1` / `:8081/v1`，启动命令带 `--alias` 稳定模型名、思考方言 deepseek / none）、直接登记两个模型（对话 llm、嵌入 embedding，均启用），最后一步勾选把本地模型绑到「当前没有任何绑定」的能力（思考档显式给默认值可改）；需要时打开「自动拉起本地模型」开关；调用既有 reprobe 触发拉起，前端读既有 `/api/ai/health` 展示启动结果。
- **不做**：模型启停按钮与进程托管（N1）、双栏/红点/模型字段编辑（归 rework-ai-model-manager-and-nav-badges，N2）、ModelScope 之外的下载源（N3）、运行时安装、已下载文件的删除界面、已有绑定的能力改绑。

## Capabilities

### New Capabilities

- `ai-local-model-bootstrap`：本地模型引导的状态机与接口契约——预检、显存探测与上下文推荐、下载（续传/校验/暂停/取消/进度）、生成供应商/模型/路由绑定并触发拉起、状态持久化与重启恢复。

### Modified Capabilities

- `settings-workspace`：AI 模型 section 新增 `setup=local` 子视图与两个入口（空态卡片 / 工具栏按钮）；进入子视图时替换主从分栏，返回时清除参数；子视图状态由后端状态端点还原（不改既有选择态与红点口径）。

## Impact

- **后端**：新包 `backend-go/internal/platform/localmodel`（manifest / 预检 / 显存探测 / 下载器 / 配置落库）+ `internal/admin/handler/ai_local_model_handler.go` + `internal/admin/routes.go`、`wire.go` 注册；复用 `airouter.CreateVendor/UpsertModel/UpsertRouteModels`、`aisettings` 键值、`ws.GetHub().BroadcastRaw`、`aihealth` 既有 reprobe。不改连接层、不加依赖。
- **前端**：`front/app/features/ai/components/AIProviderManagement.vue`（入口 + 子视图切换）、新增 `LocalModelBootstrap.vue` 与 `composables/useLocalModelBootstrap.ts`、`front/app/api/aiAdmin.ts` 新方法、`front/app/utils/eventTypes.ts` 新事件类型、`front/app/types/ai.ts` 新类型。
- **数据**：不新增表；向导状态存 `ai_settings` 键 `local_model_bootstrap`（JSON）。落盘约 6.9 GiB 到数据目录（默认 `~/.syntopica/models/`）。
- **文档**：`docs/reference/api/ai-admin.md`（新端点）、`docs/reference/flow/ai-summary.md`（本地模型引导链路 + 代码入口）、`docs/reference/configuration.md`（模型目录约定）、`docs/reference/deployment.md`（本地模型一键引导替代手工步骤的说明）。
- **运行环境**：需要服务器可访问 `modelscope.cn`；需要用户自行安装 llama.cpp `llama-server`；树莓派 8 GB 两个模型无法同时运行（提醒不拦）。

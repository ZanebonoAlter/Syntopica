# Tasks · add-local-model-bootstrap-wizard

> 参考：`design.md`（D1–D14 + 伪代码）、`design-diagram.md`（状态机 / 时序 / 门控）、`research.md`（ModelScope / llama-server / 显存与上下文公式）、`explore-findings.md`（拉起链路 / 注册表 / WS / 空态 / 测试约定）、`ui-design.md`（八节契约 + 验收 A-1～A-8）。

## 1. 后端 localmodel 包基础（清单 / 探测 / 推荐）→ G2

- [ ] 1.1 新增 `backend-go/internal/platform/localmodel/manifest.go`：`ModelSpec` 与两个固定清单项（`embedding`：`Qwen/Qwen3-Embedding-4B-GGUF` / `Qwen3-Embedding-4B-Q6_K.gguf` / 3,305,684,256 字节 / sha256 `7e7693eb…` / alias `qwen3-embedding-4b-q6_k` / kind embedding / 端口 8081 / 上下文固定 8192 / 每 token KV 144 KiB / 最大上下文 40960；`chat`：`unsloth/Qwen3.5-4B-GGUF` / `Qwen3.5-4B-UD-Q6_K_XL.gguf` / 4,145,548,448 字节 / sha256 `87f58d94…` / alias `qwen3.5-4b-ud-q6_k_xl` / kind llm / 端口 8080 / 上下文推荐 / 每 token KV 32 KiB / 最大上下文 262144），清单顺序嵌入在前；`ModelDir()` 读 `SYNTOPICA_DATA_DIR`（缺省 `~/.syntopica`）拼 `models/<namespace>__<repo>/`，`PartPath()` 为 `<file>.part`；补 `manifest_test.go`（两文件 sha256 与字节与 research.md A.2 逐字一致、目录拼法、缺省目录）→ `go test ./internal/platform/localmodel` 通过
- [ ] 1.2 `detect.go`：`FindLlamaServer(candidates)` 按手填路径 → `exec.LookPath("llama-server")` → `<数据目录>/bin/llama/llama-server` 查可执行文件，找到后 `--version`（3s 超时）取首行版本串；`DetectMemory()` 按 NVIDIA（`nvidia-smi --query-gpu=name,memory.total,memory.free --format=csv,noheader,nounits`，MiB，3s 超时）→ AMD（`/sys/class/drm/card*/device/mem_info_vram_total` 与 `mem_info_vram_used`）→ 统一内存（`/proc/meminfo` `MemAvailable`，标 `mode=system_memory`）→ `manual`（全失败），返回 `{mode, name, total_bytes, available_bytes, detected_at, reason}`；`DiskFree(path)` 用 `syscall.Statfs` 算 `Bavail×Bsize`；`PortsFree(8080, 8081)` 用 `net.DialTimeout` 300ms 判断占用；`CheckModelScope(ctx)` 5s 内 HEAD 文件列表 API 并测延迟。测试用包级 seam（命令路径 / sysfs 根 / meminfo 路径 / dial 函数改 var，同 `aihealth` 惯例）覆盖：三级探测顺序与失败回落、`system_memory` 标注、磁盘不足、端口占用、ModelScope 不可达
- [ ] 1.3 `recommend.go`：`RecommendContext(availableBytes int64) (contextWindow int, terms RecommendTerms, simultaneousBytes int64)` 按 design D7 公式（预算 − 对话权重 3.86 GiB − 嵌入权重 3.08 GiB 与嵌入固定 KV 1.125 GiB − 2×0.5 GiB 计算缓冲 − 1 GiB 系统余量 → ÷ 32 KiB → 向下取整 1024 → 夹 [4096, 131072]）；`ValidateContext(n)` 仅接受 1024–262144 整数；测试覆盖 8 / 12 / 16 / 24 GiB 四档分别得 4096（并标 simultaneous 超预算）/ 62464 / 131072 / 131072，嵌入上下文恒 8192，`terms` 各项与结果可复算

## 2. 后端下载器与状态持久化 → G1

- [ ] 2.1 `state.go` / `manager.go`：`State`（`Models{embedding,chat: ModelProgress}` 含 `status/bytes_done/bytes_total/speed_bps/eta_s/error/path/sha_verified/started_at/finished_at`、`memory`、`memory_override_bytes`、`context_window`、`runtime_path`、`provisioning`）读写 `ai_settings` 键 `local_model_bootstrap`（复用 `aisettings` helper；空库给默认初始态）；`Recover()` 把 `queued/downloading/verifying` 改 `paused`（error「后端重启，下载已中断，可继续」）并在首启时调用；动作 `SetPreferences`（上下文越界返 400 类错误；手填内存 GiB → 字节并重算推荐）、`Start/Pause/Resume/Cancel/Download` 的状态跃迁严格照 `design-diagram.md` §1；`publishProgress` 经 `ws.GetHub().BroadcastRaw` 发 `type=local_model_download_progress` 事件（节流 ≥1s 或状态变化），并暴露状态给 `GET`。补测试（假时钟 / 可替换 `publishFn`）：状态机合法跃迁与非法拒绝、重启恢复、持久化往返、越界拒绝、进度节流
- [ ] 2.2 `downloader.go`：单 worker 串行队列；请求走 `https://modelscope.cn/api/v1/models/{ns}/{repo}/repo?FilePath={file}` 跟随 302；`.part` 大小 N>0 带 `Range: bytes=N-`（206 续写、416 进校验、200 且 N=0 从头下）；`sha256` 边下边算（续传先 `hashFilePrefix` 重读 `.part` 前缀）；1 MiB 缓冲；60s 无字节判停滞失败（可定义的 `context.WithCancel` 由 pause 触发）；成功后 `os.Rename(part, path)`，校验不一致删 `.part` 标失败；写盘错误（含 ENOSPC 模拟）标失败保留 `.part`；`Cancel` 删 `.part` 回 pending，不动已完成正式文件；`Start` 时已 done 且文件存在只校验不再下。补测试：`httptest` 假上游（支持 Range / 302 / 416 / 伪造错哈希 / 中途断流）+ 假时钟，覆盖续传字节拼接与最终哈希正确、校验失败删半成品、停滞失败、暂停保留 `.part` 后继续、取消删 `.part`、已完成不被取消影响、磁盘不足时 `Start` 被拒
- [ ] 2.3 `preflight.go`：`Preflight(ctx, state)` 聚合四项（runtime / disk / modelscope / ports），标阻断与警告（阻断条件：runtime 未找到、剩余空间小于未完成文件总字节、ModelScope 不可达；端口仅警告），供 handler 直接返回；测试覆盖各阻断组合与「仅警告」路径

## 3. 后端接口 / 配置落库 / 拉起 → G1, G2

- [ ] 3.1 `provision.go`：`BuildPreview(spec, state)` 生成两条供应商预览（固定名「本地模型 · 对话（llama.cpp）」/「本地模型 · 嵌入（llama.cpp）」、alias、Base URL `http://127.0.0.1:8080/v1` / `:8081/v1`、上下文、启动命令）与 `Apply(ctx, req)`：两模型皆 done 才允许（否则 400 类错误）；固定名供应商不存在则 `CreateVendor`、存在且 `base_url` 为本机回环则 `UpdateVendor`、存在但非本地返 409 类错误；`UpsertModel`（alias、kind、enabled、context_window = 选择值 / 8192、display_name、status=ok、metadata_source=manual）；`start_command` 按 design D9 模板（探测到的绝对路径 + `--alias` + `-c` + 有独立显卡时 `-ngl 999` + `--host 127.0.0.1 --port` + 对话 `--jinja --reasoning-format deepseek`；嵌入 `-c 8192 -ub 8192 --embeddings --pooling last`）；供应商 `thinking_dialect` 对话 `deepseek` / 嵌入 `none`、`structured_output` 对话 `json_schema` / 嵌入 `none`、超时 600。补测试：预览与落库字段一致、启动命令含 alias 与上下文与探测路径、重复 Apply 幂等（行数不变）、固定名非本地 409、未下完 400
- [ ] 3.2 `bindRoutes`（in `provision.go`）：只对 `route_models` 为空的能力追加绑定（复用 `store.UpsertRouteModels`；路由行不存在先按能力表默认建）；嵌入模型只许 `embedding`、对话模型只许其余能力，类型不匹配返 400 不写任何绑定；思考档用请求值（前端默认 medium / low）；已绑定能力跳过不动；无零绑定能力时 Apply 仅落供应商与模型。补测试：跳过已绑定、类型不匹配 400、默认思考档落库、空表可直接提交
- [ ] 3.3 `Apply` 收尾：`enable_auto_start` 为真时写 `auto_start_models`（复用 `aisettings`）；调用 `aihealth.TryStartProbe(ctx, store, autoStart)`（设计 D11；不新增启动端点、不直接 `sh -c`）；`provisioning` 记录写入 state 并持久化。测试用 `aihealth` 既有 seam（`SetProbeFnForTest` / `launchFn` 计数）确认 Apply 后触发一次探测、开关写入生效、重复 Apply 不重复拉起（冷却由既有代码保证，只断言不 panic 与记录更新）
- [ ] 3.4 新增 `backend-go/internal/admin/handler/ai_local_model_handler.go` 五个 handler：`GetLocalModelBootstrap`（state + manifest + 预览 + 廉价实时项）、`RunLocalModelPreflight`、`UpdateLocalModelPreferences`、`RunLocalModelDownload`（action start|resume|pause|cancel、model embedding|chat|all；模型名非法 400）、`ApplyLocalModelBootstrap`（bindings + enable_auto_start）；错误码：参数非法 400、下完未完成提交 400、固定名非本地 409、落库失败 500 带原因。在 `internal/admin/routes.go` 注册 `/api/ai/local-models/bootstrap` 组（`GET ""`、`POST /preflight`、`PUT /preferences`、`POST /download`、`POST /apply`，与既有 `/api/ai` 组鉴权/前缀一致），`wire.go` 绑定；补 `ai_local_model_handler_test.go`（沿用 `setupAIAdminTestDB` + `invokeHandler` 模式 + 可替换 Manager 依赖）覆盖五端点 happy path 与 400 / 409 分支 → `go test ./internal/admin/handler` 通过

## 4. 前端子视图与入口 → G1, G2

- [ ] 4.1 `front/app/api/aiAdmin.ts` 加五个方法（`getLocalModelBootstrap` / `runLocalModelPreflight` / `updateLocalModelPreferences` / `runLocalModelDownload` / `applyLocalModelBootstrap`）；`front/app/types/ai.ts` 补 `LocalModelBootstrapState` / `LocalModelPreflight` / `LocalModelDownloadAction` 等类型；`front/app/utils/eventTypes.ts` `EVENT_TYPES` 加 `LOCAL_MODEL_DOWNLOAD_PROGRESS = 'local_model_download_progress'`（与后端广播字面逐字一致）；补 `eventTypes` 或 client 相关小测试（若有锚点测试）→ `pnpm exec nuxi typecheck` 通过
- [ ] 4.2 新增 `front/app/features/ai/composables/useLocalModelBootstrap.ts`：状态拉取（`GET`）、五个动作、WS 订阅 `EVENT_TYPES.LOCAL_MODEL_DOWNLOAD_PROGRESS`（`useEventStream().on`，卸载退订）、下载中 3 秒 `GET` 轮询兜底、`apply` 后 3 秒轮询 `GET /api/ai/health` 最多 90 秒、派生 `currentBlockers` / 区块解锁布尔 / `simultaneousWarning`；离开页面不阻断下载（只停轮询）；补 `useLocalModelBootstrap.test.ts`（mock api + eventStream + 假定时器）覆盖状态更新、WS 进度合入、轮询启停、90 秒超时、卸载退订
- [ ] 4.3 新增 `front/app/features/ai/components/LocalModelBootstrap.vue` 四步区块（严格照 `ui-design.md` 的信息架构 / 状态矩阵 / 组件映射：只用 `App*` 控件，进度用 `AppProgress`，取消用 `AppConfirmDialog`，思考档 `AppSelect`，绑定与开关 `AppToggle`）：页头（返回 / 标题 / 重新检测）、① 预检四行（`llama-server` 缺失安装指引 + 手填路径 + 检测）、② 内存来源 + 推荐上下文 + 公式明细 + 可改上下文 + 手填内存 + 内存不足警告行、③ 两模型卡（`AppProgress` + 状态徽标 + 下载/暂停/继续/取消动作 + 错误行）、④ 供应商预览两列 + 能力绑定表（零绑定能力开关 + 档位标 + 思考档下拉 + 已绑定能力灰显只读「已有绑定，跳过」行 + 空表文案）+ 自动拉起开关 + 提交 + 启动结果区 + 成功后「返回模型列表」；灰显未解锁区块并在块头写前置条件；回填 state 的上下文 / 手填内存 / 运行时路径。补 `LocalModelBootstrap.test.ts` 覆盖四步渲染、灰显与前置条件文案、预检阻断禁下载、下载进度/暂停/继续/取消确认、越界上下文内联错误、绑定表默认与只读行、提交 loading / 失败保留勾选 / 成功启动结果
- [ ] 4.4 `AIProviderManagement.vue` 接入入口与子视图：空状态卡片内增加「本地模型引导」按钮（`showEmptyPage` 分支）、工具栏增加次入口按钮；读 `route.query.setup === 'local'` 时渲染 `LocalModelBootstrap` 替换主从分栏；进入用 `router.push` 保留其它 query 加 `setup: 'local' & section: 'ai-providers'`；「返回模型列表」用 `router.replace` 移除 `setup` 并保留 `model` 等参数；子视图不破坏既有 `model` 回写 watch（该 watch 仅在主从分栏渲染时生效或按 `setup` 守卫）；补 `AIProviderManagement.test.ts` 用例：空态入口出现并可进、工具栏入口、`setup=local` 渲染子视图且隐藏主从分栏、返回移除 `setup` 保留 `model`、有供应商时主从分栏状态不变

## 5. 测试 → G1

- [ ] 5.1 后端受影响包测试（串行 `-p 1`，树莓派并行启动多套测试容器会打满 SD 卡 IO）：`cd backend-go && go test -count=1 -p 1 ./internal/platform/localmodel ./internal/admin/handler ./internal/platform/airouter ./internal/platform/aihealth` → 全绿
- [ ] 5.2 前端受影响测试：`cd front && pnpm test:unit LocalModelBootstrap useLocalModelBootstrap AIProviderManagement primitives-contract --maxWorkers=2`（参数不带 `--`）→ 全绿且 `primitives-contract` 基线不升
- [ ] 5.3 UI 实机取证：按 `ui-design.md` 的 Delivery Contract 在 `openspec/changes/add-local-model-bootstrap-wizard/ui-verification/report.md` 建账 A-1～A-8 全 pass（临时库 + 临时后端实例，下载项用测试替身模型文件 manifest 覆盖真实进度，不往真库写供应商 / 绑定），截图平铺 `ui-verification/` 根目录带视口后缀，`bash scripts/harness/ui-verification-trace.sh` 对账通过

## 6. 文档 → G1

<!-- doc-impact: flow, api -->

- [ ] 6.1 更新 `docs/reference/flow/ai-summary.md`：「前端配置链路」补本地模型引导（四步、下载器、Apply 幂等与只追加零绑定能力、复用既有拉起入口）与代码入口（`internal/platform/localmodel`、`LocalModelBootstrap.vue`），变更溯源表补本 change 行
- [ ] 6.2 新增 / 更新 `docs/reference/api/ai-admin.md`：五个 `/api/ai/local-models/bootstrap*` 端点、WS 事件 `local_model_download_progress` 载荷、错误码（400 / 409 / 500）与幂等语义
- [ ] 6.3 更新 `docs/reference/configuration.md` 与 `docs/reference/deployment.md`：`SYNTOPICA_DATA_DIR` 下 `models/<namespace>__<repo>/` 目录约定、`llama-server` 探测顺序与手填路径、本地模型引导替代手工下载 / 启动步骤的说明、显存与上下文的推荐口径
- [ ] 6.4 归档前运行 `bash scripts/harness/doc-impact.sh verify` → 声明域对账通过

## 7. 验证 → G2

- [ ] 7.1 `cd front && pnpm lint` → 无 error
- [ ] 7.2 `cd front && pnpm exec nuxi typecheck` → 无类型错误
- [ ] 7.3 `cd front && pnpm build` → 构建成功
- [ ] 7.4 `cd backend-go && golangci-lint run ./... && go vet ./... && go build ./...` → 全绿
- [ ] 7.5 `cd backend-go && go test -count=1 -p 1 ./internal/platform/localmodel ./internal/admin/handler ./internal/platform/airouter ./internal/platform/aihealth` → 全绿
- [ ] 7.6 `cd front && pnpm test:unit --maxWorkers=2`（先停其它 pi 会话）→ 受影响用例全绿；域外红测试按 `test-patrol.sh --register` 登记
- [ ] 7.7 `openspec validate add-local-model-bootstrap-wizard --strict` → valid
- [ ] 7.8 `bash scripts/harness/doc-impact.sh verify` → 通过
- [ ] 7.9 `bash scripts/harness/intent-check.sh openspec/changes/add-local-model-bootstrap-wizard --phase archive` → 通过
- [ ] 7.10 `bash scripts/harness/archive-readiness.sh add-local-model-bootstrap-wizard`（归档前）→ 全绿，或列明缺口并处置
- [ ] 7.11 前端改动收尾部署：`bash scripts/dev/deploy-frontend.sh`（构建静态产物 + 重启后端 + 健康检查）
- [ ] 7.12 清理临时验证环境（临时库容器 / 临时后端 / `/tmp/syntopica-*` 本 change 目录），不碰归档证据与在跑服务

### 目标对账

- G1：待实现完成后按证据回填（到了 / 没到 + 证据）
- G2：待实现完成后按证据回填（到了 / 没到 + 证据）

## 8. Review

- [ ] 8.1 派子线程聚焦 review（审查 `proposal / ui-design / specs / design / tasks / research` 制品与实现 diff），意见按 High/Medium/Low 处置后 `review.md` 建账，`bash scripts/harness/review-trace.sh openspec/changes/add-local-model-bootstrap-wizard` 通过

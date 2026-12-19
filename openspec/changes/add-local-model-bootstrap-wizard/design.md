# Design · add-local-model-bootstrap-wizard

## Context

- 业务动机见 `proposal.md`「Why」；外部事实（ModelScope 接口、两个 GGUF 的仓库/文件/sha256、llama-server 参数、显存探测、上下文公式）见 `research.md`；代码事实（自动拉起链路、vendor/model 注册表、WS hub、空态挂点、`ai_settings` 键值、测试约定）见 `explore-findings.md`。
- 既有约束：`start_command` 是纯 shell 字符串、`sh -c` + Setsid fire-and-forget，**只对「已启用路由的首位可用绑定模型所属供应商」**在不可达且 `auto_start_models` 开启时拉起，轮询 45s，10 分钟冷却；`ai_models.name` 上限 100 字符且 vendor 内唯一；`UpsertModel` 对 embedding 要求 `hostIsLocal(vendor.BaseURL)`；WS 为全域广播（消息自带 `type`），前端 `useEventStream.on(type)` 订阅；`ai_settings` 是 Key/Value(JSON) 表，适合放向导状态。
- 用户拍板（2026-12-17）：无独显按系统可用内存估算并可改；`llama-server` 缺失只检测提示（可手填路径）；下载目录默认数据目录 + 环境变量可改（实现上沿用既有 `SYNTOPICA_DATA_DIR` / `~/.syntopica/models` 约定）；交互形态为页内子视图；最后一步勾选绑定零绑定能力；内存不足提醒不拦。

## Goals / Non-Goals

**Goals**
- 四步引导在一个子视图里走完，刷新 / 关页 / 后端重启都能从持久化状态还原。
- 下载器对 7 GiB 级文件可靠：断点续传、sha256 校验、串行队列、可暂停 / 继续 / 取消，进度实时可见。
- 生成物（供应商 / 模型 / 绑定）幂等：重复点「配置并启动」不会产生重复行。
- 完全复用既有拉起机制与红点口径，不新增进程管理代码。

**Non-Goals（设计层边界）**
- 不做运行时安装、已下载文件删除界面、下载源切换、并行多路下载、下载限速配置。
- 不改 `aihealth` 的拉起判定（仍只拉已绑定路由的供应商）；不为向导新增「启动」端点。
- 不把推荐上下文接入任何 AI 调用参数；它只是 `start_command` 的 `-c` 与模型字段 `context_window`。

## Decisions

### D1. 向导是 AI 模型 section 的页内子视图，由 URL `setup=local` 承载
- **结论**：`AIProviderManagement.vue` 读 `route.query.setup === 'local'` 时渲染 `LocalModelBootstrap` 替换主从分栏；入口两个：空态引导卡（主）与工具栏「本地模型引导」按钮（次）；「返回模型列表」移除该参数。
- **落点**：`front/app/features/ai/components/AIProviderManagement.vue`
- **取舍**：否决 xl 弹窗分步（长任务要刷新可还原、两个模型进度并列触 P5）；否决空态内嵌 panel（有供应商后入口消失、URL 不变无法深链）。

### D2. 模型目录沿用数据目录约定，子目录名把 `/` 换成 `__`
- **结论**：`<SYNTOPICA_DATA_DIR>/models/<namespace>__<model>/<file>`（默认 `~/.syntopica/models/Qwen__Qwen3-Embedding-4B-GGUF/Qwen3-Embedding-4B-Q6_K.gguf`），临时文件 `<file>.part`；manifest 为包内常量（两个 `ModelSpec`：key、仓库、文件、字节、sha256、alias、kind、端口、上下文策略、权重字节、每 token KV、模型最大上下文）。
- **落点**：`backend-go/internal/platform/localmodel/manifest.go:ModelSpec`
- **取舍**：否决新造 `LOCAL_MODEL_DIR` 环境变量（仓库已有 `SYNTOPICA_DATA_DIR` 与 `~/.syntopica/models` 约定，deployment.md 与现有 systemd 服务都在用）；否决仓库相对 `data/models/`（被 rsync 排除且与 PG 数据混放）。

### D3. 下载器：串行队列 + HTTP Range 续传 + sha256 流式校验
- **结论**：单 worker 串行（manifest 顺序：嵌入先、对话后），`start` 入队、`pause` 取消当前请求保留 `.part`、`resume` 重新入队、`cancel` 删 `.part` 回 pending；每次请求打 ModelScope API 地址重新 302（不持久化 CDN 地址），`.part` 大小 N>0 时带 `Range: bytes=N-`，206 续写、416 视为已下完进校验；哈希边下边算（续传先重读 `.part` 前缀补哈希），完成后 `os.Rename`；60s 无字节判停滞失败（可 resume）；写盘错误 / 磁盘满 → failed 并保留 `.part`。
- **落点**：`backend-go/internal/platform/localmodel/downloader.go:Downloader`
- **取舍**：否决两路并发（树莓派 SD 卡 IO 实测并行写会假死）；否决 `modelscope` SDK / CLI（引 Python 依赖）；否决先下后校验两遍读（4 GiB 多读一遍，Pi 上多一分钟）。

### D4. 向导状态持久化到 `ai_settings` 键 `local_model_bootstrap`，不新增表
- **结论**：JSON `{version, models{chat,embedding: status/bytes_done/bytes_total/error/path/sha_verified/时间戳}, memory{mode,total,available,detected_at}, memory_override_bytes, context_window, runtime_path, provisioning{applied_at, vendor_ids, model_ids, bindings, auto_start_enabled}}`；状态变化即写；启动时把 `queued/downloading/verifying` 改为 `paused`（error「后端重启，下载已中断，可继续」）。
- **落点**：`backend-go/internal/platform/localmodel/manager.go:persist`
- **取舍**：否决新增表（无按列查询需求，`ai_settings` 已是系统级键值约定）；否决纯内存（刷新 / 重启丢进度）。

### D5. 进度通道：WS 广播为主 + 状态端点轮询兜底
- **结论**：新事件类型 `LOCAL_MODEL_DOWNLOAD_PROGRESS`（payload：model/status/bytes_done/bytes_total/speed_bps/eta_s/error），节流 ≥1s 或状态变化时广播；前端下载中每 3s `GET /api/ai/local-models/bootstrap` 兜底（WS 断连重连期间不丢进度）。
- **落点**：`backend-go/internal/platform/localmodel/manager.go:publishProgress`
- **取舍**：否决 SSE 专用流（既有 WS hub 已覆盖同构的 firecrawl / tag 进度，全域广播够用）；否决只轮询（进度条每 3s 跳一次，体验差）。

### D6. 显存探测顺序 NVIDIA → AMD → 统一内存 → 手填
- **结论**：`nvidia-smi --query-gpu=name,memory.total,memory.free --format=csv,noheader,nounits`（MiB）→ `/sys/class/drm/card*/device/mem_info_vram_total|used` → `/proc/meminfo MemAvailable`（标「未检测到独立显卡，按系统内存估算」）→ 手填 GiB；每级带 3s 超时，失败落下一级并记原因；手填优先于探测。
- **落点**：`backend-go/internal/platform/localmodel/detect.go:DetectMemory`
- **取舍**：否决只认独显（树莓派等统一内存设备永远读不到）；否决 `vcgencmd get_mem gpu`（固件固限，不代表可用内存）。

### D7. 对话模型推荐上下文 = 两个模型都驻留的口径，嵌入固定 8192
- **结论**：`ctx = clamp(floor1024((可用内存 − 3.86 GiB − (3.08 + 1.125) GiB − 2×0.5 GiB − 1 GiB) / 32 KiB), 4096, 131072)`；返回公式的每一项给界面展示；用户可改（1024–262144 的整数）；同时算「两个模型同时运行约需 X GiB」，超出可用给警告不拦。
- **落点**：`backend-go/internal/platform/localmodel/recommend.go:RecommendContext`
- **取舍**：否决查表（8/12/16/24 四档不连续、不可解释）；否决只按单模型算（向导同时配两个，按单模型算会高估）。

### D8. 用 `--alias` 固定模型名，并由向导直接登记模型行
- **结论**：启动命令带 `--alias <alias>`（`qwen3.5-4b-ud-q6_k_xl` / `qwen3-embedding-4b-q6_k`），`/v1/models` 返回稳定短名；落库时直接 `UpsertModel`（name=alias、kind、enabled、context_window），不等 `/v1/models` 刷新（服务器还没起来拉不到，而路由绑定需要 model id）。
- **落点**：`backend-go/internal/platform/localmodel/provision.go:Apply`
- **取舍**：否决用文件路径当模型名（默认行为，超 100 字符且路径变就变）；否决先启动再刷新（与拉起机制依赖路由绑定形成循环）。

### D9. 启动命令模板（127.0.0.1，端口 8080 / 8081，`-ngl` 只在有独显时带）
- **结论**：对话 `<llama> -m <path> --alias qwen3.5-4b-ud-q6_k_xl -c <ctx> [-ngl 999] --host 127.0.0.1 --port 8080 --jinja --reasoning-format deepseek`；嵌入 `<llama> -m <path> --alias qwen3-embedding-4b-q6_k -c 8192 -ub 8192 --embeddings --pooling last --host 127.0.0.1 --port 8081`；`<llama>` 用探测到的绝对路径；供应商 `thinking_dialect` 对话 deepseek / 嵌入 none，`structured_output` 对话 json_schema / 嵌入 none，超时 600。
- **落点**：`backend-go/internal/platform/localmodel/provision.go:buildStartCommand`
- **取舍**：否决 `--hf-file` 自动下载（只用 ModelScope）；否决 `--host 0.0.0.0`（供应商地址是本机，不暴露）；否决固定 `-ngl 999`（无独显机器上无意义）。

### D10. 路由绑定 append-only：只绑「当前零绑定」的能力，思考档显式默认可改
- **结论**：候选 = `GET /api/ai/routes` 里 `route_models` 为空的能力；嵌入模型只出现在 `embedding` 能力行，对话模型出现在其余 LLM 能力行；默认思考档 summary / digest_polish / open_notebook = medium，topic_tagging / feed_discovery / ai_detection = low，每行下拉可改；已绑定能力一律不动；通过既有 `UpsertRouteModels` 追加（路由行不存在则按能力表默认先建）。
- **落点**：`backend-go/internal/platform/localmodel/provision.go:bindRoutes`
- **取舍**：否决改绑已有能力（会抢云端模型顺序）；否决默认继承模型档（红线 17 要求绑定级显式评估）。

### D11. 拉起复用既有 reprobe，不新增启动端点
- **结论**：`Apply` 落库后调用 `aihealth.TryStartProbe(ctx, store, autoStart)`（与 `POST /api/ai/health/reprobe` 同一入口）；需要时先把 `auto_start_models` 置 true；前端轮询 `GET /api/ai/health` 最多 90s 读 `reachable / launched_by_backend / error` 展示启动结果；冷却期内未拉起给提示「10 分钟内不会重复拉起」。
- **落点**：`backend-go/internal/platform/aihealth/aihealth.go:TryStartProbe`
- **取舍**：否决向导直接 `sh -c start_command`（绕过冷却 / 就绪轮询 / 健康快照，违背 N1）；否决新增「启动」按钮（N1）。

### D12. 运行时只检测不安装，允许手填路径
- **结论**：`FindLlamaServer`：手填路径 → `exec.LookPath("llama-server")` → `<数据目录>/bin/llama/llama-server`；命中后 `--version`（3s）取版本串；都未命中 → 预检失败，界面给 llama.cpp 安装指引链接 + 路径输入框。
- **落点**：`backend-go/internal/platform/localmodel/detect.go:FindLlamaServer`
- **取舍**：否决向导内一键安装（架构 / CUDA 变体选择与第二套下载器，用户拍板不做）。

### D13. 端点集合（前缀 `/api/ai/local-models/bootstrap`）
- **结论**：`GET /`（状态 + 廉价实时项：磁盘剩余、端口占用；预检项带时间戳）；`POST /preflight`（全量预检含 ModelScope 可达性 ≤5s）；`PUT /preferences`（context_window / memory_gib / runtime_path）；`POST /download`（action start|pause|resume|cancel，model chat|embedding|all）；`POST /apply`（bindings + enable_auto_start）。错误：文件未就绪 400、名称冲突非本地供应商 409、落库失败 500 带原因。
- **落点**：`backend-go/internal/admin/handler/ai_local_model_handler.go`
- **取舍**：否决合并成单端点 action 参数（可读性差，既有 handler 风格是一动作一端点）。

### D14. 前端一个组件 + 一个 composable，步骤常显、锁定态表达门控
- **结论**：`LocalModelBootstrap.vue`（四步区块常显，未解锁步骤灰显并写明前置条件）+ `useLocalModelBootstrap.ts`（状态拉取、动作、WS 订阅、轮询兜底、`currentStep` 由状态推导）；`eventTypes.ts` 加 `LOCAL_MODEL_DOWNLOAD_PROGRESS`；`aiAdmin.ts` 加五个方法。
- **落点**：`front/app/features/ai/composables/useLocalModelBootstrap.ts`
- **取舍**：否决每步一个路由（四段 URL 状态无价值）；否决只显示当前步（下载时看不到预检结论，回退排查要来回点）。

## 核心逻辑（伪代码）

```go
// ---- 关键数据结构 ----
type ModelSpec struct {
    Key          string // "chat" | "embedding"
    Namespace, Repo, File string
    Bytes        int64;  SHA256 string
    Alias        string; Kind string // llm | embedding
    Port         int     // 8080 | 8081
    ContextFixed int     // embedding: 8192; chat: 0 = 用推荐值
    WeightsBytes, KVPerTokenBytes, MaxContext int64
}
type ModelProgress struct {
    Status string // pending|queued|downloading|verifying|paused|failed|done
    BytesDone, BytesTotal, SpeedBps int64; ETASeconds float64
    Error, Path string; SHAVerified bool
    StartedAt, FinishedAt time.Time
}
type State struct {
    Models map[string]*ModelProgress
    Memory *MemorySnapshot; MemoryOverrideBytes int64
    ContextWindow int; RuntimePath string
    Provisioning *ProvisioningRecord
}
type Preflight struct {
    Runtime RuntimeResult; Disk DiskResult; Ports map[int]bool
    ModelScope ReachResult; CheckedAt time.Time
}

// ---- 下载 worker（单 goroutine 串行）----
func (m *Manager) worker(ctx) {
    for spec := range m.queue {
        p := m.state.Models[spec.Key]
        part := spec.PartPath()
        if st, _ := os.Stat(spec.Path()); st != nil && st.Size() == spec.Bytes {
            p.Status = verifying; m.publish(p)            // 状态丢了但文件在：只校验
            if !verifyWhole(spec) { os.Remove(spec.Path()); p.Status = failed; continue }
            p.Status = done; p.SHAVerified = true; m.persist(); continue
        }
        n := sizeOf(part)                                  // 0 或上次断点
        h := sha256.New()
        if n > 0 { hashFilePrefix(h, part, n) }            // 续传：先把已有前缀喂给哈希
        p.Status = downloading; m.publish(p)
        req := GET(apiURL(spec)); if n > 0 { req.Header.Set("Range", "bytes="+n+"-") }
        resp := do(req)  // 跟随 302 到 CDN；dial/header 超时 15s，无整体超时
        switch {
        case resp.Code == 416:            // 已下完 → 校验
        case resp.Code == 200 && n == 0:  // 从头下
        case resp.Code == 206:            // 续传
        default: p.Status = failed; p.Error = resp.Status; continue
        }
        err := stream(resp.Body, appendTo(part), h, onBytes(func(done int64) {
            p.BytesDone = n0 + done; m.throttledPublish(p)   // ≥1s 一次
            if idleFor(60s) { return ErrStalled }            // 停滞保护
        }))
        if err == context.Canceled { p.Status = paused; persist; continue }   // pause
        if err != nil { p.Status = failed; p.Error = err.Error(); persist; continue }
        p.Status = verifying; m.publish(p)
        if hex(h.Sum()) != spec.SHA256 { os.Remove(part); p.Status = failed; p.Error = "sha256 mismatch"; continue }
        os.Rename(part, spec.Path()); p.Status = done; p.SHAVerified = true; m.persist(p)
    }
}

// ---- Apply：幂等落库 + 追加绑定 + 触发拉起 ----
func (s *Service) Apply(ctx, req) (*State, error) {
    for spec := range specs { if s.state.Models[spec.Key].Status != done { return 400, "模型尚未下载完成：" + spec.Alias } }
    for spec := range specs {
        v := store.FindVendorByName(fixedName(spec))       // 固定名「本地模型 · 对话（llama.cpp）」等
        in := VendorInput{Name: fixedName(spec), Type: openai_compatible,
            BaseURL: "http://127.0.0.1:" + spec.Port + "/v1", Timeout: 600,
            StartCommand: buildStartCommand(spec, s.runtime.Path, s.state.ContextWindow, s.memory.Mode),
            ThinkingDialect: spec.Kind == llm ? "deepseek" : "none",
            StructuredOutput: spec.Kind == llm ? "json_schema" : "none", Enabled: true}
        if v == nil { v = store.CreateVendor(in) } else if !isLocal(v) { return 409 } else { store.UpdateVendor(v, in) }
        model := store.FindModel(v.ID, spec.Alias) ?? store.UpsertModel({VendorID: v.ID, Name: spec.Alias,
            DisplayName: display(spec), Kind: spec.Kind, Enabled: true, Status: ok,
            ContextWindow: spec.Kind == embedding ? 8192 : s.state.ContextWindow, MetadataSource: manual})
        ids[spec.Key] = model.ID
    }
    for b := range req.Bindings {                           // 只追加零绑定能力
        if len(routes[b.Capability].Bindings) != 0 { continue }
        if b.Capability == "embedding" != (kindOf(ids, b) == embedding) { return 400 }   // 红线 13
        store.UpsertRouteModels(b.Capability, [{ModelID: ids[b.Model], ThinkingLevel: kind == llm ? b.ThinkingLevel : nil}])
    }
    if req.EnableAutoStart { aisettings.Save("auto_start_models", true) }
    aihealth.TryStartProbe(ctx, store, autoStartOn())       // 复用既有拉起（冷却 / 就绪轮询都在里面）
    s.state.Provisioning = record(...); s.persist()
    return s.state
}

// ---- 失败与边界 ----
// 启动恢复：persisted status ∈ {queued, downloading, verifying} → paused（error「后端重启，下载已中断，可继续」）
// 重复调用：Start 已在队列/下载中 → no-op；Apply 重复 → 同名更新、同 (vendor, name) 更新，不产生重复行
// 磁盘：Preflight 剩余 < 未完成文件总字节 → 阻断 start；写盘 ENOSPC → failed 保留 .part
// ModelScope 不可达：preflight 标红，start 返回 400；下载中网络错误 → failed，可 resume
// 端口被占：preflight 警告（不阻断），Apply 照常写入固定端口
// 内存读不到：DetectMemory 全失败 → mode=manual，推荐为空，手填后出推荐
// 用户改上下文：1024–262144 整数，越界 400；改后立即重算「同时运行约需」
```

## Risks / Trade-offs

- [树莓派 SD 卡写 7 GiB，IO 与寿命] → 串行下载、1 MiB 缓冲、`fsync` 只在校验通过后一次；文档提示可把 `SYNTOPICA_DATA_DIR` 指到外接盘。
- [两个模型在 8 GB 机器无法同时运行] → 预检与第二步都给「同时运行约需 X GiB」提醒，不拦（用户拍板）。
- [ModelScope CDN 地址有时效] → 每次请求从 API 地址重新 302，不缓存 CDN URL。
- [后端重启打断下载] → 启动恢复把进行中改为 paused，用户点继续从 `.part` 续传；续传前重算前缀哈希。
- [`aihealth` 10 分钟冷却导致「配置并启动」后没拉起] → 前端读健康快照的 `launched_by_backend / error`，冷却期内提示稍后重探。
- [固定端口与用户已有 llama-server 冲突（deployment.md 范式也用 8080/8081）] → 预检显示端口占用警告，供应商编辑弹窗可改启动命令与 Base URL。
- [`--fit on` 默认按显存调整参数] → 启动命令显式给 `-c`，fit 只调未设置项。
- [4 GiB 文件 sha256 校验在 Pi 上约 1–2 分钟] → 校验中有独立状态与文案，不是卡死。

## Migration Plan

- 无表结构变更；`ai_settings` 新键首次写入即生效。部署 = 常规后端 + 前端部署；回滚 = 回退代码，已下载文件与已创建供应商 / 模型 / 绑定保留（可手工删除）。

## Open Questions

- 无（会改变 specs / 任务拆分的问题均已在 2026-12-17 拍板；「UD-Q6」按 `UD-Q6_K_XL` 处理已在 research.md 标注供用户知悉）。

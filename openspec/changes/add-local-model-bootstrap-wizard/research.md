<!--
用途：add-local-model-bootstrap-wizard 的外部事实调研（ModelScope 下载 API / 两个 GGUF 的精确仓库与文件 / llama-server 启动参数 / 显存探测与上下文估算）。
取数日期：2026-12-17。取数方式：ModelScope 文件列表接口 GET、下载接口 HEAD 与 `Range: bytes=0-0`（只取 1 字节，未下载任何模型文件）；llama.cpp 参数取自 llama.cpp `tools/server/README.md`（raw）；Qwen 参数取自仓库 config.json 与 Qwen3-Embedding README。
代码侧事实见同目录 explore-findings.md，本文不重复。
-->

# add-local-model-bootstrap-wizard · 调研

环境快照：树莓派 5（aarch64、8 GB 内存、无独立显卡、无 llama-server / ollama），系统代理已设，`modelscope.cn` 可达。

## A. ModelScope

### A.1 文件列表（已实测 200）

`GET https://modelscope.cn/api/v1/models/{namespace}/{model}/repo/files?Recursive=true`

```json
{"Code":200,"Data":{"Files":[{"Path":"Qwen3-Embedding-4B-Q6_K.gguf","Size":3305684256,
  "Sha256":"7e7693eb…","Revision":"fd100685…","CommittedDate":1752543340,"IsLFS":true,"Type":"blob"}]}}
```

- 不存在的仓库返回 `{"Code":10010205001,"Message":"获取模型目录树失败，信息：record not found"}`（`Qwen/Qwen3.5-4B-GGUF` 即如此）。
- 匿名可访问，不需要 token（公开仓库）。

### A.2 两个目标模型（用户原话「qwen3-embedding-4b-Q6_K」+「Qwen3.5-4B-UD-Q6」）

| 角色 | 仓库 id | 文件 | 字节 | GiB | Sha256 | 提交时间 |
| --- | --- | --- | --- | --- | --- | --- |
| 嵌入 | `Qwen/Qwen3-Embedding-4B-GGUF` | `Qwen3-Embedding-4B-Q6_K.gguf` | 3,305,684,256 | 3.08 | `7e7693eb2503fff2050a0bd45ce7e4f08c617a3bbe0b5ee25896113d97a9fe51` | 2025-07-15 |
| 对话 | `unsloth/Qwen3.5-4B-GGUF` | `Qwen3.5-4B-UD-Q6_K_XL.gguf` | 4,145,548,448 | 3.86 | `87f58d94410b81429268d8389a3d686e6c6bffecf7852772720fbea059cbbb9d` | 2026-03-02 |

- ⚠️ **「UD-Q6」在 ModelScope 上只有 `UD-Q6_K_XL`**：`unsloth/Qwen3.5-4B-GGUF` 仓库没有 `UD-Q6_K`，UD 系列为 IQ2_M / IQ2_XXS / IQ3_XXS / Q2_K_XL / Q3_K_XL / Q4_K_XL / Q5_K_XL / **Q6_K_XL** / Q8_K_XL；非 UD 的 `Qwen3.5-4B-Q6_K.gguf`（3,525,956,768 B，sha256 `fdedd781…`）是另一条路。本 change 按 **UD-Q6_K_XL** 处理（最贴近原话），备选非 UD Q6_K。
- 嵌入仓库许可证 apache-2.0（README）；对话仓库为 unsloth 镜像（README 未取许可证，按 unsloth 惯例 Apache-2.0）。
- 两个仓库都带 `README.md` 与 `configuration.json`（ModelScope 模型卡配置）；`unsloth` 仓库另有 `mmproj-*.gguf`（视觉投影，本 change 不用）。

### A.3 下载接口（已实测）

`GET https://modelscope.cn/api/v1/models/{namespace}/{model}/repo?FilePath={path}`

- 返回 `302` → `https://cdn-lfs-cn-1.modelscope.cn/…`（签名 CDN 地址，有时效）→ `200`，`Content-Length: 3305684256`，`Accept-Ranges: bytes`，`Content-Type: application/octet-stream`。
- 带 `Range: bytes=0-0` → `206 Partial Content`，`Content-Range` 正常。**支持断点续传。**
- 另一形态 `https://modelscope.cn/models/{namespace}/{model}/resolve/master/{path}` 也返回 200，但未验证 Range；本 change 统一用 A.3 第一条。
- 续传实现要点：每次请求都打 A.3 的 API 地址让 ModelScope 重新 302（不要持久化 CDN 地址）；Go `http.Client` 默认跟随重定向，`Range` 头会带到 CDN。

## B. llama-server（`tools/server/README.md` 快照）

| 参数 | 事实 |
| --- | --- |
| `--alias STRING` | 设置 `/v1/models` 返回的 model `id`；**默认 id 是模型文件路径**（README 原文） |
| `-c, --ctx-size N` | 提示上下文；默认 0 = 取模型元数据 |
| `-ub, --ubatch-size N` | 物理批大小，默认 512；输入超过它要调大 |
| `--embedding, --embeddings` | 只提供嵌入用途（仅用于专用嵌入模型） |
| `--pooling {none,mean,cls,last,rank}` | 嵌入池化，不指定用模型默认 |
| `--host` / `--port` | 监听地址 / 端口 |
| `-ngl` | GPU 层数 |
| `--jinja` | 默认开启，chat template 取模型元数据 |
| `--reasoning-format FORMAT` | 思考内容抽取格式（deepseek 等） |
| `--fit on\|off` | 默认 **on**：把**未显式设置**的参数按显存调整（`--fit-target` 默认 1024 MiB）；显式给了 `-c` 就不会改它 |
| `--hf-repo/--hf-file` | 自动从 HF 下载模型——**本 change 不用**（只用 ModelScope） |
| 端点 | `/v1/models`、`/v1/chat/completions`、`/v1/embeddings`、`/health` |

Qwen 官方嵌入用法（Qwen3-Embedding README）：`llama-server -m model.gguf --embedding --pooling last -ub 8192`；模型卡标注 Context Length 32k，4B 层 36、维度 2560。

启动命令草案（落 `ai_vendors.start_command`，`sh -c` 执行，`--host 127.0.0.1` 只本机）：

```sh
# 对话（端口 8080）
llama-server -m <模型目录>/unsloth__Qwen3.5-4B-GGUF/Qwen3.5-4B-UD-Q6_K_XL.gguf --alias qwen3.5-4b-ud-q6_k_xl -c <推荐上下文> -ngl 999 --host 127.0.0.1 --port 8080 --jinja --reasoning-format deepseek
# 嵌入（端口 8081，上下文固定 8192）
llama-server -m <模型目录>/Qwen__Qwen3-Embedding-4B-GGUF/Qwen3-Embedding-4B-Q6_K.gguf --alias qwen3-embedding-4b-q6_k -c 8192 -ub 8192 --embeddings --pooling last --host 127.0.0.1 --port 8081
```

`--alias` 让 `/v1/models` 的 id 是稳定的短名（`ai_models.name` 上限 100 字符，绝对路径会超）。`--reasoning-format deepseek` 对应供应商 `thinking_dialect=deepseek`（与 deployment.md 既有范式一致）。

### 内存数字（两个模型同时驻留）

| 项 | 对话 Qwen3.5-4B UD-Q6_K_XL | 嵌入 Qwen3-Embedding-4B Q6_K |
| --- | --- | --- |
| 权重 | 3.86 GiB | 3.08 GiB |
| 每 token KV（fp16） | 32 KiB（32 层中仅 8 层全注意力：8×2×4×256×2 B；其余 24 层线性注意力为定长状态，不随上下文增长） | 144 KiB（36×2×8×128×2 B） |
| KV @ 8192 上下文 | 256 MiB | 1.125 GiB（固定 8192） |
| 计算缓冲 | ≈ 0.5 GiB | ≈ 0.5 GiB |
| 模型最大上下文 | 262144 | 40960（模型卡口径 32k） |

同时运行 ≥ 9 GiB；树莓派 5 的 8 GB 做不到两个同时跑，单跑对话模型约 4.7 GiB 也已经很紧（系统常驻已占 ~3 GiB）。本 change 按用户拍板「提醒不拦」。

## C. 显存探测与上下文推荐

| 顺序 | 来源 | 读法 | 命中条件 |
| --- | --- | --- | --- |
| 1 | NVIDIA | `nvidia-smi --query-gpu=name,memory.total,memory.free --format=csv,noheader,nounits`（MiB） | 命令存在且退出 0 |
| 2 | AMD (amdgpu) | `/sys/class/drm/card*/device/mem_info_vram_total` 与 `mem_info_vram_used`（字节） | 任一 card 目录存在 |
| 3 | 统一内存（用户拍板） | `/proc/meminfo` `MemAvailable`（字节） | 1、2 都没有；界面标「未检测到独立显卡，按系统内存估算」 |
| 4 | 手填 | 用户输入 GiB | 1–3 都读不到或用户想改 |

树莓派：`vcgencmd get_mem gpu` 是固件固限，不代表可用显存，不采用。

**推荐上下文公式（对话模型，两个模型都驻留的口径）**

```
budget   = 可用显存/内存（字节）
kv_tok   = 32768                     # 32 KiB
reserved = 3.08 GiB + 1.125 GiB      # 嵌入模型权重 + 其固定 KV
compute  = 2 × 0.5 GiB               # 两个实例各一份
reserve  = 1 GiB                     # 系统余量
ctx      = floor((budget − 3.86 GiB − reserved − compute − reserve) / kv_tok)
ctx      = clamp(ctx 向下取整到 1024 的倍数, 4096, 131072)
```

| 可用显存/内存 | 代入 | 推荐上下文（对话） | 提示 |
| --- | --- | --- | --- |
| 8 GiB（树莓派 / 入门卡） | 负数 | 4096 | ⚠ 两个模型同时运行约需 9 GiB |
| 12 GiB | ≈ 1.9 GiB 可给 KV | 62464 | — |
| 16 GiB | 超上限 | 131072 | — |
| 24 GiB 及以上 | 超上限 | 131072 | — |

嵌入模型上下文固定 8192（Qwen 官方 `-ub 8192`），不随显存变。

## D. Go 实现要点（标准库）

- 续传：`req.Header.Set("Range", "bytes=N-")`，判 `206`；`io.Copy` 到 `<file>.part`，完成后 `os.Rename`；`crypto/sha256` 边下边算（续传时先重读 `.part` 前缀把哈希补上）；校验失败删 `.part` 报错。
- 磁盘空间：`syscall.Statfs(path)` → `Bavail × Bsize`（仓库里 Go 侧尚无此工具，shell 侧有 `df -B1 --output=size,avail` 先例）。
- 端口占用：`net.DialTimeout("tcp", "127.0.0.1:8080", 300ms)`。
- 依赖：`backend-go/go.mod` 无下载 / 重试库，不新增依赖。

## 采纳决策表

| 候选 | 结论 | 理由 |
| --- | --- | --- |
| 下载源仓库 | 采纳 A.2 两个仓库 | ModelScope 上唯一匹配原话的组合；「UD-Q6」只能是 UD-Q6_K_XL |
| 下载方式 | 采纳 HTTP Range 续传 + sha256 流式校验 | 实测 206 + Accept-Ranges；不用 `modelscope` SDK / CLI（不引依赖、不要 Python） |
| 模型目录 | 采纳 `$SYNTOPICA_DATA_DIR/models/<namespace>__<model>/<file>`（默认 `~/.syntopica/models`） | 复用既有约定（deployment.md、现有 systemd 服务都用 `~/.syntopica/models`），不新造 env；目录名把 `/` 换成 `__` 便于单层落盘 |
| 模型 id | 采纳 `--alias` 固定短名 | 默认 id 是绝对路径，超 `ai_models.name` 100 字符上限，且路径变了 id 就变 |
| 嵌入上下文 | 采纳固定 8192 + `-ub 8192` | Qwen 官方用法 |
| 对话上下文 | 采纳 C 节公式，用户可改 | 「根据当前显存配置上下文容量」且两个模型都驻留的口径 |
| 无独显时显存口径 | 采纳按系统可用内存估算并标注（用户拍板 2026-12-17） | 树莓派等统一内存设备可直接用 |
| 运行时缺失 | 采纳只检测并提示 + 可手填 llama-server 路径（用户拍板） | 守住 N1「不做进程托管」，不替用户安装 |
| 内存不足 | 采纳提醒不拦（用户拍板） | 用户可能在别的机器用或只跑一个 |
| 路由绑定 | 采纳向导最后一步勾选绑定「当前无绑定的能力」（用户拍板） | 现有自动拉起只拉「已绑定到启用路由」的供应商，不绑永远不会启动 |
| 交互形态 | 采纳页内子视图 `?section=ai-providers&setup=local`（用户拍板） | 长任务要刷新可还原；两个模型进度并列（P5 不用弹窗） |
| 并发下载 | 采纳串行（嵌入先、对话后，1 并发） | 树莓派 SD 卡 IO 扛不住两路并发写入（explore-findings 的 IO 教训） |

## 未决问题

- 无（2026-12-17 三轮拍板已覆盖：无独显口径 / 运行时缺失 / 下载目录 / 交互形态 / 路由绑定 / 内存不足）。
- 待用户知悉（不阻断）：「UD-Q6」按 `UD-Q6_K_XL`（4.15 GB）处理；若要非 UD 的 `Q6_K`（3.53 GB）改 manifest 常量即可。

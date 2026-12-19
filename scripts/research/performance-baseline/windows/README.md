# I0 网页阅读性能基线 · Windows 本机回放（task 3.1）

本目录是给**你的 Windows 11 电脑**用的：`replay.mjs` 会自己拉起你平时用的 Chrome / Edge，在一个**独立的新窗口**里打开树莓派的隔离测量站点，自动替你做「切源 / 开文」两类操作并逐次记下耗时。不需要装任何 npm 依赖，只用 Node（≥ 22）自带的 `WebSocket` 走浏览器调试协议（CDP），也不改你的默认浏览器配置。

> 正式数据只能来自 **Windows 浏览器经局域网直连树莓派隔离实例**（`source=win-lan`）。树莓派本机回环（`loopback`）、桌面壳、模拟计时只能作诊断，报告会判不可签收。

---

## 一、用户一次性操作清单（照做就行）

### ① 先确认电脑上有 Node ≥ 22

打开「终端」（PowerShell 或 CMD 都行），敲：

```powershell
node --version
```

- 显示 `v22.x.x` 或更高（如 `v24.x`、`v26.x`）就行。
- 没装或低于 22：去 Node 官网（<https://nodejs.org/>）下载 **LTS** 版本 Windows 安装包，一路下一步；装完**重开一个终端**再敲一次 `node --version` 确认。Node 装完自带到 PATH（一般是 `C:\Program Files\nodejs\node.exe`），脚本不需要 `npm install`。

### ② 从树莓派抄下隔离站点地址，并拷来两样小文件

树莓派上执行 `bash scripts/research/performance-baseline/stack/start.sh --with-seed` 成功（`--live` 全过）后，把输出里的隔离站点地址记下来，形如：

```
http://192.168.x.x:5180/
```

另外把这两个文件放到 Windows 上同一个文件夹（比如 `C:\i0-win\`，和 `replay.mjs` 放一起）：

| 文件 | 从哪来 | 干什么 |
| --- | --- | --- |
| `manifest.json` | 树莓派 `~/.local/share/syntopica-i0/seed/manifest.json` | 告诉脚本每个源有哪些文章、正文首段该出现哪个唯一锚点（用来核对「显示的是不是正确那篇」） |
| `windows-plan.json` | 把本目录的 `windows-plan.example.json` 复制一份并改名 | 冻结方案：四格 × 3 批 × 100 次、种子、超时 15 秒、视口 1280×800 等。**正式跑之前请把最终冻结参数（视口/超时/焦点/噪声/校准）写进去，改完就别再动** |

再把 `scripts/research/performance-baseline/windows/replay.mjs` 也拷到同一个文件夹。

> 小抄：在树莓派仓库根目录，可以直接用 `scp`（或共享目录/U 盘）把 `manifest.json` 和 `windows/windows-plan.example.json` 拷到 Windows。

### ③ 预演一次（先确认能自动跑、浏览器和校准都正常）

在 Windows 的终端里进入那个文件夹，执行：

```powershell
node replay.mjs --rehearsal --url http://192.168.x.x:5180/ --manifest manifest.json
```

脚本会自动做这些事：

- 探测并拉起你平时的 **Chrome** 或 **Microsoft Edge**（默认安装路径自动找；找不到或想指定路径加 `--browser "C:\Program Files\Google\Chrome\Application\chrome.exe"`）。
- 用**独立的临时配置目录**开一个专用窗口（不动你的默认配置、不装扩展、关掉后台同步/更新/联网，窗口 1280×800、缩放 100%）。
- 自动在隔离站点里：打开「文章」阅读层 → 选 `I0-BENCH` 分类 → **切源 → 开文 → 再切源** 各一次。
- 每次操作都核对：标题栏 / 侧栏选中源 / 首屏文章行是否属于目标源（开文则核对正文首段里的唯一锚点，且不能只出现在导语里）、有没有骨架屏/报错、要点得中（无遮挡）。
- 用浏览器帧时间线校准「就绪帧 → 首帧呈现」，打印每次的 `calibError`。
- 打印实测刷新周期（60Hz 约 16.7ms、120Hz 约 8.3ms）和「校准结果」。

**看到「校准结果：通过」才继续下一步**；如果打印「不满足校准：…」，说明抓帧/对齐/开销没达标（或画面对不上），脚本会停下**不会进入正式批次**——把输出留好报给维护者，别硬跑。

> 预演/正式跑的时候**不要动鼠标键盘、不要切走窗口、不要最小化**（见 ⑥）。

### ④ 正式跑：先跑 A 组两格（空闲）

校准通过后，用同一个运行目录（下面用 `C:\i0-win-run-20261214` 举例，换成你今天的日期）先跑 A 组：

```powershell
node replay.mjs --plan windows-plan.json --run C:\i0-win-run-20261214 --cells A1,A2 --url http://192.168.x.x:5180/ --manifest manifest.json
```

- 它会先再做一次切源校准（通过才进批次），然后跑 A1（切源/空闲）3 批、A2（开文/空闲）3 批。
- 每批开始会「刷新首页 → 等应用就绪 → 打开阅读层 → 展开 `I0-BENCH` 分类」；A2 开文批次会先选中该批的源再开始计时。
- **A 组跑的时候树莓派侧不要跑任何日常批处理/测试/备份**（空闲组被污染或被宿主噪声超限会被判整批补测）。
- 每条记录实时写到 `C:\i0-win-run-20261214\web\<批次>.jsonl`，批头信息写到 `web\_batches.json`。

### ⑤ 再跑 B 组两格（固定负载）：每批前按提示在树莓派起负载

A 组两格跑完后，再跑 B 组（**同一个 `--run` 目录**，先别换）：

```powershell
node replay.mjs --plan windows-plan.json --run C:\i0-win-run-20261214 --cells B1,B2 --url http://192.168.x.x:5180/ --manifest manifest.json
```

每个 B 组批次开始前，脚本会**停下来打印醒目提示**，告诉你在树莓派终端执行哪条命令（`load-driver.mjs --mode load --run <runId> --batch <批次号> --duration-sec <建议秒数>`）：

1. 照提示在树莓派终端起负载（`runId` 用提示里的，一般就是你运行目录名 `i0-win-run-20261214`）。
2. 确认负载已经在跑、时长够覆盖整批（`--duration-sec` 留足余量；批大概几十秒到一两分钟）。
3. 回到 Windows 这个窗口，按**回车**开始本批。

> 如果负载你是手动提前起好的，也可以加 `--assume-load-running` 跳过回车确认（自行保证窗口覆盖）。
> 批跑完负载会自动停；如果提示里算的时长不够，宁可把 `--duration-sec` 设大一点。

### ⑥ 跑的时候：窗口保持前台，别碰键鼠，别最小化

- 跑批期间**不要点别的窗口、不要最小化、不要让屏保/锁屏弹出**——脚本从「输入」计到「正确画面呈现」，失焦会让当前操作记 `cancelled` 并把该批标 `focusLost`。
- 如果中途不小心失焦：默认 `focusPolicy: "pause"` 会**暂停并提示**，你把窗口切回前台它会自动接着跑（当前那次记取消）；想直接中止本批可在 `windows-plan.json` 里设 `"focusPolicy": "abort"`。
- 跑批时脚本会持续打印每次操作的结果（`correct` / `wrong` / `timeout` / `failure` / `cancelled`、耗时、校准误差）。

### ⑦ 跑完：把运行目录拷回树莓派

把整个 `C:\i0-win-run-20261214\` 拷回树莓派证据目录：

```
docs/srs/architecture-evolution/i0-evidence/i0-win-run-20261214/
```

（至少要带上 `web\` 目录：`web/*.jsonl` 和 `web\_batches.json`。脚本结束时会自动删掉临时浏览器配置目录 `.browser-profile`，如果残留也可以手动删掉，不用带回树莓派。）

然后在树莓派上跑离线报告：

```bash
node scripts/research/performance-baseline/report.mjs docs/srs/architecture-evolution/i0-evidence/i0-win-run-20261214
```

四格都有同窗树莓派资源记录（`window/*.jsonl`，由负载/空闲 `load-driver` 写进同一 runId 目录）且来源是 `win-lan` 才算可签收。

---

## 二、常见问题与大实话

**浏览器不被支持怎么办？**
本脚本只支持 Chromium 系浏览器（Google Chrome / Microsoft Edge）。自动找不到、或版本太老不支持 CDP 帧追踪时，脚本会**明确报错退出**——这时候**只报缺口，不要换别的浏览器（Firefox / Safari / 其他壳）凑数或代签**。确实要用非默认安装路径的同款浏览器，用 `--browser "完整路径"` 指过去（记录里仍会照实写浏览器名与版本）。

**Node 装在哪？**
装 Node.js 官网 LTS 后，Windows 默认在 `C:\Program Files\nodejs\`，安装包会自动加进 PATH。直接 `node --version` 能出 ≥ 22 的版本号即可；脚本零 npm 依赖，不需要 `npm install`。

**防火墙要改吗？**
不用。脚本给浏览器开的调试端口是 `--remote-debugging-port=0` 并只绑 `127.0.0.1`（只在本机回环监听，局域网访问不到），端口号自己从 `<运行目录>/.browser-profile/DevToolsActivePort` 读；浏览器对外只需要访问你给的 `http://<树莓派>:5180/`。不需要放行入站端口，也不需要改系统防火墙。

**为什么要拷 `manifest.json`？**
脚本不是靠「页面有字」判断开文成功，而是核对构造样本里每篇文章**正文首段唯一的锚点**（如 `I0-ART-1-001`），并确认它没出现在导语里。这个对应表在树莓派的 `manifest.json` 里（很小的 JSON 文件）。

**跑一次很久吗？**
每格 3 批 × 100 次，每次操作 0.3～1.5 秒左右（外加每次打开追踪的几十毫秒控制开销，不计在操作耗时里），再加上每批刷新首页的几秒；四格加起来大概 20～40 分钟量级。中途别锁屏、别动它。

**哪些情况会中止 / 不算数？**
- 预演或批次前校准不满足 `|calibError| ≤ 一个实测刷新周期`：打印「不满足校准」，**不进正式批次**（已有 `_batches.json` 的 `calibrations` 留证）。
- 操作结果不是 `correct`：都是真实结果会如实写入（`wrong` 错内容 / `timeout` 超时 / `failure` 页面报错或点不到 / `cancelled` 失焦取消），**不补成功样本、不重跑同一批次覆盖**。
- 某个批次文件已存在：脚本拒绝覆盖旧记录，请换新 `--run` 目录或先手动归档旧文件。
- 视口 < 768px 会变成单栏布局，脚本只认桌面视口（1280×800）；如果系统缩放到 125%/150% 导致 CSS 视口不对，脚本会把视口固定成 1280×800、DPR 1 并核对实际 `innerWidth/innerHeight`，对不上会报错。

---

## 三、脚本用到的页面依据（维护者备查）

- **P-01 切源就绪**：`.article-list-panel .header-title` 文本 == 目标源标题（源码 `scopeLabel` 规则；源不在 store 会回退成「订阅源文章」，按错源判）且 `.feed-item.active` 指向目标源；首屏至少一行 `.article-row` 的标题含该源 manifest 的文章标题；无 `.list-skeletons[role=status]`；首行中心 `document.elementFromPoint` 落在该 `.article-row` 内。
- **P-02 开文就绪**：`.reading-pane-article .article-body .markdown-article` 首段文本含该文章正文锚点 `I0-ART-<n>-<kkk>`（锚点不得出现在 `.lede`），无 `.empty-content`、无 `.reading-pane-state[role=status]`、无 `[role=alert]`；锚点段落中心 `document.elementFromPoint` 落在 `.markdown-article` 内。
- **虚拟列表**：`ArticleListPanelView` 用 `useVirtualList`（行高 108px、overscan 5），DOM 行数不等于总条数；开文只在当前已渲染的行里按种子挑，并在点击前把该行滚到可视区。
- **旧结果竞态**：`FeedLayoutShell.hydrateSelectedArticle` 的 `detailRequest` 防过期靠正文锚点核对（锚点必须等于当前点击文章）；`fetchFirstPage` 会清空旧列表，若晚到的旧源响应覆盖列表，行身份不匹配会在 settle 窗口后判 `wrong`。
- **计时**：一次操作 = 真实鼠标 `Input.dispatchMouseEvent`（中心点）→ 页面内 capture 阶段 `pointerdown` 记 `tInput = performance.now()` → 每帧 `requestAnimationFrame` 轮询就绪条件，满足的那一帧记 `tReady`（就绪帧渲染工作起点 = rAF 回调执行时刻，同一页面 `performance.now()` 时钟），同时 `performance.mark('i0:tReady')` → 同时开启 `Tracing`（categories `devtools.timeline,disabled-by-default-devtools.timeline.frame,blink.user_timing`），取 `ts ≥ tReady` 的首个帧呈现事件（`Commit` 的完成相、`DrawFrame`、`PipelineReporter` 的完成相；无头 Chromium 实测常见 `Commit(e)` / `DrawFrame(I)` / `PipelineReporter(e)`）为 `tPresented`，`calibError = tPresented − tReady`。下界用「就绪判定完成时刻」`performance.mark('i0:tReady')` 的落点（`markPerf`）而非单纯帧起点，避免同帧并发的上一帧 `DrawFrame`/`PipelineReporter` 事件被误取；时间对齐用 `blink.user_timing` 里自己的 `i0:tReady` mark 的 trace 时间戳与页面 `performance.now()` 对齐（误差亚毫秒级），不依赖机器墙钟。
  - 为什么不直接用 rAF 回调的 `timestamp` 参数当 `tReady`：在树莓派无头软件渲染下实测该时间戳（Chrome 的帧 vsync 起点）可比回调实际执行早 10～17ms，拿它算 `tPresented − tReady` 几乎吃满一个刷新周期且经常越界到 33ms；改用回调执行时刻后，`calibError` 实测稳定在 4～8ms（明显小于 16.7ms 刷新周期）。浏览器给的 rAF `timestamp` 原样保存在 `paintEvidence.rafTimestampMs` 里可复核。
- **观察器开销**：每帧就绪检查耗时记在记录 `observerMs / observerMaxMs / observerMeanMs / observerReadyMs / frames`；每次 `Tracing.start/end` 控制在计时窗口外的本地墙钟记在 `traceControlMs`；汇总在 `_batches.json.observerOverhead`。预算（`observerBudget`）默认：就绪等待期间**每帧检查均值 ≤ 8 ms**（`inPageCheckMsMax`，约半个 60Hz 帧）、**单次 trace 控制往返 ≤ 1500 ms**（`traceControlMsMax`，全部在计时窗口外）；就绪帧的检查耗时单列（计入 `calibError`，由校准门禁约束）。
- **批头 `_batches.json`**：视口/DPR（配置值与页面实际值）、UA、浏览器名/版本/修订、Pi 地址脱敏为别名（`pi5-i0` / `loopback`，不写真实 IP）、`piClockOffsetEstimateMs`（用 `/health` 响应 `Date` 头按 1 秒精度中点估一次，仅作参考、不参与跨机计时）、时钟标识 `browser:<runId>`。

### 无头（回环演练）下的焦点判定（已实测）

Chromium 152 在 `--headless=new --ozone-platform=headless` 下打开隔离站点实测：`document.visibilityState` 是 `visible`，`document.hasFocus()` 也为 `true`（与加载 `data:` 空白页时的 `false` 不同）。处理方式：

- 无头模式启动后脚本仍调用 CDP `Emulation.setFocusEmulationEnabled({enabled:true})`（实测 Chromium 152 支持），以兼容个别无头构建里 `hasFocus()` 返回 `false` 的情况，让同一套前台判定（`document.hasFocus() && visibilityState==='visible'`）在无头下不误判；Windows 有头模式不启用该模拟，真实失焦/最小化由浏览器自己反映。
- 负向自检 `--negative focus-loss` 在首次 `pointerdown` 时注入 `document.hasFocus() -> false`（确定性模拟失焦），验证观察器 watcher 会把当前操作记 `cancelled` + `focusLost=true`（实测通过），证明确实走了失焦判定而不是被忽略。
- 无头模式额外传 `--disable-3d-apis`：树莓派软件渲染（SwiftShader）下，首页 3D 地图会把 rAF 拖慢到 ~6fps（实测刷新周期测出 166ms），关掉 3D API 后首页地图走自身「WebGL2 不可用」静态降级、rAF 回到 16.7ms；**阅读层（本测量对象）DOM/CSS 不变**。Windows 有头模式不传这个开关，保留真实 GPU 渲染与 3D 场景。

### 已知限制 / 未覆盖项

- **仅导语 / 正文为空样本未覆盖**：构造样本 `manifest.json` 里 6 个计时源的 180 篇文章全部有正文（没有「正文为空」样本），所以「页面落到 `.empty-content`」这一分支在实机演练里没有被真实数据触发；代码里的判定是 `.empty-content` 出现且无加载态 → `wrong`（若 `.reading-pane-article` 出现却拿不到锚点也判 `wrong`），`--negative wrong-article` 用「期望一个不存在的锚点」验证了正文身份不匹配 → `wrong`。若后续样本加入空正文文章，应补跑一次该分支。
- **无头下抓到的帧事件名**：按实际抓到的事件名取最早 ≥ 下界的一个（`Commit` 完成相 `ph=e`、`DrawFrame` 的 `I/X/R/e`、`PipelineReporter` `ph=e`）；实测无头 Chromium 152 三者都会出现，以 `Commit(e)` 最常见。Windows 有头 Chrome/Edge 若事件名或相位不同，以实际抓到的事件名为准并回填这里。
- **帧对齐与 rAF 时间戳**：无头树莓派软件渲染下 rAF `timestamp` 可能比回调执行早 10～17ms（偶发丢帧时更晚），因此 `tReady` 取回调执行时刻（渲染工作起点）、`tPresented` 下界取就绪判定完成时刻；这避免了把上一帧并发的 `DrawFrame`/`PipelineReporter` 误当成当前内容的呈现。该口径在 Pi 无头演练里 `|calibError|` 稳定在 4～8ms（阈值 = 实测刷新周期 16.7ms）。
- **无头 Pi 偶发丢帧**：树莓派无头软件合成偶尔会错过 vsync，导致某次预演/校准出现 `|calibError| > 刷新周期` 并打印「不满足校准：…不进入正式批次」——这是门禁在如实拒绝，不是脚本错误；等机器空闲（连续两个 10 秒窗口 busy < 25%、iowait < 15%）重跑即可。正式 Windows 有头 + GPU 环境不会受这个软件渲染瓶颈影响。
- **`/health` 的 `Date` 头只有 1 秒精度**，`piClockOffsetEstimateMs` 误差可达 ±500ms，只做批头参考；两组计时都在各自单机单调时钟内做差，从不跨机相减。
- **B 组负载确认是人工回车**：脚本不会从 Windows 探测树莓派上负载是否真的跑起来（那份证据由树莓派侧 `window/*.jsonl` 与 `load-driver` 记录负责对账）；请照提示真的起负载再回车。
- **`--ops` 只用于演练/调试**：正式冻结批次不要用它改 `opsPerBatch`（改了会和树莓派侧/离线 `plan.json` 的预登记编号对不上，报告会对账报缺口）。

---

## 四、树莓派本机回环演练（维护者用，不是正式数据）

```bash
# 1) 机器安静后起隔离栈 + 灌样本（--live 必须全过）
bash scripts/research/performance-baseline/stack/start.sh --with-seed

# 2) 无头预演（三次操作 + 校准）
node scripts/research/performance-baseline/windows/replay.mjs --rehearsal \
  --source loopback --url http://127.0.0.1:5180/ \
  --browser /usr/lib/chromium/chromium --headless \
  --manifest ~/.local/share/syntopica-i0/seed/manifest.json

# 3) 小批次（每格 1 批 × 10 次，临时 plan 或 --ops 10）→ web/*.jsonl
#    注意：loopback 记录只作演练诊断，report 会因「来源不是 win-lan」判不可签收

# 4) 负向自检：错源 / 错文（仅导语/空正文样本未覆盖，见上）
node .../replay.mjs --rehearsal --negative wrong-source  --source loopback --url http://127.0.0.1:5180/ --browser /usr/lib/chromium/chromium --headless --manifest ...
node .../replay.mjs --rehearsal --negative wrong-article --source loopback --url http://127.0.0.1:5180/ --browser /usr/lib/chromium/chromium --headless --manifest ...
node .../replay.mjs --rehearsal --negative focus-loss   --source loopback --url http://127.0.0.1:5180/ --browser /usr/lib/chromium/chromium --headless --manifest ...

# 5) 离线报告（四格必须是「不可比/不可签收：来源不是 win-lan」，但尝试/正确数对得上）
node scripts/research/performance-baseline/report.mjs <演练run目录>

# 6) 收尾
bash scripts/research/performance-baseline/stack/stop.sh
```

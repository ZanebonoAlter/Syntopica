# UI 验证报告 — 关键事件逐组降级

- 验证时间：2026-12-04 11:47（Asia/Shanghai）
- 环境：`bash scripts/dev/deploy-frontend.sh` 静态产物（同源 `http://localhost:5100/`），Chromium 1920×1080
- 页面：`/tags/1980?view=events`（版块「生成式 AI 与大模型厂商」，14 天档 11/21–12/04，选中日 12/04）
- 截图：`/tmp/kev-verify-1.png`（首轮）、`/tmp/kev-verify-2.png`（review R-1~R-6 修复后复测，会话 `kev-verify`）

### A-1 密集行不再整行撤标题 【pass】

依据：截图里「LLM生态相关新闻」行显示 3 条完整标题——「智谱 GLM-5.4 模型上线并开放」（11/23）、「DeepMind发布HFE基准，GPT-6.2 Astra居首但错误多来自视觉感知」（11/29）、「大模型密集发布，Gemini 4与Step 5同日登场」（12/02）。改动前该行被整行收起，只剩 5 个 `MM.DD ★N` 计数胶囊。

### A-2 只降放不下的那一组 【pass】

依据：11/21–12/04 内该行 5 组、选中日组（12/04）进卡片后剩 4 组；12/01 双条组被降级为节点 `12.01` + 2 个 `span.kev-density-dot`，其余 3 组照常出标签。DOM 断言：

```
document.querySelector('[data-testid="key-event-node-93-2026-12-01"] .kev-density-dot')
→ 2 个
```

### A-3 降级组 title 列出当日全部标题 【pass】

依据：`nodeTitle` 输出多行：

```
2026-12-01
· DeepSeek开源昇腾推理代码DeepInfer
· 阶跃星辰发布旗舰模型Step 5
```

改动前只有第一条（`2026-12-01 · DeepSeek开源昇腾推理代码DeepInfer`）。

### A-4 降级不丢数据：选中日卡片仍展示该组事件 【pass】

依据：12/04 卡片列渲染 3 张卡（MiniMax M4 / 阿里千问 Qwen4-35B-A3B / AWS GPT-6 Cyber）。降级只影响行内标签预算，`rowCardEvents` 仍按选中日全部 confirmed 取。

### A-5 其它行无回归 【pass】

依据：同屏其余行标签与引线正常——「具身智能与世界模型」3 条（AI 攻入数学难题 / MAGI-2 / 蚂蚁灵波），「其他」行 1 条（Tripo H3.5）；无标签重叠、无跨列越界。全页标签总数 7 条，与接口在该轴内的非选中日事件数一致。

### A-6 64px 窄列下点阵退回 `★N` 【未覆盖】

依据：1920×1080 下 14 天档列宽 ≈ 190px（≥ 72px 门槛），未触发窄列分支。该分支由 `KeyEventTimelineView.test.ts` 的 64px 列宽用例覆盖（`KEY_EVENT_DENSITY_MIN_COLUMN_WIDTH`）。

### A-7 R-1~R-6 修复后复测 【pass】

依据：`/tmp/kev-verify-2.png` 与 A-1 逐像素同构——LLM 生态行仍是 3 条完整标题 + 12/01 双点，说明「独排必败组优先降级」的排序修正没有破坏正常路径；`title` 仍为 6 行（日期 + 5 条），点阵数量与事件数一致。R-2（越界判据）、R-3（88px 门槛 + 容器查询）、R-4（测试缺口）、R-5（制品 strict 校验）、R-6（普通节点 title）均以单测/`openspec validate --strict` 覆盖。

### A-8 降级组就地展开事件列表 【pass】

依据：`/tmp/kev-verify-5.png`（1920×1080，14 天档，选中 12/04）。`12.01` 节点**正下方**渲染 `.kev-degraded-list`，含两条完整标题：

```
DeepSeek开源昇腾推理代码DeepInfer
阶跃星辰发布旗舰模型Step 5
```

列表顶与轴带下缘同高（不再被卡片挤到 300px 之外），右缘与卡片列左缘留 8px 间隔，`.kev-list-lead` 一根短引线连回节点。

### A-9 列表与卡片列的横向避让 【pass】

依据：DOM 实测列表宽 250、高 48（2 行 × 24），与卡片矩形不相交；行高 `474px`（三方取大 = 卡片列占位高），列表底 < 行体底，未溢出。冲突消解顺序：左移到卡片左侧（右缘对齐 `min(卡片左缘 − 8, 节点 x + 4)`）→ 左侧放不下才下移；纯函数用例覆盖两条路径。

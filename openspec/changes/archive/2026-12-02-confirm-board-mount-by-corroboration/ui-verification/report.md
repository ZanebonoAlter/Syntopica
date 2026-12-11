# UI 验证 — confirm-board-mount-by-corroboration（tasks 8.2）

日期：2026-12-02 ｜ 入口：http://localhost:5100/tags/1980?view=archive&days=14&start=2026-11-18&end=2026-12-01 ｜ 视口：1440×900 ｜ 截图：archive-tentative-expanded.png

环境：前端静态构建 :5100（`deploy-frontend.sh` 产物）+ 后端 `GET /api/semantic-boards/1980/articles`（全部 200）｜ 板块 1980「生成式 AI 与大模型厂商」｜ agent-browser 0.37.1（session `cbmc-6d5795ec8cb0`，页面上文字匹配不可靠，全部用 CSS 选择器操作）

## 区间口径（一处与派发 brief 不符，已按页面真实行为取证）

归档页的时间区间**不由 URL 的 `start`/`end` 决定**：`BoardArchiveView` 的 `committedRange` 初始化 = 页面当天，不读 route query。带 `start`/`end` 打开后页面仍是 `2026-12-02` 单日 → 空态（主线程旧截图即该状态）。

实际操作：打开上述 URL → 「时间轴 → 起始日 `2026-11-18` / 截止日 `2026-12-01` → 应用范围」。URL 保持原样（页面不回写区间参数）。

结果对账：页面 `archive-list-count` = **995 篇**，14 个日分组；`GET /api/semantic-boards/1980/articles?start_date=2026-11-18&end_date=2026-12-01&tentative=include` 的 `pagination.total` = **995** —— 逐数字一致，取证对象就是真实端点数据。

## 验收点

| 场景 | 判定 | 依据 |
| --- | --- | --- |
| A1 日分组头同时显示 `弱证据 N` 与 `待确认 K`（K>0） | **pass** | 14/14 个日分组**同时**有 `.ar-day-weak`（`弱证据 N`）与 `[data-testid=archive-day-tentative]`（`待确认 K`），且 K>0。例：2026-12-01 日头 = `152 篇 弱证据 93 待确认 82`；2026-11-22 日头 = `4 篇 弱证据 3 待确认 2`（14 天逐个值见下「日头计数」） |
| A2 `<details data-testid="archive-tentative-<date>">` 默认 `expanded=false` | **pass** | 载入完成后 `details[data-testid^="archive-tentative-"]` 共 **14** 个，`open=true` 的 **0** 个；每组 summary 文案 `待确认 N 篇` 且箭头为 `▸`（收起）。（此判定在展开任何一组之前采集，展开动作只为截图） |
| A3 展开后「男车主被陌生异性搭讪敲诈」行状态区依次含 `相似度 0.85`/`未入日报`/`弱证据`/`待确认` | **pass** | 该行 = `[data-testid="archive-row-189386"]`（12-01 07:15，凤凰网），位于 `details[data-testid="archive-tentative-2026-12-01"]` 内（展开后可见）。DOM 顺序：`最强匹配` → **`相似度 0.85`** → **`未入日报`** → **`弱证据`** → **`待确认`**；tag chip `AI 生成 0.85`，入板 chip `入板 ④ 相似度`。API 侧同行为 `tentative=true` / `weak_evidence=true` / `in_report=false` |
| A4 折叠组之前的普通行里找不到任何「待确认」行标记 | **pass** | 普通行（`.ar-day > .ar-row`，即日分组直属行，不含 details 内的）共 **479** 行，其中含 `[data-testid=archive-tentative-flag]` 的 **0** 行。抽样 3 行：①「用个 AI 各种端着，真尼玛环中国使用」status=`未入日报`；②「PyBot 实战手记：将 Agent Swarm 扩展到千智具身」status=`已入`；③「派早报：国区 App Store 将 AIGC 合规设为上架…」status=`未入日报` —— 三行 status 子节点里都没有 `弱证据`/`待确认` |
| A5 「公募基金前11个月业绩出炉」在普通行区、状态区不含「待确认」、含 `命中率 0.90` | **pass** | 该行 = `[data-testid="archive-row-189645"]`（12-01 分组），`closest('details')` = **null** → 不是折叠组成员。status 子节点仅 `未入日报`（无 `弱证据`、无 `待确认`）；最强匹配 `命中率 0.90`；tag chip `人工智能 0.90`；入板 chip `入板 ③ 命中率` |
| A6 展开折叠组后 1440×900 截图落 `ui-verification/archive-tentative-expanded.png` | **pass** | 1440×900 / 300 KB。主图取 2026-11-22 分组：日头 `4 篇 弱证据 3 待确认 2` + `▾ 待确认 2 篇` 展开后的 2 行（两行 status 均 `未入日报 弱证据 待确认`），同框可见 11-21 的 `▸ 待确认 2 篇` 收起态 —— 一帧同时覆盖「日头计数 / 默认折叠 / 展开后行标记」 |

合计校验：14 个日分组的 `待确认 K` 之和 = **516**，普通行 **479**，516 + 479 = **995** = 列表总数，无行重复计入也无行丢失。

## 补充截图（同一 session，1440×900）

| 文件 | 内容 |
| --- | --- |
| `archive-tentative-row-189386.png` | 12-01 折叠组展开后滚动到目标行：`男车主被陌生异性搭讪敲诈？西安网警通报`，右侧 `最强匹配 相似度 0.85` / `未入日报 弱证据 待确认` |
| `archive-tentative-1201-expanded.png` | 12-01 折叠组（`待确认 82 篇`）展开后的组首若干行，逐行带三标记；用于与 K=82 对齐 |

## 日头计数（`弱证据 N` / `待确认 K`，14 个日分组）

| 日期 | 篇数 | 弱证据 | 待确认 |
| --- | --- | --- | --- |
| 2026-12-01 | 152 | 93 | 82 |
| 2026-11-30 | 145 | 88 | 79 |
| 2026-11-29 | 92 | 49 | 47 |
| 2026-11-28 | 66 | 37 | 32 |
| 2026-11-27 | 132 | 75 | 66 |
| 2026-11-26 | 147 | 91 | 79 |
| 2026-11-25 | 154 | 92 | 82 |
| 2026-11-24 | 47 | 28 | 24 |
| 2026-11-23 | 19 | 7 | 6 |
| 2026-11-22 | 4 | 3 | 2 |
| 2026-11-21 | 4 | 3 | 2 |
| 2026-11-20 | 9 | 6 | 5 |
| 2026-11-19 | 12 | 6 | 4 |
| 2026-11-18 | 12 | 7 | 6 |

结论：**6/6 ✅**，无 ❌。tentative 行只出现在日分组末尾的 `<details>` 内，普通行区零 `待确认` 标记；命中 `hit_rate` 的 keyword 文章（公募基金，0.90）走 confirmed 留在普通行。

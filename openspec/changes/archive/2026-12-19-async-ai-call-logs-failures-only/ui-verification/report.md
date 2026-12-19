# ui-verification · async-ai-call-logs-failures-only

## 结论
**通过**：新小节「调用日志记录」在 1440×900 与 1920×1080 两档下均位于降级观测块下方、下拉可用、改选刷新保持，标题图标 `mdi:text-box` 本地子集正常渲染、控制台无报错；上一轮记录的「长选项文案在 220px 下拉内截断」已解决：选项文案缩短为「抽样记录成功（1/10）」，16:11 复拍 04/05 完整可见（三个 option 均 `scrollWidth <= clientWidth`）。

## 环境
- 入口：http://127.0.0.1:5100/（同源静态托管，后端 :5100）
- 视口：1440×900、1920×1080
- 时间：2026-12-19 15:54（16:11 复拍 04 / 05 替换旧图）

## 证据清单
| 文件 | 视口 | 说明 |
| --- | --- | --- |
| `01-ai-health-1440x900.png` | 1440×900 | 整页视口滚到「调用日志记录」小节，上方可见降级观测块事件流底部（定位列）；新标题图标、新说明文案、下拉可见 |
| `02-call-log-section-1440x900.png` | 1440×900（切片 1112×156） | 小节卡片特写：图标 + 标题「调用日志记录」+ 说明行 + 下拉（当前「仅失败与降级」） |
| `03-call-log-section-1920x1080.png` | 1920×1080 | **整页视口**：降级观测块（标题/24h、7d 与事件列表）与新小节同屏，小节紧接观测块下方；`scrollWidth` 未超出视口（无横向溢出） |
| `04-select-open.png` | 1440×900 | 下拉展开三项：仅失败与降级 / 抽样记录成功（1/10）/ 全部记录，均完整可见无省略号；JS 实测三个 option 的 `scrollWidth` 均等于 `clientWidth`（212 = 212，内层 label 174/194/194 = 174/194/194） |
| `05-selected-sampled-refreshed.png` | 1440×900 | 选「抽样记录成功（1/10）」并 reload 后，下拉仍为该值，收起态控件内文案完整显示「抽样记录成功（1/10）」（`scrollWidth` 143 = `clientWidth` 143）；`GET /api/ai/settings` 返回 `ai_call_log_success_mode: sampled` |
| `06-restored-off.png` | 1440×900 | 改回「仅失败与降级」后截图；`GET /api/ai/settings` 返回 `ai_call_log_success_mode: off` |
| `07-degradation-panel-readonly.png` | 1440×900（切片 1112×757） | **沿用旧图**（本轮改动不涉及观测块）：降级观测块仍无任何写控件 |

## 四态
- 加载：**沿用上一轮实测**（`AppSkeleton` 单行占位、下拉 `hidden`、不闪默认值；见 `ui-review.md` 四态-加载）。
- 空：不适用（三值必有其一）。
- 错误：保存失败走 `useNotify().error` + 回滚（按代码与单测，未实机制造失败）；读取失败禁用 + 重试（同）。
- 正常：下拉显示当前模式；改选即保存无成功提示；在途 `disabled`；改选为 `sampled` 后 reload 仍保持 `sampled`，改回 `off` 后最终接口值为 `off`；页面全程无控制台报错。

## 契约对照（ui-design.md 验收映射）
| 条目 | 结果 | 证据 |
| --- | --- | --- |
| 1440 与 1920 两档下小节位于观测块下方 | 通过 | 01 / 03（03 为 1920×1080 整页视口，观测块与下方新小节同屏，无横向溢出） |
| 下拉可用、三项文案 | 通过 | 04（三项均存在，文案与设计一致，完整显示无截断） |
| 改选后刷新值保持 | 通过 | 05 + `GET /api/ai/settings` 返回 `sampled`；恢复后返回 `off`（06） |
| 观测块无写控件 | 通过 | 07（沿用旧图，本轮未改 `DegradationPanel.vue`） |
| 保存反馈：成功无提示、失败 `useNotify().error` | 通过 | 单测 + 代码（本轮实测改选成功无 toast/alert；失败路径未实机触发） |
| 标题图标本地子集渲染 | 通过 | 01/02/03 中图标可见（红色圆角底 + 文本盒图形）；`mdi:text-box` 在 `front/app/assets/iconify-subset.json` 中，控制台无报错 |

## 发现与遗留
- **【已解决】长选项文案在 220px 下拉内截断**：上一轮选项文案「抽样记录成功（每 10 条记 1 条）」在弹层与收起态被截断；已缩短为「抽样记录成功（1/10）」，16:11 复拍确认 04 弹层三项与 05 收起态均完整显示无省略号（三个 option 及内层 label `scrollWidth <= clientWidth`）。
- 上一轮 U-1（图标未入子集）/ U-3（说明含机制科普）/ U-4（未告知抽样比例）已由本轮代码改动解决并在新图中确认；U-2（缺 1920 整页与 report.md）由本轮补齐。
- 临时目录已清，浏览器会话已关闭；`ai_call_log_success_mode` 最终值 `off`（仅失败与降级）。

## 判定条目（归档门禁对账格式）

| 编号 场景 | 判定 | 依据 |
| --- | --- | --- |
| A1 1440×900 下「调用日志记录」小节位于「降级观测」块下方、完整可见 | **pass** | 01-ai-health-1440x900.png、02-call-log-section-1440x900.png |
| A2 1920×1080 下小节位于观测块下方、无横向溢出 | **pass** | 03-call-log-section-1920x1080.png（整页视口） |
| A3 下拉三项文案完整可见：仅失败与降级 / 抽样记录成功（1/10） / 全部记录 | **pass** | 04-select-open.png；复拍实测三个 option `scrollWidth == clientWidth`（212/212） |
| A4 改选即保存、刷新后值保持 | **pass** | 05-selected-sampled-refreshed.png；`GET /api/ai/settings` 返回 `ai_call_log_success_mode: sampled` |
| A5 可改回「仅失败与降级」并落库 | **pass** | 06-restored-off.png；接口读回 `off` |
| A6 观测块内无任何写控件 | **pass** | 07-degradation-panel-readonly.png；`.obs-card` 内 input/select/textarea/switch/combobox/checkbox 计数 0 |
| A7 加载态：骨架占位、不闪默认值 | **pass** | 运行时观测（给 /api/ai/settings 注入延迟后切 tab）：AppSkeleton 220×32，下拉 `visibility: hidden`、文本为空；瞬态无截图 |
| A8 保存成功不提示 | **pass** | 运行时观测（改选后页面无 toast / alert）+ `SettingsSectionAiHealth.test.ts` 成功用例断言无通知 |
| A9 保存失败回滚并 `useNotify().error(后端文案)` | **pass** | `SettingsSectionAiHealth.test.ts` 两条失败用例（后端文案 / 兜底文案）；未实机制造失败 |
| A10 标题图标在离线子集下正常渲染 | **pass** | 01-ai-health-1440x900.png；`pnpm test:unit iconify-subset` 1 passed |
| A11 控制台无报错 | **pass** | `agent-browser console` 全程为空（01–07 拍摄期间） |


## 前景坞③版块 hover 卡真实数据来源（overview/lanes/档位）
<!-- goal: G1 -->

前景坞③版块横带 hover 卡必须用真实 overview 字段，不得造中位数倍数/描述。数据已在首页 snapshot，零新接口：`useHomeMapData.ts:254` 已并行 `api.getOverview()`（GET /semantic-boards/overview），`snapshot.overview.boards: RadarBoard[]`（类型 `front/app/api/normalizers/boardRadar.ts`）。

每版块可用真字段：`boardId/label/tagCount/reportDate/reportTitle`；`attention:number|null`（Σ泳道当天热度，一位小数；null=未知，不造0不进档）；`todayClues/last3Clues/prev3Clues:number|null`；`clueDays:number[]|null`（14天逐日版块热度轴→mini矩阵）；`lanes:RadarLane[]`，每条 `{topicId,label,clueCounts:number[]|null(14天),threadCount14d:number}`；`dataUnavailable/dataDelayed/anchorDate`。

档位 `tierLabel(attention)`（`features/tags/components/console/boardRadarHelpers.ts`）：≥14.5 热点 / ≥2.3 关注 / 其余常温 / null→null；`trendOf(last3Clues,prev3Clues)` → `{text:'+N%'|'新出现'|'—',dir}`。全局服务端策展 `overview.topLanes`（RadarTopLanes，服务端排序截断≤8，带 partial/degraded/lagging 诚实标记）。

「版块 top3 泳道」取数：用 `board.lanes` 按真实 `threadCount14d`（全窗14天线索合计 raw thread_count_14d）降序取前3；clueCounts/clueDays 为 null 时不画零、显示未知。hover 卡仍零按钮、整段可点 + 「点击进版块」提示（浮层只读契约）。实机接线时 HomeForegroundDock/HomeMap 需把 overview boards 按 boardId 的 lookup 传给 HomeBoardRanking（当前 marimekko rows 只有 id/label/attention/tier）。红线：不新开 fetch/轮询、不首屏拉详情（overview 是既有调用）；拿不到的数不列不填0。

**引用**：front/app/api/normalizers/boardRadar.ts:131、front/app/features/home/composables/useHomeMapData.ts:254、front/app/features/tags/components/console/boardRadarHelpers.ts:24、front/app/features/home/composables/deriveHomeMap.ts:727

<!-- pinned 2026-12-09T09:36:18Z -->

## ③静息概览拍板改紧凑排行条（FB-10）+ 真字段与 null 口径
<!-- goal: G1 -->

FB-10 用户拍板（2026-12-09）：前景坞③版块格**静息概览从 marimekko 横带改为紧凑排行条**（HomeBoardRanking 实机重做，不再修横带截断）。

排行条契约：按 attention 降序 top5 版块 + 「其他 N 板」汇总行；每行 grid = 名字固定列（约 88–104px，横排省略号，不再竖排/折行）+ 弹性条轨（填充宽 = attention/maxAttention，圆角 4px，墨色按 热点30%/关注20%/常温12%，可带极淡 sunken 空轨）+ 右端等宽值与环比箭头（trendOf：up 用 primary/accent、flat/down 用 muted，**不用红绿语义色**，红只留给失败/退回）。行高约 20–22px、gap 6–8px，适配坞视觉高（坞 200 / 折叠 52 不变）。

hover 行：行底墨色 6% 托盘 + 出第四轮的 top3 泳道卡（档位徽章+attention+trendOf+tagCount+clueDays 14格矩阵+lanes 按 threadCount14d 取 top3+reportTitle+「点击进版块」，零按钮整行可点）；三档卡框样式（热点 accent 顶线+淡徽章/关注琥珀/常温中性，热点不用错误红）保留。

null attention（dataUnavailable/旧后端）版块不参与排名、值「—」、不画填充、并入「N 个版块热度未知」中性汇总，**绝不填 0**；clueDays/clueCounts 为 null 同样不画零。入场条用 scaleX 错落（transform/opacity，基态 opacity:1 + backwards fill，勿重蹈 opacity:0 只动 transform 关键帧导致静息全透明的 bug），暂停/减动安全。

实机接线：排行条与 hover 卡所需 attention/tier/trend(clueDays,last3/prev3)/lanes/tagCount/reportTitle 全部来自 `snapshot.overview.boards`（RadarBoard，useHomeMapData:254 既有 getOverview，零新接口），按 boardId lookup 传给 HomeBoardRanking；现有 marimekko rows（deriveHomeMap，仅 id/label/attention/tier/fraction）不够，需补 overview 查找。原型见 ui-prototype/modern.html 第五轮。

**引用**：front/app/features/home/components/HomeBoardRanking.vue、front/app/features/home/composables/deriveHomeMap.ts:727、front/app/api/normalizers/boardRadar.ts:131、front/app/features/home/composables/useHomeMapData.ts:254

<!-- pinned 2026-12-09T10:20:13Z -->

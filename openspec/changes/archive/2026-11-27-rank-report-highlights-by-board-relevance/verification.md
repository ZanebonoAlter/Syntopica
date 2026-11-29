# 部署后验证记录（归档后补档）

> 归档后只新增本文件，不改原制品（《开发执行规范》§12 补档范畴）。
> 对应 `tasks.md` §6「部署后首期核对的只读 SQL（结果待记）」——结果记在这里。
> 核对人：主线程 2026-11-29 14:24，全部只读（`PGOPTIONS=-c default_transaction_read_only=on`）。

## 1. 部署事实

| 项 | 值 |
| --- | --- |
| 实现提交 / 归档提交 | `84081d24` / `a67d4477` |
| 后端重启 | 2026-11-27 23:36，`bash scripts/dev/start-dev.sh --restart back`，PID 225987，`/health` 200 |
| 首批按新逻辑生成的日报 | `period_date = 2026-11-28`，生成于 11-28 22:50–22:54，9 个版块（report id 1651–1659） |
| 历史日报 | 未重跑（用户决定），11-27 / 11-26 等保持原样 |
| 退回告警 | `grep -c 'highlight relevance signals unavailable' backend-go/logs/app.log` → **0**（没有触发「读板块信号失败退回」） |

## 2. 核对 SQL

```sql
-- 每条重点 → 命中的正文板块的泳道档（重点快照 tag_ids ∩ 板块 cluster_tag_ids）
with rep as (
  select r.id, r.period_date, r.semantic_board_id as bid,
         (select count(*) from daily_report_sections s where s.report_id = r.id
            and (s.lane_tier = 'l1_direct' or s.lane_tier like 'watch_%')) as theme_sections,
         (select count(*) from daily_report_sections s where s.report_id = r.id) as all_sections
  from board_daily_reports r
  where r.created_at >= '2026-11-27 23:36:00'),
hl as (
  select rep.*, e.ord, e.h->>'title' as title,
         string_agg(distinct s.lane_tier, '/') as tier
  from rep
  cross join lateral jsonb_array_elements((select highlights from board_daily_reports where id = rep.id))
       with ordinality as e(h, ord)
  left join daily_report_sections s on s.report_id = rep.id
       and exists (select 1 from jsonb_array_elements_text(s.cluster_tag_ids) x
                   where x in (select jsonb_array_elements_text(e.h->'tag_ids')))
  group by rep.id, rep.period_date, rep.bid, rep.theme_sections, rep.all_sections, e.ord, e.h)
select * from hl order by period_date desc, bid, ord;
```

口径说明：这是**近似**核对——只看重点快照自带的 `tag_ids` 与板块 `cluster_tag_ids` 的交集；服务内的贴题档用的是「簇完整成员标签 ∪ 代表标签」，取最好的板块。二者在下面 23 条重点上结论一致（没有任何一条对不上）。

## 3. 结果（period 2026-11-28）

泳道档缩写：**近档** = `l1_direct`，**关注** = `watch_*`，**次档** = `l2_llm`，**新** = `l3_new`。

| 版块 | 贴题板块 / 全部板块 | # | 重点标题 | 泳道档 | 判定 |
| --- | --- | --- | --- | --- | --- |
| 中东地缘政治与美伊关系 (1974) | 4 / 4 | 1 | 中东紧张局势加剧 | 近档 + 关注 | ✓ 贴题 |
| | | 2 | 伊朗警告霍尔木兹水雷布防 | 近档 | ✓ 贴题 |
| | | 3 | 三国发表联合声明 | 近档 + 关注 | ✓ 贴题 |
| 生成式 AI 与大模型厂商 (1980) | 7 / 15 | 1 | GPT-6 Astra 推导量子引力理论 | 近档 | ✓ 贴题 |
| | | 2 | Gemini 4 Carbon 证明三维哈德维格猜想 | 近档 | ✓ 贴题 |
| | | 3 | Anthropic 揭穿 AI 假遗忘 | 近档 | ✓ 贴题 |
| 日本新闻 (2128) | 1 / 1 | 1 | 高市政府推进情报体系重构 | 近档 | ✓ 贴题 |
| | | 2 | 俄方警告日本停止再军事化 | 近档 | ✓ 贴题 |
| 俄乌冲突 (2165) | 2 / 3 | 1 | 泽连斯基承认乌在利比亚行动未协调 | 近档 | ✓ 贴题 |
| | | 2 | 俄乌双方无人机与激光武器战况 | 近档 | ✓ 贴题 |
| | | 3 | 库什纳称普京为政治大师引不满 | 近档 | ✓ 贴题 |
| 美国新闻 (2197) | 1 / 6 | 1 | 美发布限制远程获取先进半导体新规 | 近档 | ✓ 贴题在前 |
| | | 2 | 日本媒体批评特朗普政府关税政策 | 次档 | ✓ 补位在后 |
| | | 3 | 美军在阿曼湾打击一艘船只 | 次档 | ✓ 补位在后 |
| 台湾新闻 (2242) | 1 / 3 | 1 | 吴乃仁欠台糖巨款未还 | 近档 | ✓ 贴题在前 |
| | | 2 | 蒋万安选前之夜造势活动 | 近档 | ✓ 贴题在前 |
| | | 3 | 台当局上修GDP增长预期 | 新 | ✓ 补位在后 |
| 中国国内新闻 (2272) | 2 / 3 | 1 | 央行发布流动性机制安排报告 | 近档 | ✓ 贴题 |
| | | 2 | 国常会明确资本市场部署五大信号 | 近档 | ✓ 贴题 |
| | | 3 | 证监会批准融资保证金比例下调 | 近档 | ✓ 贴题 |
| 开发者工具与开源生态 (3030) | 3 / 10 | 1 | Addy Osmani 分享代码审查经验 | 近档 | ✓ 贴题 |
| | | 2 | 开源 AI 浏览器插件发布 | 近档 | ✓ 贴题 |
| | | 3 | Anthropic 推出 Claude Ship | 新 + 关注 | ✓ 贴题（命中手动关注） |
| 全球科技巨头动态 (15220) | 0 / 0 | — | （当天无聚簇，重点 0 条） | — | 与本次改动无关 |

## 4. 结论

- **期望全部成立**：23 条重点里，每一期内贴题的都在前、补位的都在后，没有次档 / 新话题插到贴题前面的情况。
- **「先筛」的直接证据**：生成式 AI 板 15 个板块里 8 个不贴题、开发者工具板 10 个里 7 个不贴题，两板三条重点全部来自贴题板块。
- **中东板 11-28 当天 4 个板块本来就全贴题**，本期没有跑题簇可筛，只能验证排序；11-27 那种「中美关税簇混进来」的场景由单测夹具覆盖（见 `tasks.md` §6，11-27 夹具候选池不含关税簇）。
- 一个板块可以装多个簇，所以「贴题板块 2 / 3」的俄乌板能出 3 条贴题重点，属正常。
- `l3_new + 关注` 的那条（开发者工具板 #3）同时命中一个新话题板块和一个手动关注板块，按「取最好的板块」算贴题，符合设计 D2。

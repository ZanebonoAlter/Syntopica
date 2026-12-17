<!-- stage: archive -->
<!-- constraint-domains: ai-summary, data-enrichment -->

# extract-ai-retry-helper · stage

- 2026-12-16 建 change（propose 完成，进入 implement）；范围 = B5a 收窄版：新增 `platform/airouter` `DoChat[T]` 重试/校验 helper，迁移 dataenrichment 5 处（board_brief、board_interpret、board_investigation 假设、synthesis、orchestrator analyze）；行为零变化，其它重试点/队列/Embed 不动。
- 2026-12-16 说明：初始盘点 9 处候选，细查后 signal_detect（包装≈0）、signal_compose（状态化纠错/错误优先级）、daily_report 两处 highlights（测试钩子改造成本 14 处 fake）不迁，最终 5 处；已在 design D3 与 proposal 留痕。
- 2026-12-17 09:38 部署验证完成（PID 777479，/health 200，启动后 0 ERROR），进入 archive。

<!-- intent: pinned -->
<!-- pinned 2026-12-09T14:45:47.124Z（本会话机器摘抄，harness-telemetry 在 `openspec new change` 成功后写入；agent 只整理「目标 / 不做 / 来源」，不得改写已有引语） -->

# tighten-ui-acceptance-round-budget · 用户意图

## 原话

- U1 「<skill name="openspec-explore" location="/home/zanebono/software/Syntopica/.agents/skills/openspec-explore/SKILL.md">
  References are relative to /home/zanebono/software/Syntopica/.agents/skills/openspec-explore.
  
  Enter explore mode. Think deeply. Visualize freely. Follow the conversation wherever it」（2026-12-09T14:27:26.086Z，原文 23166 字，截前 300 字）
- U2 「我指的A，C其实也有点长」（2026-12-09T14:40:48.965Z）
- U3 「可以把强优化的列出来，按规范开change」（2026-12-09T14:43:50.465Z）
- U4 「增量复验 也得加一下」（本会话后续原话，手工补录）

## 目标

| 编号 | 目标 | 你怎么复核 | 原话 |
| --- | --- | --- | --- |
| G1 | 实机验收一轮不再一口气跑到底：每批验收项跑完就停手汇报，把单轮时长从一小时量级压到半小时内 | 下次让我做实机验收时，看我第一次汇报前是不是只交了一批证据，而不是一口气把所有项交完 | U2、U3 |
| G2 | 一轮的截图证据一次拍完，只对关键几张图给判读理由，不再一项一次往返、每张图都塞进对话 | 看验收报告里的截图是不是成批落在同一轮，且只有关键项写了看图理由 | U3 |
| G3 | 修一处只复验一处：复验轮只重拍受影响的项加一张全量抽检，不再每次全量重拍 | 看修复后的复验报告是不是只列改到的那几条加一张全量图，而不是又列满一整张清单 | U2、U4 |

## 不做

- N1 并行开多路子线程同时取证（树莓派多浏览器并发会把机器拖死，收益为负）（U3）
- N2 给子线程加「超预算自动杀」的硬门禁（会误杀合法的全量终版轮，且与子会话不跑门禁的既有降载冲突）（U3）
- N3 顺手改产品前端或后端代码（本 change 只动验收流程与归档对账）（U3）

## 来源

无

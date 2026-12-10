# Human Feedback：rework-glass-panel-visual

> 用户对 change 产物的反馈建账。格式：`### FB-<N> <日期>【<类型>|<归因>】<标题>` + 状态行（待处理 / 处理中 / 已消化 / 已转挂 / 已放弃）。

### FB-1 2026-12-10【产品|frontend】原型批准，方向定稿
- **状态**：已消化
- **原话**：「可以，就这样」
- **处置**：`ui-design.md` 头部 `ui-approval: approved`（`ui-approved-at: 2026-12-10`）。批准范围 = 第八轮后的原型 + 32 张证据矩阵。

### FB-2 2026-12-10【产品|frontend】注意现代化的动画应用
- **状态**：已消化
- **原话**：「注意现代化的动画应用」
- **处置**：`ui-design.md` 新增 `## 动效（现代化）` 节（缓动 token `--ease-spring` / `--ease-standard`、六类允许动效、五条硬约束）；`design.md` 增 D10。实现期落 `main.css` `@theme static` 与 `AppGlassSurface.vue`。

### FB-3 2026-12-10【产品|frontend】阅读层引入的「版块」概念保留
- **状态**：已消化
- **原话**：「我看到读文章这里你引入了板块的概念，这个原本没有，不过我觉得更好」
- **处置**：版块从原型临时元素升为正式信息架构——`ui-design.md` §Information Architecture / §Interaction Contract / §Data Provenance 补齐；`design.md` 增 D9（点击 = 阅读层内过滤列表，复用「文件夹」机制，不跳转、不新增写路径、不新开轮询）。实现期 MUST 核实阅读层是否已拿到版块概览数据。

### FB-4 2026-12-10【产品|frontend】跳出旧 UI 约束
- **状态**：已消化
- **原话**：「我觉得 ui 设计阶段之前的限制只是基于当时的想法，现在基于现状不满意的调整可以跳出原来的束缚，不用完全需要满足旧的约束」
- **处置**：`prototype-content.md` V6 剂量上限改为用途判据、V2 补同类表面分层豁免、占位白名单扩充；旧坞合同「纸与墨」与「≤12 短语/屏」在本 change 声明作废。V1 / V3 / V4 / V5 未动。

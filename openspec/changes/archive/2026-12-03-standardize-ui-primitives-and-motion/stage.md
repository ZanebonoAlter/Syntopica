<!-- stage: verify -->
<!-- constraint-domains: daily-report, reading, semantic-board -->

# standardize-ui-primitives-and-motion — 阶段载体

- 当前阶段：**verify**（2026-12-03 收尾：47 条任务 46 条完成，仅剩 8.6 归档自查；planning 五制品全 done，`openspec validate` 有效，intent-check 三阶段全绿，`doc-impact` 声明 `standard architecture`）。派发波次：① 基建 1.1–1.9 ∥ 3.0 补测试 → ② 组件家族 2.1–2.6 ∥ 4.0 补测试 → ③ 试点一 / 试点二分 4 组并行（守卫基线由主线程统一下调）→ ④ 主线程 lint/typecheck/build 一次 → review 5.1 → 文档 7.x → 实机验收 8.3/8.4 → 部署。改动前构建基线：约 2 分钟（`/tmp/deploy-fe.out` 2026-12-01 22:55:35–22:57:20，nice 19）。
- 做什么：接入 @nuxt/ui（库管行为）+ 动效 token（token 管手感）+ App* 外壳收口（页面只用外壳）+ 3 处日期输入换日历 + 「数个数」守卫；存量按热点迁，不全量。
- 用户拍板记录（2026-12-02）：
  - 路线 C「混着来」；浏览器基线 = 桌面 Chromium 为主、近两年 iOS / 安卓认真支持、Firefox 不特别照顾。
  - 一个 change 全包（ui-impact major），tasks 基建排前面，中途停下前半截也能部署。
  - 日历形态、按压手感、token 具体数值留到原型轮定。
  - R0（原型轮第一轮）：日历挂法 = **C 混合**——文章筛选面板里日历直接铺开（panel，P4），日报生成对话框里点日期框弹浮层、压在对话框之上（inline-edit，P2）；关键事件「所属日期」= 下拉。
  - 原型数据：全部用占位（`示例数据` / `—`），不出现真实版块名与文章标题（ui-design-workflow 对 source=none 的确认）。
  - **R1 骨架轮纠偏（FB-1）**：不是换一两个组件 / 日历，而是**整个项目的公用前端组件体系 + 规则建立**；落地对象改成「试点页整页收口」，原型主角改成「试点页改造前 / 改造后」。第一版骨架（基元总览 + 日历）作废。
  - 试点页面 = **三栏阅读页 + 全局设置页都做**；收口范围 = **试点页用到的全部控件**（含子 tab、分段控件、提示、分页、骨架屏、菜单、弹窗、toast 配色）；非试点页只受守卫约束。
  - 词表新增第 8 模式 `popover` + 判据 P6（锚定浮层）；层级表新增 `header` 900 / `popover` 950。
- 已定制品：`proposal.md`（v2）、`design.md`（v2：D1–D14 + 伪代码）、`design-diagram.md`（2 张图）、`ui-design.md`（v2 L0 八节 + 三节声明，`ui-approval: pending`）。**原型已批准**（R1 区域层级 → R2 路径手感 → R3 数据项，均 2026-12-02）；产物链 skeleton → index.html/app.html → fixture.json 齐全，`ui-prototype-check.sh` 通过。下一步：specs（两新增 + 词表 delta）→ tasks。
- 阶段取值与路由清单机制见 `openspec/changes/archive/2026-11-19-stage-driven-constraint-injection/stage.md`。

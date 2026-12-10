# Design — 审查档拆分

## 决策

**D1 两档而非三档**：制品审查并进 `code-review`。制品审的是「契约写得对不对」，与代码审的「实现有没有兑现契约」共用同一套判据（对照 spec 条款），拆第三档只会多一次派发。
- 反例：`ui-review` 也审 `ui-design.md` 契约——但那是「界面是否兑现设计契约」，与代码正确性无关。

**D2 档名 `code-review` / `ui-review`**：与 `impl-*` / `ui-design` 的连字符风格一致，`ui-` 前缀让 UI 相关档（`ui-design` / `ui-review`）在列表里相邻。
- 代价：`ui-design-gate` 白名单常量按档名硬匹配，改名必须同步常量与 smoke（既有约束，spec 已写明）。

**D3 `ui-review` 不碰浏览器**：用户明确「截图的操作让 light 子线程做」。`ui-review` 保留 `bash`（只读命令、跑组件测试），浏览器与截图归主线程派 `impl-light`；`ui-review` 读截图文件核对条目，缺证据写「缺实机证据」。
- 理由：agent-browser 守护进程会继承 flock 锁 fd，多个子线程并行抢浏览器会把彼此锁死（2026-12-02 事故）。审查档不参与浏览器竞争。

**D4 提示词按判据切，不按阶段切**：`code-review` 收原 A/B/D 三段，`ui-review` 收原 C 段 + 原型契约对照。两份 prompt 各自保留「怎么干 / 报告格式 / 边界」，不共享抽象基类（档位文件是 markdown，没有继承机制）。

**D5 报告与门禁零改动**：两档都写同一份 `review.md`，格式 `### R-<N> <日期>【等级】<标题>` + 状态行；`review-trace.sh` / spec-gate 检查⑤零改动。UI 实机证据仍走 `ui-verification/report.md`（检查⑥'）由主线程汇总。

**D6 历史账本兼容**：`harness-retro` 的 review 分类同时认 `change-review`（历史行）与 `code-review` / `ui-review`（新行），旧账不回填。

## 取舍

- 不保留 `change-review` 兼容别名：留一档会让派发方继续用它，拆分等于没做。历史记录仍在账本，可查。
- 不给 `ui-review` 加 `mcp` / `codemode`：审查只需要读文件、跑测试、写报告。

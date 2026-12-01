# 设计：impl-medium 档怎么落

## 背景约束

- 档位定义即 `.pi/agents/*.md`；pi-web 的 Subagents 页按目录扫描，**加文件即加档**，无需改代码注册。
- 模型解析优先级（权威：`docs/reference/开发执行规范.md` §供应商与模型选择）：
  派发时指定 > `agentOverridesByProvider.<provider>` > `agentOverrides.<档>` > frontmatter > `defaultModel` > 父会话模型。
- `ui-design-gate` 的 `UI_DISPATCH_ALLOWED_AGENTS` 只放行 `explore` / `plan` / `change-review` / `ui-design`；smoke 用例 E5 做「白名单每一项在 `.pi/agents/` 有同名文件」的漂移防护（反向不检查），所以新增 impl 档不会触发该用例。
- `router-discipline` 的提醒文案被 smoke 用正则 `/impl-light \/ impl-heavy/` 钉住，改文案必须同步改用例。

## D1 判据用「错了一眼看不出来」，不用文件数

文件数当判据好机械，但会把「3 个文件的加字段」抬到 medium、「1 个文件里改状态机」压到 light——正好和风险相反。三档统一用**错误的可发现性**：

| 档 | 判据 | 错了会怎样 |
| --- | --- | --- |
| heavy | 事务 / 并发 / 状态机 / 数据迁移 / 跨模块不变量 | 静默错数据，测试未必红 |
| medium | 多文件联动、按 spec 逐条落地、批量修 review 意见 | lint / test 立刻红，返工代价是时间不是数据 |
| light | 文案 / 样式 / 字段 / 日志 / 单文件机械改 | 一眼能看出来 |

判据只有一条主线，避免「文件数 + 风险」双维度打架（打架时人一定选更贵的档，等于没加这一档）。

## D2 钉死靠 frontmatter，不靠 `agentOverrides`

`impl-medium` 的定位是**额度便宜档**，必须不跟随主会话供应商漂移。实测（review R-3）：当期 pi-web 0.20.0 + pi-coding-agent 1.7.0 **整包不引用 `agentOverrides` / `agentOverridesByProvider`**（grep 零命中），事实库可判别样本也全落 frontmatter。所以：

- 钉死写在 `.pi/agents/impl-medium.md` 的 frontmatter（`model: step-5/step-5`、`thinking: high`）——这是**唯一生效层**。
- **不**给 `.pi/settings.json` 新增 `impl-medium` 条目：写下去也不生效，只会造成「改配置能生效」的假象。
- 历史遗留的 `agentOverrides` 死配置（含 change-review / ui-design 条目）不在本 change 收拾。

代价：step-5 额度耗尽时不能自动换等价位模型，靠降级链 + 主线程显式换（用户 2026-12-01 拍板：「下位的只用 commandcode/deepseek/deepseek-v4.1-flash:max」）。

## D2b heavy 满额时 medium 接棒，thinking 抬到 `max`

medium 不只省钱，还是 heavy 的额度兼底：heavy 链也耗尽（429）时改派 `impl-medium`，此时**显式传 `model: step-5/step-5:max`**（覆盖 frontmatter 的 `high`）。这是「档位 → 思考档」的一次单向抬升，而不是新增第七个档——避免为了额度问题再造一个档名。接棒任务仍按 heavy 的风险标准自查（静默错数据就停下来报回主线程）。

## D3 thinking 用 `high` 而不是 `max`

推理 token 走输出侧计费，medium 档的价值就在于省。判据「错了立刻红」意味着不需要最强推理兜底；真需要 `max` 的活本来就该派 heavy。

## D4 降级链只留一条下位

```json
"impl-medium": ["step-5/step-5", "commandcode/deepseek/deepseek-v4.1-flash:max"]
```

不带 `:max` 后缀时供应商层会用默认思考档；链里显式写 `:max` 是为了让「这次用的是谁、什么思考档」在账本 `subagent.dispatch.model` 里一眼可查（与现有记录里 `minimax-cn/MiniMax-M3.1-Flash:max` 的形态一致）。

## D5 不动门禁

- `UI_DISPATCH_ALLOWED_AGENTS` 保持四项：原型许可期目标是「只有原型档能写」，impl 档越界本就该被拦。
- 不加自动路由：档位选择是判断，判断留主线程（与 §主线程纪律「判断不可外包」一致）。

## D6 文档同步四处 + 两处 spec

`AGENTS.md`（角色档表）、`docs/reference/开发执行规范.md`（角色→agent 映射表 + 分工判据表 + 子线程最小集）、`docs/reference/harness/pi-extensions.md`（角色档段落）、`openspec/specs/subagent-roles/spec.md`（档位要求与 scenario）、`openspec/specs/router-discipline/spec.md`（提醒文案举例的档名）同时写「三档判据」，任一漏写就会出现「规范说两档、配置有三档」的分裂。

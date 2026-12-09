<!-- intent: pinned -->
<!-- pinned 2026-12-09（归档前补全；U1–U3 为本会话原句，U4 为 stage.md 记录的拍板选项原文） -->

# Intent · fix-ui-verification-trace-gate

## 原话

- U1 「@openspec/changes/fix-ui-verification-trace-gate/ 看下这个change上下文，说下问题在哪，怎么修」（2026-12-09）
- U2 「可以」（2026-12-09，看完问题定位与修法后拍板派实现）
- U3 「归档+commit吧」（2026-12-09，验收全过后）
- U4 拍板「止血并隔离旧测试（推荐）」（2026-12-09，三选一：止血并隔离旧测试 / 复活完整 v1 合同 / 只修 fail 红测试挂账）

## 目标

| 编号 | 目标 | 你怎么复核 | 原话 |
| --- | --- | --- | --- |
| G1 | UI 验收门禁有牙齿：report 有 fail 时归档对账真的失败，不再「4 fail 照过」；证据留痕齐备不等于交付合格 | 造一份截图齐全、条目合法但含 fail 的验收报告去归档，看到被拦下并点名 fail；全 pass、pass + 带原因未覆盖、旧 change 仍能正常归档 | U1、U4 |
| G2 | harness 自测信号干净且不掩盖历史：已放弃方案的红测试被显式隔离、注明决策、可一键恢复，而不是删除或长期挂红；smoke 重新能作为 harness 健康信号 | 直接跑 UI 验收自测，默认全绿不报错；设环境变量 RUN_HARDEN_V1=1 能跑回旧用例；扩展自测也不回归 | U2、U4 |

## 不做

- N1 **不复活 harden v1 结果级合同**：Delivery Contract 表解析、PNG IHDR 视口校验、复验状态机、路径穿越防护等 D01–D24 全套，2026-11-10 用户已明确「太重」放弃；本 change 只隔离测试，不实现。
- N2 **不改 `spec-gate.ts` / `ui-design-gate.ts`** 的 spawn 调用与 exit 0/1 契约；本脚本退出码仍是单一事实源。
- N3 **不改产品代码、后端、前端**；无数据迁移、无配置、无部署影响。

## 来源

- `openspec/changes/fix-ui-verification-trace-gate/proposal.md`、`design.md`、`review.md`（R-24 / R-1 / R-2 / R-3）
- 归档决策：`openspec/changes/archive/2026-11-10-harden-ui-delivery-acceptance/`（放弃实现、tasks 0/25，测试随 `d9d44fab` 入库）

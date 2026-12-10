#!/usr/bin/env bash
# harness 事实库烟测：lib/harness-log（安全开库/写入查询/TTL）+ failure-classify（白名单纯函数
# + telemetry 集成）+ spec-gate 检查⑤（验收措辞扫描纯函数 + 归档门禁 policy.decision 记账）+
# policy-decision（helper 有界收敛 + quota-gate/test-scope-guard 行为 + 低噪声边界）+
# tool-output-spill（唯一命名/POSIX 权限/排他写）+
# dev-process-guard（孤儿 dev 进程治理：八模式纯函数 + decide 分支表 + handler 工厂注入桩回放 +
# B-12 真实进程版）+ project-profile（externalize-project-profile 新语义：缺省回落 / 非法取值 /
# 前端为空 / go.mod 与 config.yaml 推导 / gitignore 判定与退化 / 新旧忽略对账 / 2.7-2.9 接线）。
# constraint-injection 的记账回归在 run-smoke.sh（constraint-injection.smoke.cjs）。
# quality-gate.configured（externalize-toolchain-commands 第一波地基：命令集求值 / trigger 匹配 / requires 探测 /
# 直接参数 spawn / WSL interop / win32 批处理垫片 / 选择器 JSON 协议 / generic-path 解析器 / 守卫适配器开关）。
# 用法：bash .pi/extensions/tests/run-harness-smoke.sh
set -euo pipefail
cd "$(dirname "$0")"

npx -y esbuild ../lib/harness-log.ts --bundle --platform=node --format=cjs \
  --outfile=./.hlog.cjs >/dev/null
npx -y esbuild ../lib/failure-classify.ts --bundle --platform=node --format=cjs \
  --outfile=./.fcls.cjs >/dev/null
npx -y esbuild ../harness-telemetry.ts --bundle --platform=node --format=cjs \
  --outfile=./.tel.cjs >/dev/null
npx -y esbuild ../tool-output-spill.ts --bundle --platform=node --format=cjs \
  --outfile=./.spill.cjs >/dev/null
npx -y esbuild ../spec-gate.ts --bundle --platform=node --format=cjs \
  --outfile=./.sgate.cjs >/dev/null
npx -y esbuild ../lib/policy-decision.ts --bundle --platform=node --format=cjs \
  --outfile=./.pdec.cjs >/dev/null
npx -y esbuild ../quota-gate.ts --bundle --platform=node --format=cjs \
  --outfile=./.qgate.cjs >/dev/null
npx -y esbuild ../test-scope-guard.ts --bundle --platform=node --format=cjs \
  --outfile=./.tsg.cjs >/dev/null
npx -y esbuild ../lib/ui-design-gate.ts --bundle --platform=node --format=cjs \
  --outfile=./.uig.cjs >/dev/null
npx -y esbuild ../lib/quant-claim.ts --bundle --platform=node --format=cjs \
  --outfile=./.qc.cjs >/dev/null
npx -y esbuild ../ui-design-gate.ts --bundle --platform=node --format=cjs \
  --outfile=./.uige.cjs >/dev/null
npx -y esbuild ../lib/trigger-set.ts --bundle --platform=node --format=cjs \
  --outfile=./.tgset.cjs >/dev/null
npx -y esbuild ../lib/edit-map.ts --bundle --platform=node --format=cjs \
  --outfile=./.emap.cjs >/dev/null
npx -y esbuild ../lib/gate-sample.ts --bundle --platform=node --format=cjs \
  --outfile=./.gsamp.cjs >/dev/null
npx -y esbuild ../lib/child-session.ts --bundle --platform=node --format=cjs \
  --outfile=./.childsess.cjs >/dev/null
npx -y esbuild ../quality-gate.ts --bundle --platform=node --format=cjs \
  --outfile=./.qgateb.cjs >/dev/null
npx -y esbuild ../lib/session-rollup.ts --bundle --platform=node --format=cjs \
  --outfile=./.srollup.cjs >/dev/null
npx -y esbuild ../lib/dev-process-scan.ts --bundle --platform=node --format=cjs \
  --outfile=./.dps.cjs >/dev/null
# project-profile smoke 消费的 lib bundle（externalize-project-profile 3.2）：profile loader 与 stage 纯函数
# 单独出包（edit-map / failure-classify / ui-design-gate / test-scope-guard / spec-gate / quality-gate 复用上面的产物）
npx -y esbuild ../lib/project-profile.ts --bundle --platform=node --format=cjs \
  --outfile=./.pprof.cjs >/dev/null
# configured smoke 消费的命令集运行时纯函数 bundle（externalize-toolchain-commands 3.2）
npx -y esbuild ../lib/gate-commands.ts --bundle --platform=node --format=cjs \
  --outfile=./.gcmd.cjs >/dev/null
npx -y esbuild ../lib/stage.ts --bundle --platform=node --format=cjs \
  --outfile=./.stage.cjs >/dev/null
npx -y esbuild ../dev-process-guard.ts --bundle --platform=node --format=cjs \
  --outfile=./.dpg.cjs >/dev/null
npx -y esbuild ../subagent-question-guard.ts --bundle --platform=node --format=cjs \
  --outfile=./.subagent-question-guard.cjs >/dev/null
npx -y esbuild ../subagent-context-guard.ts --bundle --platform=node --format=cjs \
  --outfile=./.scg.cjs >/dev/null

rc=0
node harness-log.smoke.cjs || rc=$?
node failure-classify.smoke.cjs || rc=$?
# 归一化指纹断言（add-foreign-gate-steer-attribution）：node 原生 strip-types 直跑
# import ../lib/failure-classify.ts（零依赖纯函数库，无需 esbuild 中转）
node --experimental-strip-types failure-fingerprint.smoke.ts || rc=$?
# project-profile 新语义（externalize-project-profile D7：10 Scenario + 3.3 对账 + 2.7/2.8/2.9 接线）
node project-profile.smoke.cjs || rc=$?
node profile-defaults.smoke.cjs || rc=$?
node project-profile-missing-stack.smoke.cjs || rc=$?
node --experimental-strip-types hook-scripts.smoke.ts || rc=$?
# 配置化门禁命令集地基（externalize-toolchain-commands 第一波：project-profile 求值 + gate-commands 纯函数 + generic-path）
node quality-gate.configured.smoke.cjs || rc=$?
node spill.smoke.cjs || rc=$?
node spec-gate.smoke.cjs || rc=$?
node quality-gate.smoke.cjs || rc=$?
node quality-gate.behavior.smoke.cjs || rc=$?
node ui-design-gate.smoke.cjs || rc=$?
node quant-claim.smoke.cjs || rc=$?
node policy-decision.smoke.cjs || rc=$?
node router-discipline.smoke.cjs || rc=$?
node sql-safety-guard.smoke.cjs || rc=$?
node session-rollup.smoke.cjs || rc=$?
node telemetry-archive.smoke.cjs || rc=$?
node telemetry-dispatch.smoke.cjs || rc=$?
# 用户意图制品 grammar + 建档摘抄（add-intent-pin-checkpoints 1.1/1.2）：lib/intent 纯函数 + telemetry 配对 `openspec new change` 写模板
node intent.smoke.cjs || rc=$?
node dev-process-guard.smoke.cjs || rc=$?
node subagent-question-guard.smoke.cjs || rc=$?
node subagent-context-guard.smoke.cjs || rc=$?
rm -f ./.hlog.cjs ./.fcls.cjs ./.tel.cjs ./.spill.cjs ./.sgate.cjs ./.tgset.cjs ./.gsamp.cjs ./.childsess.cjs ./.pdec.cjs ./.qgate.cjs ./.tsg.cjs ./.uig.cjs ./.uige.cjs ./.qgateb.cjs ./.emap.cjs ./.srollup.cjs ./.dps.cjs ./.dpg.cjs ./.ssql.cjs ./.qc.cjs ./.pprof.cjs ./.gcmd.cjs ./.stage.cjs ./.subagent-question-guard.cjs ./.scg.cjs
exit $rc

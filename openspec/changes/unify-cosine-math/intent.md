## 原话

- U1 「开B3第一刀」（2026-12-16，看完「B3 值不值得」分析后的批准）
- U2 主线程给的方案：只合「同公式同契约」的 5 处；新叶子包放纯核；其余余弦实现、airouter 导出、调用点、边界返回值全部不动

## 目标

| 编号 | 目标 | 你怎么复核 | 原话 |
| --- | --- | --- | --- |
| G1 | 5 处同契约余弦实现收敛到单一公共实现，两族边界返回语义不变（相似度族非法输入仍 0，距离族仍 `MaxFloat64`） | 让主线程把改后代码与对照测试输出给你看：5 个函数体内只剩一行转发 | U1、U2 |
| G2 | 其余余弦实现（airouter / entity / discovery / merge / dedup / thread_relations / parity / float32 聚类 / SQL 侧）与所有调用点、导出签名零变化；数值逐位一致 | 让主线程搜给你看未动清单；受影响包测试全绿 | U2 |

## 不做

- N1 不改任何边界语义（维度不等、空向量、零模长返回值原样保留；不趁机修 board 维度不等返回 0 的潜在问题）。（U2）
- N2 不动 airouter.CosineSimilarity、entity_repository.CosineSimilarity、discovery cosineSim、merge.cosineDistance、dedup、thread_relations、parity、float32 归一化点积，也不改任何调用点。（U2）
- N3 不碰 SQL 侧 pgvector 余弦（`<=>` 等），不改表/接口/配置。
- N4 不新增第三方依赖；新包只依赖标准库。

## 来源

来自 `establish-performance-baseline` 的 `G3`（arch-remediation.md B3 第一刀）

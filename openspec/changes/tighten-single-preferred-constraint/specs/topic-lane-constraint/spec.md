## MODIFIED Requirements

### Requirement: 约束覆盖判定语义

对某个待归属 section 与其候选话题，系统 SHALL 按 section 的标签集合逐条判定约束覆盖。判定 SHALL 基于「相对偏好」而非单一绝对距离阈值（理由见 `design.md` D2）。

- **相对偏好**：对每条约束 `i` 与其余约束 `j`，tag `t` 满足约束 `i` 的条件为 `d(t, A_i) + margin_i < d(t, A_j)`，其中 `d` 为余弦距离、`A_i` 为该约束的锚向量。约束 `i` 被覆盖 SHALL 意为 section 的标签集合中**存在至少一个** tag 满足该条件。
- **多条 required 约束**：SHALL **全部**被覆盖时判定为「满足」；任一未被覆盖时判定为「违反」。不同约束 SHALL 可由标签集合中的**不同标签**分别满足（分腿覆盖）。
- **单条约束的退化口径**：话题只有**一条**约束、没有参照锚时，SHALL NOT 仅凭「标签到锚的距离 < 绝对上限（默认 0.55）」判为命中——该上限是为多约束场景排除离群标签设的兜底值，单独作判据没有判别力（实测标签到主体距离 0.30 即判命中，与泳道范围门槛同量级）。单约束命中 SHALL 采用 `design.md` D2 标定后选定的方案之一（相对质心等价 / 独立紧上限 / 字面命中），且 SHALL 在标定报告中写明依据与样本量；标定发现无可分点时 SHALL 采用字面命中并如实记录。多约束路径 SHALL 逐字不变。
- **`preferred` 约束**：SHALL NOT 参与拦截判定，SHALL NOT 计入 required 条数，也 SHALL NOT 成为 `required` 相对偏好的参照锚（防止偏好项反向抬高 required 的门槛）。

#### Scenario: 双侧 required 被不同标签分腿覆盖

- **GIVEN** 话题 #2 有 required 约束「以色列」与「黎巴嫩」（均未覆写 margin/max_distance，取全局默认 margin=0.05、max_distance=0.55），其 section 的标签集合含 tag「以色列空袭加沙」——该 tag 到「以色列」锚距离 0.31、到「黎巴嫩」锚距离 0.52（相对偏好 0.21 > margin），以及 tag「真主党与以军交火」——该 tag 到「黎巴嫩」锚距离 0.38、到「以色列」锚距离 0.60
- **WHEN** 系统判定该 section 对话题 #2 的约束覆盖
- **THEN** 两条 required 约束 SHALL 均被覆盖，判定结果 SHALL 为「满足」

#### Scenario: 单约束下远离主体的标签不算命中

- **GIVEN** 话题只有一条 `preferred` 约束「DeepSeek」（无其它约束），某标签到该约束锚的余弦距离为 0.30
- **WHEN** 系统判定该标签是否命中约束
- **THEN** 该标签 SHALL NOT 被判为命中
- **AND** 判定 SHALL 与「标签离主体足够近才算命中」的口径一致，具体阈值由标定报告给出

#### Scenario: 多约束路径不受影响

- **GIVEN** 话题有两条约束 A、B，某标签到 A 锚距离 0.10、到 B 锚距离 0.40
- **WHEN** 系统判定该标签对 A 的覆盖
- **THEN** A SHALL 被判覆盖（相对偏好成立），结果与本 change 实施前逐字一致

#### Scenario: 标定结论可追溯

- **WHEN** 本 change 实施完成
- **THEN** 标定报告 SHALL 包含：采样时间窗、每条约束下的命中/未命中标签距离分布、选定的方案与阈值、样本量
- **AND** 若结论为「不可分、改用字面命中」，报告 SHALL 写明两组分布的重叠情况

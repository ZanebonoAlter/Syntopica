# router-discipline

<!-- domain: harness -->

## MODIFIED Requirements

### Requirement: 主线程工作外包的行为信号提醒

当主线程出现下列可观测行为时，系统 SHALL 在当下上下文里提醒一次（`steer`，不打断回合）：

| 信号 | 阈值 |
| --- | --- |
| 单次 `read` 的目标行数 | > 200 行（未指定 limit 视作读全文） |
| 同一文件连续 `edit` 次数 | ≥ 3 次（仅限非制品路径，见「制品路径不计入」） |

提醒 SHALL 说明该派哪类子线程（探索 → `explore`/`plan`；实现与调试 → `impl-light`/`impl-medium`/`impl-heavy`）以及主线程与子线程的成本差。

提醒 MUST NOT 阻断工具执行，MUST NOT 改变任何门禁裁决。同一会话内每类信号 SHALL 至多提醒一次。

#### Scenario: 读大文件触发提醒

- **WHEN** 主线程调用 `read` 且目标超过 200 行（含未指定 `limit`）
- **THEN** 系统 SHALL 投递一条提醒，建议派 explore 子线程并把结论 `pin_finding` 落盘

#### Scenario: 连续 edit 触发提醒

- **WHEN** 主线程对同一源码文件连续第 3 次 `edit`
- **THEN** 系统 SHALL 投递一条提醒，指出这是调试循环、该派实现子线程（点名 `impl-light` / `impl-medium` / `impl-heavy` 三档）

#### Scenario: 换文件重置计数

- **WHEN** 主线程编辑了另一个文件
- **THEN** 前一文件的连续 edit 计数 SHALL 重置

#### Scenario: 不阻断

- **WHEN** 任一信号触发
- **THEN** 对应的 `read` / `edit` SHALL 正常执行，MUST NOT 因提醒被拒绝

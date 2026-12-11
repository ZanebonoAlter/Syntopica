<!-- ui-impact: minor -->
<!-- ui-approval: not-required -->
<!-- ui-prototype: none -->

# UI 设计契约 · unify-outbound-egress-policy

本 change 的界面增量只有两处可解释性：代理区一段**只读**作用域说明，以及建源/预览失败的**四类可行动文案**。不新增页面、不新增控件类型、不新增开关。用户 2026-12-03 明确：作用域策略与内网授权「界面上不要写」概念、不得做成可编辑项。

## 入口与入口变更

| 入口 | 位置（现状） | 变更 |
| --- | --- | --- |
| A 代理设置区 | `/settings` → 「代理」section（`SettingsSectionProxy.vue`：地址输入 + 保存 + 清除 + 「● 已启用」） | 输入框下方新增一段**只读说明**（纯文本列表，无控件）：哪些链路走代理、哪些强制直连。文案随「是否已配置」切换（未配置时说「当前全部直连」） |
| B 添加订阅源失败 | `AddFeedDialog.vue` 现有内联错误框（红色边框 + 后端错误原文） | 后端改为四类可行动文案，前端**原样展示**（不改结构、不加新组件）；凭据与内网地址继续脱敏 |

## 受影响状态

- **代理未配置（success/默认）**：说明文案为「当前未配置代理，全部出站直连」；不显示任何警告色。
- **代理已配置（success）**：说明列出走代理的链路（feed 拉取 / 正文提取 / 外链图片 / 添加订阅源校验 / 发现页候选检测）与强制直连的链路（AI 调用、数据增强、目录同步、内网地址）。
- **添加订阅源失败（error，五类；文案以 `feed_fetch_error.go` 为准，本文件只描述语义）**：
  - 目标不可达 → `target_unreachable`：连不上，提示检查地址有效性/本机可达性。
  - 需要代理但未配置 → `proxy_required`：提示可能在「设置 → 代理」配置出站代理（未配代理时的超时也归此类，因为被墙表现为超时而非 ENETUNREACH）。
  - 代理不可达 → `proxy_unreachable`：说明已尝试代理、回退直连仍失败，提示检查代理地址与进程。
  - 不是合法订阅源 → `not_a_feed`：提示填写订阅源链接而不是网页地址。
  - 内网地址未授权 → `internal_address_forbidden`：提示指向内网、未经授权不允许访问（不暴露解析到的 IP）。
- **预览失败（error）**：与添加失败同源同五类文案（预览与建源共用同一策略层），前端同样原样展示后端 `error`。
- **loading**：无变化（沿用对话框既有「添加中…」）。
- **empty**：无变化。

## 复用组件与布局模式

| 复用项 | 用途 |
| --- | --- |
| 布局模式 `contained`（设置页既有 section 容器） | 不改栏宽、断点、padding |
| `SettingsSectionProxy.vue` 既有说明段落样式（`text-sm` + `--color-text-muted`） | 只读说明复用，不新增样式类族 |
| `AppInput` / `AppButton` / `AppSaveStatus`（既有） | 地址输入与保存状态完全不动 |
| `AddFeedDialog` 既有内联错误块 | 只替换文案来源，DOM 结构不变 |
| 时长 token | 本 change 无新增动效 |

## Interaction Decisions

| ID | 决策 | 模式 | forbidden | 状态 |
| --- | --- | --- | --- | --- |
| D1 | 作用域信息以**只读说明**呈现，不做开关、不做每链路勾选 | `page` | `inline-edit`, `dialog`, `command` | `pinned` |
| D2 | 失败原因就地展示在添加/预览对话框的内联错误块，不用 toast、不弹二次确认 | `dialog` | `command`, `canvas` | `pinned` |

变更来源：用户 2026-12-03 问答选定「说明 + 错误分类」并明确「界面上不要写」白名单/授权概念。

## Data Provenance

| 数据项 | source | 说明 |
| --- | --- | --- |
| 代理是否已配置 | api `GET /api/discovery/proxy-config` → `http_proxy_url` 非空 | 复用既有接口，不新增字段 |
| 作用域说明文案 | 派生：静态表（与 `outbound-proxy-failover` spec 的作用域表同源） | 不做运行时探测，不展示实时健康状态 |
| 失败分类 | api `POST /api/feeds` / `POST /api/feeds/fetch` 的错误码与 message | 四类由后端判定，前端只做展示，不在前端猜 |

## Acceptance

- 组件测试（真实文件）：
  - `front/app/features/settings/components/SettingsSectionProxy.test.ts`：未配置 / 已配置两态下说明文案各自出现，且页面**不存在**任何作用域开关（`input[type=checkbox]` 数量为 0）。
  - 添加/预览错误文案展示：`AddFeedDialog.vue` 既有实现直接渲染后端 `response.error`，无需改动；脱敏断言由后端 `TestFeedPreviewAndCreateReturnFiveSafeErrorCodes` 覆盖（前端不重复映射）。
- 人工/agent-browser（建账 `ui-verification/report.md` ≥1 条判定）：配置代理后打开 `/settings` 代理区，看到作用域说明；添加一个不可达地址，看到「目标不可达」而非原始超时。

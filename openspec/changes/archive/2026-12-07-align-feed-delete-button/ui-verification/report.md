# UI 验收报告 — align-feed-delete-button

> 档位：minor（ui-impact: minor）。验收方式：agent-browser 驱动真实浏览器走全局设置 → 订阅源 → 详情，配合组件测试。
> 环境：静态托管产物（`deploy` 后 `backend-go/frontend/`），`http://127.0.0.1:5100/settings`。

### A-1 删除按钮为标准危险图标按钮【pass】

- 依据：`A1-danger-button.png`（截图即按钮本体）。DOM 实测 34×34，`background: rgb(196,47,60)`（主题 error 色），内边距 0，图标 18×18 未被压缩；`aria-label="删除订阅源"` 可访问名称保留。

### A-2 刷新中删除按钮禁用【pass】

- 依据：`A2-disabled-refreshing.png` 与 DOM 实测——刷新请求在途（`loading=true`）时 `disabled=true`、`opacity 0.75`、`cursor: not-allowed`，请求返回后自动恢复可用。

### A-3 点击删除仍走全局危险确认，取消不删除【pass】

- 依据：`A3-confirm-dialog.png`——弹出「删除订阅源」确认框，正文写明「确定删除「掘金 人工智能」？将同时删除其下 4780 篇文章，此操作不可撤销。」，含取消/确认；点取消后订阅源仍在详情面板，未发生删除。

### A-4 旧自绘样式零残留【pass】

- 依据：`grep -rn feed-detail__delete-btn front/` —— 模板与样式零引用，仅回归断言里作反向保证（`FeedDetailEditor.test.ts` 断言该类不得回归）；样式全部由 AppButton 接管。

- 组件测试映射：`front/app/features/settings/components/FeedDetailEditor.test.ts`（危险图标控件、刷新中禁用、点击只发 delete-feed 事件）、`front/app/composables/useGlobalSettings.test.ts`（删除确认与取消回归）、`front/app/components/ui/primitives-contract.test.ts`（标准控件基线）。

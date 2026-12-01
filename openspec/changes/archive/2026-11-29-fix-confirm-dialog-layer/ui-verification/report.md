# UI 验收 — fix-confirm-dialog-layer（2026-11-29）

> minor 档：组件测试为验收主线（`AppConfirmDialog.test.ts` / `layout-contract.test.ts`），本账本是 agent-browser 实测——起因是用户实机「点啥都没用」，只有真实交互能证。
> 环境：树莓派本机，静态托管同源入口 `http://localhost:5100`（`scripts/dev/deploy-frontend.sh` 部署），路径 `/tags/1980`（生成式 AI 与大模型厂商）→ 泳道「具身智能与世界模型」行尾 ⋯ →「归档泳道」→ 点「归档」。agent-browser 无头 Chromium。
> 口径：delta spec「全局确认弹窗层级」两个 Scenario + ui-design Acceptance（确认弹窗可见、取消回到归档弹窗）。

### A-1 基线：归档弹窗（宿主）打开态【pass】
依据：`[data-testid="lane-archive-text"]` 文案「确定归档泳道「具身智能与世界模型」？」；`.app-dialog-overlay` 共 1 个，computed `z-index = 1000`。

### A-2 点「归档」后出现两层，确认弹窗在顶层【pass】
依据：`.app-dialog-overlay` 共 2 个，computed `z-index` 序列为 `[9500, 1000]`（`Z_INDEX.confirm` / `Z_INDEX.dialog`）；顶层 `.app-dialog__title` 均为「归档泳道」，顶层正文为确认文案「归档「具身智能与世界模型」后，该泳道不再吸附新内容。此操作可逆，重新启用即恢复。」。截图 `confirm-above-archive.png`。

### A-3 确认弹窗按钮可点击（不再被宿主遮罩吞掉）【pass】
依据：顶层（9500）确认弹窗「取消」按钮中心点 `document.elementFromPoint` 命中自身（`hitInsideConfirm: true`，`hitText: "取消"`）——修复前该位置被宿主遮罩覆盖，点击无响应。

### A-4 点确认弹窗「取消」：只结算确认，宿主归档弹窗保留【pass】
依据：取消后 `.app-dialog-overlay` 回到 1 个，`[data-testid="lane-archive-text"]` 仍存在（`hostStillOpen: true`），footer 按钮仍为「取消 / 归档」。

### A-5 Escape 叠放路径【未覆盖】
依据：不在本 change 范围——`AppDialog` 各实例各自监听 document keydown，按 Escape 会连同宿主一起关闭（review R-1 已如实记录并转挂后续 change），本 change 只承诺取消/确认两钮可达，故未把 Escape 计为通过条件。

## 截图清单

- `confirm-above-archive.png`（两层叠放：顶层确认弹窗可见、按钮可点）

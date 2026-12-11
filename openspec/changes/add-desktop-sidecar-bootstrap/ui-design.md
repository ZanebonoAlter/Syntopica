<!-- ui-impact: none -->
<!-- ui-approval: not-required -->
<!-- ui-prototype: none -->

## N/A Reason

本 change 不改任何界面：桌面壳本地模式复用既有失败页（`desktop/shell/ui/error.html` 一字不动，只是传入的原因文案不同），就绪前窗口保持隐藏，不新增页面、按钮或布局；前端 `front/` 零改动（SPA 仍由边车同源托管，与远程模式同一条装载路径）。依据 proposal 头部 `ui-impact: none` 声明。

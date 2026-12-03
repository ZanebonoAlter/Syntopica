## 1. 策略层与通道层拆分（safefetch）→ G1 G3

- [x] 1.1 `safefetch.Options` 增加通道字段（零值 = 直连，与现状等价）；`Fetch` 按「解析 → 预检 → 通道选择 → 拨号 → 上限/超时/重定向」顺序执行；包内 MUST NOT 读取任何代理配置或环境变量 —— 验证：`cd backend-go && go test ./internal/platform/safefetch` 通过，新增用例「零通道 = 直连」「环境变量设置后仍直连」
- [x] 1.2 通道实现复用 `httpclient` 的 crawl-scope 传输（`SetProxy` 即时生效、熔断、拨代理失败回退直连），不新写熔断状态机 —— 验证：`go test ./internal/platform/httpclient ./internal/platform/safefetch` 通过，新增用例「代理拨号失败 → 本次回退直连且熔断打开」
- [x] 1.3 私有目标强制直连：目标解析结果全为封禁网段（仅端点授权可放行）时通道降级为直连 —— 验证：新增用例「已授权内网端点走直连，代理零连接」

## 2. 拨号竞速与逐连接校验 → G1

- [x] 2.1 保留严格预检（任一解析地址落在封禁段即整单拒绝），新增拨号钩子对每次实际 connect 的目标 IP 再校验；拨号对象改为 hostname，让标准库完成双栈竞速；单地址拨号超时不得等于整单预算 —— 验证：新增用例「首地址 SYN 丢弃 + 次地址可用 → 在整单超时内成功」「连接目标为封禁 IP → 拒绝」「解析含公网+私网 → 整单拒绝」
- [x] 2.2 重定向逐跳仍做 scheme 校验与跳数上限，并保持「重定向到封禁网段即拒绝」 —— 验证：既有重定向用例保持绿 + 新增「重定向到私网被拒」

## 3. 调用点接线（三个作用域）→ G1 G3

- [x] 3.1 建源校验（`feed_create_service.go`）与预览（`feed_service.go`）注入抓取域通道；预览改为「策略层抓取 + 既有 `ParseFeedBody`」，不再使用不校验 IP 的抓取域客户端 —— 验证：`go test ./internal/reader/service ./internal/reader/handler` 通过
- [x] 3.2 候选可用性检测（`candidate_check_service.go`）注入抓取域通道；`private_allowed` 候选走直连且不使用代理 —— 验证：`go test ./internal/discovery/service` 通过，新增用例「已授权候选探测时通道为直连」
- [x] 3.3 数据增强信号页抓取（`signal_page_fetch.go`）显式保持直连，并加注释说明归属（防止后续被误接线） —— 验证：`go test ./internal/dataenrichment/service` 通过，新增用例「配置了全局代理时该抓取仍直连」
- [x] 3.4 `cmd/server/main.go` 启动时把 `http_proxy_url` 注入通道（复用既有 `httpclient.SetProxy` 读取路径），运行期变更即时生效 —— 验证：`go build ./...` + 既有 main 注入用例保持绿

## 4. 失败分类与文案 → G2

- [x] 4.1 建源/预览失败归为五类（目标不可达 / 需要代理未配置 / 代理不可达且回退直连仍失败 / 不是合法订阅源 / 内网地址未经授权），返回稳定错误码 + 已脱敏中文可行动文案 —— 验证：`go test ./internal/reader/service` 新增五类各一例；断言响应不含解析到的 IP、内网原文与凭据
- [x] 4.2 前端 `AddFeedDialog` 原样展示后端文案（不改结构、不加映射） —— 验证：`cd front && pnpm test:unit components/dialog/AddFeedDialog.test.ts features/settings/components/SettingsSectionProxy.test.ts --maxWorkers=2` 通过

## 5. 界面只读作用域说明 → G3

- [x] 5.1 `SettingsSectionProxy.vue` 在地址输入下方加只读说明：未配置时「当前全部出站直连」；已配置时列出走代理五类与强制直连四类。不新增任何作用域开关 —— 验证：`SettingsSectionProxy.test.ts` 新增「两态文案各自出现」「页面 checkbox 数量为 0」

## 6. Review → G1 G2 G3

- [x] 6.1 派 change-review 子线程聚焦 review（安全边界 + 失败域 + spec 一致性），重点：预检与逐连接校验并存是否真的更强、代理路径下 IP 校验降级的范围是否如实记录、熔断复用是否引入回调回路、私有目标直连的判定位置、错误文案是否泄露内网结构；意见按 High/Medium/Low 处置后写入 `review.md` —— 验证：`bash scripts/harness/review-trace.sh openspec/changes/unify-outbound-egress-policy` 无阻断

## 7. 测试 → G1 G2 G3

- [x] 7.1 后端：`safefetch` 新增「零通道直连 / 环境变量不影响 / 代理失败回退 / 私有目标直连 / 竞速 / 逐连接校验 / 重定向越界」七组用例；`reader` 新增五类错误分类与预览↔建源一致性用例；`discovery` 新增已授权私网走直连用例；`dataenrichment` 新增配置代理仍直连用例 —— 验证：`cd backend-go && go test ./internal/platform/safefetch ./internal/platform/httpclient ./internal/reader/service ./internal/reader/handler ./internal/discovery/service ./internal/dataenrichment/service`
- [x] 7.2 前端：代理区两态文案 + 无开关断言；添加对话框五类文案展示 —— 验证：`cd front && pnpm test:unit features/settings/components/SettingsSectionProxy.test.ts components/dialog/AddFeedDialog.test.ts --maxWorkers=2`

## 8. 文档 → G2 G3

<!-- doc-impact: configuration, flow, api -->
<!-- doc-impact-excuse: database=未改表结构/迁移，是测试文件 AutoMigrate 建临时 sqlite 被启发式误判 -->

- [x] 8.1 `docs/reference/configuration.md` 出站代理节：作用域表由三类扩为五类，补「私有目标强制直连」「环境变量不改变外部 URL 抓取出站路径」「走代理时 IP 校验强度降一档（残余 rebinding 窗口限显式配置代理）」 —— 验证：`rg -n "建源校验|候选可用性" docs/reference/configuration.md` 命中
- [x] 8.2 `docs/reference/flow/discovery.md` 业务约束与不变量：约束 22 补「授权粒度 = 端点、IP 清单永不落库/不可编辑/现解析派生、解析变化不继承放行、判定只依据解析结果」；「代码入口」补通道选择与策略层位置 —— 验证：`rg -n "IP 清单" docs/reference/flow/discovery.md` 命中
- [x] 8.3 `docs/reference/flow/reading.md`：约束 16 补「建源与预览共用同一策略层」「失败五分类且脱敏」；「代码入口」补 `safefetch` 策略层/通道层与拨号竞速位置 —— 验证：`rg -n "五分类|策略层" docs/reference/flow/reading.md` 命中
- [ ] 8.4 归档时按 §12.2 在 `docs/reference/flow/reading.md` 与 `configuration.md` 的变更溯源补链接 —— 验证：归档后 `rg -n "unify-outbound-egress-policy" docs/reference/flow/reading.md docs/reference/configuration.md` 命中

## 9. 验证 → G1 G2 G3

- [x] 9.1 `cd backend-go && golangci-lint run ./... && go vet ./...` —— 期望：0 error
- [x] 9.2 `cd backend-go && go test ./internal/platform/safefetch ./internal/platform/httpclient ./internal/reader/... ./internal/discovery/... ./internal/dataenrichment/...` —— 期望：全部通过
- [x] 9.3 `cd backend-go && go build ./...` —— 期望：构建成功
- [x] 9.4 `cd front && pnpm lint && pnpm exec nuxi typecheck` —— 期望：0 error / 无类型错误
- [x] 9.5 `cd front && pnpm test:unit features/settings/components/SettingsSectionProxy.test.ts components/dialog/AddFeedDialog.test.ts --maxWorkers=2` —— 期望：全部通过
- [x] 9.6 `cd front && pnpm build && bash scripts/dev/deploy-frontend.sh` —— 期望：部署成功、`/health` 200
- [x] 9.7 真机走查（建账 `ui-verification/report.md`）：配代理的机器上①添加一个境外源成功（此前 10 秒超时）②预览与添加结论一致 ③故意填不可达地址看到「目标不可达」文案 ④设置页代理区看到作用域说明且无开关 —— 期望：四条 pass；不配代理时行为与改动前一致
- [x] 9.8 `bash scripts/harness/check-standards.sh && bash scripts/harness/doc-impact.sh verify openspec/changes/unify-outbound-egress-policy` —— 期望：无新增失败段 / 无缺失域

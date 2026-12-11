# UI 验证记录 · fix-feed-create-untitled-empty-category

环境：本机静态托管 http://localhost:5100/（deploy-frontend.sh 部署后），数据为真实本地库（2026-12-03，走查前 feeds=28 / categories=5）。
工具：agent-browser 0.37.1（headless Chromium 152，命名会话 `walkthrough-6d5795ec8cb0`，走查结束已 `close`）+ curl 只读/清理（`--noproxy '*'`）。
证据目录：本目录下的 `*.png` 截图 + `evidence-snapshots.txt`（snapshot 关键行摘录）+ `a2-attempt{1,2}-poll.log` / `a4-passive-poll.log`（轮询原始日志）。

一句话结论：**A-1 pass**；**A-2 / A-3 / A-4 未覆盖（环境阻断）**——点名的测试源 `https://github.com/octocat/Hello-World/releases.atom` 在这台机器上后端根本建不出来（两次 `POST /api/feeds` 都 400，库里没有落任何新源），原因是两个与本 change 无关的环境/既有设计问题，详见 A-2。A-4 的轮询机制用一条既有源的定时刷新做了被动补充观察（通过）。

---

### A-1 新建空分类立即可见【pass】
- 打开 `/settings?section=feeds`，左栏基线 5 个分组头：`ai新闻 4`、`技术 6`、`新闻 12`、`游戏相关 4`、`论坛 2`（合计 28，与 API 一致）。
- 点工具栏「添加分类」→ 对话框（heading level=2「添加分类」）→ 名字填 `走查-空分类可见性（可删）` → 「创建分类」按钮由 disabled 变可点 → 点击。
- 对话框关闭后左栏**立刻**多出分组头 `button "走查-空分类可见性（可删） 0" [ref=e57]`（计数 0），紧跟在「论坛」分组之后；页面**不是**整体空态（`[data-testid="feed-empty-state"]` 计数 0）。整个过程中没有刷新页面。
- 占位行：`[data-testid="feed-category-empty"]` 计数 1，可见，文案 `该分类下还没有订阅源`。
- 折叠/展开：点分组头 → 占位行隐藏（`placeholderVisible=false`，截图 `a1-collapsed.png`）；再点 → 恢复显示（`a1-expanded-again.png`）；分组头计数始终 `0`。
- 补充（G1「一个口径」）：随后打开 `/`，首页侧边栏同样列出 `button "走查-空分类可见性（可删） 0"`（在「论坛」之后，带和其他分类一样的 编辑/删除 按钮），与设置页左栏一致。
- 依据：`evidence-snapshots.txt` §0/§A-1；截图 `a0-baseline-feeds-settings.png`（前）、`a1-empty-category.png`（后）、`a1-collapsed.png`、`a1-expanded-again.png`、`a3-home-sidebar-empty-category.png`（首页侧边栏）。后端日志 `22:04:48 | 201 | POST "/api/categories"`，API 确认新分类 id=7。

### A-2 新建订阅源直接显示真实标题【未覆盖】
- 点「添加订阅源」→ URL 填 `https://github.com/octocat/Hello-World/releases.atom` → 分类下拉能选到刚建的测试分类（listbox 里有 `option "走查-空分类可见性（可删）"`，选中后 combobox 显示该名）→ 点「添加订阅源」。没点「预览」（按 N3，标题应由后端探测回填）。
- **实际现象**：对话框等了约 10 秒后**没有关闭**，按钮从「添加中...」变回「添加订阅源」，对话框内出现红框错误文案（原样）：`feed verification failed: safefetch: request timed out (after 10s)`。列表里没有出现新条目（既不是 Untitled Feed 也不是真实标题），分类计数仍 0。网络面板：`POST http://localhost:5100/api/feeds → 400`，请求体 `{"url":"https://github.com/octocat/Hello-World/releases.atom","category_id":7}`。后端日志：`22:06:44 | 400 | 10s | POST "/api/feeds"`。API 复核 feeds 仍 28，无 Untitled Feed。
- **根因 ①（环境 + 既有设计）**：建源校验走的是 SSRF 加固的 `internal/platform/safefetch`，它**按设计忽略环境代理**（`Transport.Proxy = nil`，防止代理绕过私网检查），而本机直连 github.com 不通（`curl --noproxy '*'` 15s 超时 HTTP 000；走 127.0.0.1:7890 代理则 0.9s 200）。所以「预览订阅源」能成功（`POST /api/feeds/fetch` 走代理感知的 FeedService，返回 `{"title":"Release notes from Hello-World"}`），但「添加」必超时——预览和添加用的是两套 HTTP 客户端，这是一个既有的 UX 不一致，不是本 change 引入。
- **根因 ②（环境 + 既有实现）**：我试了内容完全相同的镜像 `https://gh-proxy.com/https://github.com/octocat/Hello-World/releases.atom`（直连 IPv4 1.4s 返回同样的 Atom、`<title>Release notes from Hello-World</title>`、0 篇），结果同样 400 超时（`22:12:16 | 400 | 10s`）。原因是 `safefetch.dialValidated` 把解析到的 IP **逐个顺序拨号**且每个拨号超时等于整体超时（10s）；gh-proxy.com 是 Cloudflare 双栈域名，本机有全局 IPv6 地址所以解析器 IPv6 优先，但本机 IPv6 实际不通（`curl -6` 12s 超时），10s 预算全耗在第一个 IPv6 地址上，没轮到 IPv4。curl 用 Happy Eyeballs 所以能通。这个是 safefetch 的既有实现问题，不是本 change 引入。
- 我还探了一圈国内可达的替代地址（gitee / gitcode / atomgit / ghfast.top / cnblogs 等），没找到「仅 IPv4 + 合法 feed + 0 篇」的替代物；ghfast.top 对 `releases.atom` 路径直接回 403 `Invalid input`。有文章的国内源（如博客园个人博客 RSS）本机 IPv4 可达，但为了不往真实库写文章（子线程不能向用户提问，按最保守方案处理），**没有擅自换源**，留主线程/用户拍板，见文末。
- 依据：截图 `a2-add-feed-dialog-filled.png`（提交前对话框）、`a2-attempt1-github-url-400.png`、`a2-attempt2-ghproxy-mirror-400.png`（两次 400 后的对话框错误）；轮询日志 `a2-attempt1-poll.log`（17 次快照、~40s）、`a2-attempt2-poll.log`（21 次快照、~40s），每次都是 `dialog_open=1 | entry: <none> | cat: "走查-空分类可见性（可删） 0"`。

### A-3 回首页看该订阅源【未覆盖】
- 测试源没能创建（见 A-2），所以首页侧边栏里没有「Release notes from Hello-World」可看，首刷也没有触发。文章抓取链路由既有 `RefreshFeed` 承担（单测已覆盖），本次走查未在真机上触发首刷；本次也未用真实有文章的源，以避免污染标签库。
- 补充：首页侧边栏对空分类的口径已顺带验证（见 A-1 最后一条）。
- 依据：`a3-home-sidebar-empty-category.png`、`evidence-snapshots.txt` §补充·首页。

### A-4 「刷新中…」自动收敛【pass】
- 判定口径：**被动验证**——触发源是既有源的定时刷新而不是新建首刷（新建场景因 A-2 环境問題未走到），但走的是同一条设置页轮询代码路径（`reloadFeeds()` → `ensureRefreshingWatch()`），在部署产物上真机收敛。逻辑层由 `SettingsSectionFeeds.test.ts` 5 例覆盖（含 `@added` 触发）。
- 补充观察（同一套代码路径：`reloadFeeds()` → `ensureRefreshingWatch()`，只是触发源不是新建而是既有源的定时刷新）：用 API 轮询等到后端把 feed id=28「V2EX - 创意」置为 `refreshing`（22:20:45），立刻在设置页切到「兴趣画像」再切回「订阅源」让分组重挂载（不刷新整页），首次快照（t+0.3s）该行是 `button "V2EX - 创意 刷新中… · 4348 篇 —" [ref=e55]`，**t+2.7s** 再快照「刷新中…」已自动消失，变回 `button "V2EX - 创意 7 天内 363 篇 · 入板块 191 53%"`，全程没有 reload。说明部署产物里的 2s 有界轮询在真机上是生效的。
- 依据：`a4-passive-poll.log`、截图 `a4-passive-refresh-converged.png`、`evidence-snapshots.txt` §补充·A-4。

---

### 意料之外的报错（原样记录）
- 浏览器 console `[error]` ×3：`A <SelectItem /> must have a value prop that is no… to clear the selection and show the placeholder.`（agent-browser 截断显示；来源 `/_nuxt/ZlndODSg.js`）。触发时机是打开「添加订阅源」对话框的分类下拉。原因是 `AddFeedDialog.vue` 的分类项 `{ label: '未分类', value: '' }` 用了空字符串 value（reka-ui Select 的告警）；`AddFeedDialog.vue` 本次 change **未改动**（git status 只有 FeedMasterList / SettingsSectionFeeds / useGlobalSettings），属于既有问题，建议另开小修。
- `agent-browser errors`（页面未捕获异常）：无。toast / 通知区：无（对话框错误是内联红框，不是 toast，见 A-2 截图）。
- 后端 400 `feed verification failed: safefetch: request timed out (after 10s)` ×2：环境导致，见 A-2。
- 后端日志里的 `[SLOW SQL]` WARN（board-hit-stats 1.5s、semantic_labels 25.9s、otel/ai_call_logs 清理等）是日常噪声，与本次走查无关，仅记录。

### 待主线程/用户拍板（本次按最保守方案处理，未擅自动真实库）
1. 要不要换一个本机直连可达的源把 A-2~A-3 补完？候选是博客园个人博客 RSS（`www.cnblogs.com` 仅 IPv4、直连 0.1s）。**主线程纠正子线程的一处事实错误**：UI 建源默认并不是打标全关——`models.Feed.TaggingEnabled` 的 GORM 默认是 `true`（`backend-go/internal/models/feed.go:28`），POST 体不带该字段时后端落 true，首刷入库的文章**会进 tag_jobs 触发 LLM 打标、可能往标签库添新标签**，删源级联删文章但已建的全局标签不会回收。因此未经用户同意不在真实库上补跑；建议由用户自己加一个本来就要加的源来目视确认标题与首刷（这正是 G2/G3 的复核动作）。
2. 或者修环境再跑：让本机 IPv6 可用 / 在 `/etc/gai.conf` 里让 IPv4 优先 / 给 safefetch 加 Happy Eyeballs——这三条任一都能让镜像地址通过（根因 ②），但根因 ①（github.com 必须走代理）仍无解，只能换地址。
3. 两条既有问题值得另立 change：① safefetch 逐 IP 顺序拨号在 IPv6 坏掉的机器上必超时；② 「预览订阅源」和「添加订阅源」用两套 HTTP 客户端，代理-only 网络下会出现「预览成功、添加失败」。

### 清理
- 测试 feed：**无需删除**（两次 POST 都 400，库里从未落过这个源；按 url 精确匹配两个尝试过的地址 + 标题含 Hello-World / Untitled Feed 均无结果）。
- 测试分类：id=7 `走查-空分类可见性（可删）`，`DELETE /api/categories/7` → `{"message":"Category deleted successfully","success":true}` HTTP 200（删时 feed_count=0，无连带）。
- 清理后复核：feeds=28（无 Untitled Feed）、categories=5（ai新闻/技术/新闻/游戏相关/论坛，feed_count 4/6/12/4/2），测试分类已不在。
- 浏览器：`agent-browser close` 已执行，无 chromium 残留，无活动会话。

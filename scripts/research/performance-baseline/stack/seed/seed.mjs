#!/usr/bin/env node
// I0 样本灌入脚本：通过隔离实例的 API 把构造源与文章入库、锁定全部无外网/无分析开关，
// 并按 tasks 1.2 校验范围、正文标识、已读状态、待办与缓存可复原。
//
// 关键事实（均已在 backend-go 源码核实，见 explore-findings / README）：
//   1. POST /api/feeds 走 safefetch 校验且 AllowedIPs 为空 → 127.0.0.1 构造源会被判
//      internal_forbidden（400）。本脚本改用官方支持内网/自建源的 POST /api/import-opml
//      （只做地址规范化 + 共享建源服务的 CreateOrReuseFeed，文件头明确「刻意豁免网络验证」）。
//   2. 创建时 refresh_interval=0 会被 buildFeedFromOptions 改写为默认 60，所以「建源后」
//      必须再 PUT /api/feeds/:id 显式写 0（PUT 按字段存在性判断，允许 0）。
//   3. POST /api/schedulers/:name/trigger 的成败按 data.accepted 判定；执行中再触发
//      返回 409 + accepted=false → 归 already_running，不当失败重试（scheduler.md #2/#3）。
//   4. 无 firecrawl 的源入库即 content=entry.Content、firecrawl_status=completed（reading.md #3 前半）。
//
// 用法：
//   node seed.mjs                       首次灌入（生成样本 → 导入 → 关开关 → 刷新入库 → 校验）
//   node seed.mjs --reset-state         批间复位：fixture 修订号归零、计时源已读/收藏清零、待办归零校验
//   可选：--app <http://127.0.0.1:5180>  --fixture <http://127.0.0.1:5181>  --read-ratio 0

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { apiJson, assertIsolatedAppBase, DEFAULT_APP_BASE, DEFAULT_FIXTURE_BASE, sleep, triggerScheduler } from '../api-client.mjs'
import { generateFixtures } from './generate.mjs'

function parseArgs(argv) {
  const opt = {
    app: process.env.I0_APP_BASE || DEFAULT_APP_BASE,
    fixture: process.env.I0_FIXTURE_BASE || DEFAULT_FIXTURE_BASE,
    out: resolve(
      process.env.I0_DATA_DIR ||
        join(process.env.XDG_DATA_HOME || join(process.env.HOME || '/tmp', '.local/share'), 'syntopica-i0'),
      'seed',
    ),
    resetState: false,
    readRatio: 0,
    seed: 20261214,
    sources: 6,
    loadSources: 4,
    articles: 30,
    pollIntervalMs: 1000,
    refreshTimeoutMs: 120_000,
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--app') opt.app = argv[++i]
    else if (a === '--fixture') opt.fixture = argv[++i].replace(/\/$/, '')
    else if (a === '--out') opt.out = resolve(argv[++i])
    else if (a === '--reset-state') opt.resetState = true
    else if (a === '--read-ratio') opt.readRatio = Number(argv[++i])
    else if (a === '--seed') opt.seed = Number(argv[++i])
    else if (a === '--sources') opt.sources = Number(argv[++i])
    else if (a === '--load-sources') opt.loadSources = Number(argv[++i])
    else if (a === '--articles') opt.articles = Number(argv[++i])
    else throw new Error(`未知参数：${a}`)
  }
  return opt
}

const log = (...a) => console.log('[i0-seed]', ...a)
const timingCode = /^I0-SRC-(\d+)$/
const loadCode = /^I0-LOAD-(\d+)$/

// fixture 供源闸门：OPML 导入会给新源立即起异步首刷（reading.md #16），而建源时 tagging_enabled
// 由 GORM 默认 true 落库，首刷会在 seed 逐条 PUT 关开关前把 tag_jobs 入队（analysis_paused 下无人
// lease，永远 pending）。所以导入前 hold 住供源（首刷空跑失败的刷新），改完开关再 release 后重刷。
async function fixtureControl(fixture, action) {
  const r = await fetch(`${fixture}/_control/${action}`, { method: 'POST' })
  if (!r.ok) throw new Error(`fixture ${action} 失败：HTTP ${r.status}`)
  return r.json()
}

// 显式写 0 / false 的开关：OPML 建源走默认值（refresh 60、tagging true），必须逐条覆盖。
const QUIET_FEED_PATCH = {
  refresh_interval: 0,
  firecrawl_enabled: false,
  tagging_enabled: false,
  article_summary_enabled: false,
  completion_on_refresh: false,
  max_completion_retries: 0,
  auto_translate: false,
  ai_detection_enabled: false,
  max_articles: 200,
}

async function lockIsolationSettings(app, fixture, report) {
  const steps = []
  const pause = await apiJson(app, '/api/analysis/pause', { method: 'POST', body: JSON.stringify({ paused: true }) })
  steps.push({ step: 'analysis_pause', status: pause.status, body: pause.body })
  if (!(pause.status === 200 && pause.body?.success === true)) throw new Error(`打开 analysis_paused 失败：HTTP ${pause.status}`)

  const rsshub = await apiJson(app, '/api/settings/rsshub', {
    method: 'POST',
    body: JSON.stringify({ rsshub_base_url: `${fixture}/disabled-rsshub` }),
  })
  steps.push({ step: 'rsshub_local', status: rsshub.status, body: rsshub.body })
  if (!rsshub.ok) throw new Error(`rsshub_base_url 指向本地失败：HTTP ${rsshub.status}`)

  const proxy = await apiJson(app, '/api/settings/proxy', { method: 'POST', body: JSON.stringify({ http_proxy_url: '' }) })
  steps.push({ step: 'proxy_empty', status: proxy.status, body: proxy.body })
  if (!proxy.ok) throw new Error(`清空 http_proxy_url 失败：HTTP ${proxy.status}`)
  report.lockdown = steps
}

async function listFeeds(app) {
  const res = await apiJson(app, '/api/feeds?page=1&per_page=200')
  if (!res.ok || !Array.isArray(res.body?.data)) throw new Error(`拉取源列表失败：HTTP ${res.status}`)
  return res.body.data
}

async function patchFeedsQuiet(app, feeds, report) {
  report.feedPatches = []
  for (const f of feeds) {
    const r = await apiJson(app, `/api/feeds/${f.id}`, { method: 'PUT', body: JSON.stringify(QUIET_FEED_PATCH) })
    report.feedPatches.push({ id: f.id, title: f.title, status: r.status, success: r.body?.success, refresh_interval: r.body?.data?.refresh_interval })
    if (!(r.status === 200 && r.body?.success)) throw new Error(`覆盖源开关失败：${f.title} HTTP ${r.status} ${JSON.stringify(r.body)}`)
  }
}

async function listArticles(app, feedId) {
  const res = await apiJson(app, `/api/articles?feed_id=${feedId}&page=1&per_page=200`)
  if (!res.ok || !Array.isArray(res.body?.data)) throw new Error(`拉取文章列表失败：feed=${feedId} HTTP ${res.status}`)
  return { rows: res.body.data, total: res.body.pagination?.total ?? res.body.data.length }
}

async function getArticle(app, id) {
  const r = await apiJson(app, `/api/articles/${id}`)
  return r.ok ? r.body.data : null
}

async function feedsById(app) {
  const all = await listFeeds(app)
  const map = new Map(all.map((f) => [f.title, f]))
  return map
}

async function waitForRefresh(app, feeds, timeoutMs, pollMs) {
  const deadline = Date.now() + timeoutMs
  const pending = new Set(feeds.map((f) => f.id))
  let last = null
  while (pending.size && Date.now() < deadline) {
    const byTitle = await feedsById(app)
    for (const f of feeds) {
      if (!pending.has(f.id)) continue
      const cur = byTitle.get(f.title)
      if (!cur) continue
      if (cur.refresh_status !== 'refreshing') pending.delete(f.id)
    }
    last = [...feeds].map((f) => ({ id: f.id, title: f.title, refresh_status: byTitle.get(f.title)?.refresh_status ?? 'missing' }))
    if (pending.size) await sleep(pollMs)
  }
  return { done: pending.size === 0, states: last }
}

async function refreshDeficientFeeds(app, feeds, report) {
  report.refresh = report.refresh || []
  for (const f of feeds) {
    const r = await apiJson(app, `/api/feeds/${f.id}/refresh`, { method: 'POST' })
    // 单源 refresh 返回 202 {success:true,message}；没有 accepted 字段，按 success+202 判定
    report.refresh.push({ step: 'feed_refresh', id: f.id, title: f.title, status: r.status, success: r.body?.success, message: r.body?.message })
    if (!(r.status === 202 && r.body?.success === true)) throw new Error(`触发刷新失败：${f.title} HTTP ${r.status}`)
  }
}

async function verifySample(app, manifest, report) {
  const problems = []
  const byTitle = await feedsById(app)
  const summary = { timingFeeds: 0, loadFeeds: 0, articles: 0, identityLeaks: 0, bodyAnchorMissing: 0, listAnchorLeak: 0, nonQuietFeeds: 0 }

  for (const meta of [...manifest.timingFeeds, ...manifest.loadFeeds]) {
    const f = byTitle.get(meta.title)
    if (!f) {
      problems.push(`源不存在：${meta.title}`)
      continue
    }
    if (timingCode.test(meta.code)) summary.timingFeeds++
    else summary.loadFeeds++
    if (f.refresh_interval !== 0 || f.firecrawl_enabled || f.tagging_enabled || f.article_summary_enabled || f.completion_on_refresh || f.auto_translate) {
      summary.nonQuietFeeds++
      problems.push(`源开关未置静：${meta.title} refresh_interval=${f.refresh_interval} firecrawl=${f.firecrawl_enabled} tagging=${f.tagging_enabled}`)
    }
    if (f.refresh_status !== 'success') problems.push(`源刷新状态异常：${meta.title} status=${f.refresh_status} error=${f.refresh_error ?? ''}`)

    const { rows, total } = await listArticles(app, f.id)
    if (total < meta.articleCount) problems.push(`文章数不足：${meta.title} total=${total} want>=${meta.articleCount}`)
    summary.articles += rows.length

    // 列表导语不得含正文标识；详情正文首段必须含标识
    for (const row of rows) {
      const token = meta.articles.find((a) => a.title === row.title)?.bodyToken
      if (!token) continue
      const lede = `${row.title ?? ''} ${row.excerpt ?? ''} ${row.description ?? ''}`
      if (lede.includes(token) || lede.includes('I0-ART-') || lede.includes('I0-LOAD-ART-')) {
        summary.listAnchorLeak++
        problems.push(`正文标识泄露到列表：${meta.title} / ${row.title}`)
      }
    }
    // 详情抽查：每源抽前 3 篇 + 随机固定 2 篇（按 id 排序，确定性）
    const pick = rows.slice().sort((a, b) => a.id - b.id).filter((_, i) => i < 3 || i % 7 === 0)
    for (const row of pick) {
      const token = meta.articles.find((a) => a.title === row.title)?.bodyToken
      const d = await getArticle(app, row.id)
      const content = String(d?.content ?? '')
      if (token && !content.includes(token)) {
        summary.bodyAnchorMissing++
        problems.push(`详情正文缺少首段锚点：${meta.title} / ${row.title}`)
      }
      if (d && (String(d.title).includes(token ?? 'I0-ART-') || String(d.description ?? '').includes(token ?? 'I0-ART-'))) {
        summary.identityLeaks++
        problems.push(`详情标题/导语含正文锚点：${meta.title} / ${row.title}`)
      }
    }
  }
  report.verify = { summary, problems }
  if (problems.length) throw new Error(`样本校验失败 ${problems.length} 项，见 seed-report.json`)
}

async function resetState(app, fixture, manifest, readRatio, report) {
  report.reset = {}
  // 1. fixture 修订号归零（A 组与下一批 B 组都从同一确定性起点开始）
  const ctl = await fetch(`${fixture}/_control/reset`, { method: 'POST' })
  if (!ctl.ok) throw new Error(`fixture 修订号归零失败：HTTP ${ctl.status}`)
  report.reset.fixtureRevision = (await ctl.json()).revision

  // 2. 计时源文章已读/收藏复位：全部置未读未收藏，再按确定性比例置已读
  const byTitle = await feedsById(app)
  const timing = manifest.timingFeeds.map((m) => byTitle.get(m.title)).filter(Boolean)
  const statsBefore = await apiJson(app, '/api/articles/stats')
  const ids = []
  for (const f of timing) ids.push(...(await listArticles(app, f.id)).rows.map((r) => r.id))
  if (ids.length) {
    const clear = await apiJson(app, '/api/articles/bulk-update', { method: 'PUT', body: JSON.stringify({ ids, read: false, favorite: false }) })
    if (!clear.ok) throw new Error(`清零已读/收藏失败：HTTP ${clear.status}`)
    const markRead = ids.filter((_, i) => readRatio > 0 && (i % 100) < readRatio * 100)
    if (markRead.length) {
      const r = await apiJson(app, '/api/articles/bulk-update', { method: 'PUT', body: JSON.stringify({ ids: markRead, read: true }) })
      if (!r.ok) throw new Error(`按比例置已读失败：HTTP ${r.status}`)
    }
    report.reset.readCount = markRead.length
  }

  // 3. 待办归零校验：分析暂停下 tag/detection/translation 不 lease，但队列应为空（开关全关，不入队）
  const poll = await apiJson(app, '/api/poll')
  const tq = poll.body?.data?.tag_queue ?? {}
  report.reset.tagQueue = tq
  if ((tq.pending ?? 0) + (tq.processing ?? 0) > 0) {
    throw new Error(`待办未归零：tag_queue pending=${tq.pending} processing=${tq.processing}`)
  }
  report.reset.statsBefore = statsBefore.body?.data
}

async function main() {
  const opt = parseArgs(process.argv.slice(2))
  const app = assertIsolatedAppBase(opt.app)

  const health = await apiJson(app, '/health')
  if (!(health.status === 200 && health.body?.status === 'ready' && health.body?.pg === 'external')) {
    throw new Error(`I0 应用未就绪或不是外库模式：HTTP ${health.status} ${JSON.stringify(health.body)}`)
  }
  mkdirSync(opt.out, { recursive: true })

  const manifestPath = join(opt.out, 'manifest.json')
  let manifest
  if (existsSync(manifestPath)) {
    manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
    log(`复用已生成样本：${manifestPath} seed=${manifest.seed}`)
  } else {
    manifest = generateFixtures({ ...opt, fixtureBase: opt.fixture })
    log(`已生成样本：${opt.out}`)
  }

  const report = { schemaVersion: 1, app, fixture: opt.fixture, seed: manifest.seed, startedAt: new Date().toISOString(), responses: [] }

  await lockIsolationSettings(app, opt.fixture, report)

  const byTitle = await feedsById(app)
  const known = [...manifest.timingFeeds, ...manifest.loadFeeds].filter((m) => byTitle.has(m.title))

  if (known.length === 0) {
    // 首次导入。OPML 的分类来自 outline text：I0-BENCH（计时）与 I0-LOAD（负载）。
    // 先 hold 供源：避免导入自带的异步首刷在开关覆盖前入队 tag_jobs（见 fixtureControl 注释）。
    await fixtureControl(opt.fixture, 'hold')
    log('fixture 已 hold（导入期间不供源）')
    const form = new FormData()
    form.append('file', new Blob([readFileSync(join(opt.out, 'opml.xml'))], { type: 'text/x-opml' }), 'i0-benchmark.opml')
    const imp = await apiJson(app, '/api/import-opml', { method: 'POST', body: form })
    report.responses.push({ step: 'import_opml', status: imp.status, body: imp.body })
    if (!(imp.ok && imp.body?.success === true)) throw new Error(`OPML 导入失败：HTTP ${imp.status} ${JSON.stringify(imp.body)}`)
    log(`OPML 导入：added=${imp.body.data.feeds_added} reused=${imp.body.data.feeds_reused} skipped=${imp.body.data.feeds_skipped} errors=${imp.body.data.errors?.length ?? 0}`)
    if ((imp.body.data.feeds_added ?? 0) !== manifest.timingFeeds.length + manifest.loadFeeds.length) {
      throw new Error(`导入源数不符：added=${imp.body.data.feeds_added} want=${manifest.timingFeeds.length + manifest.loadFeeds.length}`)
    }
    if ((imp.body.data.feeds_skipped ?? 0) > 0) throw new Error(`有源被跳过：${JSON.stringify(imp.body.data.errors)}`)
  }

  // 建源后立刻覆盖开关（包括 refresh_interval → 0），不等首刷。
  const afterImport = await feedsById(app)
  const all = [...manifest.timingFeeds, ...manifest.loadFeeds].map((m) => afterImport.get(m.title)).filter(Boolean)
  if (all.length !== manifest.timingFeeds.length + manifest.loadFeeds.length) {
    throw new Error(`源数量不符：found=${all.length}`)
  }
  await patchFeedsQuiet(app, all, report)
  // 开关全部写入后放开供源：此后无论是导入遗留的后台刷新还是显式刷新，读到的都是 tagging_enabled=false。
  await fixtureControl(opt.fixture, 'release')
  log('fixture 已 release')

  // 校验一次 auto_refresh trigger 的 accepted 字段语义（全部源 refresh_interval=0 →
  // 预期 accepted=true, scanned_feeds=0；若遇 409 + accepted=false 按 already_running 记录不报错）。
  const schedCheck = await triggerScheduler(app, 'auto_refresh')
  report.schedulerTriggerCheck = schedCheck
  if (schedCheck.outcome === 'rejected') {
    throw new Error(`auto_refresh trigger 被拒绝：HTTP ${schedCheck.status} reason=${schedCheck.reason}`)
  }

  if (opt.resetState) {
    await resetState(app, opt.fixture, manifest, opt.readRatio, report)
  } else {
    // 首刷由导入后台触发；等它结束，缺的再显式刷。
    const wait = await waitForRefresh(app, all, opt.refreshTimeoutMs, opt.pollIntervalMs)
    report.responses.push({ step: 'wait_first_refresh', ...wait })
    const byT = await feedsById(app)
    const deficient = []
    for (const m of [...manifest.timingFeeds, ...manifest.loadFeeds]) {
      const f = byT.get(m.title)
      const { total } = await listArticles(app, f.id)
      if (f.refresh_status !== 'success' || total < m.articleCount) deficient.push(f)
    }
    if (deficient.length) {
      log(`有 ${deficient.length} 个源未完成首刷，显式刷新`)
      await refreshDeficientFeeds(app, deficient, report)
      const w2 = await waitForRefresh(app, deficient, opt.refreshTimeoutMs, opt.pollIntervalMs)
      report.responses.push({ step: 'wait_explicit_refresh', ...w2 })
      if (!w2.done) throw new Error(`显式刷新超时：${JSON.stringify(w2.states)}`)
    }
    await verifySample(app, manifest, report)
    // 校验通过后再跑一次 reset，保证首批也从统一起点进入测量
    await resetState(app, opt.fixture, manifest, opt.readRatio, report)
  }

  report.finishedAt = new Date().toISOString()
  const reportPath = join(opt.out, 'seed-report.json')
  writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n', 'utf8')
  log(`完成。报告：${reportPath}`)
}

main().catch((err) => {
  console.error('[i0-seed] 禁止回放：', err?.message || err)
  process.exit(2)
})

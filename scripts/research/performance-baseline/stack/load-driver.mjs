#!/usr/bin/env node
// I0 窗口监测与 B 组固定负载回放器。
//
// 职责：
//   - --mode load（B 组）：只对计时源以外的构造源（I0-LOAD-*）按固定节拍推进 fixture 修订号、
//     触发刷新/解析/入库，并周期性通过 POST /api/schedulers/auto_refresh/trigger 检验调度器
//     accepted 语义（409 + accepted=false 归 already_running，不报错重试）。全本地，不走外网、不调模型。
//   - --mode idle（A 组）：不投放任何负载，仅记录空闲依据、日常干扰观测与树莓派同窗资源。
//   - 复用 ../lib/host-sample.mjs（500 ms 节拍）和 ../lib/records.mjs 的 window 校验契约，
//     落盘到 docs/srs/architecture-evolution/i0-evidence/<runId>/window/<batch>.jsonl。
//
// 用法：
//   node load-driver.mjs --mode load|idle --run <runId> --batch <batchId>
//                        --duration-sec <秒> [--interval-ms 5000]
//                        [--sched-every 3] [--app http://127.0.0.1:5180]
//                        [--fixture http://127.0.0.1:5181]
//                        [--daily http://127.0.0.1:5100]
//                        [--evidence <dir>] [--environment pi5-i0]

import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { clock, intervalMs as sampleIntervalMs, now, startSampling } from '../lib/host-sample.mjs'
import { schemaVersion, validate } from '../lib/records.mjs'
import { describeNoise, findHostNoise, noiseLimits, noiseLimitsSource } from '../lib/noise.mjs'
import { apiJson, assertIsolatedAppBase, DEFAULT_APP_BASE, DEFAULT_FIXTURE_BASE, sleep, triggerScheduler } from './api-client.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(here, '../../../..')
const defaultEvidence = join(repoRoot, 'docs/srs/architecture-evolution/i0-evidence')

function parseArgs(argv) {
  const opt = {
    mode: 'load',
    run: '',
    batch: '',
    durationSec: 60,
    intervalMs: 5000,
    schedEvery: 3,
    app: process.env.I0_APP_BASE || DEFAULT_APP_BASE,
    fixture: process.env.I0_FIXTURE_BASE || DEFAULT_FIXTURE_BASE,
    daily: 'http://127.0.0.1:5100',
    evidence: defaultEvidence,
    environment: 'pi5-i0',
    covered: true,
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--mode') opt.mode = argv[++i]
    else if (a === '--run') opt.run = argv[++i]
    else if (a === '--batch') opt.batch = argv[++i]
    else if (a === '--duration-sec') opt.durationSec = Number(argv[++i])
    else if (a === '--interval-ms') opt.intervalMs = Number(argv[++i])
    else if (a === '--sched-every') opt.schedEvery = Number(argv[++i])
    else if (a === '--app') opt.app = argv[++i]
    else if (a === '--fixture') opt.fixture = argv[++i].replace(/\/$/, '')
    else if (a === '--daily') opt.daily = argv[++i].replace(/\/$/, '')
    else if (a === '--evidence') opt.evidence = resolve(argv[++i])
    else if (a === '--environment') opt.environment = argv[++i]
    else if (a === '--uncovered') opt.covered = false
    else throw new Error(`未知参数：${a}`)
  }
  if (!['load', 'idle'].includes(opt.mode)) throw new Error('--mode 必须是 load 或 idle')
  if (!opt.run || !opt.batch) throw new Error('必须提供 --run 与 --batch')
  if (!Number.isFinite(opt.durationSec) || opt.durationSec <= 0) throw new Error('--duration-sec 必须为正数')
  if (!Number.isFinite(opt.intervalMs) || opt.intervalMs < 500) throw new Error('--interval-ms 至少 500 ms')
  return opt
}

const log = (...a) => console.log('[i0-load]', ...a)

// 噪声上限来自本批证据目录的 plan.json（与报告同一份），缺席则用预演期缺省值。
function loadPlanNoise(evidence, run) {
  const path = join(evidence, run, 'plan.json')
  if (!existsSync(path)) return { plan: null, path, error: '缺 plan.json' }
  try {
    return { plan: JSON.parse(readFileSync(path, 'utf8')), path, error: null }
  } catch (err) {
    return { plan: null, path, error: `plan.json 无法解析：${err?.message || err}` }
  }
}

function findUnitPid(unit) {
  try {
    const pid = Number(execFileSync('systemctl', ['--user', 'show', '-p', 'MainPID', '--value', unit], { encoding: 'utf8' }).trim())
    return Number.isInteger(pid) && pid > 0 ? pid : 0
  } catch {
    return 0
  }
}

async function probeDaily(dailyBase) {
  const out = { reachable: false, healthStatus: 0, executingSchedulers: [], tagQueuePending: null }
  try {
    const h = await apiJson(dailyBase, '/health')
    out.healthStatus = h.status
    out.reachable = h.status === 200
    const s = await apiJson(dailyBase, '/api/schedulers/status')
    if (s.ok && Array.isArray(s.body?.data)) {
      out.executingSchedulers = s.body.data.filter((x) => x.is_executing === true).map((x) => x.name)
    }
    const p = await apiJson(dailyBase, '/api/poll')
    if (p.ok && p.body?.data?.tag_queue) {
      out.tagQueuePending = Number(p.body.data.tag_queue.pending ?? 0) + Number(p.body.data.tag_queue.processing ?? 0)
    }
  } catch (err) {
    out.error = String(err?.message || err)
  }
  return out
}

async function fetchFeeds(app) {
  const res = await apiJson(app, '/api/feeds?page=1&per_page=200')
  if (!res.ok || !Array.isArray(res.body?.data)) throw new Error(`拉取源列表失败：HTTP ${res.status}`)
  return res.body.data
}

async function fetchQueueSnapshot(app) {
  const [poll, feeds] = await Promise.all([apiJson(app, '/api/poll'), fetchFeeds(app)])
  const refreshing = feeds.filter((f) => f.refresh_status === 'refreshing')
  const nowMs = Date.now()
  let oldestRefreshMs = 0
  for (const f of refreshing) {
    if (f.last_refresh_at) {
      const age = Math.max(0, nowMs - Date.parse(f.last_refresh_at))
      if (Number.isFinite(age) && age > oldestRefreshMs) oldestRefreshMs = age
    }
  }
  const tq = poll.body?.data?.tag_queue ?? {}
  return {
    analysisPaused: poll.body?.analysis_paused === true,
    aiHealthy: poll.body?.ai_healthy === true,
    tagQueue: {
      pending: Number(tq.pending ?? 0),
      processing: Number(tq.processing ?? 0),
      failed: Number(tq.failed ?? 0),
    },
    refreshingIds: refreshing.map((f) => f.id),
    oldestRefreshMs,
    feeds,
  }
}

async function advanceFixture(fixtureBase) {
  const r = await fetch(`${fixtureBase}/_control/advance`, { method: 'POST' })
  if (!r.ok) throw new Error(`fixture advance 失败：HTTP ${r.status}`)
  return (await r.json()).revision
}

async function readFixtureHealth(fixtureBase) {
  const r = await fetch(`${fixtureBase}/health`)
  if (!r.ok) throw new Error(`fixture health 失败：HTTP ${r.status}`)
  return r.json()
}

async function main() {
  const opt = parseArgs(process.argv.slice(2))
  const app = assertIsolatedAppBase(opt.app)

  const planFile = loadPlanNoise(opt.evidence, opt.run)
  const noise = noiseLimits(planFile.plan)
  const limitsSource = noiseLimitsSource(planFile.plan)

  const h = await apiJson(app, '/health')
  if (!(h.status === 200 && h.body?.status === 'ready' && h.body?.pg === 'external')) {
    throw new Error(`I0 应用未就绪：HTTP ${h.status}`)
  }

  const initial = await fetchQueueSnapshot(app)
  const timingFeeds = initial.feeds.filter((f) => /^I0-SRC-\d+\b/.test(f.title))
  const loadFeeds = initial.feeds.filter((f) => /^I0-LOAD-\d+\b/.test(f.title))
  if (timingFeeds.length < 6) throw new Error(`计时源不足 6 个（当前 ${timingFeeds.length}）`)
  if (opt.mode === 'load' && loadFeeds.length < 1) throw new Error('B 组回放缺少 I0-LOAD-* 负载源')

  const timingAutoCount = timingFeeds.filter((f) => Number(f.refresh_interval) > 0).length
  if (timingAutoCount > 0) {
    throw new Error(`禁止回放：${timingAutoCount} 个计时源 refresh_interval > 0，会污染测量`)
  }
  // 严格校验：任何负载源 ID 不得落入计时源集合
  const timingIdSet = new Set(timingFeeds.map((f) => f.id))
  for (const lf of loadFeeds) {
    if (timingIdSet.has(lf.id)) throw new Error(`源集合冲突：${lf.title} 同时出现在计时源与负载源`)
  }

  const fixtureBefore = await readFixtureHealth(opt.fixture)
  const dailyBefore = await probeDaily(opt.daily)

  // 采样树莓派整机 + i0 应用进程树（复用 host-sample.mjs 500 ms 节拍）
  const sampler = startSampling()
  const appPid = findUnitPid('syntopica-i0-app')
  if (appPid > 0) sampler.attach(appPid)

  const wallStartIso = new Date().toISOString()
  const startMs = now()
  const deadlineMs = startMs + opt.durationSec * 1000

  let ticks = 0
  let sent = 0
  let skippedBusy = 0
  let failed = 0
  let completed = 0
  let maxOldestMs = initial.oldestRefreshMs
  const inFlight = new Map() // feedId -> startedAtMs
  const schedulerTriggers = []
  const tickLog = []
  const dailyActiveDuring = new Set(dailyBefore.executingSchedulers)

  // B 组：固定节奏投递；A 组：只轮询干扰与待办
  let stopRequested = false
  process.on('SIGINT', () => { stopRequested = true })
  process.on('SIGTERM', () => { stopRequested = true })

  log(`开始 ${opt.mode} 窗口：run=${opt.run} batch=${opt.batch} duration=${opt.durationSec}s interval=${opt.intervalMs}ms loadFeeds=${loadFeeds.length} appPid=${appPid}`)
  log(
    `噪声上限：busy ≤${noise.hostBusyPctMax}%、iowait ≤${noise.hostIowaitPctMax}%（来源 ${limitsSource}${planFile.error ? `；${planFile.error}` : ''}）`,
  )

  while (!stopRequested && now() < deadlineMs) {
    ticks++
    const tickAt = now()

    // 1. 对账上一轮仍在刷新的负载源 → 计算完成量与最老待办年龄
    const snap = await fetchQueueSnapshot(app)
    const curById = new Map(snap.feeds.map((f) => [f.id, f]))
    const wallNow = Date.now()
    for (const [fid, enqueuedAt] of [...inFlight.entries()]) {
      const f = curById.get(fid)
      if (!f) continue
      if (f.refresh_status === 'refreshing') {
        const age = Math.max(0, wallNow - enqueuedAt)
        if (age > maxOldestMs) maxOldestMs = age
      } else {
        inFlight.delete(fid)
        if (f.refresh_status === 'success') completed++
        else failed++
      }
    }
    if (snap.oldestRefreshMs > maxOldestMs) maxOldestMs = snap.oldestRefreshMs

    // 2. B 组投放负载（仅对 I0-LOAD-*，轮流或成批触发；绝不触碰 I0-SRC-*）
    const tickEntry = { tick: ticks, atMs: tickAt, sent: [], skippedBusy: [], revision: null }
    if (opt.mode === 'load') {
      const rev = await advanceFixture(opt.fixture)
      tickEntry.revision = rev
      for (const lf of loadFeeds) {
        const cur = curById.get(lf.id)
        if (cur?.refresh_status === 'refreshing' || inFlight.has(lf.id)) {
          skippedBusy++
          tickEntry.skippedBusy.push(lf.id)
          continue
        }
        const r = await apiJson(app, `/api/feeds/${lf.id}/refresh`, { method: 'POST' })
        if (r.status === 202 && r.body?.success === true) {
          sent++
          inFlight.set(lf.id, Date.now())
          tickEntry.sent.push(lf.id)
        } else {
          failed++
          tickEntry.error = `feed ${lf.id} HTTP ${r.status}`
        }
      }
      // 每 schedEvery 拍按红线调用一次 auto_refresh trigger，严格按 accepted 字段记账
      if (opt.schedEvery > 0 && ticks % opt.schedEvery === 0) {
        const trig = await triggerScheduler(app, 'auto_refresh')
        schedulerTriggers.push({ tick: ticks, atMs: now(), ...trig })
      }
    }

    // 3. 每 3 拍抽查一次日常实例是否在跑批（观测干扰，不碰日常实例）
    if (ticks % 3 === 0) {
      const d = await probeDaily(opt.daily)
      for (const name of d.executingSchedulers) dailyActiveDuring.add(name)
    }
    tickLog.push(tickEntry)

    const remain = Math.min(opt.intervalMs, deadlineMs - now())
    if (remain > 0 && !stopRequested) await sleep(remain)
  }

  // 窗口结束前做一次最终对账
  const finalSnap = await fetchQueueSnapshot(app)
  const finalById = new Map(finalSnap.feeds.map((f) => [f.id, f]))
  const wallEnd = Date.now()
  for (const [fid, enqueuedAt] of [...inFlight.entries()]) {
    const f = finalById.get(fid)
    if (!f) continue
    if (f.refresh_status === 'refreshing') {
      const age = Math.max(0, wallEnd - enqueuedAt)
      if (age > maxOldestMs) maxOldestMs = age
    } else {
      inFlight.delete(fid)
      if (f.refresh_status === 'success') completed++
      else failed++
    }
  }

  const endMs = now()
  const wallEndIso = new Date().toISOString()
  const sampled = sampler.stop()
  const fixtureAfter = await readFixtureHealth(opt.fixture)
  const dailyAfter = await probeDaily(opt.daily)
  for (const name of dailyAfter.executingSchedulers) dailyActiveDuring.add(name)

  const dailyContaminated = dailyActiveDuring.size > 0
  const basisClean =
    opt.mode === 'idle'
      ? !dailyContaminated &&
        initial.analysisPaused &&
        finalSnap.analysisPaused &&
        initial.tagQueue.pending === 0 &&
        finalSnap.tagQueue.pending === 0 &&
        finalSnap.refreshingIds.length === 0
      : !dailyContaminated && completed > 0 && failed === 0
  // 噪声判定：任一采样点（间隔 ≥100 ms）或整窗区间差超限即命中。
  const hostNoise = findHostNoise({ host: sampled.host, samples: sampled.samples }, noise)
  // 负载本身就会抬高 busy / iowait，所以 load 窗口的噪声只记录、不改负载推进判定（见 stack/README §5）。
  const blockedByNoise = opt.mode === 'idle' && hostNoise !== null
  const clean = basisClean && !blockedByNoise

  const record = {
    schemaVersion,
    environment: opt.environment,
    batch: opt.batch,
    mode: opt.mode,
    clock,
    start: startMs,
    end: endMs,
    wallStartIso,
    wallEndIso,
    covered: opt.covered,
    clean,
    completed,
    oldestMs: maxOldestMs,
    idleBasis: {
      analysisPausedBefore: initial.analysisPaused,
      analysisPausedAfter: finalSnap.analysisPaused,
      aiHealthyBefore: initial.aiHealthy,
      timingFeedsAutoRefreshCount: timingAutoCount,
      initialTagQueue: initial.tagQueue,
      finalTagQueue: finalSnap.tagQueue,
      initialRefreshingIds: initial.refreshingIds,
      finalRefreshingIds: finalSnap.refreshingIds,
    },
    interference: {
      dailyHealthBefore: dailyBefore.healthStatus,
      dailyHealthAfter: dailyAfter.healthStatus,
      dailySchedulersActive: [...dailyActiveDuring],
      dailyTagQueuePendingBefore: dailyBefore.tagQueuePending,
      dailyTagQueuePendingAfter: dailyAfter.tagQueuePending,
      contaminated: dailyContaminated,
      hostNoise,
      noiseLimits: noise,
      noiseLimitsSource: limitsSource,
    },
    loadEvidence: {
      loadSources: loadFeeds.map((f) => ({ id: f.id, title: f.title, url: f.url })),
      timingSourcesUntouched: timingFeeds.map((f) => ({ id: f.id, title: f.title })),
      intervalMs: opt.intervalMs,
      ticks,
      feedRefreshesSent: sent,
      feedRefreshesSkippedBusy: skippedBusy,
      schedulerTriggers,
      fixtureRevisionRange: [fixtureBefore.loadRevision ?? 0, fixtureAfter.loadRevision ?? 0],
      fixtureRequestsDelta: (fixtureAfter.requests ?? 0) - (fixtureBefore.requests ?? 0),
      // 显式登记未测竞争（design.md B-03 / task 3.2：不填零）
      excludedCompetition: ['llm_inference', 'daily_report', 'remote_firecrawl', 'embedding_backfill'],
    },
    progress: {
      completed,
      failed,
      inFlightAtEnd: inFlight.size,
      oldestMs: maxOldestMs,
    },
    host: sampled.host,
    appProcess: {
      unit: 'syntopica-i0-app',
      pid: appPid,
      tree: sampled.tree,
    },
    measurementScope: {
      hostSource: '/proc/stat + /proc/meminfo + /proc/diskstats(mmcblk0)',
      sampleIntervalMs,
      sampleCount: sampled.samples.length,
      cgroupMemoryAvailable: false,
      psiAvailable: false,
      reasons: sampled.reasons,
    },
  }

  const check = validate('window', record)
  if (check.missing.length || check.errors.length) {
    throw new Error(`窗口记录校验失败：missing=${JSON.stringify(check.missing)} errors=${JSON.stringify(check.errors)}`)
  }

  const winDir = join(opt.evidence, opt.run, 'window')
  const rawDir = join(opt.evidence, opt.run, 'raw')
  mkdirSync(winDir, { recursive: true })
  mkdirSync(rawDir, { recursive: true })
  const outPath = join(winDir, `${opt.batch}.jsonl`)
  appendFileSync(outPath, JSON.stringify(record) + '\n', 'utf8')
  writeFileSync(
    join(rawDir, `window-${opt.batch}.detail.json`),
    JSON.stringify({ samples: sampled.samples, ticks: tickLog }, null, 2) + '\n',
    'utf8',
  )

  log(
    `完成：mode=${opt.mode} clean=${record.clean} completed=${completed} failed=${failed} oldestMs=${maxOldestMs} hostBusy=${record.host.busyPct?.toFixed(1)}% iowait=${record.host.iowaitPct?.toFixed(1)}% -> ${outPath}`,
  )
  if (blockedByNoise) {
    log(`⚠ 该批不可签收：${describeNoise(hostNoise, noise)}。保留记录、整批补测，不要挑掉慢样本。`)
  } else if (opt.mode === 'idle' && !basisClean) {
    log('⚠ 该批不可签收：空闲依据不成立（日常实例跑批 / 队列未清 / 计时源自刷新未关），保留记录、整批补测。')
  } else if (opt.mode === 'load' && hostNoise) {
    log(`注意：${describeNoise(hostNoise, noise)}；负载窗口只记录、不改负载推进判定。`)
  }
}

main().catch((err) => {
  console.error('[i0-load] 错误：', err?.message || err)
  process.exit(1)
})

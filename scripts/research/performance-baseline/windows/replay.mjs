#!/usr/bin/env node
// I0 网页阅读性能基线 · Windows 本机浏览器回放脚本（零 npm 依赖，Node >= 22 自带 WebSocket）。
//
// 作用：用用户本机惯用浏览器（Chrome / Edge）的独立配置目录打开隔离测量站点，
// 用真实鼠标事件执行 P-01 切源 / P-02 开文，按「正确画面可见可命中」判定完成，
// 并用浏览器帧时间线（CDP Tracing）校准「就绪帧」到「呈现帧」的误差。
//
// 用法（详见同目录 README.md）：
//   node replay.mjs --rehearsal --url http://<pi>:5180/ --manifest manifest.json
//   node replay.mjs --plan windows-plan.json --run <运行目录> --url http://<pi>:5180/ --manifest manifest.json
//
// 回环演练（树莓派本机、无头浏览器）：
//   node replay.mjs --rehearsal --source loopback --url http://127.0.0.1:5180/ \
//     --browser /usr/lib/chromium/chromium --headless --manifest <manifest.json>
//
// 只写 --run 目录下的 web/<batch>.jsonl 与 web/_batches.json（临时浏览器配置在运行结束清理）；
// 不写仓库、不碰默认浏览器配置、不开放非回环端口（--remote-debugging-port=0 且只绑 127.0.0.1）。

import { execFileSync, spawn } from 'node:child_process'
import {
  appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  renameSync, rmSync, statSync, writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { validate } from '../lib/records.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const TRACE_CATEGORIES = 'devtools.timeline,disabled-by-default-devtools.timeline.frame,blink.user_timing'
const WANTED_TRACE_EVENTS = new Set([
  'Commit', 'DrawFrame', 'PipelineReporter', 'i0:tReady',
  'AnimationFrame::Presentation', 'FireAnimationFrame', 'BeginFrame',
])
const FRAME_PRESENT_NAMES = new Set(['Commit', 'DrawFrame', 'PipelineReporter'])
const CELL_EXPECT = { A1: ['switch', 'idle'], A2: ['open', 'idle'], B1: ['switch', 'load'], B2: ['open', 'load'] }
const CELL_ORDER = ['A1', 'A2', 'B1', 'B2']
const DAILY_PORTS = new Set(['5100', '3000', '5432'])
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]'])

const DEFAULTS = {
  viewport: { width: 1280, height: 800, deviceScaleFactor: 1 },
  timeoutMs: 15000,
  focusPolicy: 'pause',
  wrongSettleMs: 400,
  rowIdentitySettleMs: 2000,
  category: 'I0-BENCH',
  observerBudget: { inPageCheckMsMax: 8, traceControlMsMax: 1500 },
}

const sleep = ms => new Promise(r => setTimeout(r, ms))

// ---------- CLI ----------

function usage() {
  return `用法:
  node replay.mjs --rehearsal  [--url <隔离站点>] [--manifest <manifest.json>] [--browser <路径>] [--headless]
                              [--source loopback|win-lan] [--negative wrong-source|wrong-article|focus-loss]
  node replay.mjs --plan <windows-plan.json> --run <运行目录>
                              [--url <隔离站点>] [--manifest <manifest.json>] [--browser <路径>] [--headless]
                              [--source loopback|win-lan] [--cells A1,A2] [--ops <n>] [--timeout <ms>]
                              [--focus-policy pause|abort] [--assume-load-running] [--run-id <id>]
                              [--keep-profile]

  --manifest  构造样本清单 manifest.json（缺省在 --plan 同目录、--run 目录、当前目录找）
  --url       隔离站点地址（默认 http://127.0.0.1:5180/）
  --browser   浏览器可执行文件路径（缺省自动探测 Chrome / Edge；不被支持的浏览器报缺口，不替代）
  --headless  无头模式（树莓派回环演练用；无头下会启用 CDP focus 模拟，见 README）
  --source    win-lan（正式，要求非回环地址）或 loopback（回环演练）；缺省按 --url 主机推断
  --negative  负向自检：wrong-source / wrong-article / focus-loss（必须判 wrong/cancelled，不是 correct）
  --ops       仅演练/调试：覆盖 plan 里每个批次的 opsPerBatch（正式冻结后不要改）
  --cells     只跑指定格（逗号分隔，如 A1,A2；先跑 A 组两格）
  --assume-load-running  跳过 B 组的树莓派负载回车确认（演练/已手动启动时用）
  --keep-profile  运行结束保留 <run>/.browser-profile 目录（默认清理）
`
}

function parseArgs(argv) {
  const opt = {
    rehearsal: false, plan: '', run: '', runId: '', url: 'http://127.0.0.1:5180/',
    manifest: '', browser: '', headless: false, source: '', cells: '', ops: null,
    timeoutMs: null, focusPolicy: '', assumeLoadRunning: false, negative: '', keepProfile: false,
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const next = () => { if (i + 1 >= argv.length) throw new Error(`参数 ${a} 缺值`); return argv[++i] }
    if (a === '--rehearsal') opt.rehearsal = true
    else if (a === '--plan') opt.plan = next()
    else if (a === '--run') opt.run = next()
    else if (a === '--run-id') opt.runId = next()
    else if (a === '--url') opt.url = next()
    else if (a === '--manifest') opt.manifest = next()
    else if (a === '--browser') opt.browser = next()
    else if (a === '--headless') opt.headless = true
    else if (a === '--source') opt.source = next()
    else if (a === '--cells') opt.cells = next()
    else if (a === '--ops') opt.ops = Number(next())
    else if (a === '--timeout') opt.timeoutMs = Number(next())
    else if (a === '--focus-policy') opt.focusPolicy = next()
    else if (a === '--assume-load-running') opt.assumeLoadRunning = true
    else if (a === '--negative') opt.negative = next()
    else if (a === '--keep-profile') opt.keepProfile = true
    else if (a === '--help' || a === '-h') { process.stdout.write(usage()); process.exit(0) }
    else throw new Error(`未知参数：${a}`)
  }
  if (!opt.rehearsal && !opt.plan && !opt.negative) throw new Error('必须指定 --rehearsal 或 --plan <plan.json>（或 --negative）')
  if (opt.rehearsal && opt.plan) throw new Error('--rehearsal 与 --plan 不能同时使用')
  if (opt.plan && !opt.run) throw new Error('--plan 必须配合 --run <运行目录>')
  if (opt.ops !== null && (!Number.isInteger(opt.ops) || opt.ops < 1)) throw new Error('--ops 必须是正整数')
  if (opt.timeoutMs !== null && (!Number.isFinite(opt.timeoutMs) || opt.timeoutMs <= 0)) throw new Error('--timeout 必须为正数')
  if (opt.negative && !['wrong-source', 'wrong-article', 'focus-loss'].includes(opt.negative)) throw new Error('--negative 仅支持 wrong-source / wrong-article / focus-loss')
  if (opt.focusPolicy && !['pause', 'abort'].includes(opt.focusPolicy)) throw new Error('--focus-policy 仅支持 pause 或 abort')
  return opt
}

// ---------- 确定性随机（mulberry32） ----------

function mulberry32(seed) {
  let a = (Number(seed) >>> 0) || 1
  return function () {
    a = (a + 0x6D2B79F5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function shuffleWith(rng, list) {
  const arr = list.slice()
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    const t = arr[i]; arr[i] = arr[j]; arr[j] = t
  }
  return arr
}

// P-01 切源序列：按种子在计时源间切换，不出现连续同一源。
function buildSwitchSequence(seed, sourceCodes, count) {
  const rng = mulberry32(seed)
  const out = []
  let pool = []
  while (out.length < count) {
    if (!pool.length) pool = shuffleWith(rng, sourceCodes)
    let pick = pool.shift()
    if (out.length && pick === out[out.length - 1]) {
      if (!pool.length) pool = shuffleWith(rng, sourceCodes)
      let idx = pool.findIndex(c => c !== out[out.length - 1])
      if (idx < 0) idx = 0
      const alt = pool[idx]
      pool[idx] = pick
      pick = alt
    }
    out.push(pick)
  }
  return out
}

// ---------- manifest ----------

function normalizeTitle(s) {
  return String(s == null ? '' : s).replace(/\s+/g, ' ').trim()
}

function loadManifest({ manifestPath, planPath, runDir }) {
  const candidates = []
  if (manifestPath) candidates.push(resolve(manifestPath))
  if (planPath) candidates.push(join(dirname(resolve(planPath)), 'manifest.json'))
  if (runDir) candidates.push(join(resolve(runDir), 'manifest.json'))
  candidates.push(resolve(process.cwd(), 'manifest.json'))
  const found = candidates.find(p => existsSync(p))
  if (!found) {
    throw new Error(`找不到 manifest.json（试过：${candidates.join('、')}）。请把树莓派的 ~/.local/share/syntopica-i0/seed/manifest.json 拷到本机（或用 --manifest 指定路径）`)
  }
  let raw
  try { raw = JSON.parse(readFileSync(found, 'utf8')) } catch (e) { throw new Error(`manifest.json 解析失败（${found}）：${e.message}`) }
  if (!raw || !Array.isArray(raw.timingFeeds) || raw.timingFeeds.length < 2) {
    throw new Error(`manifest.json 缺少 timingFeeds（${found}）`)
  }
  const feeds = raw.timingFeeds.map(f => {
    if (!f || !f.code || !f.title || !Array.isArray(f.articles)) throw new Error(`manifest 计时源条目格式错误：${JSON.stringify(f)?.slice(0, 120)}`)
    const articles = f.articles.map(a => {
      if (!a || !a.title || !a.bodyToken) throw new Error(`manifest 文章条目格式错误：${f.code}`)
      return { k: a.k, title: normalizeTitle(a.title), bodyToken: String(a.bodyToken), tier: a.tier || null }
    })
    return { code: String(f.code), title: normalizeTitle(f.title), articles }
  })
  const byCode = new Map(feeds.map(f => [f.code, f]))
  const byTitle = new Map()
  for (const f of feeds) for (const a of f.articles) {
    if (byTitle.has(a.title)) throw new Error(`manifest 文章标题重复：${a.title}`)
    byTitle.set(a.title, { feedCode: f.code, feedTitle: f.title, article: a })
  }
  for (const f of feeds) {
    for (const a of f.articles) {
      if (a.title.includes(a.bodyToken) || a.title.includes('I0-ART-')) throw new Error(`manifest 正文锚点泄露到标题：${a.bodyToken}`)
    }
  }
  return { path: found, seed: raw.seed ?? null, fixtureBase: raw.fixtureBase ?? null, feeds, byCode, byTitle }
}

function resolveFeed(manifest, ref) {
  if (!ref) throw new Error('缺少源标识')
  if (manifest.byCode.has(ref)) return manifest.byCode.get(ref)
  const hit = manifest.feeds.find(f => f.title === normalizeTitle(ref) || f.title.includes(ref))
  if (hit) return hit
  throw new Error(`manifest 里没有源「${ref}」（可用：${[...manifest.byCode.keys()].join('、')}）`)
}

// ---------- windows plan ----------

function loadWindowsPlan(planPath) {
  const p = resolve(planPath)
  if (!existsSync(p)) throw new Error(`plan 文件不存在：${p}`)
  let plan
  try { plan = JSON.parse(readFileSync(p, 'utf8')) } catch (e) { throw new Error(`plan 解析失败：${e.message}`) }
  if (!plan || typeof plan !== 'object' || !plan.cells || typeof plan.cells !== 'object') throw new Error('plan 缺少 cells 段（A1/A2/B1/B2）')
  for (const key of Object.keys(plan.cells)) {
    if (!CELL_EXPECT[key]) throw new Error(`plan 出现未知格 ${key}（只接受 A1/A2/B1/B2）`)
    const c = plan.cells[key]
    if (!c || !Array.isArray(c.batches) || !c.batches.length) throw new Error(`plan 格 ${key} 缺少 batches`)
    const [action, load] = CELL_EXPECT[key]
    if (c.action !== action || c.load !== load) throw new Error(`plan 格 ${key} 必须是 action=${action} / load=${load}`)
    for (const b of c.batches) {
      if (!b || typeof b.id !== 'string' || !b.id.trim()) throw new Error(`plan 格 ${key} 有批次缺少 id`)
      if (!Number.isInteger(b.opsPerBatch) || b.opsPerBatch < 1) throw new Error(`plan 批次 ${b.id} 的 opsPerBatch 必须为正整数`)
      if (!Number.isFinite(b.seed)) throw new Error(`plan 批次 ${b.id} 缺少 seed`)
      if (b.sources != null && (!Array.isArray(b.sources) || !b.sources.length)) throw new Error(`plan 批次 ${b.id} 的 sources 必须为非空数组`)
    }
  }
  const ids = new Set()
  for (const key of Object.keys(plan.cells)) for (const b of plan.cells[key].batches) {
    if (ids.has(b.id)) throw new Error(`plan 批次 id 重复：${b.id}`)
    ids.add(b.id)
  }
  return plan
}

// ---------- 浏览器探测 ----------

function findBrowser(explicit) {
  if (explicit) {
    if (!existsSync(explicit)) throw new Error(`--browser 指定的浏览器不存在：${explicit}`)
    return explicit
  }
  const candidates = []
  if (process.platform === 'win32') {
    const roots = [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean)
    for (const r of roots) {
      candidates.push(join(r, 'Google', 'Chrome', 'Application', 'chrome.exe'))
      candidates.push(join(r, 'Microsoft', 'Edge', 'Application', 'msedge.exe'))
    }
  } else if (process.platform === 'darwin') {
    candidates.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
    candidates.push('/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge')
    candidates.push('/Applications/Chromium.app/Contents/MacOS/Chromium')
  } else {
    candidates.push(
      '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium',
      '/usr/lib/chromium/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge',
    )
  }
  const hit = candidates.find(c => existsSync(c))
  if (!hit) throw new Error(`未找到 Chrome / Edge（试过：${candidates.join('、')}）。本脚本只支持 Chromium 系浏览器；请安装/更新后用 --browser <路径> 指定，浏览器不支持时报告缺口，不换浏览器代签`)
  return hit
}

// ---------- CDP 客户端 ----------

class CDP {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl)
    this.nextId = 0
    this.pending = new Map()
    this.handlers = new Map()
    this.closed = false
    this.openPromise = new Promise((resolveOpen, rejectOpen) => {
      this.ws.addEventListener('open', () => resolveOpen())
      this.ws.addEventListener('error', () => rejectOpen(new Error('CDP WebSocket 连接失败')))
      this.ws.addEventListener('close', () => {
        this.closed = true
        for (const p of this.pending.values()) p.reject(new Error('CDP 连接已关闭'))
        this.pending.clear()
      })
    })
    this.ws.addEventListener('message', ev => {
      let msg
      try { msg = JSON.parse(ev.data) } catch { return }
      if (msg.id) {
        const p = this.pending.get(msg.id)
        if (!p) return
        this.pending.delete(msg.id)
        if (msg.error) p.reject(new Error(msg.error.message || JSON.stringify(msg.error)))
        else p.resolve(msg.result)
      } else if (msg.method) {
        const hs = this.handlers.get(msg.method)
        if (hs) for (const h of [...hs]) { try { h(msg.params) } catch { /* 事件回调不外抛 */ } }
      }
    })
  }
  async ready() { await this.openPromise }
  send(method, params = {}) {
    if (this.closed) return Promise.reject(new Error('CDP 已关闭'))
    const id = ++this.nextId
    return new Promise((resolveSend, rejectSend) => {
      this.pending.set(id, { resolve: resolveSend, reject: rejectSend })
      this.ws.send(JSON.stringify({ id, method, params }))
    })
  }
  on(method, fn) {
    if (!this.handlers.has(method)) this.handlers.set(method, new Set())
    this.handlers.get(method).add(fn)
    return () => this.handlers.get(method)?.delete(fn)
  }
  close() { try { this.ws.close() } catch { /* ignore */ } }
}

function withTimeout(promise, ms, label) {
  let timer
  return Promise.race([
    promise.finally(() => clearTimeout(timer)),
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`超时：${label}`)), ms) }),
  ])
}

// ---------- 页面内观察器（注入一次，每批刷新后重装） ----------

const OBSERVER_SCRIPT = String.raw`(() => {
  if (window.__i0 && window.__i0.version === 1) return 'ready';
  var norm = function (s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); };
  var textOf = function (el) { return norm(el && el.textContent || ''); };
  var stripArchived = function (s) { return norm(s).replace(/已归档$/, '').trim(); };
  var rectOf = function (el) {
    var r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height, cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
  };
  var inViewport = function (r) {
    return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < window.innerHeight && r.right > 0 && r.left < window.innerWidth;
  };
  var hitTest = function (x, y, container) {
    var el = document.elementFromPoint(x, y);
    return {
      hit: !!el,
      inside: !!(el && container && (container === el || container.contains(el))),
      hitTag: el ? el.tagName : null,
      hitClass: el ? String(el.className || '').slice(0, 80) : null
    };
  };
  function evalSwitch(spec) {
    var panel = document.querySelector('.article-list-panel');
    var headerEl = panel && panel.querySelector('.header-title');
    var header = headerEl ? textOf(headerEl) : null;
    var activeItems = Array.prototype.slice.call(document.querySelectorAll('.feed-item.active'));
    var activeTitles = activeItems.map(function (it) { var b = it.querySelector('.feed-btn'); return textOf(b || it); });
    var activeOk = activeTitles.some(function (t) { return t.indexOf(spec.targetTitle) >= 0; });
    var skeleton = document.querySelectorAll('.list-skeletons[role="status"]').length;
    var alertEl = panel && panel.querySelector('[role="alert"]');
    var rows = Array.prototype.slice.call(document.querySelectorAll('.article-list-panel .article-row'));
    var rowTitles = rows.map(function (r) { var t = r.querySelector('.row-title'); return stripArchived(t ? t.textContent : r.textContent); });
    var rowMatches = rowTitles.some(function (t) {
      return spec.articleTitles.some(function (title) { return t.indexOf(title) >= 0; });
    });
    var identity = header === spec.targetTitle && activeOk;
    var paintedReady = identity && !skeleton && !alertEl && rows.length > 0 && rowMatches;
    // 只在其余条件都满足时才量几何/做 elementFromPoint（避免每帧都强制 layout）
    var firstRowHit = false;
    var hitDetail = null;
    if (paintedReady && rows.length) {
      var rr = rectOf(rows[0]);
      if (inViewport(rr)) { var hh = hitTest(rr.cx, rr.cy, rows[0]); firstRowHit = hh.inside; hitDetail = hh; }
    }
    var ready = paintedReady && firstRowHit;
    var wrongReason = null;
    if (header !== null && header !== spec.targetTitle) wrongReason = 'header-mismatch:' + header;
    else if (activeItems.length === 0) wrongReason = 'no-active-feed';
    else if (!activeOk) wrongReason = 'active-feed-mismatch:' + activeTitles.join('|');
    var rowsWrong = null;
    if (!wrongReason && !skeleton && !alertEl) {
      if (rows.length === 0) rowsWrong = 'empty-rows';
      else if (!rowMatches) rowsWrong = 'rows-other-source';
    }
    return {
      ready: ready, identity: identity, painted: paintedReady, interactive: firstRowHit,
      header: header, activeTitles: activeTitles, rowCount: rows.length, rowMatches: rowMatches,
      skeleton: skeleton, alert: alertEl ? textOf(alertEl) : null,
      wrongReason: wrongReason, rowsWrong: rowsWrong, hitDetail: hitDetail
    };
  }
  function evalOpen(spec) {
    var pane = document.querySelector('.reading-pane-article');
    var loadingState = document.querySelector('.reading-pane-state[role="status"]');
    var alertEl = document.querySelector('.content-panel [role="alert"], .reading-pane-stack [role="alert"]');
    var emptyEl = pane && pane.querySelector('.empty-content');
    var md = pane && pane.querySelector('.article-body .markdown-article');
    var lede = pane && pane.querySelector('.lede');
    var ledeText = lede ? textOf(lede) : '';
    var firstP = md ? (md.querySelector('p') || md) : null;
    var firstText = firstP ? textOf(firstP) : '';
    var tokenInFirstP = !!(spec.bodyToken && firstText.indexOf(spec.bodyToken) >= 0);
    var tokenInLede = !!(spec.bodyToken && ledeText.indexOf(spec.bodyToken) >= 0);
    var identity = tokenInFirstP && !tokenInLede;
    var paintedReady = !!pane && !!md && tokenInFirstP && !tokenInLede && !emptyEl && !loadingState && !alertEl;
    var anchorHit = false;
    var hitDetail = null;
    if (paintedReady && md && firstP) {
      var r = rectOf(firstP);
      if (inViewport(r)) { var h = hitTest(r.cx, r.cy, md); anchorHit = h.inside; hitDetail = h; }
    }
    var ready = paintedReady && anchorHit;
    var wrongReason = null;
    if (pane && !loadingState && !alertEl) {
      if (emptyEl) wrongReason = 'empty-content';
      else if (md && !tokenInFirstP) wrongReason = 'body-token-mismatch';
    }
    return {
      ready: ready, identity: identity, painted: paintedReady, interactive: anchorHit,
      hasPane: !!pane, hasMd: !!md, empty: !!emptyEl, loading: !!loadingState,
      alert: alertEl ? textOf(alertEl) : null, wrongReason: wrongReason,
      hitDetail: hitDetail, hasFirstP: !!firstP
    };
  }
  function startOp(spec, timeoutMs, opts) {
    var o = opts || {};
    var wrongSettleMs = Number(o.wrongSettleMs) || 400;
    var rowSettleMs = Number(o.rowSettleMs) || 2000;
    var noClickMs = Number(o.noClickMs) || 2000;
    var armAt = performance.now();
    return new Promise(function (resolve) {
      var op = { kind: spec.kind, tInput: null, tClick: null, armAt: armAt, pageErrors: [], done: false };
      var frames = 0, obsTotal = 0, obsMax = 0, rafId = 0, focusTimer = 0;
      var wrongSince = null, rowsSince = null, emptySince = null;
      var snapshot = function (c) {
        return {
          identity: !!c.identity, painted: !!c.painted, interactive: !!c.interactive,
          detail: {
            header: c.header === undefined ? null : c.header,
            activeTitles: c.activeTitles || null,
            rowCount: c.rowCount === undefined ? null : c.rowCount,
            rowMatches: c.rowMatches === undefined ? null : c.rowMatches,
            wrongReason: c.wrongReason || c.rowsWrong || null,
            hit: c.hitDetail || null,
            hasPane: c.hasPane === undefined ? null : c.hasPane,
            hasMd: c.hasMd === undefined ? null : c.hasMd,
            empty: c.empty === undefined ? null : c.empty,
            loading: c.loading === undefined ? null : c.loading,
            alert: c.alert || null
          }
        };
      };
      var cleanup = function () {
        op.done = true;
        if (rafId) cancelAnimationFrame(rafId);
        if (focusTimer) clearInterval(focusTimer);
        window.removeEventListener('pointerdown', onPointerDown, true);
        window.removeEventListener('click', onClick, true);
        window.removeEventListener('error', onError, true);
        window.removeEventListener('unhandledrejection', onRejection, true);
      };
      var finish = function (status, extra) {
        if (op.done) return;
        var tEnd = performance.now();
        cleanup();
        var out = {
          status: status, kind: op.kind, tArm: armAt, tInput: op.tInput, tClick: op.tClick,
          tEnd: tEnd, pageErrors: op.pageErrors.slice(0, 3), frames: frames,
          observerMs: obsTotal, observerMaxMs: obsMax
        };
        if (extra) for (var k in extra) out[k] = extra[k];
        resolve(JSON.stringify(out));
      };
      var onPointerDown = function (ev) {
        if (op.tInput === null) { op.tInput = performance.now(); op.inputEventTs = ev.timeStamp; op.inputType = ev.type; }
      };
      var onClick = function () { if (op.tClick === null) op.tClick = performance.now(); };
      var onError = function (ev) { op.pageErrors.push('error: ' + String((ev && ev.message) || 'unknown')); };
      var onRejection = function (ev) {
        var r = ev && ev.reason;
        op.pageErrors.push('unhandledrejection: ' + String((r && r.message) || r || 'unknown'));
      };
      window.addEventListener('pointerdown', onPointerDown, true);
      window.addEventListener('click', onClick, true);
      window.addEventListener('error', onError, true);
      window.addEventListener('unhandledrejection', onRejection, true);
      focusTimer = setInterval(function () {
        if (op.done) return;
        var vis = document.visibilityState;
        var foc = document.hasFocus();
        if (vis !== 'visible' || !foc) {
          finish('cancelled', { focusLost: true, foreground: false, reason: 'focus-lost', detail: { visibilityState: vis, hasFocus: foc } });
        }
      }, 40);
      var tick = function (ts) {
        if (op.done) return;
        rafId = requestAnimationFrame(tick);
        var frameStartPerf = performance.now();
        var c0 = frameStartPerf;
        var check = op.kind === 'switch' ? evalSwitch(spec) : evalOpen(spec);
        var c1 = performance.now();
        frames += 1;
        obsTotal += (c1 - c0);
        if (c1 - c0 > obsMax) obsMax = c1 - c0;
        if (op.tClick === null) {
          if (c1 - armAt >= noClickMs) finish('failure', Object.assign({ reason: 'click-not-observed', foreground: true }, snapshot(check)));
          else if (c1 - armAt >= timeoutMs) finish('timeout', Object.assign({ reason: 'click-not-observed', foreground: true }, snapshot(check)));
          return;
        }
        if (op.pageErrors.length > 0) {
          finish('failure', Object.assign({ reason: 'page-error', error: op.pageErrors[0], foreground: true }, snapshot(check)));
          return;
        }
        if (check.alert) {
          finish('failure', Object.assign({ reason: 'page-alert', error: check.alert, foreground: true }, snapshot(check)));
          return;
        }
        if (check.ready) {
          var markPerf = performance.now();
          performance.mark('i0:tReady');
          finish('ready', Object.assign({ tReady: frameStartPerf, rafTimestamp: ts, markPerf: markPerf, readyCheckMs: c1 - c0, foreground: true }, snapshot(check)));
          return;
        }
        if (check.wrongReason) {
          if (wrongSince === null) wrongSince = c1;
          if (c1 - wrongSince >= wrongSettleMs) {
            finish('wrong', Object.assign({ reason: check.wrongReason, foreground: true }, snapshot(check)));
            return;
          }
        } else wrongSince = null;
        if (check.rowsWrong) {
          if (rowsSince === null) rowsSince = c1;
          if (c1 - rowsSince >= rowSettleMs) {
            finish('wrong', Object.assign({ reason: check.rowsWrong, foreground: true }, snapshot(check)));
            return;
          }
        } else rowsSince = null;
        if (check.empty) {
          if (emptySince === null) emptySince = c1;
          if (c1 - emptySince >= wrongSettleMs) {
            finish('wrong', Object.assign({ reason: 'empty-content', foreground: true }, snapshot(check)));
            return;
          }
        } else emptySince = null;
        if (op.tInput !== null && c1 - op.tInput >= timeoutMs) {
          finish('timeout', Object.assign({ reason: 'timeout', foreground: true }, snapshot(check)));
          return;
        }
      };
      rafId = requestAnimationFrame(tick);
    });
  }
  window.__i0 = { version: 1, evalSwitch: evalSwitch, evalOpen: evalOpen, startOp: startOp };
  return 'installed';
})()`

// ---------- 浏览器 + 页面驱动 ----------

class Runner {
  constructor(cfg) {
    this.cfg = cfg
    this.cdp = null
    this.child = null
    this.exited = false
    this.userDataDir = null
    this.tmpRoot = null
    this.tracer = null
    this.browserInfo = null
    this.clock = null
    this.refreshPeriodMs = null
    this.stopping = false
  }

  log(...args) { console.log(...args) }

  async launch() {
    const { browserPath, headless, viewport, siteUrl, userDataDir } = this.cfg
    this.userDataDir = userDataDir
    this.tmpRoot = this.cfg.tmpRoot || null
    mkdirSync(userDataDir, { recursive: true })
    const args = [
      `--user-data-dir=${userDataDir}`,
      '--remote-debugging-port=0',
      '--remote-debugging-address=127.0.0.1',
      '--remote-allow-origins=*',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--disable-sync',
      '--disable-component-update',
      '--disable-background-networking',
      '--disable-default-apps',
      '--disable-search-engine-choice-screen',
      '--disable-features=Translate,MediaRouter,OptimizationHints,AutofillServerCommunication,InterestFeedContentSuggestions',
      '--metrics-recording-only',
      '--password-store=basic',
      '--use-mock-keychain',
      // 局域网直连：绕过系统/环境变量代理（否则 HTTP_PROXY 会把 127.0.0.1/<pi>:5180 也送去代理）
      '--no-proxy-server',
      `--window-size=${viewport.width},${viewport.height}`,
      '--window-position=60,40',
      '--force-device-scale-factor=1',
      ...(headless ? ['--headless=new', '--ozone-platform=headless',
        // 无头软件渲染（SwiftShader）下首页 3D 场景会把 rAF 拖到 ~6fps，回环演练热不起把 3D API 关掉，
        // 让首页地图走自身静态降级；阅读层（本测量对象）DOM/CSS 不变。Windows 有头实跑不传，保留真实 GPU 渲染。
        '--disable-3d-apis'] : []),
      siteUrl,
    ]
    const childEnv = { ...process.env }
    for (const k of ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'http_proxy', 'https_proxy', 'all_proxy']) delete childEnv[k]
    this.child = spawn(browserPath, args, { stdio: ['ignore', 'ignore', 'pipe'], detached: process.platform !== 'win32', env: childEnv })
    let stderrBuf = ''
    this.child.stderr.on('data', d => { stderrBuf = (stderrBuf + String(d)).slice(-4000) })
    this.child.on('exit', () => { this.exited = true })
    const portFile = join(userDataDir, 'DevToolsActivePort')
    const deadline = Date.now() + 30000
    let port = null
    while (Date.now() < deadline) {
      if (this.exited) throw new Error('浏览器启动后立即退出：' + stderrBuf.slice(-600))
      if (existsSync(portFile)) {
        try {
          const lines = readFileSync(portFile, 'utf8').trim().split('\n')
          if (lines[0] && Number(lines[0]) > 0) { port = Number(lines[0]); break }
        } catch { /* 文件写入中，重试 */ }
      }
      await sleep(150)
    }
    if (!port) throw new Error('等待 DevToolsActivePort 超时（30 秒）' + (stderrBuf ? '：' + stderrBuf.slice(-400) : ''))
    let pageTarget = null
    const tDeadline = Date.now() + 15000
    while (Date.now() < tDeadline) {
      try {
        const res = await fetch(`http://127.0.0.1:${port}/json/list`)
        const list = await res.json()
        pageTarget = list.find(t => t.type === 'page' && typeof t.webSocketDebuggerUrl === 'string')
        if (pageTarget) break
      } catch { /* 重试 */ }
      await sleep(150)
    }
    if (!pageTarget) throw new Error('找不到浏览器页面目标（页面可能未启动）')
    this.cdp = new CDP(pageTarget.webSocketDebuggerUrl)
    await this.cdp.ready()
    await this.cdp.send('Page.enable')
    await this.cdp.send('Runtime.enable')
    await this.cdp.send('Emulation.setDeviceMetricsOverride', {
      width: viewport.width, height: viewport.height, deviceScaleFactor: viewport.deviceScaleFactor, mobile: false,
    })
    if (headless) {
      // 无头 Chromium 的 document.hasFocus() 恒为 false（实测 Chromium 152）。
      // 用 CDP focus 模拟让页面行为与真实前台窗口一致；关掉模拟即可复现失焦路径（见 --negative focus-loss）。
      try {
        await this.cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true })
      } catch (e) {
        throw new Error('无头模式需要 Emulation.setFocusEmulationEnabled，当前浏览器不支持：' + e.message)
      }
    }
    const ver = await this.cdp.send('Browser.getVersion').catch(() => null)
    const ua = (await this.evalJson(`JSON.stringify({ ua: navigator.userAgent, iw: window.innerWidth, ih: window.innerHeight, dpr: window.devicePixelRatio, narrow: window.matchMedia('(max-width: 767.98px)').matches })`)) || {}
    const product = ver?.product || ''
    const um = product.match(/(HeadlessChrome|Chrome|Edg)\/([\d.]+)/)
    const version = um ? um[2] : null
    const isEdge = /Edg\//.test(ua.ua || '') || /Edg\//.test(product)
    const name = args.headless || um?.[1] === 'HeadlessChrome' || /HeadlessChrome/i.test(ua.ua || '')
      ? 'Chromium (headless)'
      : isEdge ? 'Microsoft Edge' : 'Google Chrome'
    this.browserInfo = {
      name,
      version,
      product,
      userAgent: ua.ua || null,
      revision: ver?.revision || null,
      executable: basename(this.cfg.browserPath),
    }
    await this.ensureDesktopViewport(ua)
    this.tracer = new OpTracer(this.cdp)
    this.clock = `browser:${this.cfg.runId}`
  }

  async ensureDesktopViewport(uaSnap) {
    const snap = uaSnap || await this.evalJson(`JSON.stringify({ iw: window.innerWidth, ih: window.innerHeight, dpr: window.devicePixelRatio, narrow: window.matchMedia('(max-width: 767.98px)').matches })`)
    if (snap.narrow || snap.iw < 1024) throw new Error(`视口不是桌面宽度：${snap.iw}x${snap.ih}（narrow=${snap.narrow}）；脚本只接受 ≥768px 的桌面视口`)
    return snap
  }

  async cleanup() {
    let graceful = false
    try {
      if (this.cdp && !this.cdp.closed) {
        await withTimeout(this.cdp.send('Browser.close'), 2000, 'Browser.close').catch(() => {})
        graceful = true
      }
    } catch { /* ignore */ }
    const waitStart = Date.now()
    while (!this.exited && Date.now() - waitStart < 2500) await sleep(100)
    try { this.cdp?.close() } catch { /* ignore */ }
    if (!this.exited && this.child?.pid) {
      // 只杀本次脚本自己拉起的浏览器进程树：POSIX 用自建进程组（detached），Windows 用 taskkill /T。
      if (process.platform === 'win32') {
        try { execFileSync('taskkill', ['/PID', String(this.child.pid), '/T', '/F'], { stdio: 'ignore' }) } catch { /* ignore */ }
      } else {
        try { process.kill(-this.child.pid, 'SIGKILL') } catch { try { this.child.kill('SIGKILL') } catch { /* ignore */ } }
      }
      await sleep(300)
    }
    if (this.tmpRoot && !this.cfg.keepTmp) {
      try { rmSync(this.tmpRoot, { recursive: true, force: true }) } catch { /* ignore */ }
    }
    if (this.cfg.profileCleanup && !this.cfg.keepProfile) {
      try { rmSync(this.cfg.profileCleanup, { recursive: true, force: true }) } catch { /* ignore */ }
    }
  }

  // ---- 通用页面执行 ----

  async evaluateRaw(expression, { awaitPromise = false } = {}) {
    const res = await this.cdp.send('Runtime.evaluate', {
      expression, returnByValue: true, awaitPromise,
    })
    if (res.exceptionDetails) {
      const msg = res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'exception'
      throw new Error('页面脚本执行失败：' + msg)
    }
    return res.result?.value
  }

  async evalJson(expression, opts = {}) {
    const v = await this.evaluateRaw(expression, opts)
    if (typeof v === 'string') {
      try { return JSON.parse(v) } catch { return v }
    }
    return v
  }

  async sleep(ms) { await sleep(ms) }

  async waitUntil(fn, timeoutMs, label, intervalMs = 120) {
    const start = Date.now()
    let last = null
    while (Date.now() - start < timeoutMs) {
      if (this.stopping) throw new Error('已中止')
      try { last = await fn() } catch (e) { last = { ok: false, error: e.message } }
      if (last && last.ok) return last
      await sleep(intervalMs)
    }
    throw new Error(`等待超时（${label}）：last=${JSON.stringify(last)}`)
  }

  async waitFrames(n = 2) {
    await this.evaluateRaw(`new Promise(function (res) {
      var left = ${Number(n)};
      var step = function () { left -= 1; if (left <= 0) res(1); else requestAnimationFrame(step); };
      requestAnimationFrame(step);
    })`, { awaitPromise: true })
  }

  async installObserver() {
    const v = await this.evaluateRaw(OBSERVER_SCRIPT)
    if (v !== 'installed' && v !== 'ready') throw new Error('观察器注入失败：' + v)
  }

  async healthProbe() {
    const origin = new URL(this.cfg.siteUrl).origin
    const t0 = Date.now()
    let res
    try {
      res = await fetch(new URL('/health', origin), { headers: { accept: 'application/json' } })
    } catch (e) {
      throw new Error(`无法访问隔离站点 /health（${origin}）：${e.message}`)
    }
    const bodyText = await res.text()
    const t1 = Date.now()
    let body = null
    try { body = JSON.parse(bodyText) } catch { /* ignore */ }
    if (!res.ok || !body || body.status !== 'ready') {
      throw new Error(`隔离站点 /health 未就绪：HTTP ${res.status} body=${bodyText.slice(0, 200)}`)
    }
    const dateHeader = res.headers.get('date')
    const serverMs = dateHeader ? Date.parse(dateHeader) : NaN
    const mid = (t0 + t1) / 2
    // Date 头精度为 1 秒；取该秒中点为估计值，误差上限 ±500ms。仅作批头参考，不参与跨机计时。
    const estimate = Number.isFinite(serverMs) ? Math.round(serverMs + 500 - mid) : null
    return {
      httpStatus: res.status,
      dateHeader: dateHeader || null,
      localRequestStart: t0,
      localResponseEnd: t1,
      piClockOffsetEstimateMs: estimate,
      note: '用 /health 响应 Date 头（1 秒精度）与该请求本地中点估算；只做批头参考，不用于跨机时间相减',
    }
  }

  async measureRefreshPeriod() {
    const arr = await this.evalJson(`new Promise(function (res) {
      var a = [];
      var t = function (ts) { a.push(ts); if (a.length < 61) requestAnimationFrame(t); else res(JSON.stringify(a)); };
      requestAnimationFrame(t);
    })`, { awaitPromise: true })
    if (!Array.isArray(arr) || arr.length < 10) throw new Error('无法测量刷新周期')
    const deltas = arr.slice(1).map((v, i) => v - arr[i]).filter(Number.isFinite).sort((a, b) => a - b)
    if (!deltas.length) throw new Error('无法测量刷新周期')
    const median = deltas[Math.floor(deltas.length / 2)]
    return {
      medianMs: +median.toFixed(3),
      minMs: +deltas[0].toFixed(3),
      maxMs: +deltas[deltas.length - 1].toFixed(3),
      samples: deltas.length,
    }
  }

  async navigateSite() {
    const r = await this.cdp.send('Page.navigate', { url: this.cfg.siteUrl })
    if (r && r.errorText) throw new Error(`导航失败：${r.errorText}`)
  }

  async waitAppReady(timeoutMs = 90000) {
    const expr = `(() => {
      var btn = document.querySelector('[data-home-target="articles"]');
      if (!btn) return JSON.stringify({ ok: false, why: 'no-home-button' });
      var r = btn.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) return JSON.stringify({ ok: false, why: 'button-hidden', w: r.width, h: r.height });
      var cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      var el = document.elementFromPoint(cx, cy);
      var hit = !!(el && (el === btn || btn.contains(el) || el.closest('[data-home-target="articles"]') === btn));
      var narrow = window.matchMedia('(max-width: 767.98px)').matches;
      return JSON.stringify({ ok: hit && !narrow && window.innerWidth >= 1024, why: narrow ? 'narrow-viewport' : (hit ? null : 'blocked'), iw: window.innerWidth, ih: window.innerHeight });
    })()`
    const snap = await this.waitUntil(async () => await this.evalJson(expr), timeoutMs, '应用首页就绪')
    return snap
  }

  locateExpr({ selector, textSelector = null, text = '', mode = 'includes', scroll = false, nth = null }) {
    const sel = JSON.stringify(selector)
    const tsel = JSON.stringify(textSelector)
    const exp = JSON.stringify(text)
    const md = JSON.stringify(mode)
    const n = nth === null ? 'null' : String(nth)
    const scrollLine = scroll ? 'target.scrollIntoView({ block: "center", inline: "nearest" });' : ''
    return `(() => {
      var norm = function (s) { return String(s == null ? '' : s).replace(/\\s+/g, ' ').trim(); };
      var strip = function (s) { return norm(s).replace(/已归档$/, '').trim(); };
      var nodes = Array.prototype.slice.call(document.querySelectorAll(${sel}));
      var exp = ${exp};
      var mode = ${md};
      var nth = ${n};
      var textOf = function (node) {
        var t = ${tsel} ? node.querySelector(${tsel}) : node;
        return strip((t || node).textContent);
      };
      var match = function (t) { return mode === 'exact' ? t === exp : mode === 'startsWith' ? t.indexOf(exp) === 0 : t.indexOf(exp) >= 0; };
      var target = nth !== null ? nodes[nth] : nodes.find(function (node) { return !exp || match(textOf(node)); });
      if (!target) return JSON.stringify({ found: false, count: nodes.length });
      ${scrollLine}
      var r = target.getBoundingClientRect();
      var cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      var el = document.elementFromPoint(cx, cy);
      var hit = !!(el && (el === target || target.contains(el) || el.contains(target)));
      return JSON.stringify({
        found: true, count: nodes.length, cx: cx, cy: cy,
        rect: { left: r.left, top: r.top, width: r.width, height: r.height },
        inView: r.bottom > 0 && r.top < window.innerHeight && r.right > 0 && r.left < window.innerWidth,
        hit: hit, hitTag: el ? el.tagName : null, hitClass: el ? String(el.className || '').slice(0, 80) : null,
        text: textOf(target).slice(0, 160)
      });
    })()`
  }

  async locateClickable(opts) {
    const first = await this.evalJson(this.locateExpr({ ...opts, scroll: true }))
    if (!first || !first.found) return first || { found: false }
    await this.waitFrames(2)
    return this.evalJson(this.locateExpr({ ...opts, scroll: false }))
  }

  async dispatchClick(x, y) {
    await this.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })
    await this.cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 })
    await this.cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 })
  }

  async clickLocated(loc, label) {
    if (!loc || !loc.found) throw new Error(`找不到元素：${label}`)
    if (!loc.hit) throw new Error(`元素被遮挡或不可点：${label}（hit=${loc.hitTag}.${loc.hitClass}）`)
    await this.dispatchClick(loc.cx, loc.cy)
  }

  // ---- 单次操作测量 ----

  async performOp({ spec, x, y, timeoutMs, timingOpts, tracerWaitFrames = 2 }) {
    // 计时前先核前台：失焦/最小化时直接记 cancelled（不点击、不开始计时）
    const fg = await this.evalJson(`JSON.stringify({ focus: document.hasFocus(), vis: document.visibilityState, now: performance.now() })`).catch(() => ({ focus: false, vis: 'unknown', now: null }))
    if (!fg.focus || fg.vis !== 'visible') {
      const now = Number.isFinite(fg.now) ? fg.now : (await this.evalJson(`JSON.stringify({ now: performance.now() })`).then(v => v.now).catch(() => 0))
      return {
        result: {
          status: 'cancelled', kind: spec.kind, tArm: now, tInput: null, tClick: null, tEnd: now,
          foreground: false, focusLost: true, reason: 'focus-lost-before-input',
          detail: { visibilityState: fg.vis, hasFocus: fg.focus },
          identity: false, painted: false, interactive: false, frames: 0, observerMs: 0, observerMaxMs: 0,
        },
        traceInfo: { ok: true, events: [], dataLoss: false, error: null },
        traceControlMs: 0,
      }
    }
    const perfStart = Number.isFinite(fg.now) ? fg.now : 0
    await this.evaluateRaw(`performance.clearMarks('i0:tReady'); 1`)
    let traceStartMs = 0
    let traceEndMs = 0
    let traceInfo = { ok: false, events: [], dataLoss: true, error: null }
    let traced = false
    try {
      const s0 = Date.now()
      await this.tracer.start()
      traceStartMs = Date.now() - s0
      traced = true
    } catch (e) {
      traceInfo.error = e.message
    }
    const to = timingOpts
      ? { wrongSettleMs: timingOpts.wrongSettleMs, rowSettleMs: timingOpts.rowSettleMs ?? timingOpts.rowIdentitySettleMs }
      : {}
    const opPromise = this.evalJson(
      `window.__i0.startOp(${JSON.stringify(spec)}, ${Number(timeoutMs)}, ${JSON.stringify(to)})`,
      { awaitPromise: true },
    )
    await sleep(12) // 让页面观察器完成 arm（在计时窗口外）
    await this.dispatchClick(x, y)
    let result
    try {
      result = await withTimeout(opPromise, timeoutMs + 8000, '操作等待')
    } catch (e) {
      result = {
        status: 'failure', kind: spec.kind, tArm: perfStart, tInput: null, tClick: null, tEnd: perfStart,
        pageErrors: [e.message], frames: 0, observerMs: 0, observerMaxMs: 0,
        reason: 'op-timeout-or-eval-error', error: e.message, foreground: true,
        identity: false, painted: false, interactive: false,
      }
    }
    if (result && result.status === 'ready') {
      try { await this.waitFrames(tracerWaitFrames) } catch { /* ignore */ }
    }
    if (traced) {
      const s1 = Date.now()
      try {
        traceInfo = await this.tracer.stop()
      } catch (e) {
        traceInfo = { ok: false, events: [], dataLoss: true, error: e.message }
      }
      traceEndMs = Date.now() - s1
    }
    const traceControlMs = traceStartMs + traceEndMs
    return { result, traceInfo, traceControlMs, traceStartMs, traceEndMs }
  }
}

// ---------- Tracing ----------

class OpTracer {
  constructor(cdp) {
    this.cdp = cdp
    this.events = []
    this.collecting = false
    this.completeResolve = null
    this.dataLoss = false
    this.error = null
    this.offData = cdp.on('Tracing.dataCollected', params => {
      if (!this.collecting) return
      const val = params?.value || []
      for (const e of val) {
        if (e && WANTED_TRACE_EVENTS.has(e.name)) {
          this.events.push({ name: e.name, ph: e.ph, ts: e.ts, dur: e.dur, cat: e.cat })
        }
      }
    })
    this.offComplete = cdp.on('Tracing.tracingComplete', params => {
      this.dataLoss = !!params?.dataLossOccurred
      if (this.completeResolve) { const r = this.completeResolve; this.completeResolve = null; r() }
    })
  }
  async start() {
    this.events = []
    this.dataLoss = false
    this.error = null
    this.collecting = true
    this.completePromise = new Promise(res => { this.completeResolve = res })
    await this.cdp.send('Tracing.start', { categories: TRACE_CATEGORIES, transferMode: 'ReportEvents' })
  }
  async stop() {
    try {
      await this.cdp.send('Tracing.end')
    } catch (e) {
      this.collecting = false
      return { ok: false, events: [], dataLoss: true, error: e.message }
    }
    await Promise.race([this.completePromise, sleep(4000)])
    this.collecting = false
    return { ok: !this.error, events: this.events.slice(), dataLoss: this.dataLoss, error: this.error }
  }
}

function isFramePresentEvent(e) {
  if (!FRAME_PRESENT_NAMES.has(e.name)) return false
  if (e.name === 'PipelineReporter') return e.ph === 'e'
  if (e.name === 'Commit') return e.ph === 'e' || e.ph === 'X' || e.ph === 'I'
  // DrawFrame：instant / complete
  return e.ph === 'X' || e.ph === 'I' || e.ph === 'R' || e.ph === 'e'
}

function analyzePresentation({ traceInfo, tReady, rafTs, markPerf, refreshPeriodMs }) {
  const events = traceInfo?.events || []
  const markEv = events.find(e => e.name === 'i0:tReady')
  let offsetMs = null
  let alignment = 'none'
  if (markEv && Number.isFinite(markPerf)) {
    offsetMs = markEv.ts / 1000 - markPerf
    alignment = 'blink.user_timing'
  }
  const toPerf = ts => (offsetMs === null ? null : ts / 1000 - offsetMs)
  // tReady 是就绪帧渲染工作起点（rAF 回调执行时刻，performance.now()）；下界取 markPerf（就绪判定完成时刻），
  // 因为 rAF 回调之后才会做本帧的样式/布局/绘制/提交——早于此的帧事件（同帧并发的上帧 DrawFrame 等）不属于本次内容。
  // （rAF 回调的时间戳参数另存 rafTimestampMs：无头树莓派上它可能早于回调执行 10～17ms。）
  const lowerBound = Number.isFinite(markPerf) ? markPerf - 0.05 : tReady - 0.05
  const candidates = []
  for (const e of events) {
    if (!isFramePresentEvent(e)) continue
    const tsPerf = toPerf(e.ts)
    if (tsPerf === null) continue
    if (tsPerf >= lowerBound) candidates.push({ name: e.name, ph: e.ph, tsPerf: +tsPerf.toFixed(3), tsRaw: e.ts })
  }
  candidates.sort((a, b) => a.tsPerf - b.tsPerf)
  // 同一 ts 去重
  const dedup = []
  for (const c of candidates) {
    if (!dedup.length || Math.abs(dedup[dedup.length - 1].tsPerf - c.tsPerf) > 0.001) dedup.push(c)
  }
  const first = dedup[0] || null
  const calibError = first ? +(first.tsPerf - tReady).toFixed(3) : null
  const calibrated = calibError !== null && !traceInfo.dataLoss && Math.abs(calibError) <= refreshPeriodMs
  return {
    tPresented: first ? first.tsPerf : null,
    calibError,
    calibrated,
    paintEvidence: {
      frameEvent: first ? first.name : null,
      framePhase: first ? first.ph : null,
      frameTsMs: first ? first.tsPerf : null,
      readyFrameStartMs: +Number(tReady).toFixed(3),
      rafTimestampMs: Number.isFinite(rafTs) ? +Number(rafTs).toFixed(3) : null,
      readyCallbackPerfMs: Number.isFinite(markPerf) ? +markPerf.toFixed(3) : null,
      alignment,
      markFound: !!markEv,
      dataLoss: !!traceInfo.dataLoss,
      traceError: traceInfo.error || null,
      candidateCount: dedup.length,
      topCandidates: dedup.slice(0, 3),
      traceEvents: events.length,
      refreshPeriodMs,
    },
  }
}

// ---------- 页面准备（每批刷新后） ----------

async function preparePage(runner, { manifest, category }) {
  await runner.navigateSite()
  await runner.waitAppReady(90000)
  await runner.installObserver()
  const vp = await runner.evalJson(`JSON.stringify({ iw: window.innerWidth, ih: window.innerHeight, dpr: window.devicePixelRatio, narrow: window.matchMedia('(max-width: 767.98px)').matches })`)
  if (vp.narrow || vp.iw < 1024) throw new Error(`视口不是桌面三栏：${vp.iw}x${vp.ih} narrow=${vp.narrow}`)
  // 1) 点击首页「文章」按钮 → 打开 embedded 阅读层
  const openLoc = await runner.locateClickable({ selector: '[data-home-target="articles"]', text: '', mode: 'includes' })
  await runner.clickLocated(openLoc, '首页「文章」按钮')
  await runner.waitUntil(async () => {
    const r = await runner.evalJson(`JSON.stringify({ ok: !!document.querySelector('.article-list-panel .header-title'), hasPanel: !!document.querySelector('.article-list-panel') })`)
    return r
  }, 30000, '阅读层打开')
  // 先等打开阅读层时的初始列表（全部文章）落稳，避免和随后点分类的请求竞态
  await runner.waitUntil(async () => {
    try {
      const r = await runner.evalJson(`(() => {
        var norm = function (s) { return String(s == null ? '' : s).replace(/\\s+/g, ' ').trim(); };
        var header = document.querySelector('.article-list-panel .header-title');
        var headerText = header ? norm(header.textContent) : null;
        var skeleton = document.querySelectorAll('.list-skeletons[role="status"]').length;
        var rows = document.querySelectorAll('.article-list-panel .article-row').length;
        return JSON.stringify({ ok: headerText === '全部文章' && skeleton === 0 && rows > 0, header: headerText, skeleton: skeleton, rows: rows });
      })()`)
      return r
    } catch (e) { return { ok: false, error: e.message } }
  }, 30000, '阅读层初始列表就绪（全部文章）')
  // 2) 等分类按钮出现并点击 I0-BENCH（embedded 阅读层必须先选分类才渲染源列表）
  const catLoc = await runner.waitUntil(async () => {
    const loc = await runner.locateClickable({ selector: '.category-btn', text: category, mode: 'startsWith' })
    if (!loc.found) return { ok: false, found: false, loc }
    if (!loc.hit || !loc.inView) return { ok: false, found: true, loc }
    return { ok: true, loc }
  }, 30000, `分类按钮「${category}」`)
  await runner.clickLocated(catLoc.loc, `分类「${category}」`)
  // 3) 等六个计时源源按钮全部渲染出来，并等分类首屏列表加载完成（避免和首次切源的请求竞态）
  const feedTitles = manifest.feeds.map(f => f.title)
  await runner.waitUntil(async () => {
    const r = await runner.evalJson(`(() => {
      var norm = function (s) { return String(s == null ? '' : s).replace(/\\s+/g, ' ').trim(); };
      var titles = ${JSON.stringify(feedTitles)};
      var btns = Array.prototype.slice.call(document.querySelectorAll('.feeds-list .feed-item .feed-btn')).map(function (b) { return norm(b.textContent); });
      var missing = titles.filter(function (t) { return !btns.some(function (b) { return b.indexOf(t) >= 0; }); });
      var header = document.querySelector('.article-list-panel .header-title');
      var headerText = header ? norm(header.textContent) : null;
      var skeleton = document.querySelectorAll('.list-skeletons[role="status"]').length;
      var rows = document.querySelectorAll('.article-list-panel .article-row').length;
      return JSON.stringify({ ok: missing.length === 0 && headerText === ${JSON.stringify(category)} && skeleton === 0 && rows > 0, btns: btns.length, missing: missing, header: headerText, skeleton: skeleton, rows: rows });
    })()`)
    return r
  }, 30000, `分类「${category}」的源列表与首屏列表就绪`)
}

// 等某源列表就绪（不做 wrong 判定，用于批次准备）
async function waitSwitchReady(runner, { feed, timeoutMs, wrongSettleMs, rowSettleMs }) {
  const spec = {
    kind: 'switch',
    targetTitle: feed.title,
    targetCode: feed.code,
    articleTitles: feed.articles.map(a => a.title),
    wrongSettleMs, rowSettleMs,
  }
  const start = Date.now()
  let last = null
  while (Date.now() - start < timeoutMs) {
    if (runner.stopping) throw new Error('已中止')
    try {
      last = await runner.evalJson(`JSON.stringify(window.__i0.evalSwitch(${JSON.stringify(spec)}))`)
      if (last && last.ready) return last
    } catch (e) { last = { error: e.message } }
    await sleep(120)
  }
  throw new Error(`准备阶段等待源「${feed.title}」列表就绪超时：${JSON.stringify(last)}`)
}

async function selectFeedForSetup(runner, { feed, timeoutMs, wrongSettleMs, rowSettleMs }) {
  const loc = await runner.locateClickable({ selector: '.feeds-list .feed-item .feed-btn', text: feed.title, mode: 'includes' })
  await runner.clickLocated(loc, `源「${feed.title}」`)
  await waitSwitchReady(runner, { feed, timeoutMs, wrongSettleMs, rowSettleMs })
}

// ---------- 记录构造与校验 ----------

function buildWebRecord({ meta, opNo, action, load, result, pres, cold, extra }) {
  const tInput = Number.isFinite(result.tInput) ? result.tInput : null
  const tArm = Number.isFinite(result.tArm) ? result.tArm : 0
  const start = tInput !== null ? tInput : tArm
  let end
  if (result.status === 'ready') {
    end = pres.tPresented !== null ? pres.tPresented : result.tReady
  } else {
    end = Number.isFinite(result.tEnd) ? result.tEnd : start
  }
  if (!Number.isFinite(end)) end = start
  if (end < start) end = start
  const outcome = result.status === 'ready' ? 'correct'
    : result.status === 'wrong' ? 'wrong'
      : result.status === 'timeout' ? 'timeout'
        : result.status === 'cancelled' ? 'cancelled' : 'failure'
  const identity = result.status === 'ready' ? !!result.identity : !!result.identity
  const painted = result.status === 'ready' ? !!result.painted : !!result.painted
  const interactive = result.status === 'ready' ? !!result.interactive : !!result.interactive
  const errorMs = pres.calibError !== null && pres.calibError !== undefined ? pres.calibError : 0
  const rec = {
    schemaVersion: 1,
    environment: meta.environment,
    source: meta.source,
    batch: meta.batch,
    op: String(opNo),
    action,
    load,
    clock: meta.clock,
    endClock: meta.clock,
    start: +start.toFixed(3),
    end: +end.toFixed(3),
    tStart: +start.toFixed(3),
    tEnd: +end.toFixed(3),
    tInput: tInput === null ? null : +tInput.toFixed(3),
    tReady: Number.isFinite(result.tReady) ? +result.tReady.toFixed(3) : null,
    tPresented: pres.tPresented === null ? null : +pres.tPresented.toFixed(3),
    calibError: pres.calibError,
    errorMs,
    calibrated: !!pres.calibrated,
    foreground: result.foreground !== false,
    identity,
    painted,
    interactive,
    outcome,
    paintEvidence: pres.paintEvidence,
    observerMs: +(result.observerMs || 0).toFixed(3),
    observerMaxMs: +(result.observerMaxMs || 0).toFixed(3),
    observerMeanMs: +(((result.observerMs || 0) / Math.max(1, result.frames || 1))).toFixed(3),
    observerReadyMs: Number.isFinite(result.readyCheckMs) ? +result.readyCheckMs.toFixed(3) : null,
    frames: result.frames || 0,
    ...(cold ? { cold: true } : {}),
    ...(result.focusLost ? { focusLost: true } : {}),
    ...(result.reason ? { reason: result.reason } : {}),
    ...(result.error ? { error: result.error } : {}),
    detail: result.detail || null,
    ...(extra || {}),
  }
  const check = validate('web', rec)
  if (check.errors.length || check.missing.length) {
    throw new Error(`web 记录自检失败（batch=${rec.batch} op=${rec.op}）：missing=${check.missing.join(',')} errors=${check.errors.join('；')}\n${JSON.stringify(rec)}`)
  }
  return rec
}

function writeBatchesHeader(runDir, header) {
  const webDir = join(runDir, 'web')
  mkdirSync(webDir, { recursive: true })
  header.updatedAt = new Date().toISOString()
  const path = join(webDir, '_batches.json')
  const tmp = path + '.tmp'
  writeFileSync(tmp, JSON.stringify(header, null, 2))
  renameSync(tmp, path)
}

function appendWebRecord(runDir, batchId, rec) {
  const webDir = join(runDir, 'web')
  mkdirSync(webDir, { recursive: true })
  appendFileSync(join(webDir, `${batchId}.jsonl`), JSON.stringify(rec) + '\n')
}

function summarizeCalib(records) {
  const vals = records.map(r => r.calibError).filter(v => Number.isFinite(v))
  if (!vals.length) return { n: 0, minMs: null, maxMs: null, meanMs: null, maxAbsMs: null, allCalibrated: false }
  const min = Math.min(...vals), max = Math.max(...vals)
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length
  return {
    n: vals.length,
    minMs: +min.toFixed(3),
    maxMs: +max.toFixed(3),
    meanMs: +mean.toFixed(3),
    maxAbsMs: +Math.max(Math.abs(min), Math.abs(max)).toFixed(3),
    allCalibrated: records.every(r => r.outcome !== 'correct' || r.calibrated === true),
  }
}

// ---------- 具体动作 ----------

function switchSpec(feed, timing) {
  return {
    kind: 'switch',
    targetTitle: feed.title,
    targetCode: feed.code,
    articleTitles: feed.articles.map(a => a.title),
    wrongSettleMs: timing.wrongSettleMs,
    rowSettleMs: timing.rowIdentitySettleMs,
  }
}

function openSpec(article, timing) {
  return {
    kind: 'open',
    bodyToken: article.bodyToken,
    expectedTitle: article.title,
    wrongSettleMs: timing.wrongSettleMs,
  }
}

async function doSwitchOp(runner, args) {
  const { manifest, feed, meta, opNo, timing, cold, override } = args
  const targetFeed = override?.expectedFeed || feed
  const spec = switchSpec(override?.bogusTitle ? { ...targetFeed, title: override.bogusTitle, articleTitles: [] } : targetFeed, timing)
  const loc = await runner.locateClickable({
    selector: '.feeds-list .feed-item .feed-btn',
    text: override?.clickFeedTitle || targetFeed.title,
    mode: 'includes',
  })
  if (!loc || !loc.found) {
    return await recordWithoutClick(runner, { meta, opNo, action: 'switch', load: meta.load, timing, reason: 'feed-button-not-found', cold })
  }
  if (!loc.hit || !loc.inView) {
    return await recordWithoutClick(runner, { meta, opNo, action: 'switch', load: meta.load, timing, reason: 'feed-button-blocked', cold, detail: { hit: loc.hit, inView: loc.inView, hitTag: loc.hitTag, hitClass: loc.hitClass } })
  }
  const op = await runner.performOp({ spec, x: loc.cx, y: loc.cy, timeoutMs: timing.timeoutMs, timingOpts: timing })
  let pres
  if (op.result.status === 'ready') {
    pres = analyzePresentation({ traceInfo: op.traceInfo, tReady: op.result.tReady, rafTs: op.result.rafTimestamp, markPerf: op.result.markPerf, refreshPeriodMs: runner.refreshPeriodMs })
  } else {
    pres = {
      tPresented: null, calibError: null, calibrated: false,
      paintEvidence: { frameEvent: null, framePhase: null, frameTsMs: null, alignment: 'not-needed', markFound: false, dataLoss: !!op.traceInfo?.dataLoss, traceError: op.traceInfo?.error || null, candidateCount: 0, topCandidates: [], traceEvents: op.traceInfo?.events?.length || 0, refreshPeriodMs: runner.refreshPeriodMs },
    }
  }
  const rec = buildWebRecord({
    meta, opNo, action: 'switch', load: meta.load, result: op.result, pres, cold,
    extra: { traceControlMs: op.traceControlMs, expectedSource: override?.bogusTitle ? override.bogusTitle : targetFeed.code },
  })
  return rec
}

async function doOpenOp(runner, args) {
  const { manifest, feed, rng, meta, opNo, timing, cold, override } = args
  // 1) 读当前已渲染的虚拟列表行（DOM 行数 ≠ 总数，只看已渲染行）
  const rendered = await runner.evalJson(`(() => {
    var norm = function (s) { return String(s == null ? '' : s).replace(/\\s+/g, ' ').trim(); };
    var strip = function (s) { return norm(s).replace(/已归档$/, '').trim(); };
    var rows = Array.prototype.slice.call(document.querySelectorAll('.article-list-panel .article-row'));
    return JSON.stringify(rows.map(function (r) { var t = r.querySelector('.row-title'); return strip(t ? t.textContent : r.textContent); }));
  })()`)
  if (!Array.isArray(rendered) || !rendered.length) {
    return await recordWithoutClick(runner, { meta, opNo, action: 'open', load: meta.load, timing, reason: 'no-rendered-rows', cold })
  }
  const pickIdx = Math.floor(rng() * rendered.length)
  const rowTitle = override?.expectBogusToken ? rendered[pickIdx] : rendered[pickIdx]
  const mapped = override?.expectBogusToken ? { feedCode: feed.code, feedTitle: feed.title, article: { title: rowTitle, bodyToken: override.expectBogusToken } } : manifest.byTitle.get(rowTitle)
  // 2) 把选中行滚到可视区并测量可点击中心
  const loc = await runner.locateClickable({
    selector: '.article-list-panel .article-row',
    textSelector: '.row-title',
    text: rowTitle,
    mode: 'exact',
  })
  if (!loc || !loc.found) {
    return await recordWithoutClick(runner, { meta, opNo, action: 'open', load: meta.load, timing, reason: 'picked-row-not-locatable', cold, detail: { rowTitle } })
  }
  if (!mapped) {
    // 已渲染行不属于当前源（例如晚到的旧源响应覆盖了列表）→ 身份错误，记 wrong（仍执行点击以保留真实交互？不点也算 wrong）
    return await recordWithoutClick(runner, { meta, opNo, action: 'open', load: meta.load, timing, reason: 'row-not-in-manifest', cold, outcome: 'wrong', detail: { rowTitle } })
  }
  if (!loc.hit || !loc.inView) {
    return await recordWithoutClick(runner, { meta, opNo, action: 'open', load: meta.load, timing, reason: 'row-blocked', cold, detail: { rowTitle, hit: loc.hit, inView: loc.inView, hitTag: loc.hitTag, hitClass: loc.hitClass } })
  }
  const article = mapped.article
  const spec = openSpec(article, timing)
  const op = await runner.performOp({ spec, x: loc.cx, y: loc.cy, timeoutMs: timing.timeoutMs, timingOpts: timing })
  let pres
  if (op.result.status === 'ready') {
    pres = analyzePresentation({ traceInfo: op.traceInfo, tReady: op.result.tReady, rafTs: op.result.rafTimestamp, markPerf: op.result.markPerf, refreshPeriodMs: runner.refreshPeriodMs })
  } else {
    pres = {
      tPresented: null, calibError: null, calibrated: false,
      paintEvidence: { frameEvent: null, framePhase: null, frameTsMs: null, alignment: 'not-needed', markFound: false, dataLoss: !!op.traceInfo?.dataLoss, traceError: op.traceInfo?.error || null, candidateCount: 0, topCandidates: [], traceEvents: op.traceInfo?.events?.length || 0, refreshPeriodMs: runner.refreshPeriodMs },
    }
  }
  const rec = buildWebRecord({
    meta, opNo, action: 'open', load: meta.load, result: op.result, pres, cold,
    extra: {
      traceControlMs: op.traceControlMs,
      articleTitle: article.title,
      articleToken: article.bodyToken,
    },
  })
  return rec
}

async function recordWithoutClick(runner, { meta, opNo, action, load, timing, reason, cold, outcome = 'failure', detail = null }) {
  const now = await runner.evalJson(`JSON.stringify({ now: performance.now() })`).then(v => v.now).catch(() => 0)
  const result = {
    status: outcome === 'wrong' ? 'wrong' : 'failure',
    tArm: now, tInput: null, tClick: null, tEnd: now,
    identity: false, painted: false, interactive: false, foreground: true,
    reason, detail, frames: 0, observerMs: 0, observerMaxMs: 0,
  }
  const pres = {
    tPresented: null, calibError: null, calibrated: false,
    paintEvidence: { frameEvent: null, framePhase: null, frameTsMs: null, alignment: 'not-needed', markFound: false, dataLoss: false, traceError: null, candidateCount: 0, topCandidates: [], traceEvents: 0, refreshPeriodMs: runner.refreshPeriodMs },
  }
  return buildWebRecord({ meta, opNo, action, load, result, pres, cold })
}

// ---------- 批头元数据 ----------

function makeBatchMeta({ args, plan, cellKey, cell, batch, manifest, source, clock, environment, feedForOpen }) {
  return {
    batch: batch.id,
    cell: cellKey,
    action: cell.action,
    load: cell.load,
    seed: batch.seed,
    opsPerBatch: args.ops !== null && args.ops !== undefined ? args.ops : batch.opsPerBatch,
    source,
    clock,
    environment,
    feedForOpen: feedForOpen || null,
    manifestSeed: manifest.seed,
  }
}

// ---------- 校准（正式批次前只做切源，不写库） ----------

async function runCalibration(runner, { manifest, plan, timing, timeoutMs }) {
  const feedCodes = (plan?.cells?.A1?.sources || plan?.cells?.A1?.batches?.[0]?.sources || manifest.feeds.map(f => f.code))
  const feeds = [resolveFeed(manifest, feedCodes[0]), resolveFeed(manifest, feedCodes[1] || feedCodes[0])]
  await preparePage(runner, { manifest, category: timing.category })
  const ops = []
  for (let i = 0; i < feeds.length; i++) {
    const feed = feeds[i]
    const loc = await runner.locateClickable({ selector: '.feeds-list .feed-item .feed-btn', text: feed.title, mode: 'includes' })
    if (!loc.found || !loc.hit) throw new Error(`校准准备失败：找不到可点击的源按钮「${feed.title}」`)
    const spec = switchSpec(feed, timing)
    const op = await runner.performOp({ spec, x: loc.cx, y: loc.cy, timeoutMs, timingOpts: timing })
    let pres
    if (op.result.status === 'ready') {
      pres = analyzePresentation({ traceInfo: op.traceInfo, tReady: op.result.tReady, rafTs: op.result.rafTimestamp, markPerf: op.result.markPerf, refreshPeriodMs: runner.refreshPeriodMs })
    } else {
      pres = { tPresented: null, calibError: null, calibrated: false, paintEvidence: { frameEvent: null, framePhase: null, frameTsMs: null, alignment: 'none', markFound: false, dataLoss: !!op.traceInfo?.dataLoss, traceError: op.traceInfo?.error || null, candidateCount: 0, topCandidates: [], traceEvents: op.traceInfo?.events?.length || 0, refreshPeriodMs: runner.refreshPeriodMs } }
    }
    ops.push({ kind: 'switch', target: feed.code, status: op.result.status, tInput: op.result.tInput, tReady: op.result.tReady ?? null, tPresented: pres.tPresented, calibError: pres.calibError, calibrated: pres.calibrated, paintEvidence: pres.paintEvidence, identity: !!op.result.identity, painted: !!op.result.painted, interactive: !!op.result.interactive, observerMs: op.result.observerMs, observerMaxMs: op.result.observerMaxMs, observerMeanMs: +(((op.result.observerMs || 0) / Math.max(1, op.result.frames || 1))).toFixed(3), readyCheckMs: Number.isFinite(op.result.readyCheckMs) ? +op.result.readyCheckMs.toFixed(3) : null, frames: op.result.frames, traceControlMs: op.traceControlMs, reason: op.result.reason || null, detail: op.result.detail || null })
  }
  const allCorrect = ops.every(o => o.status === 'ready')
  const allCalib = ops.every(o => o.status === 'ready' && o.calibrated && Math.abs(o.calibError) <= runner.refreshPeriodMs)
  const allForeground = true
  const obsMeanMax = Math.max(...ops.map(o => o.observerMeanMs || 0), 0)
  const obsReadyMax = Math.max(...ops.map(o => o.readyCheckMs ?? o.observerMaxMs ?? 0), 0)
  const obsFrameMax = Math.max(...ops.map(o => o.observerMaxMs || 0), 0)
  const traceMax = Math.max(...ops.map(o => o.traceControlMs || 0), 0)
  const budget = timing.observerBudget || DEFAULTS.observerBudget
  const budgetOk = obsMeanMax <= budget.inPageCheckMsMax && traceMax <= budget.traceControlMsMax
  const maxAbsCalib = Math.max(...ops.map(o => Number.isFinite(o.calibError) ? Math.abs(o.calibError) : Infinity))
  const ok = allCorrect && allCalib && allForeground && budgetOk
  return {
    ok, allCorrect, allCalib, budgetOk, refreshPeriodMs: runner.refreshPeriodMs,
    maxAbsCalibErrorMs: Number.isFinite(maxAbsCalib) ? +maxAbsCalib.toFixed(3) : null,
    observer: { maxMeanCheckMs: +obsMeanMax.toFixed(3), maxReadyCheckMs: +obsReadyMax.toFixed(3), maxFrameCheckMs: +obsFrameMax.toFixed(3), maxTraceControlMs: traceMax, budget },
    ops,
  }
}

function describeCalibOps(ops) {
  const lines = []
  for (const o of ops) {
    const parts = [
      o.kind,
      o.target || '',
      o.status,
      o.tInput !== null && o.tInput !== undefined && o.tReady !== null ? `tInput→tReady ${(o.tReady - o.tInput).toFixed(1)}ms` : 'tInput→tReady —',
      o.calibError !== null && o.calibError !== undefined ? `calibError ${o.calibError >= 0 ? '+' : ''}${o.calibError.toFixed(2)}ms` : 'calibError —',
      `frame=${o.paintEvidence?.frameEvent || '—'}${o.paintEvidence?.framePhase ? `(${o.paintEvidence.framePhase})` : ''}`,
      `identity=${o.identity} painted=${o.painted} interactive=${o.interactive}`,
      `observer=${(o.observerMaxMs || 0).toFixed(2)}ms/frame max`,
      `readyCheck=${o.readyCheckMs !== null && o.readyCheckMs !== undefined ? o.readyCheckMs.toFixed(2) : '—'}ms`,
      `meanCheck=${o.observerMeanMs !== undefined ? o.observerMeanMs.toFixed(2) : '—'}ms`,
      `traceControl=${o.traceControlMs}ms`,
    ]
    if (o.reason) parts.push(`reason=${o.reason}`)
    lines.push('  ' + parts.join('  '))
  }
  return lines.join('\n')
}

// ---------- 回环/正式共用的单次场景 ----------

async function scenarioSwitch(runner, { manifest, timing, feed, override, timeoutMs }) {
  const loc = await runner.locateClickable({ selector: '.feeds-list .feed-item .feed-btn', text: override?.clickFeedTitle || feed.title, mode: 'includes' })
  if (!loc.found) return { status: 'failure', reason: 'feed-button-not-found', hintLoc: loc }
  const targetFeed = override?.bogusTitle ? { ...feed, title: override.bogusTitle, articleTitles: [] } : feed
  const spec = switchSpec(targetFeed, timing)
  const op = await runner.performOp({ spec, x: loc.cx, y: loc.cy, timeoutMs, timingOpts: timing })
  let pres
  if (op.result.status === 'ready') pres = analyzePresentation({ traceInfo: op.traceInfo, tReady: op.result.tReady, rafTs: op.result.rafTimestamp, markPerf: op.result.markPerf, refreshPeriodMs: runner.refreshPeriodMs })
  else pres = { tPresented: null, calibError: null, calibrated: false, paintEvidence: { frameEvent: null, framePhase: null, frameTsMs: null, alignment: 'not-needed', markFound: false, dataLoss: !!op.traceInfo?.dataLoss, traceError: op.traceInfo?.error || null, candidateCount: 0, topCandidates: [], traceEvents: op.traceInfo?.events?.length || 0, refreshPeriodMs: runner.refreshPeriodMs } }
  return {
    kind: 'switch', target: targetFeed.code, status: op.result.status, tInput: op.result.tInput, tClick: op.result.tClick, tReady: op.result.tReady ?? null,
    tPresented: pres.tPresented, calibError: pres.calibError, calibrated: pres.calibrated, paintEvidence: pres.paintEvidence,
    identity: !!op.result.identity, painted: !!op.result.painted, interactive: !!op.result.interactive,
    observerMs: op.result.observerMs, observerMaxMs: op.result.observerMaxMs, observerMeanMs: +(((op.result.observerMs || 0) / Math.max(1, op.result.frames || 1))).toFixed(3), readyCheckMs: Number.isFinite(op.result.readyCheckMs) ? +op.result.readyCheckMs.toFixed(3) : null, frames: op.result.frames, traceControlMs: op.traceControlMs,
    reason: op.result.reason || null, error: op.result.error || null, detail: op.result.detail || null, focusLost: !!op.result.focusLost,
  }
}

async function scenarioOpen(runner, { manifest, timing, rng, feed, override, timeoutMs }) {
  const rendered = await runner.evalJson(`(() => {
    var norm = function (s) { return String(s == null ? '' : s).replace(/\\s+/g, ' ').trim(); };
    var strip = function (s) { return norm(s).replace(/已归档$/, '').trim(); };
    var rows = Array.prototype.slice.call(document.querySelectorAll('.article-list-panel .article-row'));
    return JSON.stringify(rows.map(function (r) { var t = r.querySelector('.row-title'); return strip(t ? t.textContent : r.textContent); }));
  })()`)
  if (!Array.isArray(rendered) || !rendered.length) return { status: 'failure', reason: 'no-rendered-rows', kind: 'open' }
  const pickIdx = Math.floor(rng() * rendered.length)
  const rowTitle = rendered[pickIdx]
  const mapped = override?.expectBogusToken ? { article: { title: rowTitle, bodyToken: override.expectBogusToken } } : manifest.byTitle.get(rowTitle)
  if (!mapped) return { status: 'wrong', reason: 'row-not-in-manifest', kind: 'open', detail: { rowTitle } }
  const loc = await runner.locateClickable({ selector: '.article-list-panel .article-row', textSelector: '.row-title', text: rowTitle, mode: 'exact' })
  if (!loc || !loc.found) return { status: 'failure', reason: 'picked-row-not-locatable', kind: 'open', detail: { rowTitle } }
  if (!loc.hit || !loc.inView) return { status: 'failure', reason: 'row-blocked', kind: 'open', detail: { rowTitle, hit: loc.hit, inView: loc.inView, hitTag: loc.hitTag, hitClass: loc.hitClass } }
  const spec = openSpec(mapped.article, timing)
  const op = await runner.performOp({ spec, x: loc.cx, y: loc.cy, timeoutMs, timingOpts: timing })
  let pres
  if (op.result.status === 'ready') pres = analyzePresentation({ traceInfo: op.traceInfo, tReady: op.result.tReady, rafTs: op.result.rafTimestamp, markPerf: op.result.markPerf, refreshPeriodMs: runner.refreshPeriodMs })
  else pres = { tPresented: null, calibError: null, calibrated: false, paintEvidence: { frameEvent: null, framePhase: null, frameTsMs: null, alignment: 'not-needed', markFound: false, dataLoss: !!op.traceInfo?.dataLoss, traceError: op.traceInfo?.error || null, candidateCount: 0, topCandidates: [], traceEvents: op.traceInfo?.events?.length || 0, refreshPeriodMs: runner.refreshPeriodMs } }
  return {
    kind: 'open', target: mapped.article.bodyToken, rowTitle, status: op.result.status, tInput: op.result.tInput, tClick: op.result.tClick, tReady: op.result.tReady ?? null,
    tPresented: pres.tPresented, calibError: pres.calibError, calibrated: pres.calibrated, paintEvidence: pres.paintEvidence,
    identity: !!op.result.identity, painted: !!op.result.painted, interactive: !!op.result.interactive,
    observerMs: op.result.observerMs, observerMaxMs: op.result.observerMaxMs, observerMeanMs: +(((op.result.observerMs || 0) / Math.max(1, op.result.frames || 1))).toFixed(3), readyCheckMs: Number.isFinite(op.result.readyCheckMs) ? +op.result.readyCheckMs.toFixed(3) : null, frames: op.result.frames, traceControlMs: op.traceControlMs,
    reason: op.result.reason || null, error: op.result.error || null, detail: op.result.detail || null, focusLost: !!op.result.focusLost,
  }
}

// ---------- 主流程：rehearsal / negative ----------

async function runRehearsal(runner, args, manifest, timing) {
  await runner.navigateSite()
  await runner.waitAppReady(90000)
  await runner.installObserver()
  runner.refreshPeriodMs = await runner.measureRefreshPeriod()
  const rp = await Promise.resolve(runner.refreshPeriodMs)
  runner.refreshPeriodMs = rp.medianMs
  const rpSamples = rp
  runner.log(`[rehearsal] 浏览器：${runner.browserInfo.name} ${runner.browserInfo.version || ''}（${runner.browserInfo.executable}），视口 ${timing.viewport.width}x${timing.viewport.height} @${timing.viewport.deviceScaleFactor}x${args.headless ? '，无头（已启用 focus 模拟）' : '，有头前台窗口'}`)
  runner.log(`[rehearsal] 实测刷新周期（rAF 中位）：${rpSamples.medianMs} ms（min ${rpSamples.minMs} / max ${rpSamples.maxMs} / n=${rpSamples.samples}）`)

  if (args.negative) {
    return await runNegative(runner, args, manifest, timing)
  }

  await preparePage(runner, { manifest, category: timing.category })
  const feeds = manifest.feeds.slice(0, 2)
  const rng = mulberry32(20261214)
  const results = []

  results.push(await scenarioSwitch(runner, { manifest, timing, feed: feeds[0], timeoutMs: timing.timeoutMs }))
  // 开文：准备阶段已选中 feeds[0]，等列表就绪后在当前源已渲染行里挑一行
  await waitSwitchReady(runner, { feed: feeds[0], timeoutMs: timing.timeoutMs, wrongSettleMs: timing.wrongSettleMs, rowSettleMs: timing.rowIdentitySettleMs })
  results.push(await scenarioOpen(runner, { manifest, timing, rng, feed: feeds[0], timeoutMs: timing.timeoutMs }))
  results.push(await scenarioSwitch(runner, { manifest, timing, feed: feeds[1], timeoutMs: timing.timeoutMs }))

  runner.log('[rehearsal] 三次操作：')
  for (const r of results) {
    const parts = [
      `[rehearsal] ${r.kind}`,
      r.target || '',
      r.status,
      r.tInput !== null && r.tInput !== undefined && r.tReady !== null && r.tReady !== undefined ? `tInput→tReady ${(r.tReady - r.tInput).toFixed(1)}ms` : 'tInput→tReady —',
      r.calibError !== null && r.calibError !== undefined ? `calibError ${r.calibError >= 0 ? '+' : ''}${r.calibError.toFixed(2)}ms` : 'calibError —',
      `frame=${r.paintEvidence?.frameEvent || '—'}${r.paintEvidence?.framePhase ? `(${r.paintEvidence.framePhase})` : ''}`,
      `calibrated=${r.calibrated} dataLoss=${r.paintEvidence?.dataLoss}`,
      `identity=${r.identity} painted=${r.painted} interactive=${r.interactive}`,
      `observer=${(r.observerMaxMs || 0).toFixed(2)}ms/frame max (mean ${r.frames ? ((r.observerMs || 0) / r.frames).toFixed(2) : '0.00'}ms) readyCheck=${r.readyCheckMs !== null && r.readyCheckMs !== undefined ? r.readyCheckMs.toFixed(2) : '—'}ms`,
      `traceControl=${r.traceControlMs}ms`,
    ]
    if (r.reason) parts.push(`reason=${r.reason}`)
    if (r.error) parts.push(`error=${r.error}`)
    runner.log(parts.join('  '))
  }
  const allCorrect = results.every(r => r.status === 'ready')
  const allCalib = results.every(r => r.status === 'ready' && r.calibrated && Number.isFinite(r.calibError) && Math.abs(r.calibError) <= rp.medianMs)
  const obsMeanMax = Math.max(...results.map(r => Number.isFinite(r.observerMeanMs) ? r.observerMeanMs : ((r.observerMs || 0) / Math.max(1, r.frames || 1))), 0)
  const obsReadyMax = Math.max(...results.map(r => r.readyCheckMs ?? r.observerMaxMs ?? 0), 0)
  const obsFrameMax = Math.max(...results.map(r => r.observerMaxMs || 0), 0)
  const traceMax = Math.max(...results.map(r => r.traceControlMs || 0), 0)
  const budget = timing.observerBudget || DEFAULTS.observerBudget
  const budgetOk = obsMeanMax <= budget.inPageCheckMsMax && traceMax <= budget.traceControlMsMax
  const maxAbs = Math.max(...results.map(r => Number.isFinite(r.calibError) ? Math.abs(r.calibError) : Infinity))
  const ok = allCorrect && allCalib && budgetOk
  runner.log(`[rehearsal] 校准结果：${ok ? '通过' : '不满足校准'}（max |calibError| = ${Number.isFinite(maxAbs) ? maxAbs.toFixed(2) : '—'} ms，阈值 = 刷新周期 ${rp.medianMs} ms；观察器均值 ${obsMeanMax.toFixed(2)} ms/帧（预算 ≤${budget.inPageCheckMsMax}），就绪帧 ${obsReadyMax.toFixed(2)} ms，全程单帧最大 ${obsFrameMax.toFixed(2)} ms；trace 控制最大 ${traceMax} ms（预算 ≤${budget.traceControlMsMax}））`)
  if (!ok) {
    const reasons = []
    if (!allCorrect) reasons.push('存在未命中正确画面的操作：' + results.filter(r => r.status !== 'ready').map(r => `${r.kind}:${r.status}${r.reason ? '(' + r.reason + ')' : ''}`).join('、'))
    if (!allCalib) reasons.push('|calibError| 超过实测刷新周期或抓帧/对齐不足')
    if (!budgetOk) reasons.push('观察器或 trace 开销超出预算')
    runner.log(`不满足校准：${reasons.join('；')}。不进入正式批次。`)
  }
  return { ok, results, refreshPeriod: rp }
}

async function runNegative(runner, args, manifest, timing) {
  const kind = args.negative
  await preparePage(runner, { manifest, category: timing.category })
  const feeds = manifest.feeds.slice(0, 2)
  let r
  if (kind === 'wrong-source') {
    // 目标标题不存在 → 点击真实存在的 I0-SRC-1 按钮，期望判 wrong/failure，不得 correct
    r = await scenarioSwitch(runner, { manifest, timing, feed: feeds[0], override: { clickFeedTitle: feeds[0].title, bogusTitle: 'I0-SRC-99 不存在的构造源' }, timeoutMs: timing.timeoutMs })
  } else if (kind === 'wrong-article') {
    await selectFeedForSetup(runner, { feed: feeds[0], timeoutMs: timing.timeoutMs, wrongSettleMs: timing.wrongSettleMs, rowSettleMs: timing.rowIdentitySettleMs })
    r = await scenarioOpen(runner, { manifest, timing, rng: mulberry32(7), feed: feeds[0], override: { expectBogusToken: 'I0-ART-99-999' }, timeoutMs: timing.timeoutMs })
  } else if (kind === 'focus-loss') {
    // 实测 Chromium 152 无头下隔离站点 document.hasFocus() 为 true；这里在首次 pointerdown 时注入
    // hasFocus()->false（确定性模拟失焦），验证观察器的前置检查 / 等待中 watcher 会记 cancelled + focusLost。
    await runner.evaluateRaw(`(() => {
      window.addEventListener('pointerdown', function () {
        Object.defineProperty(document, 'hasFocus', { value: function () { return false; }, configurable: true });
      }, { capture: true, once: true });
      return 1;
    })()`)
    r = await scenarioSwitch(runner, { manifest, timing, feed: feeds[0], timeoutMs: timing.timeoutMs })
  }
  const parts = [
    `[negative:${kind}]`, r.kind || '', r.target || r.rowTitle || '', r.status,
    r.calibError !== undefined && r.calibError !== null ? `calibError ${r.calibError}` : '',
    r.focusLost ? 'focusLost=true' : '',
    r.reason ? `reason=${r.reason}` : '',
  ].filter(Boolean)
  runner.log(parts.join('  '))
  if (kind === 'focus-loss') {
    const ok = r.status === 'cancelled' && r.focusLost === true
    runner.log(`[negative:focus-loss] 期望 cancelled + focusLost=true；实际 ${r.status}${r.focusLost ? ' + focusLost' : ''} → ${ok ? '符合预期' : '不符合预期'}`)
    return { ok }
  }
  const ok = r.status !== 'ready' && r.status !== 'correct' && (r.status === 'wrong' || r.status === 'failure' || r.status === 'timeout')
  const precise = r.status === 'wrong' || r.status === 'failure'
  runner.log(`[negative:${kind}] 期望 wrong/failure（不得 correct）；实际 ${r.status} → ${precise ? '符合预期' : ok ? '未误判为 correct，但落为 timeout（未达 wrong/failure 预期）' : '不符合预期（被误判为正确）'}`)
  return { ok: precise, softOk: ok }
}

// ---------- 主流程：plan 批次 ----------

function resolveOpenFeed({ manifest, cell, batch, batchIdx }) {
  if (batch.source) return resolveFeed(manifest, batch.source)
  const list = batch.sources || cell.sources || manifest.feeds.map(f => f.code)
  return resolveFeed(manifest, list[batchIdx % list.length])
}

async function promptForLoad(runId, batchId, opsPerBatch) {
  const suggested = Math.max(60, Math.ceil(opsPerBatch * 2.5 + 30))
  const lines = [
    '',
    '============================================================',
    `[B 组固定负载] 即将执行批次 ${batchId}（${opsPerBatch} 次操作）`,
    `  请在树莓派终端启动同窗负载（run id: ${runId}）：`,
    `    node scripts/research/performance-baseline/stack/load-driver.mjs --mode load --run ${runId} --batch ${batchId} --duration-sec ${suggested}`,
    '  确认负载已启动（且窗口会覆盖整个批次）后，在本窗口按回车开始本批。',
    '============================================================',
    '',
  ]
  process.stdout.write(lines.join('\n'))
  if (!process.stdin.isTTY) throw new Error('B 组批次需要交互确认；非交互环境请加 --assume-load-running（并自行确认树莓派负载已启动）')
  await new Promise((resolvePrompt, rejectPrompt) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout })
    rl.question('按回车开始本批… ', () => { rl.close(); resolvePrompt() })
    rl.on('error', rejectPrompt)
  })
}

async function waitForegroundRestore(runner) {
  runner.log('[focus] 窗口失去前台/被最小化，已暂停；请切回本窗口（保持前台、不要最小化），脚本会自动继续…')
  let lastNotice = 0
  for (;;) {
    if (runner.stopping) throw new Error('已中止')
    const st = await runner.evalJson(`JSON.stringify({ focus: document.hasFocus(), vis: document.visibilityState })`).catch(() => ({ focus: false, vis: 'unknown' }))
    if (st.focus && st.vis === 'visible') { runner.log('[focus] 已恢复前台，继续。'); return }
    if (Date.now() - lastNotice > 10000) {
      runner.log(`[focus] 等待恢复前台…（hasFocus=${st.focus} visibility=${st.vis}）`)
      lastNotice = Date.now()
    }
    await sleep(500)
  }
}

async function runPlan(runner, args, manifest, timing) {
  const plan = loadWindowsPlan(args.plan)
  const runDir = resolve(args.run)
  mkdirSync(join(runDir, 'web'), { recursive: true })
  const environment = plan.environment || (args.source === 'loopback' ? 'pi5-i0-loopback' : 'win11-i0-lan')
  const runId = args.runId || basename(runDir)
  runner.cfg.runId = runId
  runner.clock = `browser:${runId}`

  const health = await runner.healthProbe().catch(e => { runner.log('[警告] /health 探测失败（不影响回放，但批头缺时钟估计）：' + e.message); return null })
  await runner.navigateSite()
  await runner.waitAppReady(90000)
  await runner.installObserver()
  const refreshPeriod = await runner.measureRefreshPeriod()
  runner.refreshPeriodMs = refreshPeriod.medianMs
  const vpActual = await runner.evalJson(`JSON.stringify({ iw: window.innerWidth, ih: window.innerHeight, dpr: window.devicePixelRatio })`)

  const headerPath = join(runDir, 'web', '_batches.json')
  let header = null
  if (existsSync(headerPath)) {
    try { header = JSON.parse(readFileSync(headerPath, 'utf8')) } catch { header = null }
  }
  const siteUrl = new URL(args.url)
  const siteAlias = args.source === 'loopback' ? 'loopback' : 'pi5-i0'
  header = {
    schemaVersion: 1,
    runId,
    source: args.source,
    environment,
    startedAt: header?.startedAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    clock: runner.clock,
    site: { alias: siteAlias, scheme: siteUrl.protocol.replace(':', ''), port: Number(siteUrl.port || (siteUrl.protocol === 'https:' ? 443 : 80)), path: siteUrl.pathname || '/' },
    browser: runner.browserInfo,
    viewport: {
      width: timing.viewport.width, height: timing.viewport.height, deviceScaleFactor: timing.viewport.deviceScaleFactor,
      actualInnerWidth: vpActual.iw, actualInnerHeight: vpActual.ih, actualDpr: vpActual.dpr,
    },
    headless: !!args.headless,
    focusCheckMode: args.headless ? 'headless + CDP focus 模拟（document.hasFocus() && visibilityState==="visible"）' : 'headed（document.hasFocus() && visibilityState==="visible"）',
    refreshPeriod: refreshPeriod,
    refreshPeriodMs: refreshPeriod.medianMs,
    timeoutMs: timing.timeoutMs,
    focusPolicy: timing.focusPolicy,
    wrongSettleMs: timing.wrongSettleMs,
    rowIdentitySettleMs: timing.rowIdentitySettleMs,
    observerBudget: timing.observerBudget,
    piClockOffsetEstimateMs: health?.piClockOffsetEstimateMs ?? null,
    piClockOffset: health ? {
      method: '/health 响应 Date 头（1 秒精度）与请求本地中点估算',
      dateHeader: health.dateHeader,
      localRequestStart: health.localRequestStart,
      localResponseEnd: health.localResponseEnd,
      estimateMs: health.piClockOffsetEstimateMs,
      note: health.note,
    } : null,
    manifest: { pathHint: basename(manifest.path), seed: manifest.seed, timingSources: manifest.feeds.map(f => f.code), articlesPerSource: manifest.feeds[0]?.articles?.length ?? null },
    calibrations: Array.isArray(header?.calibrations) ? header.calibrations : [],
    observerOverhead: header?.observerOverhead || null,
    batches: header?.batches && typeof header.batches === 'object' ? header.batches : {},
  }

  runner.log(`[plan] 浏览器：${runner.browserInfo.name} ${runner.browserInfo.version || ''}，视口 ${timing.viewport.width}x${timing.viewport.height} @${timing.viewport.deviceScaleFactor}x，刷新周期 ${refreshPeriod.medianMs} ms，source=${args.source}，clock=${runner.clock}`)

  // 校准：正式批次前先测切源（不写库），不满足校准直接拒绝进入批次
  const calib = await runCalibration(runner, { manifest, plan, timing, timeoutMs: timing.timeoutMs })
  runner.log('[plan] 校准操作：\n' + describeCalibOps(calib.ops))
  runner.log(`[plan] 校准结果：${calib.ok ? '通过' : '不满足校准'}（max |calibError| = ${calib.maxAbsCalibErrorMs} ms，阈值 = 刷新周期 ${runner.refreshPeriodMs} ms；就绪帧观察器 ${calib.observer.maxReadyCheckMs} ms（预算 ≤${calib.observer.budget.inPageCheckMsMax}），全程单帧最大 ${calib.observer.maxFrameCheckMs} ms；trace 控制最大 ${calib.observer.maxTraceControlMs} ms（预算 ≤${calib.observer.budget.traceControlMsMax}））`)
  header.calibrations.push({ at: new Date().toISOString(), ok: calib.ok, refreshPeriodMs: runner.refreshPeriodMs, maxAbsCalibErrorMs: calib.maxAbsCalibErrorMs, observer: calib.observer, ops: calib.ops.map(o => ({ kind: o.kind, target: o.target, status: o.status, calibError: o.calibError, calibrated: o.calibrated, frameEvent: o.paintEvidence?.frameEvent || null, observerMaxMs: o.observerMaxMs, traceControlMs: o.traceControlMs })) })
  writeBatchesHeader(runDir, header)
  if (!calib.ok) {
    runner.log('不满足校准：预演未通过，不进入正式批次（已写入 web/_batches.json 的 calibrations）。')
    throw new CalibrationError('不满足校准')
  }

  const cellKeys = CELL_ORDER.filter(k => plan.cells[k] && (!args.cells || args.cells.split(',').map(s => s.trim().toUpperCase()).includes(k)))
  if (!cellKeys.length) throw new Error(`--cells 没有匹配到 plan 里的格（可用：${Object.keys(plan.cells).join(',')}）`)
  let coldAssigned = Object.keys(header.batches).length > 0 && Object.values(header.batches).some(b => b && b.attempts > 0)
  let uncalibratedOps = 0
  let abortedRun = false

  for (const cellKey of cellKeys) {
    if (abortedRun) break
    const cell = plan.cells[cellKey]
    for (let batchIdx = 0; batchIdx < cell.batches.length; batchIdx++) {
      if (abortedRun) break
      const batch = cell.batches[batchIdx]
      const opsPerBatch = args.ops !== null && args.ops !== undefined ? args.ops : batch.opsPerBatch
      const batchFile = join(runDir, 'web', `${batch.id}.jsonl`)
      if (existsSync(batchFile) && statSync(batchFile).size > 0) {
        throw new Error(`批次 ${batch.id} 已有记录（${batchFile}），不覆盖旧记录；请换新的 --run 目录或先手动归档该文件`)
      }
      let loadPrompt = null
      if (cell.load === 'load') {
        if (args.assumeLoadRunning) { loadPrompt = 'assumed'; runner.log(`[B 组] 批次 ${batch.id} 跳过负载确认（--assume-load-running）；请确保树莓派同窗负载已启动。`) }
        else { await promptForLoad(runId, batch.id, opsPerBatch); loadPrompt = 'confirmed' }
      }
      if (runner.stopping) throw new Error('已中止')

      const feedForOpen = cell.action === 'open' ? resolveOpenFeed({ manifest, cell, batch, batchIdx }) : null
      const meta = makeBatchMeta({ args, plan, cellKey, cell, batch, manifest, source: args.source, clock: runner.clock, environment, feedForOpen: feedForOpen?.code || null })
      meta.load = cell.load
      meta.batch = batch.id
      meta.action = cell.action
      meta.opsPerBatch = opsPerBatch

      // 每批开始：刷新首页、等应用就绪、打开阅读层、展开分类（P-02 再选中本批源）
      const wallStart = Date.now()
      await preparePage(runner, { manifest, category: timing.category })
      if (cell.action === 'open') {
        await selectFeedForSetup(runner, { feed: feedForOpen, timeoutMs: timing.timeoutMs, wrongSettleMs: timing.wrongSettleMs, rowSettleMs: timing.rowIdentitySettleMs })
      }

      let sequence = null
      if (cell.action === 'switch') {
        const sourceRefs = batch.sources || cell.sources || manifest.feeds.map(f => f.code)
        const sourceCodes = sourceRefs.map(r => resolveFeed(manifest, r).code)
        sequence = buildSwitchSequence(batch.seed, sourceCodes, opsPerBatch)
      }
      const rng = mulberry32((Number(batch.seed) || 1) ^ 0x5bd1e995)

      const batchMeta = {
        batch: batch.id, cell: cellKey, action: cell.action, load: cell.load, seed: batch.seed,
        opsPerBatch, startedAtWall: new Date(wallStart).toISOString(),
        source: args.source, clock: runner.clock,
        sources: cell.action === 'switch' ? sequence : [feedForOpen.code],
        loadPrompt,
        focusPolicy: timing.focusPolicy,
        focusLost: false, focusLostOps: [], aborted: false,
        attempts: 0, outcomes: { correct: 0, wrong: 0, timeout: 0, failure: 0, cancelled: 0 },
        calib: { n: 0, minMs: null, maxMs: null, meanMs: null, maxAbsMs: null },
        observer: { maxCheckMs: 0, maxReadyCheckMs: 0, maxMeanCheckMs: 0, maxFrames: 0, maxTraceControlMs: 0 },
        coldAssigned: false,
        running: true,
      }
      header.batches[batch.id] = batchMeta
      writeBatchesHeader(runDir, header)

      const records = []
      const batchStartWall = Date.now()
      runner.log(`\n[${cellKey}/${batch.id}] ${cell.action}/${cell.load} 开始：${opsPerBatch} 次操作${cell.action === 'switch' ? `，源序列=${sequence.slice(0, 6).join('→')}${sequence.length > 6 ? '…' : ''}` : `，源=${feedForOpen.code}`}`)

      for (let opNo = 1; opNo <= opsPerBatch; opNo++) {
        if (runner.stopping) { batchMeta.aborted = true; break }
        const cold = !coldAssigned && opNo === 1
        let rec
        if (cell.action === 'switch') {
          const feed = resolveFeed(manifest, sequence[opNo - 1])
          rec = await doSwitchOp(runner, { manifest, feed, meta, opNo, timing, cold })
        } else {
          rec = await doOpenOp(runner, { manifest, feed: feedForOpen, rng, meta, opNo, timing, cold })
        }
        if (cold) { coldAssigned = true; batchMeta.coldAssigned = true }
        records.push(rec)
        appendWebRecord(runDir, batch.id, rec)
        batchMeta.attempts += 1
        batchMeta.outcomes[rec.outcome] = (batchMeta.outcomes[rec.outcome] || 0) + 1
        batchMeta.observer.maxCheckMs = Math.max(batchMeta.observer.maxCheckMs, rec.observerMaxMs || 0)
        batchMeta.observer.maxReadyCheckMs = Math.max(batchMeta.observer.maxReadyCheckMs, rec.observerReadyMs ?? 0)
        batchMeta.observer.maxMeanCheckMs = Math.max(batchMeta.observer.maxMeanCheckMs || 0, rec.observerMeanMs || 0)
        batchMeta.observer.maxFrames = Math.max(batchMeta.observer.maxFrames, rec.frames || 0)
        batchMeta.observer.maxTraceControlMs = Math.max(batchMeta.observer.maxTraceControlMs, rec.traceControlMs || 0)
        if (rec.outcome === 'correct' && !rec.calibrated) {
          uncalibratedOps += 1
          runner.log(`[警告] 操作 ${batch.id}/${opNo} 正确但计时未校准（|calibError|=${rec.calibError ?? '—'} > 刷新周期 ${runner.refreshPeriodMs} 或抓帧失败）；该记录只作诊断，不签收。`)
          batchMeta.calibrationFailed = true
        }
        const dur = rec.outcome === 'correct' ? `${(rec.end - rec.start).toFixed(1)}ms` : '—'
        const cal = rec.calibError !== null && rec.calibError !== undefined ? `${rec.calibError >= 0 ? '+' : ''}${rec.calibError.toFixed(1)}ms` : '—'
        runner.log(`[${cellKey}/${batch.id} ${String(opNo).padStart(3, '0')}/${opsPerBatch}] ${rec.action} ${rec.outcome}${rec.cold ? ' (cold)' : ''} ${dur} calib=${cal}${rec.reason ? ' ' + rec.reason : ''}${rec.error ? ' ' + rec.error : ''}`)
        if (rec.focusLost) {
          batchMeta.focusLost = true
          batchMeta.focusLostOps.push(opNo)
          if (timing.focusPolicy === 'abort') {
            batchMeta.aborted = true
            runner.log(`[${cellKey}/${batch.id}] 焦点丢失且策略=abort：中止本批（剩余 ${opsPerBatch - opNo} 次未执行）`)
            break
          }
          await waitForegroundRestore(runner)
        }
      }

      const cs = summarizeCalib(records)
      batchMeta.calib = cs
      batchMeta.endedAtWall = new Date().toISOString()
      batchMeta.wallDurationMs = Date.now() - batchStartWall
      batchMeta.running = false
      batchMeta.attemptsPlanned = opsPerBatch
      batchMeta.records = records.length
      writeBatchesHeader(runDir, header)
      runner.log(`[${cellKey}/${batch.id}] 完成：尝试 ${records.length}/${opsPerBatch}，结局 ${JSON.stringify(batchMeta.outcomes)}，calib maxAbs=${cs.maxAbsMs ?? '—'}ms，耗时 ${(batchMeta.wallDurationMs / 1000).toFixed(1)}s${batchMeta.focusLost ? '，focusLost' : ''}${batchMeta.aborted ? '，aborted' : ''}`)

      if (batchMeta.calibrationFailed) {
        runner.log('[plan] 注意：本批出现计时未校准的操作（只记诊断，不签收）；批次继续跑完并如实落盘。')
      }
      if (runner.stopping) { abortedRun = true; break }
    }
  }

  // 汇总观察器开销
  const allBatches = Object.values(header.batches).filter(b => b && typeof b === 'object')
  const maxCheck = Math.max(0, ...allBatches.map(b => b.observer?.maxCheckMs || 0))
  const maxReadyCheck = Math.max(0, ...allBatches.map(b => b.observer?.maxReadyCheckMs || 0))
  const maxMeanCheck = Math.max(0, ...allBatches.map(b => b.observer?.maxMeanCheckMs || 0))
  const maxTrace = Math.max(0, ...allBatches.map(b => b.observer?.maxTraceControlMs || 0))
  header.observerOverhead = {
    maxMeanFrameCheckMs: +maxMeanCheck.toFixed(3),
    maxFrameCheckMs: +maxCheck.toFixed(3),
    maxReadyCheckMs: +maxReadyCheck.toFixed(3),
    maxTraceControlMs: maxTrace,
    budget: timing.observerBudget,
    note: 'inPageCheckMs 是每帧就绪条件检查耗时；traceControlMs 是每次操作 Tracing.start/end 控制往返的本地墙钟（都在计时窗口之外）',
  }
  writeBatchesHeader(runDir, header)
  runner.log(`\n[plan] 已写入 ${join(runDir, 'web')}（批次 ${allBatches.length}，未校准操作 ${uncalibratedOps}）`)
  if (uncalibratedOps > 0) throw new CalibrationError(`存在 ${uncalibratedOps} 条未校准操作；停止并作诊断处理`)
  return { runDir, header, uncalibratedOps }
}

class CalibrationError extends Error {}

// ---------- main ----------

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const url = new URL(args.url)
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('--url 必须是 http(s) 地址')
  if (DAILY_PORTS.has(url.port)) throw new Error(`拒绝：--url 端口 ${url.port} 属于日常实例保留端口（5100/3000/5432），只允许隔离测量栈`)
  const hostIsLoopback = LOOPBACK_HOSTS.has(url.hostname)
  let source = args.source
  if (!source) source = hostIsLoopback ? 'loopback' : 'win-lan'
  if (!['win-lan', 'loopback'].includes(source)) throw new Error('--source 只支持 win-lan 或 loopback')
  if (source === 'win-lan' && hostIsLoopback) throw new Error('--source win-lan 不能指向回环地址；本机回环演练请用 --source loopback')
  if (source === 'loopback' && !hostIsLoopback) throw new Error('--source loopback 只能用于回环地址（127.0.0.1 / localhost）')

  const manifest = loadManifest({ manifestPath: args.manifest, planPath: args.plan, runDir: args.run })
  const plan = args.plan && !args.rehearsal && !args.negative ? loadWindowsPlan(args.plan) : null

  const timing = {
    viewport: { ...DEFAULTS.viewport, ...(plan?.viewport || {}) },
    timeoutMs: args.timeoutMs ?? plan?.timeoutMs ?? DEFAULTS.timeoutMs,
    focusPolicy: args.focusPolicy || plan?.focusPolicy || DEFAULTS.focusPolicy,
    wrongSettleMs: plan?.wrongSettleMs ?? DEFAULTS.wrongSettleMs,
    rowIdentitySettleMs: plan?.rowIdentitySettleMs ?? DEFAULTS.rowIdentitySettleMs,
    category: plan?.category || DEFAULTS.category,
    observerBudget: { ...DEFAULTS.observerBudget, ...(plan?.observerBudget || {}) },
  }
  if (!Number.isFinite(timing.timeoutMs) || timing.timeoutMs <= 0) throw new Error('timeoutMs 配置错误')

  const browserPath = findBrowser(args.browser)
  let tmpRoot = null
  let userDataDir
  let profileCleanup = null
  if (args.rehearsal || args.negative) {
    tmpRoot = mkdtempSync(join(tmpdir(), 'syntopica-establish-performance-baseline-replay.'))
    userDataDir = join(tmpRoot, 'browser-profile')
  } else {
    const runDir = resolve(args.run)
    mkdirSync(join(runDir, 'web'), { recursive: true })
    userDataDir = join(runDir, '.browser-profile')
    profileCleanup = userDataDir
  }

  const runner = new Runner({
    browserPath, headless: args.headless, viewport: timing.viewport, siteUrl: args.url,
    userDataDir, tmpRoot, keepTmp: false, profileCleanup, keepProfile: args.keepProfile,
    runId: args.runId || (args.run ? basename(resolve(args.run)) : `rehearsal-${Date.now()}`),
  })

  let exitCode = 0
  const onSignal = async () => {
    runner.stopping = true
    runner.log('\n[中断] 收到终止信号，清理本次浏览器进程树…')
    await runner.cleanup()
    process.exit(130)
  }
  process.on('SIGINT', onSignal)
  process.on('SIGTERM', onSignal)

  try {
    await runner.launch()
    if (args.rehearsal || args.negative) {
      const res = await runRehearsal(runner, args, manifest, timing)
      if (args.negative) {
        exitCode = res.ok ? 0 : 4
      } else {
        exitCode = res.ok ? 0 : 3
      }
    } else {
      await runPlan(runner, args, manifest, timing)
    }
  } catch (e) {
    if (e instanceof CalibrationError) {
      exitCode = 3
    } else {
      console.error('[错误]', e.message)
      exitCode = 2
    }
  } finally {
    await runner.cleanup()
  }
  process.exit(exitCode)
}

main().catch(e => { console.error('[致命错误]', e && e.stack || e); process.exit(1) })

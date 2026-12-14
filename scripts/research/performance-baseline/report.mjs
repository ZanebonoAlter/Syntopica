// 离线报告：读 plan.json 与 web / window / round 的 JSONL，按 B-01～B-05 给出「有证据 / 缺测 / 不可比」与缺口清单。
// 对外只打白名单字段；命令原文、叶子名、备注留在本地证据目录。
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cells, outcomes, samples, validate } from './lib/records.mjs'
import { describeNoise, findHostNoise, noiseLimits } from './lib/noise.mjs'

// 最近秩：排序后第 ceil(n × p) 项；n = 0 → null，不补零。
export const nearestRank = (values, p) => {
  const v = values.filter(Number.isFinite).sort((a,b)=>a-b)
  return v.length ? v[Math.ceil(v.length*p)-1] : null
}
const quantiles = values => ({ n: values.filter(Number.isFinite).length, p50: nearestRank(values,0.5), p95: nearestRank(values,0.95) })
const show = n => n === null ? '不可用' : n
const ms = n => Number.isFinite(n) ? `${(n/1000).toFixed(2)}s` : String(n)
const pct = n => Number.isFinite(n) ? `${n.toFixed(1)}%` : 'null'
const mib = n => Number.isFinite(n) ? `${(n/1048576).toFixed(1)}MiB` : 'null'

export function unionMs(spans) {
  const s = spans.filter(([a,b]) => Number.isFinite(a) && Number.isFinite(b) && b >= a).sort((x,y)=>x[0]-y[0])
  let total = 0, start = null, end = null
  for (const [a,b] of s) {
    if (start === null || a > end) { if (start !== null) total += end-start; start = a; end = b } else end = Math.max(end,b)
  }
  return start === null ? null : total + (end-start)
}

export function loadRun(dir) {
  const readJsonl = name => {
    const path = join(dir, name)
    if (!existsSync(path)) return []
    return readdirSync(path).filter(f => f.endsWith('.jsonl')).sort().flatMap(f =>
      readFileSync(join(path,f),'utf8').split('\n').filter(Boolean).map((line,i) => {
        try { return { ok: true, row: JSON.parse(line) } } catch { return { ok: false, where: `${name}/${f}:${i+1}` } }
      }))
  }
  const planPath = join(dir, 'plan.json')
  return { dir, plan: existsSync(planPath) ? JSON.parse(readFileSync(planPath,'utf8')) : null, web: readJsonl('web'), window: readJsonl('window'), round: readJsonl('round') }
}

// 共享输出只保留类别与脱敏参数：去绝对路径、IP、URL、疑似密钥与工具自注入的临时文件。
export function sanitizeArg(arg) {
  const s = String(arg)
  if (/^--outputFile=/.test(s)) return '--outputFile=<tmp>'
  if (/^--?[\w-]*(token|secret|password|passwd|api[-_]?key|authorization)[\w-]*=/i.test(s)) return `${s.split('=')[0]}=<redacted>`
  if (s.startsWith('/') || s.startsWith('~')) return '<abs>'
  return s.replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, '<ip>').replace(/[a-z]+:\/\/\S+/gi, '<url>')
}
const commandLabel = r => [r.argv?.[0] ?? '-', ...(r.argv ?? []).slice(1).map(sanitizeArg)].join(' ')

function checked(kind, list) {
  return list.filter(r => r.ok).map(r => ({ ...r.row, ...validate(kind, r.row) }))
}

export function analyzeWeb(input) {
  const web = checked('web', input.web), windows = checked('window', input.window), rounds = checked('round', input.round)
  const cellRows = cell => web.filter(w => `${w.action}/${w.load}` === cell)
  const result = cells.map(cell => {
    const [, load] = cell.split('/'), rows = cellRows(cell)
    const batches = [...new Set(rows.map(w => w.batch))].map(batch => {
      const rs = rows.filter(w => w.batch === batch), win = windows.find(w => w.batch === batch), reasons = []
      const sources = [...new Set(rs.map(r => r.source))]
      if (sources.some(s => s !== 'win-lan')) reasons.push(`来源不是 win-lan（${sources.join('，')}）`)
      const bad = [...new Set(rs.flatMap(r => [...r.errors, ...r.missing.map(m => `缺字段 ${m}`)]))]
      if (bad.length) reasons.push(`记录无效：${bad.join('；')}`)
      if (!win) reasons.push('无同窗树莓派资源记录')
      else {
        if (win.covered !== true) reasons.push('采样窗口未覆盖该批')
        if (win.errors.length || win.missing.length) reasons.push('窗口记录无效或缺字段')
        if (load === 'idle' && win.clean !== true) reasons.push('空闲组受日常批处理污染或无法确认')
        if (load === 'load' && !(win.completed > 0)) reasons.push('负载未实际推进')
        if (rounds.some(r => r.clock === win.clock && r.tTrigger < win.end && win.start < r.tEnd)) reasons.push('测试采样占用同一窗口')
      }
      const correct = rs.filter(r => r.outcome === 'correct' && !r.errors.length).map(r => r.end-r.start)
      const tally = Object.fromEntries(outcomes.map(o => [o, rs.filter(r => r.outcome === o).length]))
      const unknown = rs.length - Object.values(tally).reduce((a,b)=>a+b,0)
      if (unknown) reasons.push(`${unknown} 条记录结局不在互斥枚举内`)
      return { batch, attempts: rs.length, tally, unknown, correct: correct.length, ...quantiles(correct), valid: !reasons.length, reasons,
        host: win?.host ?? null, oldestMs: win?.oldestMs ?? null, completed: win?.completed ?? null }
    })
    const valid = batches.filter(b => b.valid)
    const clocks = new Set(valid.map(b => rows.find(r => r.batch === b.batch)?.clock))
    const kept = valid.length ? rows.filter(r => valid.some(b => b.batch === r.batch)) : []
    const times = kept.filter(r => r.outcome === 'correct' && !r.errors.length).map(r => r.end-r.start)
    const merged = { attempts: kept.length, ...quantiles(times), comparable: valid.length > 0 && clocks.size <= 1 }
    const status = !rows.length ? '缺测' : !valid.length ? '不可比' : '有证据'
    const repeats = kept.filter(r => kept.filter(x => x.batch === r.batch && x.op === r.op).length > 1).length
    return { cell, status, batches, merged, repeats, cold: kept.filter(r => r.cold === true).length }
  })
  const reconcile = { planned: null, missing: [], duplicate: [], unplanned: [], broken: input.web.filter(r => !r.ok).map(r => r.where) }
  if (input.plan) {
    const planned = new Map((input.plan.batches ?? []).flatMap(b => (b.ops ?? []).map(op => [`${b.id}/${op}`, 0])))
    reconcile.planned = planned.size
    for (const w of web) {
      const key = `${w.batch}/${w.op}`
      if (!planned.has(key)) reconcile.unplanned.push(key)
      else planned.set(key, planned.get(key)+1)
    }
    reconcile.missing = [...planned].filter(([,n]) => !n).map(([k]) => k)
    reconcile.duplicate = [...planned].filter(([,n]) => n > 1).map(([k]) => `${k}×${planned.get(k)}`)
  }
  return { cells: result, reconcile }
}

const groupKey = r => JSON.stringify([r.sample, r.trigger, r.cwd, r.head, (r.argv ?? []).map(sanitizeArg), r.env ?? {}])

// 窗口批次逐批判定：不依赖是否匹配到浏览器记录（design.md B-02/B-03：噪声或无法确认 → 整批补测）。
export function analyzeWindows(input) {
  const windows = checked('window', input.window), web = checked('web', input.web)
  const planLimits = noiseLimits(input.plan)
  const batches = windows.map(win => {
    const rows = web.filter(w => w.batch === win.batch)
    const sources = [...new Set(rows.map(r => r.source).filter(s => typeof s === 'string'))]
    // 当场落盘的结论优先，老记录（只有整窗 host）按同一口径重算，不能因为没标记就当成干净。
    const limits = win.interference?.noiseLimits ? noiseLimits({ noise: win.interference.noiseLimits }) : planLimits
    const noise = win.interference?.hostNoise ?? findHostNoise({ host: win.host }, limits)
    const completed = win.completed ?? null, failed = win.progress?.failed ?? null
    const load = win.mode === 'load', reasons = [], notes = []
    if (win.errors.length || win.missing.length) reasons.push(`窗口记录无效或缺字段（${[...win.errors, ...win.missing.map(m => `缺 ${m}`)].join('；')}）`)
    if (win.covered !== true) reasons.push('采样窗口未覆盖该批（covered=false）')
    if (load && !(win.completed > 0)) reasons.push(`负载未实际推进（completed=${completed ?? 'null'}）`)
    if (sources.some(s => s !== 'win-lan')) reasons.push(`来源不是 win-lan（${sources.join('，')}）`)
    const dirty = load
      ? `负载窗口 clean=false（日常干扰或刷新失败：completed=${completed ?? 'null'}，failed=${failed ?? 'null'}）`
      : '空闲组 clean=false（日常实例跑批或无法确认窗口未被污染）'
    if (win.clean !== true) reasons.push(noise && !load ? `${dirty}；${describeNoise(noise, limits)}` : dirty)
    else if (noise) {
      if (load) notes.push(`${describeNoise(noise, limits)}；负载本身会抬高 busy / iowait，只记录不改负载推进判定`)
      else reasons.push(`空闲组 clean 记为 true，但${describeNoise(noise, limits)}`)
    }
    const signable = reasons.length === 0
    return { batch: win.batch, mode: win.mode ?? null, webRows: rows.length, sources, covered: win.covered === true, clean: win.clean === true,
      completed, oldestMs: win.oldestMs ?? null, host: win.host ?? null, limits, noise, signable, notes, reasons,
      label: signable ? (rows.length ? '可签收' : '演练/可签收') : '不可签收' }
  })
  return { limits: planLimits, batches, broken: input.window.filter(r => !r.ok).map(r => r.where) }
}

export function analyzeRounds(input) {
  const rounds = checked('round', input.round), groups = new Map()
  for (const r of rounds) {
    const k = groupKey(r)
    if (!groups.has(k)) groups.set(k, { sample: r.sample, trigger: r.trigger, cwd: r.cwd, head: r.head, command: commandLabel(r), gomaxprocs: r.gomaxprocs ?? null, rounds: [] })
    groups.get(k).rounds.push(r)
  }
  const ran = r => Array.isArray(r.leaves) && r.leaves.length > 0
  // lint / vet / build 这类非测试命令没有「用例」可实跑：正常完成不算未实跑，失败 / 超时 / 中断照列。
  const notTest = r => r.runner === null && r.outcome === 'completed'
  const groupList = [...groups.values()].map(g => {
    const executed = g.rounds.reduce((a,r)=>a+(r.leaves?.length ?? 0),0)
    const unique = new Set(g.rounds.flatMap(r => r.leaves ?? [])).size
    return { ...g, labels: g.rounds.map(r => r.label), runs: g.rounds.length, executed, unique, duplicate: executed-unique, ratio: executed ? (executed-unique)/executed : null }
  })
  const bySample = samples.map(sample => {
    const rs = rounds.filter(r => r.sample === sample), live = rs.filter(ran)
    const whole = rs.length && rs.every(r => !r.errors.length && !r.missing.length)
    return { sample, status: !rs.length ? '缺测' : !live.length ? '不可比' : whole ? '有证据' : '有证据（记录有缺字段或无效）',
      runs: rs.length, executed: live.reduce((a,r)=>a+r.leaves.length,0), unique: new Set(live.flatMap(r=>r.leaves)).size,
      cachedPkgs: rs.reduce((a,r)=>a+(r.cached?.length ?? 0),0), skipped: rs.reduce((a,r)=>a+(r.skipped?.length ?? 0),0),
      sumMs: rs.reduce((a,r)=>a+r.waitMs,0), notRun: rs.filter(r => !notTest(r) && !ran(r)).map(r => `${r.label}（${r.outcome}）`),
      byTrigger: Object.fromEntries([...new Set(rs.map(r=>r.trigger))].map(t => [t, rs.filter(r => r.trigger === t).length])) }
  })
  const clocks = new Set(rounds.map(r => r.clock))
  return { groups: groupList, bySample, rounds,
    unionMs: clocks.size <= 1 ? unionMs(rounds.map(r => [r.tTrigger, r.tEnd])) : null,
    sumMs: rounds.reduce((a,r)=>a+r.waitMs,0), mixedClocks: clocks.size > 1,
    broken: input.round.filter(r => !r.ok).map(r => r.where) }
}

export function buildReport(input) {
  const web = analyzeWeb(input), dev = analyzeRounds(input), win = analyzeWindows(input)
  const pc = input.plan ? validate('plan', input.plan) : null
  const b01 = pc && !pc.errors.length && !pc.missing.length ? '有证据' : '缺测'
  const webReady = b01 === '有证据' && web.cells.every(c => c.status === '有证据' && c.merged.comparable)
    && !web.reconcile.missing.length && !web.reconcile.duplicate.length && !web.reconcile.unplanned.length && !web.reconcile.broken.length
  const devReady = dev.bySample.every(s => s.status === '有证据') && !dev.broken.length
  const ready = webReady && devReady
  const gaps = []
  if (b01 === '缺测') gaps.push('B-01：缺 plan.json 或其必填字段不全，网页批无法按预登记编号对账')
  for (const c of web.cells) {
    if (c.status !== '有证据') gaps.push(`网页格 ${c.cell}：${c.status}`)
    if (!c.merged.comparable && c.status === '有证据') gaps.push(`网页格 ${c.cell}：批间时钟不一致，合并结果不可比`)
    for (const b of c.batches) if (!b.valid) gaps.push(`网页批 ${b.batch}（${c.cell}）不可签收：${b.reasons.join('；')}`)
  }
  for (const [k, v] of Object.entries(web.reconcile)) if (Array.isArray(v) && v.length) gaps.push(`预登记对账 ${k}：${v.join('，')}`)
  for (const s of dev.bySample) {
    if (s.status !== '有证据') gaps.push(`测试样本 ${s.sample}：${s.status}`)
    if (s.notRun.length) gaps.push(`测试样本 ${s.sample}：未实跑回合 ${s.notRun.join('，')}`)
  }
  for (const k of dev.broken) gaps.push(`回合记录无法解析：${k}`)
  if (dev.mixedClocks) gaps.push('回合跨多次开机（pi 时钟标识不一致），时段不能合并')
  // 没有 web 记录的窗口批次也要单列：只出现 window/*.jsonl 的批次法走网页格那条路。
  for (const b of win.batches) if (!b.signable) gaps.push(`窗口批 ${b.batch} 不可签收：${b.reasons.join('；')}`)
  for (const k of win.broken) gaps.push(`窗口记录无法解析：${k}`)
  const unique = [...new Set(gaps)]
  return { ready, webReady, devReady, b01, web, dev, windows: win, gaps: unique, markdown: render({ ready, webReady, devReady, b01, web, dev, windows: win, gaps: unique, dir: input.dir, plan: input.plan }) }
}

function render({ ready, webReady, devReady, b01, web, dev, windows, gaps, dir, plan }) {
  const dash = v => v == null ? '—' : v
  const out = [`# I0 性能基线报告 — ${basename(dir)}`, '', `**状态：${ready ? '就绪（可人工对账）' : '未就绪'}**（网页基线 ${webReady ? '齐' : '未齐'}；日常验证基线 ${devReady ? '齐' : '未齐'}）`, '']
  out.push('## 缺口清单', ...(gaps.length ? gaps.map(g => `- ${g}`) : ['- 无']), '')
  out.push(`## B-01 冻结条件 — ${b01}`, plan ? `- 环境：${plan.environment}` : '- 缺 plan.json', '')
  out.push('## B-02 / B-03 阅读与资源（Windows 浏览器经局域网直连树莓派）', '', '| 格 | 批 | 尝试 | 正确 | 错文 | 超时 | 其他失败 | 取消 | P50 | P95 | 同窗 busy / iowait | 最老待办 | 可签收 |', '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- | --- |')
  for (const c of web.cells) {
    if (!c.batches.length) { out.push(`| ${c.cell} | — | — | — | — | — | — | — | 不可用 | 不可用 | — | — | ${c.status} |`); continue }
    for (const b of c.batches) out.push(`| ${c.cell} | ${b.batch} | ${b.attempts} | ${b.correct} | ${b.tally.wrong} | ${b.tally.timeout} | ${b.tally.failure} | ${b.tally.cancelled} | ${show(b.p50)} | ${show(b.p95)} | ${b.host ? `${pct(b.host.busyPct)} / ${pct(b.host.iowaitPct)}` : '—'} | ${b.oldestMs ?? '—'} | ${b.valid ? '是' : `否：${b.reasons.join('；')}`} |`)
    const m = c.merged
    out.push(`| ${c.cell} | 合并 | ${m.attempts} | ${m.n} | | | | | ${show(m.p50)} | ${show(m.p95)} | | | ${m.comparable ? '可比' : '不可比'}（${c.status}；重复访问 ${c.repeats}，冷启动 ${c.cold}） |`)
  }
  out.push('', `预登记对账：${web.reconcile.planned === null ? '无 plan，无法对账' : `预定 ${web.reconcile.planned}，丢失 ${web.reconcile.missing.length}，重复 ${web.reconcile.duplicate.length}，计划外 ${web.reconcile.unplanned.length}`}`, '')
  out.push('## 窗口批次逐批判定（不依赖是否匹配到浏览器记录）', '')
  out.push(`噪声上限：busy ≤${windows.limits.hostBusyPctMax}%、iowait ≤${windows.limits.hostIowaitPctMax}%（plan.json 的 \`noise\` 段，缺席用预演期缺省值）`, '')
  out.push('| 批次 | 模式 | 浏览器记录 | covered | clean | 采样 busy / iowait | 执行完成 | 判定 | 原因 |', '| --- | --- | ---: | --- | --- | --- | ---: | --- | --- |')
  if (!windows.batches.length) out.push('| — | — | 0 | — | — | — | — | 无窗口记录 | — |')
  for (const b of windows.batches) out.push(`| ${b.batch} | ${b.mode ?? '—'} | ${b.webRows} | ${b.covered ? '是' : '否'} | ${b.clean ? '是' : '否'} | ${b.host ? `${pct(b.host.busyPct)} / ${pct(b.host.iowaitPct)}` : '—'} | ${b.completed ?? '—'} | ${b.label} | ${[...b.reasons, ...b.notes].join('；') || '—'} |`)
  out.push('')
  out.push('## B-05 日常验证成本（与网页测量分开的时间窗）', '', '| 样本 | 状态 | 回合 | 实跑 | 唯一 | 缓存包 | 跳过 | 等待合计 | 未实跑 |', '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |')
  for (const s of dev.bySample) out.push(`| ${s.sample} | ${s.status} | ${s.runs}（${Object.entries(s.byTrigger).map(([k,v])=>`${k} ${v}`).join('，') || '—'}） | ${s.executed} | ${s.unique} | ${s.cachedPkgs} | ${s.skipped} | ${ms(s.sumMs)} | ${s.notRun.length ? s.notRun.join('，') : '无'} |`)
  out.push('', `回合等待：分列合计 ${ms(dev.sumMs)}，同窗并集 ${dev.unionMs === null ? '不可比' : ms(dev.unionMs)}（并行区间不叠加）`, '')
  out.push('同输入同目的分组（实跑 − 唯一 = 重复候选；分母为零 → 不适用）', '', '| 样本 | 入口 | 类别与脱敏参数 | 回合 | 实跑 | 唯一 | 重复候选 | 比例 |', '| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |')
  for (const g of dev.groups) out.push(`| ${g.sample} | ${g.trigger} | ${g.command} | ${g.runs} | ${g.executed} | ${g.unique} | ${g.duplicate} | ${g.ratio === null ? '不适用' : `${(g.ratio*100).toFixed(1)}%`} |`)
  if (!dev.groups.length) out.push('| — | — | 无回合记录 | 0 | 0 | 0 | 0 | 不适用 |')
  out.push('', '回合明细（白名单字段）', '', '| 回合 | 样本 | 入口 | 类别与脱敏参数 | 结局 | 总等待 | 首反馈 | 实跑 / 唯一 / 缓存包 / 跳过 | 改动 / 可见 | 进程树 CPU | RSS 峰值 | 整机 busy / iowait | 容器新增 / 回收 / 一致 | 测试容器 CPU / 内存峰值 |', '| --- | --- | --- | --- | --- | ---: | ---: | --- | --- | ---: | ---: | --- | ---: | --- | --- |')
  for (const r of dev.rounds) {
    const scopes = r.containers?.scopes ?? []
    const cpu = scopes.reduce((a,s)=>a+(s.cpuSec ?? 0),0)
    const peak = !scopes.length || scopes.some(s => s.peakBytes == null) ? null : Math.max(...scopes.map(s => s.peakBytes))
    const first = r.tFirstFeedback === null || r.tFirstFeedback === undefined ? '无' : ms(r.tFirstFeedback - r.tTrigger)
    out.push(`| ${r.label} | ${r.sample} | ${r.trigger} | ${commandLabel(r)} | ${r.outcome} | ${ms(r.waitMs)} | ${first} | ${r.leaves?.length ?? '-'} / ${r.unique ?? '-'} / ${r.cached?.length ?? '-'} / ${r.skipped?.length ?? '-'} | ${dash(r.changed?.length)} / ${dash(r.visible?.length)} | ${r.tree?.cpuSec?.toFixed(2) ?? 'null'}s | ${mib(r.tree?.peakRssBytes)} | ${pct(r.host?.busyPct)} / ${pct(r.host?.iowaitPct)} | ${r.containers?.created?.length ?? 'null'} / ${r.containers?.reaped?.length ?? 'null'} / ${r.containers?.consistent === true ? '是' : '否'} | ${scopes.length ? `${cpu.toFixed(2)}s / ${mib(peak)}` : '—'} |`)
  }
  if (!dev.rounds.length) out.push('| — | — | — | 无回合记录 | | | | | | | | | | |')
  out.push('', '## B-04 建议与反证', ready ? '- 两条基线齐备，进入人工对账后再给首选与备选。' : '- 未就绪：只列缺口与最小补测，不给优化排位。', '')
  return out.join('\n')
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2]) { console.error('用法: node report.mjs <证据根>/<runId>'); process.exit(2) }
  const report = buildReport(loadRun(resolve(process.argv[2])))
  console.log(report.markdown)
  process.exit(report.ready ? 0 : 1)
}

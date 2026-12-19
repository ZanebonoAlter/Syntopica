// 离线报告最小回归集：对应 spec Scenario。node --test 运行，不联网、不启动业务实例。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { nearestRank, unionMs, sanitizeArg, buildReport, loadRun, analyzeRounds } from './report.mjs'
import { samples, validate } from './lib/records.mjs'
import { diffContainers, planCommand, parseGo, parseVitest } from './measure-verify.mjs'

const browser = 'browser:win11-edge-a', pi = 'pi:boot-a'
const webRow = (batch, op, action, load, start, dur, outcome = 'correct', extra = {}) => ({ schemaVersion: 1, environment: 'env-A', source: 'win-lan', batch, op, action, load, clock: browser, endClock: browser, start, end: start + dur, outcome, foreground: true, calibrated: true, errorMs: 0.5, identity: true, painted: true, interactive: true, ...extra })
const winRow = (batch, start, end, extra = {}) => ({ schemaVersion: 1, environment: 'env-A', batch, clock: pi, start, end, covered: true, clean: true, completed: 0, oldestMs: 10, host: { busyPct: 10, iowaitPct: 1, readSectors: 100, writeSectors: 100, ioTicksMs: 5, minAvailableBytes: 1e9 }, ...extra })
const host = { busyPct: 20, iowaitPct: 2, readSectors: 10, writeSectors: 10, ioTicksMs: 1, minAvailableBytes: 1e9 }
const tree = { cpuSec: 1.5, peakRssBytes: 2e8, readBytes: 1e6, writeBytes: 1e6 }
const containers = { created: [], reaped: [], scopes: [], consistent: true, error: null }
const roundRow = (label, sample, trigger, t, extra = {}) => ({ schemaVersion: 1, environment: 'env-A', label, sample, trigger, cwd: 'backend-go', head: 'h1', dirty: true, goVersion: 'go1.27', command: ['go','test'], argv: ['go','test','-short','-json','./internal/x'], env: { GOMAXPROCS: '2' }, runner: 'go', clock: pi, tTrigger: t, tFirstFeedback: t + 100, tEnd: t + 1000, waitMs: 1000, outcome: 'completed', leaves: ['p:TestA','p:TestB'], unique: 2, cached: [], skipped: [], host, tree, containers, changed: ['a.go'], visible: ['a.go','b.go'], ...extra })
const plan = () => ({ schemaVersion: 1, environment: 'env-A', isolationEvidence: 'compose-i0', frozen: { seed: 1 }, limits: { noise: 5 }, batches: [], rounds: [], diagnostics: [], correctness: [], recommendations: [] })
const planFor = rows => ({ ...plan(), batches: [...new Set(rows.map(r => r.batch))].map(id => ({ id, ops: rows.filter(r => r.batch === id).map(r => r.op) })) })
const row = r => ({ ok: true, row: r })
const input = ({ p = plan(), web = [], window = [], round = [] } = {}) => ({ dir: 'evidence/test', plan: p, web: web.map(row), window: window.map(row), round: round.map(row) })
function fullWeb() {
  const web = [], window = []
  for (const [k, [action, load]] of [['switch','idle'],['open','idle'],['switch','load'],['open','load']].entries()) {
    for (let i = 0; i < 3; i++) web.push(webRow(`b-${action}-${load}`, `op${i}`, action, load, 1000 + k*5000 + i*10, 5 + i))
    window.push(winRow(`b-${action}-${load}`, 900 + k*5000, 1100 + k*5000, { completed: load === 'load' ? 10 : 0 }))
  }
  return { web, window }
}
const fullRound = () => samples.map((s, i) => roundRow(`r-${s}`, s, 'manual', 100000 + i*2000))
const cellOf = (report, cell) => report.web.cells.find(c => c.cell === cell)
const sampleOf = (d, sample) => d.bySample.find(s => s.sample === sample)
const invalidBatch = (report, cell) => cellOf(report, cell).batches[0]

test('对账与分位数：20 次正确 1–20 ms 加 1 次超时 → 尝试 21、P50=10、P95=19', () => {
  const rows = Array.from({ length: 20 }, (_, i) => webRow('b1', `op${i}`, 'open', 'idle', 1000, i + 1))
  rows.push(webRow('b1', 'op20', 'open', 'idle', 1000, 3000, 'timeout'))
  const cell = cellOf(buildReport(input({ p: planFor(rows), web: rows, window: [winRow('b1', 900, 5000)] })), 'open/idle')
  assert.equal(cell.batches[0].attempts, 21)
  assert.deepEqual([cell.batches[0].tally.correct, cell.batches[0].tally.timeout], [20, 1])
  assert.deepEqual([cell.batches[0].p50, cell.batches[0].p95, cell.merged.p50, cell.merged.p95], [10, 19, 10, 19])
})

test('仅完成一条基线：只有网页或只有测试都返回未就绪并列出缺失清单', () => {
  const w = fullWeb()
  const onlyWeb = buildReport(input({ p: planFor(w.web), ...w }))
  assert.deepEqual([onlyWeb.webReady, onlyWeb.devReady, onlyWeb.ready], [true, false, false])
  assert.ok(samples.every(s => onlyWeb.gaps.some(g => g.includes(`${s}：缺测`))))
  const onlyDev = buildReport(input({ round: fullRound() }))
  assert.deepEqual([onlyDev.webReady, onlyDev.devReady, onlyDev.ready], [false, true, false])
  assert.ok(onlyDev.gaps.some(g => g.includes('switch/idle：缺测')))
  assert.match(onlyDev.markdown, /未就绪/)
  const both = buildReport(input({ p: planFor(w.web), ...w, round: fullRound() }))
  assert.equal(both.ready, true)
})

test('缺格或负载无效：缺格、负载未推进、空闲受污染、测试占用同窗、来源不符均不可签收', () => {
  const base = fullWeb()
  const keep = r => r.batch !== 'b-open-load'
  const missing = buildReport(input({ p: planFor(base.web.filter(keep)), web: base.web.filter(keep), window: base.window }))
  assert.deepEqual([cellOf(missing, 'open/load').status, missing.ready], ['缺测', false])
  const patchWin = (batch, patch) => base.window.map(w => w.batch === batch ? { ...w, ...patch } : w)
  const invalid = (report, cell) => cellOf(report, cell).batches[0]
  const stalled = buildReport(input({ p: planFor(base.web), web: base.web, window: patchWin('b-switch-load', { completed: 0 }) }))
  assert.match(invalid(stalled, 'switch/load').reasons.join(), /负载未实际推进/)
  const dirty = buildReport(input({ p: planFor(base.web), web: base.web, window: patchWin('b-open-idle', { clean: false }) }))
  assert.match(invalid(dirty, 'open/idle').reasons.join(), /空闲组受日常批处理污染/)
  const overlap = buildReport(input({ p: planFor(base.web), ...base, round: [roundRow('x', 'be-single', 'gate', 6000, { tEnd: 6050, waitMs: 50 })] }))
  assert.match(invalid(overlap, 'open/idle').reasons.join(), /测试采样占用同一窗口/)
  assert.equal(invalid(overlap, 'open/load').valid, true)
  for (const source of ['loopback', 'desktop', 'simulated']) {
    const bad = buildReport(input({ p: planFor(base.web), web: base.web.map(r => r.batch === 'b-switch-idle' ? { ...r, source } : r), window: base.window }))
    assert.match(invalid(bad, 'switch/idle').reasons.join(), /来源不是 win-lan/)
    assert.equal(bad.webReady, false)
  }
  assert.ok([stalled, dirty, overlap].every(r => r.ready === false))
})

test('终点无效与编号冲突：导语、遮挡或重复操作号不能记作正确完成', () => {
  const base = fullWeb()
  const wrongEnd = buildReport(input({ p: planFor(base.web), ...base, web: base.web.map(r => r.op === 'op0' && r.batch === 'b-open-idle' ? { ...r, painted: false } : r) }))
  assert.match(invalidBatch(wrongEnd, 'open/idle').reasons.join(), /终点无效/)
  const dup = [...base.web, webRow('b-open-idle', 'op0', 'open', 'idle', 7000, 9)]
  const conflict = buildReport(input({ p: planFor(base.web), ...base, web: dup }))
  assert.deepEqual(conflict.web.reconcile.duplicate, ['b-open-idle/op0×2'])
  assert.equal(conflict.webReady, false)
  const lost = buildReport(input({ p: planFor(base.web), ...base, web: base.web.slice(1) }))
  assert.deepEqual(lost.web.reconcile.missing, ['b-switch-idle/op0'])
})

test('一次小改动触发多种验证：按入口分列，并行区间不叠加', () => {
  const d = analyzeRounds(input({ round: [
    roundRow('m', 'be-single', 'manual', 0, { tEnd: 1000 }),
    roundRow('g', 'be-single', 'gate', 500, { tEnd: 1500, changed: ['a.go','c.go'], visible: ['a.go','b.go','c.go','d.go'] }),
    roundRow('n', 'be-single', 'manual', 5000, { tEnd: 6000 }),
  ] }))
  assert.deepEqual([d.sumMs, d.unionMs], [3000, 2500])
  assert.deepEqual(sampleOf(d, 'be-single').byTrigger, { manual: 2, gate: 1 })
  assert.deepEqual(d.groups.map(g => [g.trigger, g.runs]), [['manual', 2], ['gate', 1]])
})

test('选择范围不等于实跑：包缓存不折算用例，未启动不报通过', () => {
  const d = analyzeRounds(input({ round: [
    roundRow('c', 'be-single', 'gate', 0, { leaves: [], unique: 0, cached: ['p:x'], outcome: 'cached-only' }),
    roundRow('n', 'be-single', 'gate', 2000, { leaves: [], unique: 0, skipped: ['p:TestSkip'], outcome: 'no-tests' }),
  ] }))
  const s = sampleOf(d, 'be-single')
  assert.deepEqual([s.status, s.executed, s.cachedPkgs, s.skipped], ['不可比', 0, 1, 1])
  assert.deepEqual(s.notRun, ['c（cached-only）', 'n（no-tests）'])
  assert.equal(d.groups[0].ratio, null)
  const report = buildReport(input({ round: fullRound().map(r => r.sample === 'cross' ? { ...r, leaves: [], cached: ['p:x'] } : r) }))
  assert.equal(report.devReady, false)
  assert.ok(report.gaps.some(g => g.includes('cross：不可比')))
})

test('同输入重复与必要重试：3 实跑 / 2 唯一 / 1 重复候选，修复后复测与巡检另计', () => {
  const d = analyzeRounds(input({ round: [
    roundRow('a', 'be-single', 'gate', 0, { leaves: ['p:Test1', 'p:Test2'] }),
    roundRow('b', 'be-single', 'gate', 5000, { leaves: ['p:Test1'], unique: 1 }),
    roundRow('f', 'be-single', 'manual', 9000, { head: 'h2', leaves: ['p:Test1'], unique: 1 }),
    roundRow('p', 'be-single', 'patrol', 12000, { leaves: ['p:Test1'], unique: 1 }),
  ] }))
  const g = d.groups.find(x => x.labels.includes('a'))
  assert.deepEqual([g.runs, g.executed, g.unique, g.duplicate, g.ratio], [2, 3, 2, 1, 1/3])
  assert.equal(d.groups.find(x => x.labels.includes('f')).duplicate, 0)
  assert.equal(d.groups.find(x => x.labels.includes('p')).trigger, 'patrol')
  assert.equal(d.groups.length, 3)
})

test('跨机时钟：树莓派时钟不能记作浏览器计时，批间时钟不同不可合并', () => {
  const base = fullWeb()
  const mixed = buildReport(input({ p: planFor(base.web), ...base, web: base.web.map(r => r.batch === 'b-switch-idle' ? { ...r, clock: pi, endClock: pi } : r) }))
  assert.match(invalidBatch(mixed, 'switch/idle').reasons.join(), /跨机或异源时钟/)
  const second = base.web.filter(r => r.batch === 'b-open-idle').map(r => ({ ...r, batch: 'b-open-idle-2', clock: 'browser:win11-edge-b', endClock: 'browser:win11-edge-b', start: r.start + 9000, end: r.end + 9000 }))
  const two = buildReport(input({ p: planFor([...base.web, ...second]), ...base, web: [...base.web, ...second], window: [...base.window, winRow('b-open-idle-2', 9900, 10100)] }))
  const cell = cellOf(two, 'open/idle')
  assert.equal(cell.batches.filter(b => b.valid).length, 2)
  assert.equal(cell.merged.comparable, false)
  assert.equal(two.webReady, false)
  assert.equal(analyzeRounds(input({ round: [roundRow('a', 'be-single', 'gate', 0), roundRow('b', 'be-single', 'gate', 5000, { clock: 'pi:boot-b' })] })).unionMs, null)
})

test('最近秩与区间并集', () => {
  assert.equal(nearestRank([], 0.5), null)
  assert.equal(nearestRank([5], 0.95), 5)
  assert.equal(nearestRank([20, 1, 10, NaN], 0.5), 10)
  assert.equal(unionMs([[0, 1000], [500, 1500], [2000, 2100]]), 1600)
  assert.equal(unionMs([]), null)
})

test('共享输出脱敏：不含私有地址、正文备注、临时路径与叶子名', () => {
  assert.equal(sanitizeArg('/home/u/secret/x.test.ts'), '<abs>')
  assert.equal(sanitizeArg('--token=abc123'), '--token=<redacted>')
  assert.equal(sanitizeArg('http://192.168.1.2:5100/api?x=1'), '<url>')
  assert.equal(sanitizeArg('192.168.1.2'), '<ip>')
  assert.equal(sanitizeArg('--outputFile=/tmp/v.json'), '--outputFile=<tmp>')
  assert.equal(sanitizeArg('./internal/platform/jsonutil'), './internal/platform/jsonutil')
  const r = roundRow('x', 'fe-single', 'manual', 0, { argv: ['pnpm','test:unit','app/a.test.ts','--maxWorkers=2','--outputFile=/tmp/vitest-abc/vitest.json'], command: ['pnpm','test:unit'], note: '私有备注 10.0.0.5', leaves: ['app/a.test.ts:私有用例名'] })
  const md = buildReport(input({ round: [r] })).markdown
  assert.doesNotMatch(md, /私有备注|10\.0\.0\.5|vitest-abc|私有用例名/)
  assert.match(md, /pnpm test:unit app\/a\.test\.ts --maxWorkers=2 --outputFile=<tmp>/)
})

test('Go 叶子结果：父测试不重复计，缓存包不计实跑，跳过分列，首反馈取最早叶子', () => {
  const t = s => `2026-12-14T20:00:00.${s}+08:00`
  const events = [
    { Time: t('1'), Action: 'run', Package: 'a', Test: 'TestFoo' },
    { Time: t('200'), Action: 'pass', Package: 'a', Test: 'TestFoo/sub' },
    { Time: t('300'), Action: 'pass', Package: 'a', Test: 'TestFoo' },
    { Time: t('400'), Action: 'pass', Package: 'a', Test: 'TestBar' },
    { Time: t('5'), Action: 'output', Package: 'b', Output: 'ok  \tb\t(cached)\t\n' },
    { Time: t('500000001'), Action: 'pass', Package: 'b', Test: 'TestCached' },
    { Time: t('600'), Action: 'skip', Package: 'c', Test: 'TestZ' },
    { Time: t('700'), Action: 'fail', Package: 'c', Test: 'TestW' },
  ]
  const r = parseGo(events.map(e => JSON.stringify(e)).join('\n'))
  assert.deepEqual(r.leaves.sort(), ['a:TestBar', 'a:TestFoo/sub', 'c:TestW'])
  assert.deepEqual([r.cached, r.skipped], [['b'], ['c:TestZ']])
  assert.equal(r.tFirstFeedback, Date.parse(t('200')))
  assert.equal(r.tFirstFail, Date.parse(t('700')))
})

test('Vitest 叶子结果与命令改写：补 -json / json reporter，不插入 --', () => {
  const json = { startTime: 1000, testResults: [{ name: 'app/a.test.ts', startTime: 1000, assertionResults: [{ fullName: 'a', status: 'passed', duration: 5 }, { fullName: 'b', status: 'skipped', duration: 0 }, { fullName: 'c', status: 'failed', duration: 7 }] }] }
  const r = parseVitest(JSON.stringify(json))
  assert.deepEqual([r.leaves, r.skipped, r.tFirstFeedback, r.tFirstFail], [['app/a.test.ts:a', 'app/a.test.ts:c'], ['app/a.test.ts:b'], 1005, 1007])
  const go = planCommand(['GOMAXPROCS=2', 'go', 'test', '-short', '-p', '2', './internal/x'])
  assert.deepEqual([go.argv, go.env, go.runner], [['go','test','-short','-p','2','./internal/x','-json'], { GOMAXPROCS: '2' }, 'go'])
  assert.equal(planCommand(['go','test','-json=true','./x']).argv.at(-1), './x')
  const v = planCommand(['pnpm','test:unit','app/a.test.ts','--maxWorkers=2'])
  try {
    assert.deepEqual(v.argv.slice(0, 5), ['pnpm','test:unit','app/a.test.ts','--maxWorkers=2','--reporter=json'])
    assert.equal(v.argv.includes('--'), false)
    assert.equal(v.runner, 'vitest')
  } finally { rmSync(v.tmpDir, { recursive: true, force: true }) }
  assert.throws(() => planCommand(['pnpm','test:unit','--','app/a.test.ts']), /不要插入 --/)
  assert.equal(planCommand(['golangci-lint','run','./...']).runner, null)
})

test('非测试回合：lint / vet / build 的 runner 为 null 不算缺字段，完成的不列未实跑，失败的照列', () => {
  const nontest = (label, sample, t, extra = {}) => roundRow(label, sample, 'gate', t, { command: ['go','vet','./...'], argv: ['go','vet','./...'], runner: null, leaves: null, unique: null, cached: null, skipped: null, ...extra })
  const d = analyzeRounds(input({ round: [nontest('v', 'cross', 0), nontest('b', 'cross', 1000, { tEnd: 2000, waitMs: 1000, outcome: 'failed', exitCode: 1 }), roundRow('t', 'cross', 'gate', 3000)] }))
  assert.equal(sampleOf(d, 'cross').status, '有证据')
  assert.deepEqual(sampleOf(d, 'cross').notRun, ['b（failed）'])
  const rep = buildReport(input({ round: [...fullRound(), nontest('v', 'cross', 90000)] }))
  assert.equal(rep.devReady, true)
  assert.ok(!rep.gaps.some(g => g.includes('v（')))
  const { runner, ...noRunner } = nontest('x', 'cross', 0)
  assert.ok(validate('round', noRunner).missing.includes('runner'))
  assert.ok(validate('round', nontest('y', 'cross', 0, { runner: 'make' })).errors.includes('运行器错误'))
  assert.deepEqual(validate('round', nontest('z', 'cross', 0)), { missing: [], errors: [] })
})

test('容器回收：只回收本窗口新增（含兜底标签），启动前集合不动', () => {
  const d = diffContainers(['a','b'], { after: ['a','b','c'], labeled: ['b','d'] })
  assert.deepEqual([d.created, d.reaped.sort()], [['c'], ['c','d']])
  assert.deepEqual(diffContainers(['a'], { after: ['a'], labeled: ['a'] }), { created: [], reaped: [] })
})

test('从证据目录读取：无法解析的行、缺目录都计入缺口并输出未就绪', () => {
  const dir = mkdtempSync(join(tmpdir(), 'syntopica-i0-test-'))
  try {
    mkdirSync(join(dir, 'round'))
    writeFileSync(join(dir, 'plan.json'), JSON.stringify(plan()))
    writeFileSync(join(dir, 'round', 'r.jsonl'), `${JSON.stringify(roundRow('r', 'be-single', 'manual', 0))}\n不是 json\n`)
    const rep = buildReport(loadRun(dir))
    assert.equal(rep.ready, false)
    for (const c of ['switch/idle','open/idle','switch/load','open/load']) assert.ok(rep.gaps.some(g => g.includes(`${c}：缺测`)))
    assert.ok(rep.gaps.some(g => g.includes('无法解析')))
    assert.match(rep.markdown, /未就绪/)
    const empty = buildReport(loadRun(join(dir, 'nope')))
    assert.equal(empty.ready, false)
    // 四格 + 每个开发侧样本各一条「缺测」，外加目录不存在时的 B-01 缺口
    assert.deepEqual([empty.gaps.length, empty.webReady, empty.devReady], [5 + samples.length, false, false])
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

// ——— 宿主噪声：把「靠人眼看资源字段」变成脚本判定（design.md B-02/B-03） ———
const noiseCaps = { hostBusyPctMax: 15, hostIowaitPctMax: 10 }
const noiseOf = (busyPct, iowaitPct, sampleTs = 12000) => ({ sampleTs, busyPct, iowaitPct, limits: { ...noiseCaps } })
const sceneOf = (report, batch) => report.windows.batches.find(b => b.batch === batch)

test('空闲窗口宿主噪声：超限判不可签收并单列，老记录（clean=true）按同一口径重算，上限来自 plan', () => {
  const noisy = winRow('b-idle', 0, 30000, { mode: 'idle', clean: false, interference: { hostNoise: noiseOf(19.46, 1.09), noiseLimits: noiseCaps } })
  assert.deepEqual(validate('window', noisy), { missing: [], errors: [] })
  const rep = buildReport(input({ window: [noisy] }))
  const s = sceneOf(rep, 'b-idle')
  assert.deepEqual([s.label, s.signable], ['不可签收', false])
  assert.match(s.reasons.join(), /空闲组 clean=false/)
  assert.match(s.reasons.join(), /宿主噪声超限：busy 19\.5%（上限 15%）/)
  assert.ok(rep.gaps.includes(`窗口批 b-idle 不可签收：${s.reasons.join('；')}`))
  assert.match(rep.markdown, /\| b-idle \| idle \| 0 \| 是 \| 否 \|/)

  // 预演那批的实际形态：当场没判噪声（clean=true），只有整窗 host 超限，报告不得放过。
  const legacy = winRow('b-legacy', 0, 30000, { mode: 'idle', host: { busyPct: 19.46, iowaitPct: 1.09, readSectors: 1, writeSectors: 1, ioTicksMs: 1, minAvailableBytes: 1e9 } })
  const old = buildReport(input({ p: planFor([]), window: [legacy] }))
  assert.equal(legacy.clean, true)
  assert.equal(sceneOf(old, 'b-legacy').label, '不可签收')
  assert.match(sceneOf(old, 'b-legacy').reasons.join(), /clean 记为 true，但宿主噪声超限/)

  // 上限写进 plan 就按 plan 判：25% 时同一批不再是噪声。
  const relaxed = buildReport(input({ p: { ...plan(), noise: { hostBusyPctMax: 25, hostIowaitPctMax: 10 } }, window: [legacy] }))
  assert.deepEqual([sceneOf(relaxed, 'b-legacy').signable, sceneOf(relaxed, 'b-legacy').label], [true, '演练/可签收'])

  // 契约自洽：idle 记了宿主噪声却仍 clean=true 的记录直接判无效（这是本轮要堵的那个洞）。
  const contradictory = winRow('b-bad', 0, 30000, { mode: 'idle', clean: true, interference: { hostNoise: noiseOf(19.46, 1.09) } })
  assert.ok(validate('window', contradictory).errors.includes('空闲窗口宿主噪声超限却仍标 clean'))
})

test('空闲窗口干净：有 win-lan 记录记可签收，只有窗口记录记演练/可签收', () => {
  const clean = winRow('b-idle-clean', 0, 30000, { mode: 'idle' })
  const w = webRow('b-idle-clean', 'op0', 'switch', 'idle', 1000, 5)
  const s = sceneOf(buildReport(input({ p: planFor([w]), web: [w], window: [clean] })), 'b-idle-clean')
  assert.deepEqual([s.signable, s.label, s.reasons, s.notes.length], [true, '可签收', [], 0])
  const solo = buildReport(input({ window: [clean] }))
  assert.deepEqual([sceneOf(solo, 'b-idle-clean').label, solo.gaps.filter(g => g.startsWith('窗口批')).length], ['演练/可签收', 0])
})

test('负载窗口噪声超限：只记 hostNoise 不改 clean，也不阻断负载推进判定', () => {
  const loadWin = winRow('b-load-noise', 0, 30000, {
    mode: 'load', completed: 12, progress: { completed: 12, failed: 0 },
    host: { busyPct: 31.5, iowaitPct: 2, readSectors: 9, writeSectors: 9, ioTicksMs: 9, minAvailableBytes: 1e9 },
    interference: { hostNoise: noiseOf(31.5, 2, null), noiseLimits: noiseCaps },
  })
  assert.deepEqual(validate('window', loadWin), { missing: [], errors: [] })
  const s = sceneOf(buildReport(input({ window: [loadWin] })), 'b-load-noise')
  assert.deepEqual([loadWin.clean, s.signable, s.reasons, s.label], [true, true, [], '演练/可签收'])
  assert.match(s.notes.join(), /宿主噪声超限：busy 31\.5%（上限 15%）/)
  assert.match(s.notes.join(), /只记录不改负载推进判定/)
  assert.match(s.notes.join(), /整窗区间差/)
})

test('没有 web 批次记录时：缺口清单逐个单列窗口批原因（未覆盖 / 负载未推进 / 来源不符）', () => {
  const cov = winRow('b-uncovered', 0, 30000, { mode: 'idle', covered: false })
  const stalled = winRow('b-stalled', 0, 30000, { mode: 'load', completed: 0, progress: { completed: 0, failed: 0 } })
  const rep = buildReport(input({ window: [cov, stalled] }))
  assert.equal(rep.windows.batches.length, 2)
  assert.ok(!rep.web.cells.some(c => c.batches.length))
  assert.ok(rep.gaps.some(g => g.startsWith('窗口批 b-uncovered 不可签收：') && g.includes('covered=false')))
  assert.ok(rep.gaps.some(g => g.startsWith('窗口批 b-stalled 不可签收：') && g.includes('负载未实际推进')))
  assert.match(rep.markdown, /## 窗口批次逐批判定/)
  const offLan = buildReport(input({ web: [webRow('b-src', 'op0', 'open', 'idle', 1000, 5, 'correct', { source: 'loopback' })], window: [winRow('b-src', 0, 30000, { mode: 'idle' })] }))
  assert.match(sceneOf(offLan, 'b-src').reasons.join(), /来源不是 win-lan（loopback）/)
  assert.equal(sceneOf(offLan, 'b-src').webRows, 1)
})

export const schemaVersion = 1
export const samples = ['fe-single', 'fe-batch', 'fe-shard', 'fe-full', 'be-single', 'cross', 'reverify']
export const triggers = ['controlled', 'manual', 'gate', 'patrol']
export const runners = ['go', 'vitest'] // null = 非测试命令（lint / vet / build）
export const outcomes = ['correct', 'wrong', 'timeout', 'failure', 'cancelled']
export const cells = ['switch/idle', 'open/idle', 'switch/load', 'open/load']
export const number = x => Number.isFinite(x) && x >= 0
export const string = x => typeof x === 'string' && x.trim().length > 0
export const hostFields = ['busyPct', 'iowaitPct', 'readSectors', 'writeSectors', 'ioTicksMs', 'minAvailableBytes']
const fields = {
  plan: 'environment isolationEvidence frozen limits batches rounds diagnostics correctness recommendations',
  web: 'environment source batch op action load clock endClock start end outcome foreground calibrated errorMs',
  window: 'environment batch clock start end covered clean completed oldestMs host',
  round: 'environment label sample trigger cwd head dirty goVersion command argv clock tTrigger tEnd outcome host tree containers',
}
const stringList = x => Array.isArray(x) && x.every(string)

export function validate(kind, r) {
  const missing = [], errors = []
  if (!r || typeof r !== 'object' || Array.isArray(r)) return { missing: [kind], errors: ['记录格式错误'] }
  for (const key of ['schemaVersion', ...fields[kind].split(' ')]) {
    if (r[key] == null || r[key] === '') missing.push(key)
  }
  if (r.schemaVersion !== schemaVersion || !string(r.environment)) errors.push('版本或环境错误')
  if (kind === 'plan' && (!Array.isArray(r.batches) || !Array.isArray(r.rounds))) errors.push('计划格式错误')
  if (kind === 'window' || kind === 'web') {
    if (!string(r.batch) || !string(r.clock) || !number(r.start) || !number(r.end) || r.end < r.start) errors.push('时段错误')
  }
  if (kind === 'web') {
    if (!string(r.op) || !cells.includes(`${r.action}/${r.load}`) || !outcomes.includes(r.outcome)) errors.push('操作或结局错误')
    if (!r.clock?.startsWith?.('browser:') || r.endClock !== r.clock) errors.push('跨机或异源时钟')
    if (r.outcome === 'correct' && (r.identity !== true || r.painted !== true || r.interactive !== true)) errors.push('终点无效')
  }
  if (kind === 'round') {
    if (!samples.includes(r.sample) || !triggers.includes(r.trigger) || !string(r.label)) errors.push('样本或入口错误')
    // runner 是显式三态：go / vitest / null（非测试命令）；缺键才算缺字段。
    if (!('runner' in r)) missing.push('runner')
    else if (r.runner !== null && !runners.includes(r.runner)) errors.push('运行器错误')
    const { tTrigger, tFirstFeedback, tEnd } = r
    if (!number(tTrigger) || !number(tEnd) || tEnd < tTrigger) errors.push('回合时间错误')
    if (tFirstFeedback != null && (!number(tFirstFeedback) || tFirstFeedback < tTrigger || tFirstFeedback > tEnd)) errors.push('首反馈时间错误')
    if (!stringList(r.command) || !stringList(r.argv)) errors.push('命令格式错误')
    for (const key of ['leaves', 'cached', 'skipped']) {
      if (r[key] != null && !stringList(r[key])) errors.push('结果格式错误')
    }
    for (const key of ['cpuSec','peakRssBytes','readBytes','writeBytes']) if (!number(r.tree?.[key])) missing.push(`tree.${key}`)
    const c = r.containers
    if (!c || typeof c !== 'object') missing.push('containers')
    else {
      for (const key of ['created','reaped','scopes']) if (!stringList(c[key])) missing.push(`containers.${key}`)
      if (typeof c.consistent !== 'boolean') missing.push('containers.consistent')
    }
  }
  if (kind === 'round' || kind === 'window') {
    if (!string(r.clock) || !r.clock.startsWith('pi:')) errors.push('不是树莓派时钟')
    for (const key of hostFields) if (!number(r.host?.[key])) missing.push(`host.${key}`)
  }
  // 噪声判定是结论，不是缺字段：idle 窗口一旦记了 hostNoise 就必须 clean=false（load 窗口只记录、不改负载推进判定）。
  const noise = r.interference?.hostNoise
  if (kind === 'window' && noise != null) {
    const lim = noise.limits
    if (typeof noise !== 'object' || !Number.isFinite(lim?.hostBusyPctMax) || !Number.isFinite(lim?.hostIowaitPctMax))
      errors.push('宿主噪声字段错误')
    else if (!(noise.busyPct > lim.hostBusyPctMax) && !(noise.iowaitPct > lim.hostIowaitPctMax))
      errors.push('宿主噪声未超过记录的上限')
    else if (r.mode !== 'load' && r.clean !== false) errors.push('空闲窗口宿主噪声超限却仍标 clean')
  }
  if (kind === 'round' && r.containers?.consistent === false) errors.push('回收后容器集合与启动前不一致')
  return { missing, errors }
}

// Cache markers may arrive after replayed leaf events. Finalize only after package output ends.
export function goResults(events) {
  const cached = new Set(), parents = new Set(), results = []
  for (const e of events) {
    if (!e.Test && /^ok\s+.*\(cached\)\s*$/.test(e.Output ?? '')) cached.add(e.Package)
    if (!e.Test || !['pass','fail','skip'].includes(e.Action)) continue
    const id = `${e.Package}:${e.Test}`
    for (let i = e.Test.indexOf('/'); i >= 0; i = e.Test.indexOf('/', i+1)) parents.add(`${e.Package}:${e.Test.slice(0,i)}`)
    results.push({ id, pkg: e.Package, action: e.Action })
  }
  const leaves = [], skipped = []
  for (const {id,pkg,action} of results) {
    if (!cached.has(pkg) && !parents.has(id)) (action === 'skip' ? skipped : leaves).push(id)
  }
  return { leaves, skipped, cached: [...cached] }
}

export function vitestResults(json) {
  const leaves = [], skipped = []
  for (const file of json.testResults) for (const a of file.assertionResults) {
    if (!string(file.name) || !string(a.fullName)) throw Error('缺少用例身份')
    const id = `${file.name}:${a.fullName}`
    if (['passed','failed'].includes(a.status)) leaves.push(id)
    else if (['pending','skipped','todo','disabled'].includes(a.status)) skipped.push(id)
    else throw Error('未知 Vitest 结果')
  }
  return { leaves, skipped, cached: [] }
}

// 单回合验证成本：把命令放进独立进程组执行，记录等待、叶子结果与同窗资源。
// 原始输出留在证据根（本地、已 gitignore）。
// 硬性回收：命令期间新增的容器一律 docker rm -f，结束后容器集合必须回到启动前快照。
import { spawn, execFileSync } from 'node:child_process'
import { appendFileSync, closeSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { schemaVersion, samples, triggers, goResults, vitestResults } from './lib/records.mjs'
import { clock, intervalMs, startSampling } from './lib/host-sample.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(here, '..', '..', '..')
const defaultEvidence = join(repoRoot, 'docs/srs/architecture-evolution/i0-evidence')
const usage = `用法: node measure-verify.mjs --sample <${samples.join('|')}> --trigger <${triggers.join('|')}> --label <id> --round <runId> --cwd <dir> [--note <文本>]... [--changed <路径>]... [--visible <路径>]... [--evidence <dir>] [--timeout-min <分钟>] [--settle-ms <毫秒>] -- <命令...>
证据根默认 docs/srs/architecture-evolution/i0-evidence/；记录写到 <证据根>/<runId>/round/<label>.jsonl，原始输出写到 raw/。
退出码: 0 完成且有实跑 / 1 失败 / 3 容器集合与启动前不一致或 docker 不可用 / 4 未执行任何用例（含只有包缓存）/ 124 超时 / 130 被中断`

function parse(argv) {
  const cut = argv.indexOf('--')
  if (cut < 0) throw Error('缺少 -- 与命令')
  const [head, command] = [argv.slice(0,cut), argv.slice(cut+1)]
  const opt = { evidence: defaultEvidence, timeoutMin: 10, settleMs: 1500, note: [], changed: [], visible: [] }
  const single = new Set(['sample','trigger','label','round','cwd','evidence','timeout-min','settle-ms'])
  for (let i = 0; i < head.length; i++) {
    const flag = head[i].replace(/^--/,''), key = flag.replace(/-([a-z])/g,(_,c)=>c.toUpperCase())
    if (single.has(flag)) opt[key] = head[++i]
    else if (flag === 'note' || flag === 'changed' || flag === 'visible') opt[flag].push(head[++i])
    else throw Error(`未知参数 ${head[i]}`)
  }
  if (!samples.includes(opt.sample) || !triggers.includes(opt.trigger)) throw Error('--sample / --trigger 取值非法')
  for (const k of ['label','round','cwd']) if (!opt[k] || /[\\/]/.test(opt[k])) throw Error(`--${k} 缺失或含路径分隔符`)
  if (!command.length) throw Error('命令为空')
  if (!(Number(opt.timeoutMin) > 0)) throw Error('--timeout-min 非法')
  if (!(Number(opt.settleMs) >= 0)) throw Error('--settle-ms 非法')
  return { ...opt, timeoutMin: Number(opt.timeoutMin), settleMs: Number(opt.settleMs), command }
}

function git(cwd, args) {
  try { return execFileSync('git',['-C',cwd,...args],{ encoding:'utf8', stdio:['ignore','pipe','ignore'] }).trim() } catch { return null }
}
const goVersion = () => { try { return execFileSync('go',['version'],{ encoding:'utf8', stdio:['ignore','pipe','ignore'] }).trim() } catch { return null } }
const shortErr = e => String(e?.stderr ?? e?.message ?? e).trim().split('\n').pop()?.slice(0,200) || '未知错误'
export function dockerIds(extra = []) {
  return execFileSync('docker', ['ps','-aq',...extra],{ encoding:'utf8', stdio:['ignore','pipe','pipe'] }).trim().split('\n').filter(Boolean).sort()
}
// B−A 为本窗口新增；带 testcontainers 标签却不在 A 里的同样算新增（兜底）。
export function diffContainers(before, { after, labeled }) {
  const fresh = ids => ids.filter(id => !before.includes(id))
  return { created: fresh(after), reaped: [...new Set([...fresh(after), ...fresh(labeled)])] }
}
function killGroup(pid) {
  try { process.kill(-pid, 'SIGKILL') } catch { try { process.kill(pid, 'SIGKILL') } catch { /* 已退出 */ } }
}

// 命令前缀 KEY=VALUE 视为环境变量；go test 缺 -json 自动补；pnpm test:unit 补 json reporter（不加 --）。
export function planCommand(command) {
  const env = {}
  let i = 0
  while (/^[A-Za-z_][A-Za-z0-9_]*=/.test(command[i] ?? '')) { const [k, ...v] = command[i].split('='); env[k] = v.join('='); i++ }
  const rest = command.slice(i)
  if (rest[0] === 'go' && rest[1] === 'test') {
    const argv = rest.slice()
    if (!argv.slice(2).some(a => /^-json(=true)?$/.test(a))) argv.push('-json')
    return { env, argv, runner: 'go', jsonFile: null, tmpDir: null }
  }
  if (rest[0] === 'pnpm' && rest.includes('test:unit')) {
    if (rest.includes('--')) throw Error('参数里不要插入 --（会被 vitest 吞掉）')
    const tmpDir = mkdtempSync(join(tmpdir(), 'syntopica-i0-vitest-'))
    const jsonFile = join(tmpDir, 'vitest.json')
    return { env, argv: [...rest, '--reporter=json', `--outputFile=${jsonFile}`], runner: 'vitest', jsonFile, tmpDir }
  }
  return { env, argv: rest, runner: null, jsonFile: null, tmpDir: null }
}

const epoch = s => { if (!s) return null; const t = Date.parse(String(s).replace(/(\.\d{3})\d+/, '$1')); return Number.isFinite(t) ? t : null }
export function parseGo(text) {
  const events = []
  for (const line of text.split('\n')) if (line.startsWith('{')) { try { events.push(JSON.parse(line)) } catch { /* 非 JSON 行 */ } }
  const results = goResults(events)
  // 首反馈取最早完成的 pass / fail 叶子；skip 与缓存重放不算结果事件。
  const leaf = new Set(results.leaves)
  const timeOf = action => {
    const ts = events.filter(e => e.Test && leaf.has(`${e.Package}:${e.Test}`) && (!action || e.Action === action)).map(e => epoch(e.Time)).filter(Number.isFinite)
    return ts.length ? Math.min(...ts) : null
  }
  return { ...results, tFirstFeedback: timeOf(), tFirstFail: timeOf('fail') }
}
export function parseVitest(text) {
  const json = JSON.parse(text), results = vitestResults(json)
  let tFirstFeedback = null, tFirstFail = null
  for (const file of json.testResults) for (const a of file.assertionResults) {
    if (!['passed','failed'].includes(a.status)) continue
    const at = Number(file.startTime ?? json.startTime) + (a.duration ?? 0)
    if (!Number.isFinite(at) || at <= 0) continue
    if (tFirstFeedback === null || at < tFirstFeedback) tFirstFeedback = at
    if (a.status === 'failed' && (tFirstFail === null || at < tFirstFail)) tFirstFail = at
  }
  return { ...results, tFirstFeedback, tFirstFail }
}

// 命令被杀时 dockerd 可能还有在途创建（实测延迟数秒）：先沉降再取样，核对不一致就再等一轮。
// 被信号终止的回合多等几轮；超过上限仍可能漏，README 写明人工巡查办法。
const sleep = ms => new Promise(r => setTimeout(r, ms))
async function reconcile(before, dockerError, scopes, settleMs, rounds) {
  const c = { created: before ? [] : null, reaped: [], scopes, consistent: null, error: dockerError, settleMs }
  if (!before) return c
  try {
    for (let round = 0; round < rounds; round++) {
      await sleep(settleMs)
      const { created, reaped } = diffContainers(before, { after: dockerIds(), labeled: dockerIds(['--filter','label=org.testcontainers=true']) })
      c.created = [...new Set([...c.created, ...created])]
      for (const id of reaped) {
        if (c.reaped.includes(id)) continue
        try { execFileSync('docker', ['rm','-f','-v',id],{ encoding:'utf8', stdio:['ignore','pipe','pipe'] }) } catch (e) { c.error ??= `回收 ${id} 失败: ${shortErr(e)}`; continue }
        c.reaped.push(id)
      }
      c.consistent = dockerIds().join() === before.join()
      if (c.consistent) return c
    }
    c.error ??= '回收后容器集合与启动前不一致'
  } catch (e) { c.error ??= `回收阶段 docker 调用失败: ${shortErr(e)}` }
  return c
}

function runCommand(plan, cwd, rawFile, opt, runDir, sampler) {
  return new Promise(done => {
    let child, timer, timedOut = false, interrupted = null, stderrBytes = 0, tStderrFirst = null, spawnError = null, settled = false
    const finish = r => { if (!settled) { settled = true; clearTimeout(timer); done(r) } }
    const onSignal = sig => { interrupted = sig; killGroup(child?.pid) }
    process.once('SIGINT', onSignal); process.once('SIGTERM', onSignal)
    const tTrigger = Date.now()
    const out = openSync(rawFile, 'w')
    try {
      child = spawn(plan.argv[0], plan.argv.slice(1), { cwd, env: { ...process.env, ...plan.env }, detached: true, stdio: ['ignore', out, 'pipe'] })
    } catch (e) { spawnError = e.message; child = null }
    closeSync(out)
    sampler.attach(child?.pid)
    const cleanup = () => { process.removeListener('SIGINT', onSignal); process.removeListener('SIGTERM', onSignal) }
    if (!child) { cleanup(); return finish({ tTrigger, code: null, signal: null, spawnError, timedOut, interrupted, stderrBytes, tStderrFirst }) }
    child.stderr.on('data', d => { stderrBytes += d.length; if (tStderrFirst === null) tStderrFirst = Date.now(); try { appendFileSync(join(runDir,'raw',`${opt.label}.stderr`), d) } catch { /* 原始 stderr 写不进去不中断 */ } })
    // 启动失败时 Node 不保证触发 exit：pid 不存在就直接收尾。
    child.on('error', e => { spawnError = e.message; if (child.pid === undefined) { child.stderr.destroy(); cleanup(); finish({ tTrigger, code: null, signal: null, spawnError, timedOut, interrupted, stderrBytes, tStderrFirst }) } })
    child.on('exit', (code, signal) => { child.stderr.destroy(); cleanup(); finish({ tTrigger, code, signal, spawnError, timedOut, interrupted, stderrBytes, tStderrFirst }) })
    timer = setTimeout(() => { timedOut = true; killGroup(child.pid) }, opt.timeoutMin*60000)
  })
}

const mib = n => n == null ? 'null' : `${(n/1048576).toFixed(1)}MiB`
const sec = n => n === null ? 'null' : `${n.toFixed(2)}s`

export async function main(argv) {
  const opt = parse(argv), cwd = resolve(opt.cwd)
  if (!existsSync(cwd)) throw Error(`cwd 不存在: ${cwd}`)
  const plan = planCommand(opt.command)
  const runDir = join(opt.evidence, opt.round), roundFile = join(runDir, 'round', `${opt.label}.jsonl`), rawFile = join(runDir, 'raw', `${opt.label}.stdout`)
  for (const f of [roundFile, rawFile]) if (existsSync(f)) throw Error(`记录已存在，不覆盖: ${f}`)
  mkdirSync(join(runDir, 'round'), { recursive: true }); mkdirSync(join(runDir, 'raw'), { recursive: true })

  let before = null, dockerError = null
  try { before = dockerIds() } catch (e) { dockerError = `启动前 docker ps 快照失败: ${shortErr(e)}` }

  const sampler = startSampling()
  const run = await runCommand(plan, cwd, rawFile, opt, runDir, sampler)
  const tEnd = Date.now()
  const proc = sampler.stop()
  // 正常退出时创建已完成；被信号终止时客户端已死、请求可能仍在途，多等。
  const containers = await reconcile(before, dockerError, proc.scopes, opt.settleMs, run.signal || run.timedOut || run.interrupted ? 10 : 3)

  let parsed = { leaves: null, skipped: null, cached: null, tFirstFeedback: null, tFirstFail: null }, parseError = null
  try {
    if (plan.runner === 'go') parsed = parseGo(readFileSync(rawFile, 'utf8'))
    else if (plan.runner === 'vitest') { parsed = parseVitest(readFileSync(plan.jsonFile, 'utf8')); copyFileSync(plan.jsonFile, join(runDir, 'raw', `${opt.label}.vitest.json`)) }
  } catch (e) { parseError = `结果解析失败: ${shortErr(e)}` }
  if (plan.tmpDir) rmSync(plan.tmpDir, { recursive: true, force: true })
  writeFileSync(join(runDir, 'raw', `${opt.label}.samples.json`), JSON.stringify({ intervalMs, samples: proc.samples }))

  const outcome = run.timedOut ? 'timeout' : run.interrupted ? 'interrupted' : run.spawnError || run.code !== 0 ? 'failed'
    : parsed.leaves === null ? 'completed' : parsed.leaves.length ? 'completed' : parsed.cached.length ? 'cached-only' : 'no-tests'
  const record = {
    schemaVersion, environment: clock, clock,
    label: opt.label, sample: opt.sample, trigger: opt.trigger,
    note: opt.note.join(' ') || null, changed: opt.changed.length ? opt.changed : null, visible: opt.visible.length ? opt.visible : null,
    cwd: relative(repoRoot, cwd) || '.', head: git(cwd, ['rev-parse','HEAD']), dirty: !!git(cwd, ['status','--porcelain']),
    goVersion: goVersion(), gomaxprocs: plan.env.GOMAXPROCS ?? process.env.GOMAXPROCS ?? null,
    command: opt.command, argv: plan.argv, env: plan.env, runner: plan.runner,
    tTrigger: run.tTrigger, tFirstFeedback: parsed.tFirstFeedback, tFirstFail: parsed.tFirstFail, tEnd, waitMs: tEnd - run.tTrigger,
    outcome, exitCode: run.code, signal: run.signal, error: run.spawnError ?? parseError, timedOut: run.timedOut, interrupted: run.interrupted,
    tStderrFirst: run.tStderrFirst, stderrBytes: run.stderrBytes,
    leaves: parsed.leaves, unique: parsed.leaves ? new Set(parsed.leaves).size : null, cached: parsed.cached, skipped: parsed.skipped,
    host: proc.host, tree: proc.tree, containers, reasons: proc.reasons, sampleCount: proc.samples.length, intervalMs,
  }
  appendFileSync(roundFile, `${JSON.stringify(record)}\n`)

  const { host: h, tree } = record
  const scopeLine = containers.scopes.map(s => `${s.scope} CPU ${sec(s.cpuSec)} 内存峰值 ${mib(s.peakBytes)}（${s.observations} 点）`).join('；') || '窗口内无新增 Docker scope'
  console.log(`[${opt.label}] ${opt.sample} ${opt.trigger} ${outcome}  cwd=${record.cwd} HEAD=${record.head?.slice(0,8)} dirty=${record.dirty} ${record.goVersion ?? 'go=?'} GOMAXPROCS=${record.gomaxprocs ?? '-'} runner=${plan.runner ?? '-'}`)
  console.log(`  等待: 总 ${(record.waitMs/1000).toFixed(2)}s 首反馈 ${record.tFirstFeedback === null ? '无' : `${((record.tFirstFeedback-run.tTrigger)/1000).toFixed(2)}s`} exit=${run.code ?? run.signal ?? '启动失败'}${record.error ? ` 错误=${record.error}` : ''}`)
  console.log(`  结果: 实跑 ${parsed.leaves?.length ?? '-'} 唯一 ${record.unique ?? '-'} 缓存包 ${parsed.cached?.length ?? '-'} 跳过 ${parsed.skipped?.length ?? '-'}`)
  console.log(`  进程树: CPU ${sec(tree.cpuSec)} RSS 峰值 ${mib(tree.peakRssBytes)} 读 ${mib(tree.readBytes)} 写 ${mib(tree.writeBytes)}（${record.sampleCount} 点 / ${intervalMs}ms）`)
  console.log(`  整机: busy ${h.busyPct === null ? 'null' : `${h.busyPct.toFixed(1)}%`} iowait ${h.iowaitPct === null ? 'null' : `${h.iowaitPct.toFixed(1)}%`} MemAvailable 最小 ${mib(h.minAvailableBytes)} mmcblk0 读 ${mib(h.readSectors == null ? null : h.readSectors*512)} 写 ${mib(h.writeSectors == null ? null : h.writeSectors*512)} io_ticks ${h.ioTicksMs ?? 'null'}ms`)
  console.log(`  容器: 新增 ${containers.created?.length ?? 'null'} 回收 ${containers.reaped.length} 集合${containers.consistent === null ? '未核对' : containers.consistent ? '一致' : '不一致'} | ${scopeLine}`)
  for (const r of proc.reasons) console.log(`  说明: ${r}`)
  if (containers.error) console.log(`  容器问题: ${containers.error}`)
  console.log(`  记录: ${relative(repoRoot, roundFile)}`)
  const base = run.timedOut ? 124 : run.interrupted ? 130 : outcome === 'failed' ? 1 : outcome === 'no-tests' || outcome === 'cached-only' ? 4 : 0
  if (containers.consistent !== true) console.log(`!!! 容器集合与启动前不一致或无法核对，本回合不能用于容器成本签收；请立即 docker ps -a 人工检查并清理本窗口新增容器`)
  return containers.consistent === true ? base : 3
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(code => { process.exit(code) }, e => { console.error(e.message); process.exit(2) })
}

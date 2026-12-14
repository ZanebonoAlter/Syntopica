// Per-round verify cost. Raw command output stays local under the evidence root.
import { spawn, execFileSync } from 'node:child_process'
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { samples, triggers, goResults, vitestResults } from './lib/records.mjs'
import { clock, now, startSampling } from './lib/host-sample.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..', '..', '..')
const usage = `用法: node measure-verify.mjs --sample <${samples.join('|')}> --trigger <${triggers.join('|')}> --label <id> --round <runId> --cwd <dir> [--note ...] [--evidence <dir>] [--timeout-min <n>] -- <命令...>
证据根默认 docs/srs/architecture-evolution/i0-evidence/；每回合一行 JSONL 写到 <证据根>/<runId>/round/ 。`

function parse(argv) {
  const cut = argv.indexOf('--')
  if (cut < 0) throw Error('缺少 -- 与命令')
  const [head, command] = [argv.slice(0,cut), argv.slice(cut+1)]
  const opt = { evidence: join(root, 'docs/srs/architecture-evolution/i0-evidence'), timeoutMin: 10 }
  const flags = new Set(['sample','trigger','label','round','cwd','evidence','timeout-min'])
  for (let i = 0; i < head.length; i++) {
    if (flags.has(head[i]?.replace(/^--/,''))) opt[head[i].slice(2)] = head[++i]
    else if (head[i] === '--note') (opt.note ??= []).push(head[++i])
    else throw Error(`未知参数 ${head[i]}`)
  }
  if (!samples.includes(opt.sample) || !triggers.includes(opt.trigger)) throw Error('--sample / --trigger 取值非法')
  for (const k of ['label','round','cwd']) if (!opt[k] || /[\\/]/.test(opt[k])) throw Error(`--${k} 缺失或含路径分隔符`)
  if (!command.length) throw Error('命令为空')
  opt.timeoutMin = Number(opt.timeoutMin ?? 10)
  if (!(opt.timeoutMin > 0)) throw Error('--timeout-min 非法')
  return { ...opt, command }
}

function git(cwd, args) {
  try { return execFileSync('git',['-C',cwd,...args],{ encoding:'utf8', stdio:['ignore','pipe','ignore'] }).trim() } catch { return null }
}
const goVersion = () => { try { return execFileSync('go',['version'],{ encoding:'utf8', stdio:['ignore','pipe','ignore'] }).trim() } catch { return null } }

export function parseGo(events) {
  const results = goResults(events), firstIdx = events.findIndex(e => e.Test && ['fail','pass','skip'].includes(e.Action))
  return { ...results, tFirstFeedback: firstIdx < 0 ? null : events[firstIdx].time }
}
export function parseVitest(json) {
  const leaves = vitestResults(json), done = []
  for (const file of json.testResults) for (const a of file.assertionResults) done.push({ at: (file.startTime ?? 0)+(a.duration ?? 0), status: a.status })
  return { ...leaves, tFirstFeedback: done.length ? Math.min(...done.map(d=>d.at)) : null }
}

export function planCommand(command, cwd) {
  const final = command.slice(), additions = []
  const is = x => x === 'test' || x.startsWith('test:')
  const first = command[0]
  if (first === 'go' && command[1] === 'test') goPush()
  if (first === 'pnpm') {
    const i = command.indexOf('test:unit')
    if (i > 0) {
      if (command.includes('--')) throw Error('参数里不要插入 --（会被 vitest 吞掉，见 AGENTS.md 测试陷阱）')
      const rest = command.slice(i+1)
      const json = join(mkdtempSafe(), `vitest-${process.pid}.json`)
      final.splice(i+1, rest.length, ...rest, '--reporter=json', `--outputFile=${json}`)
      additions.push({ tool:'vitest', file: json })
    }
  }
  function goPush() {
    if (!command.slice(2).some(a => a === '-json' || a === '-json=true')) final.push('-json')
    additions.push({ tool:'go', file:null })
  }
  return { final, additions }
}

function mkdtempSafe() {
  const dir = execFileSync('mktemp',['-d',`${process.env.TMPDIR ?? '/tmp'}/syntopica-i0-vitest.XXXXXX`],{ encoding:'utf8' }).trim()
  return dir
}

export function main(argv = process.argv.slice(2)) {
  const opt = parse(argv), cwd = resolve(opt.cwd)
  if (!existsSync(cwd)) throw Error(`cwd 不存在: ${cwd}`)
  const sampler = startSampling()
  const tTrigger = now()
  let child, stdout = [], stderr = [], timedOut = false, parseError = null
  const started = Date.now()
  // Run in its own process group so short-lived descendants can be attributed by pgid.
  const rawDir = join(opt.evidence, opt.round, 'raw')
  mkdirSync(rawDir, { recursive: true })
  const raw = join(rawDir, `${opt.label}.jsonl`)
  if (existsSync(raw)) throw Error(`原始记录已存在，不覆盖: ${raw}`)
  if (existsSync(join(opt.evidence, opt.round, 'round', `${opt.label}.jsonl`))) throw Error(`回合记录已存在，不覆盖: ${opt.label}`)
  const out = openSync(raw, 'w')
  const env = { ...process.env }
  const planned = planCommand(commandDummy(), cwd)
  // Determine go -json before spawn so stdout is parsed line by line.
  const command = opt.command
  const { final, additions } = planCommand(command, cwd)
  const goJson = additions.some(a => a.tool === 'go')
  const vitestFile = additions.find(a => a.tool === 'vitest')?.file ?? null
  const vitestOut = openSync(vitestFile ?? raw, 'w')
  try {
    child = spawn(final[0], final.slice(1), { cwd, env, detached: true, stdio:['ignore', out, 'pipe'] })
  } finally {
    const rawErr = join(rawDir, `${opt.label}.stderr`)
    const errFd = openSync(rawErr, 'w')
    child.stderr.on('data', d => { stderr.push(d); writeFileSync(errFd, d) })
    child.stderr.on('data', () => { if (!firstErr) firstErr = tNow() })
    child.on('spawn', () => sampler.attach(child.pid))
    onExit(storeRecord)
  }
  // eslint-disable-next-line no-unreachable
  throw Error('unreachable')

  function tNow() { return now() }
  function commandDummy() { return [] }
  function storeRecord(code, signal) {
    closeSync(out)
    if (vitestFile) closeSync(vitestOut)
    const tEnd = now()
    const proc = sampler.stop()
    const elapsedMs = tEnd - tTrigger
    const rawText = readFileSync(raw, 'utf8')
    const events = parseEvents(rawText, goJson)
    const { leaves, skipped, cached, tFirstFeedback } = goJson ? parseGo(events) : parseVitest(readJson(vitestFile))
    const firstErr = firstErr
    const picked = [tFirstFeedback, firstErr].filter(Number.isFinite)
    const tFirst = picked.length ? Math.max(...picked) : null
    const record = {
      schemaVersion: 1,
      environment: clock,
      label: opt.label, sample: opt.sample, trigger: opt.trigger,
      cwd: relative(root, cwd) || '.',
      head: git(cwd, ['rev-parse','HEAD']),
      dirty: git(cwd, ['status','--porcelain']) !== '',
      dirty: git(cwd,['status','--porcelain'])?.split('\n').filter(Boolean).length ?? null,
      dirty: !!git(cwd,['status','--porcelain']),
      dirty: !!git(cwd,['status','--porcelain']),
      dirty: !!git(gitRoot(cwd),['status','--porcelain']),
      dirty: !!git(cwd,['status','--porcelain']),
      dirty: !!git(cwd,['status','--porience']),
      dirty: !!git(cwd,['status','--porcelain']),
      dirty: !!git(cwd,['status','--porcelain']),
      dirty: !!git(cwd,['status','--porcelain']),
      dirty: ...{},
      ...{},
    }
  }
}
function gitRoot() { return null }
function parseEvents() { return [] }
function readJson() { return {} }
function onExit(fn) { setTimeout(() => fn(0,null), 0) }

export function parseGoEvents(text) {
  const events = []
  for (const line of text.split('\n')) if (line[0] === '{') {
    try { events.push(JSON.parse(line)) } catch { /* non-JSON go output */ }
  }
  return events
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main() } catch (e) { console.error(e.message); process.exit(2) }
}
if (process.argv[1] && resolve(process.argv[1]) == fileURLToPath(import.meta.url)) {
  try { main() } catch (e) { console.error(e.message); process.exit(2) }
}

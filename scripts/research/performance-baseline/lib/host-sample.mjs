// 树莓派整机与进程树采样器。固定 500 ms 节拍；本机是 cgroup v2、无 memory 控制器、/proc/pressure 不可读。
import { readFileSync, readdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

export const intervalMs = 500
const slice = '/sys/fs/cgroup/system.slice'
function read(path) {
  try { return readFileSync(path, 'utf8') } catch { return '' }
}
function dockerScopes() {
  try { return readdirSync(slice).filter(s => /^docker-.*\.scope$/.test(s)) } catch { return null }
}
function conf(name) {
  try { return Number(execFileSync('getconf',[name])) } catch { return NaN }
}
const hz = conf('CLK_TCK'), page = conf('PAGESIZE')
export const clock = `pi:${read('/proc/sys/kernel/random/boot_id').trim() || 'unknown'}`
export const now = () => Number(process.hrtime.bigint()) / 1e6

function cpuCounters() {
  const cpu = read('/proc/stat').split('\n')[0].trim().split(/\s+/).slice(1,9).map(Number)
  return { total: cpu.reduce((a,b)=>a+b,0), idle: cpu[3], wait: cpu[4] }
}
function counters() {
  const cpu = cpuCounters()
  const disk = read('/proc/diskstats').split('\n').find(l => /\smmcblk0\s/.test(l))?.trim().split(/\s+/).map(Number) ?? []
  return { ...cpu, readSectors: disk[5], writeSectors: disk[9], ioTicksMs: disk[12] }
}
const availableBytes = () => Number(read('/proc/meminfo').match(/^MemAvailable:\s+(\d+)/m)?.[1])*1024

export function startSampling() {
  const before = counters(), initial = dockerScopes(), seen = new Map(), scopes = new Map()
  const reasons = new Set(), samples = []
  let group, minAvailable = Infinity, peak = -Infinity, unreadableIo = 0
  const known = (n, reason) => Number.isFinite(n) && n >= 0 ? n : (reasons.add(reason), null)
  // 逐点整机占用：噪声判定要看「任一采样点超限」，整窗平均会把几秒的突发摊薄掉。
  let prevCpu = cpuCounters(), prevAt = now()
  function hostDelta(at) {
    const cpu = cpuCounters(), total = cpu.total - prevCpu.total, wait = cpu.wait - prevCpu.wait
    const idle = cpu.idle - prevCpu.idle, span = at - prevAt
    prevCpu = cpu
    prevAt = at
    // 间隔太短（首个点、attach 追加点）受 10 ms tick 粒度干扰，不拿来判噪声。
    if (!(total > 0) || span < 100) return { busyPct: null, iowaitPct: null }
    return { busyPct: 100*(total-idle-wait)/total, iowaitPct: 100*wait/total }
  }
  function tick() {
    const at = now(), available = availableBytes()
    const point = hostDelta(at)
    minAvailable = Math.min(minAvailable, available)
    let rss = 0, count = 0
    if (group) for (const pid of readdirSync('/proc')) {
      if (!/^\d+$/.test(pid)) continue
      const stat = read(`/proc/${pid}/stat`)
      // comm 可含空格与括号；state 是右括号后的第一个字段（字段 3）。
      const f = stat.slice(stat.lastIndexOf(')')+2).split(' ')
      if (+f[2] !== group || f.length < 22) continue
      const io = read(`/proc/${pid}/io`)
      const readBytes = Number(io.match(/^read_bytes: (\d+)/m)?.[1])
      const writeBytes = Number(io.match(/^write_bytes: (\d+)/m)?.[1])
      if (![readBytes,writeBytes].every(Number.isFinite)) unreadableIo++
      seen.set(`${pid}:${f[19]}`, { ticks: +f[11]+ +f[12], readBytes, writeBytes })
      rss += +f[21]*page
      count++
    }
    if (count) peak = Math.max(peak, rss)
    const current = dockerScopes()
    if (!initial || !current) reasons.add('docker scope 目录不可读')
    else for (const id of current) {
      if (initial.includes(id)) continue
      const base = `${slice}/${id}`
      const usage = Number(read(`${base}/cpu.stat`).match(/^usage_usec (\d+)/m)?.[1])
      const memory = Number(read(`${base}/memory.current`).match(/\d+/)?.[0])
      const prev = scopes.get(id)
      scopes.set(id, { first: prev ? prev.first : usage, last: usage, peak: Math.max(prev ? prev.peak : 0, memory), observations: (prev?.observations ?? 0)+1 })
    }
    samples.push({ at, ...point, count, rssBytes: count ? rss : null, availableBytes: available, scopes: current?.length ?? null })
  }
  tick()
  const timer = setInterval(tick, intervalMs)
  return {
    attach(pid) { if (pid) { group = pid; tick() } },
    stop() {
      clearInterval(timer)
      tick()
      const after = counters(), delta = k => after[k]-before[k]
      const total = delta('total'), wait = delta('wait')
      const host = {
        busyPct: known(total > 0 ? 100*(total-delta('idle')-wait)/total : NaN,'/proc/stat 差值无效'),
        iowaitPct: known(total > 0 ? 100*wait/total : NaN,'/proc/stat iowait 不可用'),
        minAvailableBytes: known(minAvailable,'MemAvailable 不可用'),
      }
      for (const key of ['readSectors','writeSectors','ioTicksMs']) host[key] = known(delta(key),'mmcblk0 差值不可用')
      const sum = k => seen.size ? [...seen.values()].reduce((a,v)=>a+v[k],0) : NaN
      if (seen.size) reasons.add('500 ms 采样会漏掉节拍间出生并退出的短命进程；RSS 合计含共享页重复计')
      if (unreadableIo) reasons.add(`${unreadableIo} 次进程 /proc/<pid>/io 不可读（容器内或他人进程）`)
      const tree = {
        cpuSec: known(sum('ticks')/hz,'未观测到进程或时钟频率未知'),
        peakRssBytes: known(peak,'未观测到进程或页大小未知'),
        readBytes: known(unreadableIo ? NaN : sum('readBytes'),'进程读量未知'),
        writeBytes: known(unreadableIo ? NaN : sum('writeBytes'),'进程写量未知'),
      }
      const list = [...scopes].map(([scope,v])=>({ scope, observations: v.observations,
        cpuSec: known(v.observations < 2 ? NaN : (v.last-v.first)/1e6,'cpu.stat 不足两点'),
        peakBytes: known(v.peak,'memory.current 不可读（本机无 memory 控制器）'),
      }))
      if (!list.length) reasons.add('窗口内无新增 Docker scope；不代表容器成本为零')
      return { host, tree, scopes: list, reasons: [...reasons], samples }
    },
  }
}

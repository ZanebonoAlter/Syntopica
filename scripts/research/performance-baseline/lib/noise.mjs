// 宿主无关进程噪声判定：把「资源字段要人眼扫」变成「脚本给结论」。
// 上限优先读 plan.json 的 noise 段；缺省 15 / 10 是预演后冻结前的临时缺省，Windows 预演时复核。
export const defaultNoiseLimits = { hostBusyPctMax: 15, hostIowaitPctMax: 10 }

const limit = (value, fallback) => Number.isFinite(value) && value >= 0 ? value : fallback

export function noiseLimits(plan) {
  return {
    hostBusyPctMax: limit(plan?.noise?.hostBusyPctMax, defaultNoiseLimits.hostBusyPctMax),
    hostIowaitPctMax: limit(plan?.noise?.hostIowaitPctMax, defaultNoiseLimits.hostIowaitPctMax),
  }
}

// 只有 plan 里真写了数值才算「按 plan 判」，否则就是缺省值，报告要能说清来源。
export const noiseLimitsSource = plan =>
  Number.isFinite(plan?.noise?.hostBusyPctMax) || Number.isFinite(plan?.noise?.hostIowaitPctMax) ? 'plan.json' : '缺省值'

// 逐采样点优先：samples 带 busyPct / iowaitPct 时按每个 500 ms 点判，否则退回整窗区间差（host）。
// 命中即返回最早那一点：这是「该批不可签收」的证据，不是最坏值排名。
export function findHostNoise({ host, samples } = {}, limits = defaultNoiseLimits) {
  const points = (Array.isArray(samples) ? samples : []).filter(
    s => Number.isFinite(s?.busyPct) || Number.isFinite(s?.iowaitPct),
  )
  const list = points.length ? points : host ? [{ at: null, busyPct: host.busyPct, iowaitPct: host.iowaitPct }] : []
  for (const p of list) {
    if (!(p.busyPct > limits.hostBusyPctMax) && !(p.iowaitPct > limits.hostIowaitPctMax)) continue
    return {
      // 整窗区间差判定时没有单个采样点，sampleTs 记 null（不编时间）。
      sampleTs: Number.isFinite(p.at) ? p.at : null,
      busyPct: Number.isFinite(p.busyPct) ? p.busyPct : null,
      iowaitPct: Number.isFinite(p.iowaitPct) ? p.iowaitPct : null,
      limits: { ...limits },
    }
  }
  return null
}

export const describeNoise = (noise, limits) => {
  const l = noise?.limits ?? limits ?? defaultNoiseLimits
  const at = noise?.sampleTs == null ? '整窗区间差' : `采样点 ${noise.sampleTs.toFixed(0)}ms`
  return `宿主噪声超限：busy ${noise?.busyPct?.toFixed(1) ?? 'null'}%（上限 ${l.hostBusyPctMax}%）、iowait ${noise?.iowaitPct?.toFixed(1) ?? 'null'}%（上限 ${l.hostIowaitPctMax}%），依据 ${at}`
}

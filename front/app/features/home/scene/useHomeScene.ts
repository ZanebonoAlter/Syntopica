/**
 * 首页地图场景的 Vue 入口：只在地图模式（`enabled=true`）且有舞台容器时动态 `import('three')`，
 * 失败（加载被拒 / 无 WebGL2）时 `failed=true` 并 console.warn 一条，徽章 / 面板等 DOM 层照常可用。
 *
 * 时钟默认跟随本机时刻；减动时保留打开时的真实时刻，演示加速由用户开启。
 */
import { getCurrentScope, onScopeDispose, ref, toValue, watch } from 'vue'
import type { MaybeRefOrGetter, Ref, WatchStopHandle } from 'vue'
import { usePreferredReducedMotion } from '@vueuse/core'
import type { PollSample } from '~/composables/usePollBundle'
import { capabilityState, HOME_AI_CAPABILITY, isPipelineHalted, type HomeMapSnapshot, type HomeStageId } from '../composables/deriveHomeMap'
import type { HomeIngestSample } from '../composables/useHomeMapData'
import { createClock, toggleClock } from './clock'
import type { ClockMode } from './clock'
import { emptyStationPoints, HALT_STATIONS } from './stations'
import type { HaltStationId, PulseStationId, StationId } from './stations'
import type { StationPoint } from './types'
import type { FrameCallback, SceneRuntime, StationPickCallback } from './sceneRuntime'
import { createSceneRuntime } from './sceneRuntime'
import { applyThroughput } from './movers'
import { createPulse, type PulseSample } from './pulse'

export interface HomeSceneHandle {
  /** three 已加载且 renderer 已建 */
  ready: Ref<boolean>
  /** 动态 import 失败或无 WebGL2 */
  failed: Ref<boolean>
  /** 0–24；实时按分钟镜像，直接写入等价于拖时间轴 */
  hour: Ref<number>
  /** 昼夜循环在播；直接写入等价于播放 / 暂停 */
  playing: Ref<boolean>
  clockMode: Readonly<Ref<ClockMode>>
  toggleDemo(): void
  goNow(): void
  /** 拖时间轴：定位并暂停 */
  setHour(hour: number): void
  /** 空格 / 播放键 */
  togglePlay(): void
  /** 舞台内 CSS 像素坐标；场景未就绪时各站 `inFrustum=false` */
  getStationScreenPoints(): Record<StationId, StationPoint>
  /** 每帧投影后回调（徽章跟随用，自己写 DOM，别写 Ref）；返回取消函数 */
  onFrame(cb: FrameCallback): () => void
  /** 画布拾取（位移 >5px 或长按不算点击）；返回取消函数 */
  onStationPick(cb: StationPickCallback): () => void
  pickStationAt(clientX: number, clientY: number): number | null
  destroy(): void
}

export interface SceneDailyReport {
  date: string
  state: 'idle' | 'printing' | 'out'
}

export interface HomeSceneOptions {
  /** 空格切换播放的总开关；阅读层 / 弹窗打开时传 false（可编辑控件与 dialog 内的空格本来就不响应） */
  spaceHotkey?: MaybeRefOrGetter<boolean>
  flow?: {
    poll: Readonly<Ref<PollSample | null>>
    ingest: Readonly<Ref<HomeIngestSample | null>>
    stageCut?: Readonly<Ref<HomeStageId | null>>
    report?: Readonly<Ref<SceneDailyReport | null>>
    readSnapshot: () => HomeMapSnapshot
  }
}

export function useHomeScene(container: Ref<HTMLElement | null>, enabled: MaybeRefOrGetter<boolean>, options: HomeSceneOptions = {}): HomeSceneHandle {
  const reduced = usePreferredReducedMotion()
  const clock = createClock({ now: () => Date.now(), playing: () => reduced.value !== 'reduce' })
  const ready = ref(false)
  const failed = ref(false)
  const hour = ref(clock.hour)
  const playing = ref(clock.playing)
  const clockMode = ref(clock.mode)

  let runtime: SceneRuntime | null = null
  let disposed = false
  let bootToken = 0
  let lastMirror = clock.hour
  const lateWatchers: WatchStopHandle[] = []
  const frameUnsubs = new Map<FrameCallback, () => void>()
  const pickUnsubs = new Map<StationPickCallback, () => void>()
  const frameCbs = new Set<FrameCallback>()
  const pickCbs = new Set<StationPickCallback>()

  function mirror(): void {
    const h = clock.mode === 'live'
      ? Math.floor(clock.hour * 60 + 1e-6) / 60
      : Math.min(23.99, Math.round(clock.hour * 100) / 100)
    if (h !== lastMirror) {
      lastMirror = h
      hour.value = h
    }
    playing.value = clock.playing
    clockMode.value = clock.mode
  }

  watch(hour, (h) => {
    if (h === lastMirror) return
    clock.setHour(h)
    mirror()
  })
  watch(playing, (v) => {
    if (v !== clock.playing) clock.playing = v
  })
  watch(reduced, mirror)

  const flow = options.flow
  let lastPollSnapshot: HomeMapSnapshot | undefined
  const halted: Record<HaltStationId, boolean> = { 3: false, 4: false, 9: false }
  const pulse = { 2: createPulse(), 3: createPulse(), 4: createPulse() }

  function setHalt(station: HaltStationId, value: boolean): void {
    if (halted[station] === value) return
    halted[station] = value
    runtime?.city.setStationHalt(station, value)
  }

  function updatePulse(station: PulseStationId, sample: PulseSample | null): void {
    const rate = pulse[station].sample(sample)
    if (rate === null) return
    const motion = runtime?.city.dynamics.motion[station]
    if (motion && rate !== motion.rate) motion.rate = rate
  }

  if (flow) {
    watch(flow.poll, (sample) => {
      const snapshot = sample ? flow.readSnapshot() : null
      if (!sample || !snapshot || snapshot.pollFailed) {
        for (const station of [2, 3, 4] as const) updatePulse(station, null)
        return
      }
      // 这拍已对账，不依赖打标进度戳；缺队列时也能独立使用新鲜的停机信号。
      const reconciled = { ...snapshot, pollReconciled: true }
      lastPollSnapshot = reconciled
      if (sample.hasAnalysisState) {
        const stop = isPipelineHalted(reconciled)
        setHalt(3, stop)
        setHalt(4, stop)
      }
      if (sample.hasHealthRoutes) setHalt(9, capabilityState(reconciled, HOME_AI_CAPABILITY.feedDiscovery) === 'unreachable')

      const { receivedAt } = sample
      const at = { cycle: receivedAt, observedAt: receivedAt, day: snapshot.now?.slice(0, 10) }
      const tag = sample.hasTagCompletedToday && !halted[3] ? snapshot.tagQueue : null
      const embedding = sample.hasEmbeddingCompletedToday && !halted[4] ? snapshot.embeddingQueue : null
      updatePulse(3, tag ? { ...at, total: tag.completedToday } : null)
      updatePulse(4, embedding ? { ...at, total: embedding.completedToday } : null)
      if (runtime) applyThroughput(runtime.city.dynamics, snapshot)
    }, { immediate: true })

    watch(flow.ingest, (sample) => {
      // 只在入库请求真正完成时消费，跨 poll 合并不挪用上一拍的值。
      updatePulse(2, flow.poll.value ? sample : null)
    }, { immediate: true })

    if (flow.stageCut) watch(flow.stageCut, stage => runtime?.city.dynamics.setStageCut(stage))
    if (flow.report) {
      let date: string | undefined
      let seenOut = false
      watch(flow.report, (report) => {
        if (report && date && report.date < date) return
        runtime?.city.dynamics.setPrinting(report?.state === 'printing')
        if (!report) return
        if (report.date !== date) {
          // 首次看见当天已出是基线，不为旧日报补发一趟。
          date = report.date
          seenOut = report.state === 'out'
        } else if (report.state === 'out' && !seenOut) {
          seenOut = true
          runtime?.city.dynamics.dispatchPaper()
        }
      }, { immediate: true })
    }
  }

  function attachCallbacks(rt: SceneRuntime): void {
    for (const cb of frameCbs) frameUnsubs.set(cb, rt.onFrame(cb))
    for (const cb of pickCbs) pickUnsubs.set(cb, rt.onStationPick(cb))
  }

  function detachCallbacks(): void {
    for (const off of frameUnsubs.values()) off()
    for (const off of pickUnsubs.values()) off()
    frameUnsubs.clear()
    pickUnsubs.clear()
  }

  function teardownRuntime(): void {
    bootToken++
    detachCallbacks()
    for (const stop of lateWatchers) stop()
    lateWatchers.length = 0
    runtime?.dispose()
    runtime = null
    ready.value = false
  }

  async function boot(el: HTMLElement, token: number): Promise<void> {
    let T: typeof import('three')
    try {
      T = await import('three')
    } catch (err) {
      if (token !== bootToken || disposed) return
      failed.value = true
      console.warn('[home-scene] three 加载失败，地图降级为纯 DOM 层', err)
      return
    }
    if (token !== bootToken || disposed || container.value !== el || !toValue(enabled)) return
    try {
      const rt = createSceneRuntime(T, el, { clock, onTick: mirror })
      const hot = options.spaceHotkey
      if (hot !== undefined) {
        rt.setSpaceHotkey(toValue(hot))
        lateWatchers.push(watch(() => toValue(hot), v => rt.setSpaceHotkey(v)))
      }
      for (const station of HALT_STATIONS) if (halted[station]) rt.city.setStationHalt(station, true)
      for (const station of [2, 3, 4] as const) {
        if (pulse[station].rate !== 1) rt.city.dynamics.motion[station].rate = pulse[station].rate
      }
      if (lastPollSnapshot) applyThroughput(rt.city.dynamics, lastPollSnapshot)
      if (flow?.stageCut?.value != null) rt.city.dynamics.setStageCut(flow.stageCut.value)
      if (flow?.report?.value?.state === 'printing') rt.city.dynamics.setPrinting(true)
      attachCallbacks(rt)
      runtime = rt
      ready.value = true
      rt.start()
    } catch (err) {
      failed.value = true
      console.warn('[home-scene] 场景初始化失败，地图降级为纯 DOM 层', err)
    }
  }

  watch([container, () => toValue(enabled)], ([el, on]) => {
    if (!el) {
      teardownRuntime() // 容器卸载，画布随之消失，renderer 与监听一起释放
      return
    }
    if (!on) {
      if (runtime) {
        runtime.stop()
        runtime.canvas.style.visibility = 'hidden'
      }
      return
    }
    if (runtime) {
      runtime.canvas.style.visibility = ''
      runtime.resize()
      runtime.start()
      return
    }
    if (failed.value || typeof window === 'undefined') return
    void boot(el, ++bootToken)
  }, { immediate: true })

  function destroy(): void {
    if (disposed) return
    disposed = true
    teardownRuntime()
  }

  if (getCurrentScope()) onScopeDispose(destroy)

  return {
    ready,
    failed,
    hour,
    playing,
    clockMode,
    toggleDemo() {
      clock.toggleDemo()
      mirror()
    },
    goNow() {
      clock.goNow()
      mirror()
    },
    setHour(h) {
      clock.setHour(h)
      mirror()
    },
    togglePlay() {
      toggleClock(clock)
      mirror()
    },
    getStationScreenPoints() {
      return runtime ? runtime.getStationScreenPoints() : emptyStationPoints()
    },
    onFrame(cb) {
      frameCbs.add(cb)
      if (runtime) frameUnsubs.set(cb, runtime.onFrame(cb))
      return () => {
        frameCbs.delete(cb)
        const off = frameUnsubs.get(cb)
        frameUnsubs.delete(cb)
        off?.()
      }
    },
    pickStationAt(clientX, clientY) {
      return runtime?.pickStationAt(clientX, clientY) ?? null
    },
    onStationPick(cb) {
      pickCbs.add(cb)
      if (runtime) pickUnsubs.set(cb, runtime.onStationPick(cb))
      return () => {
        pickCbs.delete(cb)
        const off = pickUnsubs.get(cb)
        pickUnsubs.delete(cb)
        off?.()
      }
    },
    destroy,
  }
}

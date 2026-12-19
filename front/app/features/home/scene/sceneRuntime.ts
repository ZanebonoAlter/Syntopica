/**
 * 场景运行时（不含 Vue）：WebGL2 探测、renderer、画布、指针 / 滚轮 / 键盘 / resize / visibility
 * 监听、rAF 主循环、站体投影与拾取。
 *
 * 画布只画地形 / 道路 / 站体 / 动线 / 装饰，`aria-hidden="true"`，不承载文字与命中区——
 * 文字和可聚焦入口都在 DOM 层，这里的拾取只是鼠标增强。
 */
import type { ThreeModule } from './types'
import { buildCity } from './buildCity'
import type { CityModel, StationNode } from './buildCity'
import { toggleClock } from './clock'
import type { DayClock } from './clock'
import { CLICK_MOVE_PX, focusStationOrbit, focusZoom, isStationClick, panTarget, pinchRadius, resetOrbit, rotatePhi, rotateYaw, zoomRadius } from './cameraRig'
import type { StationId, StationPoints } from './stations'

/** 机位快照：轨道半径 r 与仰角 phi（徽章远景 LOD 用它切紧凑形态，不额外算相机矩阵） */
export interface FrameView {
  r: number
  phi: number
  anchors?: CityModel['anchors']
}

export type FrameCallback = (points: StationPoints, view: FrameView) => void
export type StationPickCallback = (stationId: number | null) => void

export interface SceneRuntimeOptions {
  clock: DayClock
  /** 每帧推进时钟后回调：Vue 层在这里把 hour / playing 镜像成 ref，避免响应式进渲染循环 */
  onTick?: () => void
}

interface SceneCameraControls {
  focusStation(id: StationId): boolean
  resetCamera(): void
}

// useHomeScene owns the runtime; camera callers resolve its controls by the same canvas host.
const cameraControls = new WeakMap<HTMLElement, SceneCameraControls>()

export function getSceneCameraControls(container: HTMLElement | null): SceneCameraControls | undefined {
  return container ? cameraControls.get(container) : undefined
}

export interface SceneRuntime {
  readonly canvas: HTMLCanvasElement
  readonly city: CityModel
  readonly clock: DayClock
  /** 拖时间轴：定位并暂停 */
  setHour(hour: number): void
  togglePlay(): void
  /** 按当前镜头重新投影 10 站锚点（舞台 CSS 像素） */
  getStationScreenPoints(): StationPoints
  /** 每帧投影后回调（第二参数为当前机位 r / phi）；返回取消函数 */
  onFrame(cb: FrameCallback): () => void
  /** 画布拾取：按下到抬起位移 ≤5px 且按住 <700ms 才算点击；返回取消函数 */
  onStationPick(cb: StationPickCallback): () => void
  setBoardBays: CityModel['setBoardBays']
  pickBayAt(clientX: number, clientY: number): number | null
  pickGliderAt(clientX: number, clientY: number): boolean
  pickStationAt(clientX: number, clientY: number): number | null
  /** 空格切换播放的开关（阅读层 / 弹窗打开时关掉） */
  setSpaceHotkey(enabled: boolean): void
  start(): void
  stop(): void
  resize(): void
  dispose(): void
}

/** r183 的 WebGLRenderer 只走 WebGL2；先探一次，没有就不去构造（three 构造失败会打 console.error）。 */
function probeWebGL2(): HTMLCanvasElement | null {
  try {
    const canvas = document.createElement('canvas')
    const gl = canvas.getContext('webgl2', { antialias: true, powerPreference: 'high-performance' })
    return gl ? canvas : null
  } catch {
    return null
  }
}

function isEditableTarget(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false
  return t.isContentEditable || t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT'
}

function insideDialog(t: EventTarget | null): boolean {
  return t instanceof Element && t.closest('dialog[open], [role="dialog"]') !== null
}

export function createSceneRuntime(T: ThreeModule, container: HTMLElement, opts: SceneRuntimeOptions): SceneRuntime {
  const probed = probeWebGL2()
  if (!probed) throw new Error('WebGL2 不可用')
  const canvas: HTMLCanvasElement = probed
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  renderer.outputColorSpace = T.SRGBColorSpace
  canvas.setAttribute('aria-hidden', 'true')
  canvas.style.position = 'absolute'
  canvas.style.inset = '0'
  canvas.style.width = '100%'
  canvas.style.height = '100%'
  canvas.style.display = 'block'
  canvas.style.touchAction = 'none' // 画布上的手势归相机，浏览器不滚动不缩放
  container.appendChild(canvas)

  const scene = new T.Scene()
  const clock = opts.clock
  const city = buildCity(T, scene, clock.hour)
  const { camera } = city
  const orbit = city.orbit

  const frameCallbacks = new Set<FrameCallback>()
  const pickCallbacks = new Set<StationPickCallback>()
  let spaceHotkey = true
  let cssW = 1
  let cssH = 1
  let raf = 0
  let userPaused = true
  let running = false
  let last = 0
  let disposed = false
  let contextLost = false
  let focusFrame: { box: StationNode['box']; center: typeof orbit.tTarget } | undefined
  let bufferRaf = 0
  let pendingW = 0
  let pendingH = 0
  let appliedW = 0
  let appliedH = 0
  let appliedDpr = 0
  let bufferStable = false

  function setLensZoom(zoom: number): void {
    if (camera.zoom === zoom) return
    camera.zoom = zoom
    camera.updateProjectionMatrix()
  }

  // Fit on focus or host resize, not while the user adjusts the orbit.
  function updateFocusLens(): void {
    if (!focusFrame) return
    setLensZoom(focusZoom({ ...orbit, tTarget: focusFrame.center }, focusFrame.box, camera.aspect, camera.near))
  }

  function bufferDpr(w: number, h: number): number {
    return Math.min(window.devicePixelRatio || 1, 2, 3840 / w, 2160 / h)
  }

  function cancelBufferCheck(): void {
    if (bufferRaf) cancelAnimationFrame(bufferRaf)
    bufferRaf = 0
    bufferStable = false
  }

  /** 重分配 WebGL 绘图缓冲（贵）：一次折叠 / 展开、一次拖拽停下只走这里一次。 */
  function applyDrawingBuffer(w: number, h: number): void {
    const dpr = bufferDpr(w, h)
    const sizeChanged = w !== appliedW || h !== appliedH
    if (bufferRaf) cancelAnimationFrame(bufferRaf)
    bufferRaf = 0
    bufferStable = false
    pendingW = w
    pendingH = h
    appliedW = w
    appliedH = h
    appliedDpr = dpr
    renderer.setDrawingBufferSize(w, h, dpr)
    // The canvas host already excludes the dock. Fit in that viewport, not the whole window.
    city.setAspect(w / h)
    if (sizeChanged) updateFocusLens()
    // setDrawingBufferSize 改 canvas.width/height 会立刻清空画布；这一帧的 frame() 已先于本回调跑过，
    // 不同步补画的话用户会看到一帧空白（黑屏一闪）直到下一帧。同一帧内同步重绘，浏览器不会把空画布呈现出来。
    renderer.render(scene, camera)
  }

  function scheduleBufferCheck(): void {
    if (!bufferRaf) bufferRaf = requestAnimationFrame(commitIfStable)
  }

  // 连续两次 rAF 读到相同尺寸才算稳定：拖拽 / 高度过渡期间尺寸每帧都变 → 一直等；一停下一帧即稳定。
  function commitIfStable(): void {
    bufferRaf = 0
    if (disposed || contextLost) return
    const w = container.clientWidth
    const h = container.clientHeight
    if (w < 1 || h < 1) return
    if (w === appliedW && h === appliedH && bufferDpr(w, h) === appliedDpr) {
      pendingW = w
      pendingH = h
      bufferStable = false
      return
    }
    if (w !== pendingW || h !== pendingH) {
      pendingW = w
      pendingH = h
      bufferStable = false
      scheduleBufferCheck()
      return
    }
    if (!bufferStable) {
      bufferStable = true
      scheduleBufferCheck()
      return
    }
    applyDrawingBuffer(w, h)
  }

  function resize(): void {
    if (disposed || contextLost) return
    const w = container.clientWidth
    const h = container.clientHeight
    if (w < 1 || h < 1) return
    const sizeChanged = w !== cssW || h !== cssH
    cssW = w
    cssH = h
    // The canvas host already excludes the dock. Fit in that viewport, not the whole window.
    city.setAspect(w / h)
    if (sizeChanged) updateFocusLens()
    const dpr = bufferDpr(w, h)
    if (!appliedW) {
      // 首帧或上下文恢复后缓冲还没分配：立即同步分配（恢复路径不等 rAF）。
      applyDrawingBuffer(w, h)
      return
    }
    if (w === appliedW && h === appliedH && dpr === appliedDpr) return
    if (w !== pendingW || h !== pendingH) {
      pendingW = w
      pendingH = h
      bufferStable = false
    }
    scheduleBufferCheck()
  }

  const ro = new ResizeObserver(resize)
  ro.observe(container)
  // Moving a window between monitors can change DPR without changing the host's CSS size.
  let dprQuery: MediaQueryList | undefined
  function watchDpr(): void {
    dprQuery?.removeEventListener('change', watchDpr)
    dprQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`)
    dprQuery.addEventListener('change', watchDpr)
    resize()
  }
  watchDpr()

  let appliedHour: number | null = null
  function applyClockHour(force = false): void {
    if (!force && clock.hour === appliedHour) return
    city.applyHour(clock.hour)
    appliedHour = clock.hour
  }

  function frame(now: number): void {
    if (disposed || !running) return
    raf = requestAnimationFrame(frame)
    const elapsed = (now - last) / 1000
    const dt = Math.min(0.05, Math.max(0, elapsed))
    last = now
    clock.tick(elapsed)
    if (clock.playing) city.animate(dt)
    city.updateCamera(dt)
    applyClockHour()
    const points = city.projectStations(cssW, cssH)
    const view: FrameView = { r: orbit.r, phi: orbit.phi, anchors: city.anchors }
    for (const cb of frameCallbacks) cb(points, view)
    renderer.render(scene, camera)
    opts.onTick?.()
  }

  // ── 指针：单指旋转 / 右键或 Shift 平移 / 双指缩放；拖拽中不触发拾取 ──
  const pointers = new Map<number, { x: number, y: number }>()
  let primaryId: number | null = null
  let mode: 'none' | 'rotate' | 'pan' | 'pinch' = 'none'
  let downX = 0
  let downY = 0
  let downAt = 0
  let downButton = 0
  let moved = false
  let pinchDist = 0

  function pinchDistance(): number {
    const pts = [...pointers.values()]
    const a = pts[0]
    const b = pts[1]
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0
  }

  function onPointerDown(e: PointerEvent): void {
    try {
      canvas.setPointerCapture(e.pointerId)
    } catch {
      // 某些合成事件没有活跃指针，捕获失败不影响手势
    }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointers.size === 1) {
      primaryId = e.pointerId
      mode = e.button === 2 || e.shiftKey ? 'pan' : 'rotate'
      downX = e.clientX
      downY = e.clientY
      downAt = performance.now()
      downButton = e.button
      moved = false
    } else if (pointers.size === 2) {
      mode = 'pinch'
      pinchDist = pinchDistance()
      moved = true
    }
  }

  function onPointerMove(e: PointerEvent): void {
    const p = pointers.get(e.pointerId)
    if (!p) return
    const dx = e.clientX - p.x
    const dy = e.clientY - p.y
    p.x = e.clientX
    p.y = e.clientY
    if (mode === 'pinch') {
      const d = pinchDistance()
      if (pinchDist) orbit.tR = pinchRadius(orbit.tR, pinchDist, d)
      pinchDist = d
      return
    }
    if (e.pointerId !== primaryId || mode === 'none') return
    if (Math.hypot(e.clientX - downX, e.clientY - downY) > CLICK_MOVE_PX) moved = true
    if (mode === 'pan') {
      orbit.tTarget = panTarget(orbit.tTarget, orbit.yaw, orbit.tR, dx, dy)
    } else {
      orbit.tYaw = rotateYaw(orbit.tYaw, dx)
      orbit.tPhi = rotatePhi(orbit.tPhi, dy)
    }
  }

  function onPointerEnd(e: PointerEvent, allowClick: boolean): void {
    const wasPinch = mode === 'pinch'
    pointers.delete(e.pointerId)
    if (wasPinch) {
      if (pointers.size < 2) {
        mode = pointers.size === 1 ? 'rotate' : 'none'
        primaryId = pointers.size === 1 ? ([...pointers.keys()][0] ?? null) : null
        pinchDist = 0
        moved = true
      }
      return
    }
    if (e.pointerId !== primaryId) return
    const movedPx = Math.hypot(e.clientX - downX, e.clientY - downY)
    const heldMs = performance.now() - downAt
    const button = downButton
    mode = 'none'
    primaryId = null
    if (!allowClick || moved || !isStationClick(movedPx, heldMs, button)) return
    const hit = pickStationAt(e.clientX, e.clientY)
    for (const cb of pickCallbacks) cb(hit)
  }

  function pickAt<R>(clientX: number, clientY: number, pick: (x: number, y: number) => R): R | null {
    const r = canvas.getBoundingClientRect()
    if (!r.width || !r.height || clientX < r.left || clientX > r.right || clientY < r.top || clientY > r.bottom) return null
    const nx = ((clientX - r.left) / r.width) * 2 - 1
    const ny = -((clientY - r.top) / r.height) * 2 + 1
    return pick(nx, ny)
  }

  function pickStationAt(clientX: number, clientY: number): number | null {
    return pickAt(clientX, clientY, city.pickStation)
  }

  function onWheel(e: WheelEvent): void {
    e.preventDefault()
    orbit.tR = zoomRadius(orbit.tR, e.deltaY)
  }

  function onContextMenu(e: MouseEvent): void {
    e.preventDefault()
  }

  function onKeyDown(e: KeyboardEvent): void {
    if (e.code !== 'Space' || !spaceHotkey) return
    if (isEditableTarget(e.target) || insideDialog(e.target)) return
    e.preventDefault()
    toggleClock(clock)
    opts.onTick?.()
  }

  function onVisibility(): void {
    if (disposed) return
    if (document.hidden) suspend()
    else resume()
  }

  function onContextLost(e: Event): void {
    if (disposed) return
    e.preventDefault()
    contextLost = true
    cancelBufferCheck()
    // 上下文恢复后绘图缓冲必须重分配，标记为未分配让 onContextRestored → resize() 同步补上。
    appliedW = 0
    appliedH = 0
    appliedDpr = 0
    suspend()
  }

  function onContextRestored(): void {
    if (disposed || !contextLost) return
    contextLost = false
    resize()
    applyClockHour(true)
    resume()
  }

  const onPointerUp = (e: PointerEvent): void => onPointerEnd(e, true)
  const onPointerCancel = (e: PointerEvent): void => onPointerEnd(e, false)
  canvas.addEventListener('pointerdown', onPointerDown)
  canvas.addEventListener('pointermove', onPointerMove)
  canvas.addEventListener('pointerup', onPointerUp)
  canvas.addEventListener('pointercancel', onPointerCancel)
  canvas.addEventListener('wheel', onWheel, { passive: false })
  canvas.addEventListener('contextmenu', onContextMenu)
  window.addEventListener('keydown', onKeyDown)
  document.addEventListener('visibilitychange', onVisibility)
  canvas.addEventListener('webglcontextlost', onContextLost)
  canvas.addEventListener('webglcontextrestored', onContextRestored)

  function start(): void {
    if (disposed) return
    userPaused = false
    resume()
  }

  function resume(): void {
    if (running || userPaused || disposed || contextLost || document.hidden) return
    running = true
    last = performance.now()
    raf = requestAnimationFrame(frame)
  }

  function suspend(): void {
    if (!running) return
    running = false
    cancelAnimationFrame(raf)
  }

  function stop(): void {
    userPaused = true
    suspend()
  }

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  cameraControls.set(container, {
    focusStation(id) {
      if (disposed || contextLost) return false
      const station = city.stations.find(s => s.def.id === id)
      if (!station || !focusStationOrbit(orbit, id, city.stations, reducedMotion.matches)) return false
      focusFrame = { box: station.box, center: orbit.tTarget }
      updateFocusLens()
      if (reducedMotion.matches) city.updateCamera(0)
      return true
    },
    resetCamera() {
      resetOrbit(orbit, reducedMotion.matches)
      focusFrame = undefined
      setLensZoom(1)
      if (reducedMotion.matches) city.updateCamera(0)
    },
  })

  return {
    canvas,
    city,
    clock,
    setHour(hour) {
      clock.setHour(hour)
      applyClockHour(true)
      opts.onTick?.()
    },
    togglePlay() {
      toggleClock(clock)
      opts.onTick?.()
    },
    getStationScreenPoints() {
      return city.projectStations(cssW, cssH)
    },
    onFrame(cb) {
      frameCallbacks.add(cb)
      return () => frameCallbacks.delete(cb)
    },
    pickStationAt,
    setBoardBays: city.setBoardBays,
    pickBayAt: (x, y) => pickAt(x, y, city.pickBay),
    pickGliderAt: (x, y) => pickAt(x, y, city.pickGlider) ?? false,
    onStationPick(cb) {
      pickCallbacks.add(cb)
      return () => pickCallbacks.delete(cb)
    },
    setSpaceHotkey(enabled) {
      spaceHotkey = enabled
    },
    start,
    stop,
    resize,
    dispose() {
      if (disposed) return
      disposed = true
      cameraControls.delete(container)
      stop()
      cancelBufferCheck()
      ro.disconnect()
      dprQuery?.removeEventListener('change', watchDpr)
      canvas.removeEventListener('pointerdown', onPointerDown)
      canvas.removeEventListener('pointermove', onPointerMove)
      canvas.removeEventListener('pointerup', onPointerUp)
      canvas.removeEventListener('pointercancel', onPointerCancel)
      canvas.removeEventListener('wheel', onWheel)
      canvas.removeEventListener('contextmenu', onContextMenu)
      window.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('visibilitychange', onVisibility)
      canvas.removeEventListener('webglcontextlost', onContextLost)
      canvas.removeEventListener('webglcontextrestored', onContextRestored)
      frameCallbacks.clear()
      pickCallbacks.clear()
      city.dispose()
      renderer.dispose()
      try {
        renderer.forceContextLoss()
      } catch {
        // 上下文已丢失时无需再释放
      }
      canvas.remove()
    },
  }
}

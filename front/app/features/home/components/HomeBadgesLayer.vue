<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Z_INDEX } from '~/components/ui/layout-contract'
import type { StationAlert, StationAlertLevel } from '../composables/deriveHomeMap'
import { STATION_DEFS } from '../scene/stations'
import type { StationId, StationPoints } from '../scene/stations'
import type { ProjectedAnchor, StationPoint } from '../scene/types'
import type { HomeSceneHandle } from '../scene/useHomeScene'

const props = defineProps<{
  scene: Pick<HomeSceneHandle, 'ready' | 'onFrame' | 'getStationScreenPoints'>
  control: HTMLElement | null
  overview?: HTMLElement | null
  alerts: readonly StationAlert[]
  activeStation: StationId | null
}>()
const emit = defineEmits<{ 'open-station': [id: StationId] }>()

const levels = computed(() => {
  const byStation = new Map<StationId, StationAlertLevel>()
  for (const alert of props.alerts) {
    if (byStation.get(alert.station) !== 'halted') byStation.set(alert.station, alert.level)
  }
  return byStation
})
const levelLabels = { attention: '需要关注', halted: '停摆' }

function badgeLabel(id: StationId, label: string) {
  const level = levels.value.get(id)
  return level ? `${label}，${levelLabels[level]}` : label
}

const SIDE = 48
const TOP = 84
const BOTTOM = 48
const GAP = 6
const DX = [0, 46, -46, 92, -92]
const DY = [0, -24, 24, -48, 48, -72, 72, -96, 96]
const OFFSETS = DY.flatMap(y => DX.map(x => ({ x, y })))

type Point = { x: number; y: number }
type Box = Point & { w: number; h: number }
type CameraView = { r: number; phi: number }

const layer = ref<HTMLElement | null>(null)
const normalLeaders = ref<SVGPathElement | null>(null)
const attentionLeaders = ref<SVGPathElement | null>(null)
const haltedLeaders = ref<SVGPathElement | null>(null)
let buttons: HTMLButtonElement[] = []
let sizes: Pick<Box, 'w' | 'h'>[] = []
let previous: (Point | undefined)[] = []
let cameraView: CameraView | undefined
let width = 0
let height = 0
let top = TOP
let controlBounds: { left: number; right: number; bottom: number } | undefined
let overviewBounds: Box | undefined

function resetLayout() {
  layer.value?.removeAttribute('data-projected')
  layer.value?.removeAttribute('data-distant')
  cameraView = undefined
  updateLeaders('', '', '')
  for (const button of buttons) {
    button.style.removeProperty('transform')
    button.removeAttribute('data-no-anchor')
  }
  previous = []
}

function overlaps(a: Box, b: Box) {
  return a.x < b.x + b.w + GAP && a.x + a.w + GAP > b.x
    && a.y < b.y + b.h + GAP && a.y + a.h + GAP > b.y
}

function segmentCrossesBox(from: Point, to: Point, box: Box) {
  let enter = 0
  let exit = 1
  for (const axis of ['x', 'y'] as const) {
    const min = box[axis]
    const max = min + (axis === 'x' ? box.w : box.h)
    const delta = to[axis] - from[axis]
    if (delta === 0) {
      if (from[axis] < min || from[axis] > max) return false
      continue
    }
    const a = (min - from[axis]) / delta
    const b = (max - from[axis]) / delta
    enter = Math.max(enter, Math.min(a, b))
    exit = Math.min(exit, Math.max(a, b))
    if (enter > exit) return false
  }
  return true
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max)
}

function onStage(point: ProjectedAnchor | undefined): point is ProjectedAnchor {
  return !!point && point.inFrustum && Number.isFinite(point.x) && Number.isFinite(point.y)
}

function selectAnchor(anchor: StationPoint): ProjectedAnchor | undefined {
  if (onStage(anchor) && (!controlBounds || anchor.y >= controlBounds.bottom
    || anchor.x < controlBounds.left || anchor.x > controlBounds.right)) return anchor
  // A wall point behind the bar can still own a badge below it. Only the leader enters the bar.
  return onStage(anchor.fallback) ? anchor.fallback : undefined
}

function updateLeaders(normal: string, attention: string, halted: string) {
  if (normalLeaders.value?.getAttribute('d') !== normal) normalLeaders.value?.setAttribute('d', normal)
  if (attentionLeaders.value?.getAttribute('d') !== attention) attentionLeaders.value?.setAttribute('d', attention)
  if (haltedLeaders.value?.getAttribute('d') !== halted) haltedLeaders.value?.setAttribute('d', halted)
}

function layout(points: StationPoints, view?: CameraView) {
  const el = layer.value
  if (!el || !width || !height) return
  if (view) cameraView = view
  const distant = (cameraView?.r ?? 0) >= 260
  const tightView = cameraView !== undefined && (cameraView.r <= 50 || cameraView.phi <= 0.2)
  if (el.hasAttribute('data-distant') !== distant) {
    el.toggleAttribute('data-distant', distant)
    sizes = buttons.map(button => ({ w: button.offsetWidth, h: button.offsetHeight }))
    previous = []
  }
  const placed: Box[] = []
  const placements: (Box | undefined)[] = []
  const offsets: (Point | undefined)[] = []
  for (const [index, station] of STATION_DEFS.entries()) {
    const size = sizes[index]
    const projection = points[station.id]
    if (!size || !projection || !size.w || !size.h) return
    const point = selectAnchor(projection)
    if (!point) continue
    const right = width - SIDE - size.w
    // The stage already ends above the dock, in either dock state.
    const bottom = height - BOTTOM - size.h
    const wall = point === projection.fallback
    const aboveWall = wall && point.y + GAP > bottom
    const centerX = point.x - size.w / 2
    const x = wall && centerX < SIDE ? point.x + GAP
      : wall && centerX > right ? point.x - GAP - size.w : centerX
    const anchor = tightView
      ? { x, y: aboveWall ? point.y - GAP - size.h : point.y + GAP <= bottom ? point.y + GAP : point.y - size.h / 2 }
      : { x: clamp(x, SIDE, right), y: clamp(point.y - 10 - size.h, top, bottom) }
    const at = (offset: Point): Box => ({ x: anchor.x + offset.x, y: anchor.y + offset.y, ...size })
    const fits = (box: Box) => box.x >= SIDE && box.x <= right && box.y >= top && box.y <= bottom
      // At low/close angles, stay at roof height or below rather than lifting toward the sky.
      && (!tightView || aboveWall || box.y + size.h / 2 >= point.y)
      && (box.y >= point.y + GAP || box.y + size.h <= point.y - GAP
        || box.x >= point.x + GAP || box.x + size.w <= point.x - GAP)
      && (!overviewBounds || !overlaps(box, overviewBounds))
      && !placed.some(other => overlaps(box, other))
    const last = previous[index]
    let pick = fits(at(OFFSETS[0]!)) ? OFFSETS[0] : (last && fits(at(last)) ? last : undefined)
      ?? OFFSETS.find(offset => fits(at(offset)))

    if (!pick && !tightView) {
      // A cluster near an edge can exhaust the local offsets; find the closest open cell instead of covering a label.
      let distance = Infinity
      for (let y = top; y <= bottom; y += 24) {
        for (let x = SIDE; x <= right; x += 24) {
          const d = Math.abs(anchor.x - x) + Math.abs(anchor.y - y)
          if (d >= distance || !fits({ x, y, ...size })) continue
          distance = d
          pick = { x: x - anchor.x, y: y - anchor.y }
        }
      }
    }
    if (!pick) continue
    offsets[index] = pick
    const box = at(pick)
    placements[index] = box
    placed.push(box)
  }

  previous = offsets
  el.setAttribute('data-projected', '')
  let normal = ''
  let attention = ''
  let halted = ''
  for (const [index, station] of STATION_DEFS.entries()) {
    const box = placements[index]
    const button = buttons[index]
    if (!button) continue
    button.toggleAttribute('data-no-anchor', !box)
    if (!box) continue
    button.style.transform = `translate3d(${box.x.toFixed(1)}px, ${box.y.toFixed(1)}px, 0)`
    // The wall point sits at the footprint centre mid-height, so it lands on the facade far more
    // often than the roof point: `roof` is the bounding-box top, which chimneys and antennas lift
    // into the air above that centre. No candidate on stage means no leader (the drop point owns it).
    const { fallback, roof } = points[station.id]
    const point = onStage(fallback) ? fallback : onStage(roof) ? roof : undefined
    if (!point) continue
    const center = { x: box.x + box.w / 2, y: box.y + box.h / 2 }
    // The leader may enter an overlay's safe zone, but must not run through another label.
    if (placed.some(other => other !== box && segmentCrossesBox(center, point, other))) continue
    const segment = `M${center.x.toFixed(1)} ${center.y.toFixed(1)}L${point.x.toFixed(1)} ${point.y.toFixed(1)}`
    const level = levels.value.get(station.id)
    if (level === 'attention') attention += segment
    else if (level === 'halted') halted += segment
    else normal += segment
  }
  updateLeaders(normal, attention, halted)
}

function measure() {
  width = layer.value?.clientWidth ?? 0
  height = layer.value?.clientHeight ?? 0
  const control = props.control
  controlBounds = control ? {
    left: control.offsetLeft - GAP,
    right: control.offsetLeft + control.offsetWidth + GAP,
    bottom: control.offsetTop + control.offsetHeight + GAP,
  } : undefined
  overviewBounds = undefined
  if (props.overview && layer.value) {
    const rect = props.overview.getBoundingClientRect()
    const stage = layer.value.getBoundingClientRect()
    if (rect.width && rect.height) {
      overviewBounds = { x: rect.left - stage.left, y: rect.top - stage.top, w: rect.width, h: rect.height }
    }
  }
  top = Math.max(TOP, controlBounds?.bottom ?? 0)
  layer.value?.style.setProperty('--badge-safe-top', `${top}px`)
  sizes = buttons.map(button => ({ w: button.offsetWidth, h: button.offsetHeight }))
  if (props.scene.ready.value) layout(props.scene.getStationScreenPoints())
}

let observer: ResizeObserver | undefined
let unsubscribe: (() => void) | undefined
onMounted(() => {
  if (!layer.value) return
  buttons = [...layer.value.querySelectorAll('button')]
  measure()
  if (typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(measure)
    observer.observe(layer.value)
    for (const button of buttons) observer.observe(button)
    if (props.control) observer.observe(props.control)
    if (props.overview) observer.observe(props.overview)
  }
  unsubscribe = props.scene.onFrame(layout)
})
watch(() => props.control, (control, old) => {
  if (old) observer?.unobserve(old)
  if (control) observer?.observe(control)
  measure()
}, { flush: 'post' })
watch(() => props.overview, (overview, old) => {
  if (old) observer?.unobserve(old)
  if (overview) observer?.observe(overview)
  measure()
}, { flush: 'post' })
watch(props.scene.ready, (ready) => { if (!ready) resetLayout() })
onBeforeUnmount(() => {
  unsubscribe?.()
  observer?.disconnect()
})
</script>

<template>
  <div ref="layer" class="home-badges" :style="{ zIndex: Z_INDEX.homeBadges }">
    <svg class="station-leaders" aria-hidden="true" fill="none" stroke-width="1.5" stroke-linecap="round">
      <path ref="normalLeaders" class="station-leaders__normal" />
      <path ref="attentionLeaders" class="station-leaders__attention" />
      <path ref="haltedLeaders" class="station-leaders__halted" />
    </svg>
    <AppButton
      v-for="station in STATION_DEFS" :key="station.id" class="station-badge"
      variant="ghost" size="sm" :data-home-station="station.id"
      :data-level="levels.get(station.id)" :data-active="activeStation === station.id || undefined"
      :aria-label="badgeLabel(station.id, `${station.mark} ${station.name}`)"
      @click="emit('open-station', station.id)"
    >
      {{ station.mark }}<span class="station-badge__name">{{ station.name }}</span>
    </AppButton>
  </div>
</template>

<style scoped>
.home-badges {
  position: absolute;
  inset: 0;
  display: grid;
  grid-template-columns: repeat(4, max-content);
  place-content: center;
  justify-items: center;
  gap: 12px;
  padding: var(--badge-safe-top, 84px) 48px 48px;
  pointer-events: none;
}

.home-badges[data-projected] .station-badge { position: absolute; inset: 0 auto auto 0; }
.station-badge {
  width: max-content;
  min-height: 30px;
  padding: 3px 8px;
  border-radius: 7px;
  font-size: 12px;
  white-space: nowrap;
  pointer-events: auto;
  color: var(--color-text-primary);
  background: var(--color-bg-elevated);
  box-shadow: inset 2px 0 var(--badge-stripe, transparent),
    0 0 0 var(--badge-outline-width, 1px) var(--badge-outline-color, var(--color-border-strong)), var(--shadow-medium);
}
.station-badge[data-no-anchor] { visibility: hidden; }
.station-badge[data-level='attention'] {
  --badge-stripe: var(--color-warning);
  color: var(--color-warning-text, color-mix(in srgb, var(--color-warning) 60%, var(--color-text-primary)));
  background: linear-gradient(var(--color-warning-subtle), var(--color-warning-subtle)), var(--color-bg-elevated);
}
.station-badge[data-level='halted'] {
  --badge-stripe: var(--color-error);
  --badge-error-bg: var(--color-error-subtle, color-mix(in srgb, var(--color-error) 10%, transparent));
  color: color-mix(in srgb, var(--color-error) 70%, var(--color-text-primary));
  background: linear-gradient(var(--badge-error-bg), var(--badge-error-bg)), var(--color-bg-elevated);
}
.station-badge[data-active] { --badge-outline-width: 2px; --badge-outline-color: var(--color-accent); }
.station-badge__name { margin-inline-start: 3px; }
.home-badges[data-distant] .station-badge { width: 24px; min-height: 24px; padding: 0; border-radius: 50%; justify-content: center; }
.home-badges[data-distant] .station-badge__name { display: none; }
.station-leaders {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.station-leaders__normal { stroke: var(--raw-stone-100); }
.station-leaders__attention { stroke: var(--color-warning); }
.station-leaders__halted { stroke: var(--color-error); }
.station-badge:focus-visible { outline: 2px solid var(--color-input-focus); outline-offset: 2px; }
</style>

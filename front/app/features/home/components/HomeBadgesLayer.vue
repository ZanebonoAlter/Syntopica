<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Z_INDEX } from '~/components/ui/layout-contract'
import { STATION_DEFS } from '../scene/stations'
import type { StationId, StationPoints } from '../scene/stations'
import type { HomeSceneHandle } from '../scene/useHomeScene'

const props = defineProps<{
  scene: HomeSceneHandle
  control: HTMLElement | null
  alerted: readonly number[]
  activeStation: StationId | null
}>()
const emit = defineEmits<{ 'open-station': [id: StationId] }>()

const SIDE = 48
const TOP = 84
const BOTTOM = 48
const GAP = 6
const DX = [0, 46, -46, 92, -92]
const DY = [0, -24, 24, -48, 48, -72, 72, -96, 96]
const OFFSETS = DY.flatMap(y => DX.map(x => ({ x, y })))

type Point = { x: number; y: number }
type Box = Point & { w: number; h: number }

const layer = ref<HTMLElement | null>(null)
let buttons: HTMLButtonElement[] = []
let sizes: Pick<Box, 'w' | 'h'>[] = []
let previous: Point[] = []
let width = 0
let height = 0
let top = TOP

function resetLayout() {
  layer.value?.removeAttribute('data-projected')
  for (const button of buttons) {
    button.style.removeProperty('transform')
    button.removeAttribute('data-offscreen')
  }
  previous = []
}

function overlaps(a: Box, b: Box) {
  return a.x < b.x + b.w + GAP && a.x + a.w + GAP > b.x
    && a.y < b.y + b.h + GAP && a.y + a.h + GAP > b.y
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max)
}

function layout(points: StationPoints) {
  if (!layer.value || !width || !height) return
  const placed: Box[] = []
  const offsets: Point[] = []
  for (const [index, station] of STATION_DEFS.entries()) {
    const size = sizes[index]
    const point = points[station.id]
    if (!size || !point || !size.w || !size.h) return
    const right = width - SIDE - size.w
    const bottom = height - BOTTOM - size.h
    const anchor = {
      x: clamp(Number.isFinite(point.x) ? point.x - size.w / 2 : width / 2, SIDE, right),
      y: clamp(Number.isFinite(point.y) ? point.y - 10 - size.h : top, top, bottom),
    }
    const at = (offset: Point): Box => ({ x: anchor.x + offset.x, y: anchor.y + offset.y, ...size })
    const fits = (box: Box) => box.x >= SIDE && box.x <= right && box.y >= top && box.y <= bottom
      && !placed.some(other => overlaps(box, other))
    const last = previous[index]
    let pick = (last && fits(at(last)) ? last : undefined) ?? OFFSETS.find(offset => fits(at(offset)))

    if (!pick) {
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
    if (!pick) {
      resetLayout()
      return
    }
    offsets.push(pick)
    placed.push(at(pick))
  }

  previous = offsets
  layer.value.setAttribute('data-projected', '')
  for (const [index, station] of STATION_DEFS.entries()) {
    const box = placed[index]
    const button = buttons[index]
    if (!box || !button) continue
    button.style.transform = `translate3d(${box.x.toFixed(1)}px, ${box.y.toFixed(1)}px, 0)`
    button.toggleAttribute('data-offscreen', !points[station.id].inFrustum)
  }
}

function measure() {
  width = layer.value?.clientWidth ?? 0
  height = layer.value?.clientHeight ?? 0
  top = Math.max(TOP, (props.control?.offsetTop ?? 0) + (props.control?.offsetHeight ?? 0) + GAP)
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
  }
  unsubscribe = props.scene.onFrame(layout)
})
watch(() => props.control, (control, old) => {
  if (old) observer?.unobserve(old)
  if (control) observer?.observe(control)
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
    <AppButton
      v-for="station in STATION_DEFS" :key="station.id"
      class="station-badge" :class="{ 'station-badge--amber': alerted.includes(station.id) }"
      variant="ghost" size="sm" :data-home-station="station.id"
      :data-active="activeStation === station.id || undefined"
      @click="emit('open-station', station.id)"
    >
      {{ station.mark }} {{ station.name }}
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
  background: color-mix(in srgb, var(--color-bg-elevated) 95%, transparent);
  box-shadow: 0 0 0 1px var(--color-border-strong), var(--shadow-medium);
}
.station-badge[data-offscreen]:not(:hover, :focus-visible) { opacity: 0.65; }
.station-badge--amber {
  background:
    linear-gradient(var(--color-warning), var(--color-warning)) left / 2px 100% no-repeat,
    color-mix(in srgb, var(--color-warning) 30%, var(--color-bg-elevated));
}
.station-badge[data-active] { box-shadow: 0 0 0 2px var(--color-error), var(--shadow-medium); }
.station-badge:focus-visible { outline: 2px solid var(--color-input-focus); outline-offset: 2px; }
</style>

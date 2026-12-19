<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import type { RadarBoard } from '~/api'
import AppButton from '~/components/ui/AppButton.vue'
import AppGlassSurface from '~/components/ui/AppGlassSurface.vue'
import { Z_INDEX } from '~/components/ui/layout-contract'
import type { SceneAnchor } from '../scene/buildCity'
import type { FrameView } from '../scene/sceneRuntime'
import type { BoardBays } from '../scene/stationHall'
import type { HomeSceneHandle } from '../scene/useHomeScene'
import HomeBoardHoverCard from './HomeBoardHoverCard.vue'

const props = defineProps<{
  scene: Pick<HomeSceneHandle, 'onFrame'>
  boards: RadarBoard[] | null
  bayBoards: BoardBays
}>()

const emit = defineEmits<{ 'open-reading': [payload: { boardId: string }] }>()

const layer = ref<HTMLElement | null>(null)
const cardEl = ref<HTMLElement | null>(null)
/** 当前可见跨的工位序号（顺序 = 跨序）。 */
const slots = ref<number[]>([])
const hoverIndex = ref<number | null>(null)

let anchors: SceneAnchor[] = []
let unsubscribe: (() => void) | undefined

function boardIdOf(index: number): string | null {
  return props.bayBoards?.[index]?.id ?? null
}

function boardOf(index: number): RadarBoard | null {
  const id = boardIdOf(index)
  if (!id || !props.boards) return null
  return props.boards.find(board => board.boardId === id) ?? null
}

const hoverBoard = computed(() => hoverIndex.value === null ? null : boardOf(hoverIndex.value))

function labelOf(index: number): string {
  return boardOf(index)?.label ?? '版块'
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max))
}

/** 跨间无邻锚（只有一跨）时的兜底间距；默认机位相邻跨只有 ~28px，故热区宽随间距走。 */
const FALLBACK_BAY_SPACING = 72
const MIN_BAY_HIT_WIDTH = 6

/** 热区宽度 = 相邻两跨投影点间距 - 4px（最后一跨借前一间距），避免叠在一起指错跨。 */
function baySpacing(pos: number): number {
  const current = anchors[pos]
  if (!current) return FALLBACK_BAY_SPACING
  const next = anchors[pos + 1]
  if (next) return Math.abs(next.x - current.x)
  const prev = anchors[pos - 1]
  if (prev) return Math.abs(current.x - prev.x)
  return FALLBACK_BAY_SPACING
}

function applyLayout(): void {
  const el = layer.value
  if (!el) return
  for (const button of el.querySelectorAll<HTMLElement>('[data-home-bay]')) {
    const index = Number(button.dataset.boardIndex)
    const pos = anchors.findIndex(item => item.index === index)
    const anchor = pos >= 0 ? anchors[pos] : undefined
    const visible = !!anchor && anchor.visible
    button.toggleAttribute('data-hidden', !visible)
    button.tabIndex = visible ? 0 : -1
    if (visible) button.removeAttribute('aria-hidden')
    else button.setAttribute('aria-hidden', 'true')
    if (anchor) {
      const width = Math.max(MIN_BAY_HIT_WIDTH, baySpacing(pos) - 4)
      button.style.width = `${width.toFixed(1)}px`
      button.style.transform = `translate3d(${anchor.x.toFixed(1)}px, ${anchor.y.toFixed(1)}px, 0) translate(-50%, -50%)`
    }
  }
  const card = cardEl.value
  const hoverAnchor = hoverIndex.value === null ? undefined : anchors.find(item => item.index === hoverIndex.value)
  if (card && hoverAnchor) {
    const w = card.offsetWidth || 300
    const h = card.offsetHeight || 240
    const stageW = el.clientWidth
    const stageH = el.clientHeight
    const flip = hoverAnchor.y - 12 - h < 8
    const top = clamp(flip ? hoverAnchor.y + 12 : hoverAnchor.y - 12 - h, 8, Math.max(8, stageH - h - 8))
    const left = clamp(hoverAnchor.x - w / 2, 8, Math.max(8, stageW - w - 8))
    card.style.transform = `translate3d(${left.toFixed(1)}px, ${top.toFixed(1)}px, 0)`
  }
}

function onFrame(_points: unknown, view: FrameView): void {
  anchors = view.anchors?.bays ?? []
  const next = anchors.map(anchor => anchor.index)
  const changed = next.length !== slots.value.length || next.some((value, i) => value !== slots.value[i])
  if (changed) {
    slots.value = next
    void nextTick(() => applyLayout())
    return
  }
  applyLayout()
}

function hover(index: number): void {
  hoverIndex.value = index
  void nextTick(() => applyLayout())
}

function leave(index: number): void {
  if (hoverIndex.value === index) hoverIndex.value = null
}

function open(index: number): void {
  const boardId = boardIdOf(index)
  if (boardId) emit('open-reading', { boardId })
}

onMounted(() => {
  unsubscribe = props.scene.onFrame(onFrame)
})

onBeforeUnmount(() => {
  unsubscribe?.()
})
</script>

<template>
  <div ref="layer" class="home-bays">
    <AppButton
      v-for="index in slots" :key="index" class="bay-hit" variant="ghost" size="sm"
      :style="{ zIndex: Z_INDEX.homeBadges }"
      data-home-bay :data-board-index="index" :aria-label="labelOf(index)"
      tabindex="-1" @pointerenter="hover(index)" @pointerleave="leave(index)"
      @focus="hover(index)" @blur="leave(index)" @click="open(index)"
    />
    <div v-if="hoverBoard" ref="cardEl" class="bay-card" data-home-bay-card :style="{ zIndex: Z_INDEX.homeBayCard }">
      <AppGlassSurface class="bay-card__glass">
        <HomeBoardHoverCard :board="hoverBoard" />
      </AppGlassSurface>
    </div>
  </div>
</template>

<style scoped>
.home-bays {
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
}

.bay-hit {
  position: absolute;
  top: 0;
  left: 0;
  width: 72px;
  height: 120px;
  padding: 0;
  background: transparent !important;
  opacity: 0;
  pointer-events: auto;
}
.bay-hit[data-hidden] { pointer-events: none; }
.bay-hit:focus-visible {
  opacity: 1;
  outline: 2px solid var(--color-input-focus);
  outline-offset: 2px;
  background: color-mix(in srgb, var(--color-accent) 12%, transparent) !important;
}

.bay-card {
  position: absolute;
  top: 0;
  left: 0;
  pointer-events: none;
}
.bay-card__glass { border-radius: 12px; }
.bay-card__glass :deep(.board-card) { border-radius: 12px; }
</style>

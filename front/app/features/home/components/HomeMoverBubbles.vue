<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { Ref } from 'vue'
import type { RecentIngest } from '~/api/poll'
import AppButton from '~/components/ui/AppButton.vue'
import AppGlassSurface from '~/components/ui/AppGlassSurface.vue'
import { Z_INDEX } from '~/components/ui/layout-contract'
import type { SceneAnchor } from '../scene/buildCity'
import type { FrameView } from '../scene/sceneRuntime'
import type { HomeSceneHandle } from '../scene/useHomeScene'

const props = defineProps<{
  scene: Pick<HomeSceneHandle, 'onFrame'>
  recentIngests: Readonly<Ref<RecentIngest[] | null>>
  /** poll 对账失败时为 true：旧值不可信，不冒气泡（design D8）。 */
  failed?: Readonly<Ref<boolean>>
}>()

/** 卡车气泡节拍：约 7s 一条、同时 1 条、3.2s 生命周期；滑翔机说明泡 3.5s 自动消。 */
const TRUCK_TICK_MS = 7000
const TRUCK_LIFE_MS = 3200
const GLIDER_NOTE_MS = 3500
const GLIDER_NOTE_TEXT = '只读检索支线 · 标签 + 向量一组 → 文章搜索'

const layer = ref<HTMLElement | null>(null)
const truckEl = ref<InstanceType<typeof AppGlassSurface> | null>(null)
const gliderEl = ref<InstanceType<typeof AppGlassSurface> | null>(null)
const gliderHitEl = ref<InstanceType<typeof AppButton> | null>(null)
const truckBubble = ref<{ text: string } | null>(null)
const gliderNote = ref(false)
const gliderFlipped = ref(false)

let lastTick: number | null = null
let truckAnchorIndex = 0
let truckUntil = 0
let truckAnchor: SceneAnchor | undefined
let gliderAnchor: SceneAnchor | undefined
let gliderTimer: ReturnType<typeof setTimeout> | null = null
let unsubscribe: (() => void) | undefined

function hashTick(tick: number): number {
  let h = (tick * 2654435761) >>> 0
  h ^= h >>> 15
  return h >>> 0
}

function rootOf(target: Ref<{ $el?: unknown } | null>): HTMLElement | null {
  const el = target.value?.$el
  return el instanceof HTMLElement ? el : null
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max))
}

/** 气泡落在锚点上方 12px，水平只 clamp 进舞台安全边距（不进徽章网格）。 */
function place(el: HTMLElement | null, anchor: SceneAnchor | undefined): void {
  if (!el) return
  if (!anchor || !anchor.visible) {
    el.setAttribute('data-off', '')
    return
  }
  el.removeAttribute('data-off')
  const width = layer.value?.clientWidth ?? 0
  const x = width > 0 ? clamp(anchor.x, 120, width - 120) : anchor.x
  const y = Math.max(anchor.y, 120)
  el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, calc(-100% - 12px))`
}

/** 滑翔机说明泡：锚点旁侧 16px，右缘越界翻到左侧；三角形引线指向锚点。 */
function placeGlider(el: HTMLElement | null, anchor: SceneAnchor | undefined): void {
  if (!el) return
  if (!anchor || !anchor.visible) {
    el.setAttribute('data-off', '')
    return
  }
  el.removeAttribute('data-off')
  const stageW = layer.value?.clientWidth ?? 0
  const bubbleW = el.offsetWidth || 260
  const flip = stageW > 0 && anchor.x + 16 + bubbleW > stageW - 8
  gliderFlipped.value = flip
  const x = flip ? anchor.x - 16 : anchor.x + 16
  el.style.transform = flip
    ? `translate3d(${x.toFixed(1)}px, ${anchor.y.toFixed(1)}px, 0) translate(-100%, -50%)`
    : `translate3d(${x.toFixed(1)}px, ${anchor.y.toFixed(1)}px, 0) translate(0, -50%)`
}

/** 投影 24px 滑翔机热区：跟随锚点，键盘可达。 */
function placeGliderHit(el: HTMLElement | null, anchor: SceneAnchor | undefined): void {
  if (!el) return
  if (!anchor || !anchor.visible) {
    el.setAttribute('data-off', '')
    return
  }
  el.removeAttribute('data-off')
  el.style.transform = `translate3d(${anchor.x.toFixed(1)}px, ${anchor.y.toFixed(1)}px, 0) translate(-50%, -50%)`
}

function onFrame(_points: unknown, view: FrameView): void {
  const now = performance.now()
  const anchors = view.anchors
  truckAnchor = anchors?.trucks[truckAnchorIndex]
  gliderAnchor = anchors?.glider
  const tick = Math.floor(now / TRUCK_TICK_MS)

  if (truckBubble.value && now >= truckUntil) truckBubble.value = null

  if (props.failed?.value === true) {
    // poll 失败：既不冒新泡，当前在显示的也立刻收起。
    truckBubble.value = null
    truckUntil = 0
    lastTick = tick
  } else if (tick !== lastTick) {
    lastTick = tick
    const items = props.recentIngests.value
    // 停机时货车整组隐藏，只在可见的货车旁冒泡。
    const visibleTrucks = (anchors?.trucks ?? []).filter(anchor => anchor.visible)
    if (items && items.length > 0 && visibleTrucks.length > 0) {
      const item = items[tick % items.length]!
      const chosen = visibleTrucks[hashTick(tick) % visibleTrucks.length]!
      truckAnchorIndex = chosen.index
      truckAnchor = chosen
      truckBubble.value = { text: `${item.feed_title} · ${item.title}` }
      truckUntil = now + TRUCK_LIFE_MS
    } else {
      truckBubble.value = null
      truckUntil = 0
    }
  }

  place(rootOf(truckEl), truckAnchor)
  placeGlider(rootOf(gliderEl), gliderAnchor)
  placeGliderHit(rootOf(gliderHitEl), gliderAnchor)
}

watch(truckBubble, () => {
  void nextTick(() => place(rootOf(truckEl), truckAnchor))
})
watch(gliderNote, (on) => {
  if (on) void nextTick(() => placeGlider(rootOf(gliderEl), gliderAnchor))
})

function onGliderKey(event: KeyboardEvent): void {
  if (event.key !== 'Enter' && event.key !== ' ') return
  event.preventDefault()
  showGliderNote()
}

function showGliderNote(): void {
  gliderNote.value = true
  if (gliderTimer) clearTimeout(gliderTimer)
  gliderTimer = setTimeout(() => {
    gliderTimer = null
    gliderNote.value = false
  }, GLIDER_NOTE_MS)
}

/** 关闭说明泡；返回是否确实关掉了（Esc 键盘层据此决定是否消费事件）。 */
function hide(): boolean {
  if (gliderTimer) {
    clearTimeout(gliderTimer)
    gliderTimer = null
  }
  const wasOpen = gliderNote.value
  gliderNote.value = false
  return wasOpen
}

/** 再点滑翔机：说明泡开着就关，关着就开。 */
function toggleGliderNote(): void {
  if (gliderNote.value) hide()
  else showGliderNote()
}

onMounted(() => {
  unsubscribe = props.scene.onFrame(onFrame)
})
onBeforeUnmount(() => {
  unsubscribe?.()
  if (gliderTimer) clearTimeout(gliderTimer)
  gliderTimer = null
})

defineExpose({ showGliderNote, hide, toggleGliderNote })
</script>

<template>
  <div ref="layer" class="home-mover-bubbles" :style="{ zIndex: Z_INDEX.homeBadges }">
    <AppButton
      ref="gliderHitEl" class="glider-hit" variant="ghost" size="sm"
      aria-label="⑤→⑥ 只读检索支线" data-home-glider tabindex="0"
      @click="showGliderNote" @keydown="onGliderKey"
    />
    <Transition name="mover-bubble">
      <AppGlassSurface v-if="truckBubble" ref="truckEl" class="mover-bubble" data-home-mover-bubble>
        {{ truckBubble.text }}
      </AppGlassSurface>
    </Transition>
    <Transition name="mover-bubble">
      <AppGlassSurface
        v-if="gliderNote" ref="gliderEl" class="mover-bubble mover-bubble--glider"
        :class="{ 'is-flipped': gliderFlipped }"
        role="status" aria-live="polite" data-home-glider-note
      >
        {{ GLIDER_NOTE_TEXT }}
      </AppGlassSurface>
    </Transition>
  </div>
</template>

<style scoped>
.home-mover-bubbles {
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
}

.mover-bubble {
  position: absolute;
  top: 0;
  left: 0;
  max-width: 220px;
  padding: 6px 10px;
  border-radius: 10px;
  color: var(--color-text-primary);
  font-family: var(--font-sans);
  font-size: 12px;
  line-height: 1.5;
  white-space: normal;
  overflow-wrap: anywhere;
  pointer-events: none;
}

.mover-bubble[data-off] { visibility: hidden; }

.glider-hit {
  position: absolute;
  top: 0;
  left: 0;
  width: 24px;
  height: 24px;
  padding: 0;
  border-radius: 999px;
  background: transparent !important;
  opacity: 0;
  pointer-events: auto;
}
.glider-hit[data-off] { visibility: hidden; pointer-events: none; }
.glider-hit:focus-visible {
  opacity: 1;
  outline: 2px solid var(--color-input-focus);
  outline-offset: 2px;
  background: color-mix(in srgb, var(--color-accent) 12%, transparent) !important;
}

.mover-bubble--glider { max-width: 260px; }
.mover-bubble--glider::after {
  content: '';
  position: absolute;
  top: 50%;
  left: -6px;
  width: 0;
  height: 0;
  margin-top: -5px;
  border-top: 5px solid transparent;
  border-bottom: 5px solid transparent;
  border-right: 6px solid var(--glass-edge);
}
.mover-bubble--glider.is-flipped::after {
  left: auto;
  right: -6px;
  border-right: 0;
  border-left: 6px solid var(--glass-edge);
}

.mover-bubble-enter-active {
  transition: opacity var(--duration-fast) var(--ease-standard);
}
.mover-bubble-leave-active {
  transition: opacity var(--duration-base) var(--ease-standard);
}
.mover-bubble-enter-from,
.mover-bubble-leave-to { opacity: 0; }
</style>

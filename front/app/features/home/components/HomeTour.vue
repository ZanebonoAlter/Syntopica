<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, useId, watch } from 'vue'
import AppButton from '~/components/ui/AppButton.vue'
import { Z_INDEX } from '~/components/ui/layout-contract'
import type { HomeSceneHandle } from '../scene/useHomeScene'
import { placeStationCard } from './homeStationPlacement'

const props = defineProps<{ map: HTMLElement; scene: HomeSceneHandle; paused: boolean }>()
const emit = defineEmits<{ close: [] }>()

const target = (name: string) => `[data-home-target="${name}"]`
const station = (id: number) => `[data-home-station="${id}"]`
const steps = [
  { title: '这是首页脉络地图', body: '每栋楼对应一个处理环节，沿数据流从订阅源走到读日报。', targets: [target('identity')] },
  { title: '拖动看一天的昼夜变化', body: '场景时间默认跟着本机真实时间走；拖动时间轴可定格到某个时刻（定格时播放键置灰，点「现在」回到实时）；想看昼夜快进就开「演示加速」。', targets: [target('timeline')] },
  { title: '设置', body: '在这里管理订阅源、AI 能力路由和系统选项。', targets: [target('settings')] },
  { title: '通知', body: '点击铃铛查看系统提醒，红点表示有未读消息。', targets: [target('notifications')] },
  { title: '暂停 / 恢复分析', body: '暂停后打标和向量处理不接新任务，抓取仍会继续。', targets: [target('analysis')] },
  { title: '文章', body: '从这里直达原始文章的三栏阅读层。', targets: [target('articles')] },
  { title: '新手指引', body: '随时点击这个按钮重新开始指引。', targets: [target('tour')] },
  { title: '每栋楼是一个站', body: '徽章写着编号和站名；浅底加一道左侧竖线的琥珀色表示这站需要关注，红色表示停摆。', targets: [station(1)] },
  { title: '文章沿管线变成日报', body: '主环从订阅源经抓取码头、打标车间、向量炉、标签库、叙事工坊、日报，走到读日报，再经发现订阅源回到订阅源。标签库另有一条只读搜索支线。', targets: ['[data-home-station]'], flow: true },
  { title: '悬停与点击', body: '悬停看状态和原因；点击看完整卡，操作入口在完整卡里。', targets: [station(1)] },
  { title: '点击打开弹窗', body: '点击文章搜索或发现订阅源，在地图上方打开对应弹窗。', targets: [station(6), station(9)] },
  { title: '原始文章从这里读', body: '在订阅源完整卡点「阅读全部文章」，或点顶栏「文章」，进入三栏阅读层。', targets: [station(1), target('articles')] },
  { title: '日报从这里读', body: '点击读日报，打开最近一期日报。', targets: [station(10)] },
  { title: '随时再看一遍', body: '点「新手指引」可以再看一遍；按 Esc 随时退出。', targets: [target('tour')] },
]
const edges = [[1, 2], [2, 3], [3, 4], [4, 5], [5, 7], [7, 8], [8, 10], [10, 9], [9, 1], [5, 6]] as const
const card = ref<HTMLElement | null>(null)
const index = ref(0)
const step = computed(() => steps[index.value]!)
const maskId = `${useId()}-mask`
const arrowId = `${useId()}-arrow`

type Box = { left: number; top: number; right: number; bottom: number }
type Hole = Box & { key: string; station?: string }
const holes = ref<Hole[]>([])
const position = ref({ x: 12, y: 12 })
const lines = computed(() => {
  if (!step.value.flow) return []
  const byStation = new Map(holes.value.map(r => [r.station, r]))
  return edges.flatMap(([from, to]) => {
    const a = byStation.get(String(from))
    const b = byStation.get(String(to))
    if (!a || !b) return []
    const x1 = (a.left + a.right) / 2
    const y1 = (a.top + a.bottom) / 2
    const x2 = (b.left + b.right) / 2
    const y2 = (b.top + b.bottom) / 2
    return [{ key: `${from}:${to}`, points: `${x1},${y1} ${(x1 + x2) / 2},${(y1 + y2) / 2} ${x2},${y2}` }]
  })
})

function targets(at: number) {
  const selectors = steps[at]?.targets
  return selectors ? [...props.map.querySelectorAll<HTMLElement>(selectors.join(','))] : []
}

function findStep(at: number, direction: -1 | 1) {
  while (at >= 0 && at < steps.length && targets(at).length === 0) at += direction
  return at >= 0 && at < steps.length ? at : -1
}

function advance(direction: -1 | 1) {
  const next = findStep(index.value + direction, direction)
  if (next >= 0) index.value = next
  else if (direction === 1) emit('close')
}

let signature = ''
function update() {
  const el = card.value
  if (props.paused || !el) return
  const elements = targets(index.value)
  if (!elements.length) {
    advance(1)
    return
  }
  const w = window.innerWidth
  const h = window.innerHeight
  const visible = elements.flatMap((element, i): Hole[] => {
    const r = element.getBoundingClientRect()
    if (element.hasAttribute('data-offscreen') || !r.width || !r.height || r.right <= 0 || r.bottom <= 0 || r.left >= w || r.top >= h) return []
    return [{ key: String(i), station: element.dataset.homeStation,
      left: Math.round(r.left) - 4, top: Math.round(r.top) - 4, right: Math.round(r.right) + 4, bottom: Math.round(r.bottom) + 4 }]
  })
  const control = props.map.querySelector('[data-home-control]')?.getBoundingClientRect()
  const area = { left: 12, top: 12, right: w - 12, bottom: h - 12 }
  const cw = el.offsetWidth
  const ch = el.offsetHeight
  const blocked = control?.width ? [...visible, control] : visible
  const nextSignature = JSON.stringify([index.value, w, h, cw, ch, visible, control?.top, control?.bottom])
  if (signature === nextSignature) return
  signature = nextSignature
  holes.value = visible
  const anchor = visible[0]
  const beside = anchor && placeStationCard(anchor, blocked, area, cw, ch)
  const corners = [area.left, Math.max(area.left, area.right - cw)].flatMap(x =>
    [Math.max(area.top, area.bottom - ch), area.top].map(y => ({ x, y })))
  const overlap = (point: { x: number; y: number }) => blocked.reduce((sum, r) => sum
    + Math.max(0, Math.min(r.right, point.x + cw) - Math.max(r.left, point.x))
    * Math.max(0, Math.min(r.bottom, point.y + ch) - Math.max(r.top, point.y)), 0)
  position.value = beside || corners.reduce((best, point) => overlap(point) < overlap(best) ? point : best)
}

function onKey(event: KeyboardEvent) {
  if (event.key !== 'Escape' || event.defaultPrevented || props.paused || document.querySelector('dialog[open]')) return
  event.preventDefault()
  emit('close')
}

let unsubscribe: (() => void) | undefined
let observer: ResizeObserver | undefined
onMounted(() => {
  update()
  void nextTick(() => card.value?.focus({ preventScroll: true }))
  unsubscribe = props.scene.onFrame(update)
  window.addEventListener('resize', update)
  document.addEventListener('keydown', onKey, true)
  if (typeof ResizeObserver !== 'undefined' && card.value) {
    observer = new ResizeObserver(update)
    observer.observe(card.value)
    observer.observe(props.map)
    const control = props.map.querySelector('[data-home-control]')
    if (control) observer.observe(control)
  }
})
watch([index, () => props.paused], update, { flush: 'post' })
onUnmounted(() => {
  unsubscribe?.()
  observer?.disconnect()
  window.removeEventListener('resize', update)
  document.removeEventListener('keydown', onKey, true)
})
</script>

<template>
  <div v-show="!paused" class="home-tour" :style="{ zIndex: Z_INDEX.homeTour, pointerEvents: 'none' }" data-home-tour>
    <svg class="home-tour__shade" aria-hidden="true">
      <defs>
        <mask :id="maskId">
          <rect width="100%" height="100%" fill="white" />
          <rect v-for="r in holes" :key="r.key" :x="r.left" :y="r.top" :width="r.right - r.left" :height="r.bottom - r.top" rx="8" fill="black" />
        </mask>
        <marker :id="arrowId" viewBox="0 0 8 8" refX="6" refY="4" markerWidth="5" markerHeight="5" orient="auto">
          <path d="M0 0 8 4 0 8Z" class="home-tour__marker" />
        </marker>
      </defs>
      <rect width="100%" height="100%" class="home-tour__scrim" :mask="`url(#${maskId})`" />
      <g class="home-tour__outline">
        <polyline v-for="line in lines" :key="line.key" :points="line.points" :marker-mid="`url(#${arrowId})`" />
        <rect v-for="r in holes" :key="r.key" :x="r.left" :y="r.top" :width="r.right - r.left" :height="r.bottom - r.top" rx="8" />
      </g>
    </svg>
    <section
      ref="card" class="home-tour__card" aria-label="首页新手指引" tabindex="-1"
      :style="{ transform: `translate(${position.x}px, ${position.y}px)` }"
    >
      <div class="home-tour__header">
        <span>{{ index + 1 }} / {{ steps.length }}</span>
        <AppButton icon="mdi:close" aria-label="关闭指引" variant="ghost" size="sm" @click="emit('close')" />
      </div>
      <div aria-live="polite" aria-atomic="true">
        <h2>{{ step.title }}</h2>
        <p>{{ step.body }}</p>
        <p v-if="!holes.length" class="home-tour__note">目标不在当前画面，可拖动地图寻找。</p>
      </div>
      <div class="home-tour__actions">
        <AppButton size="sm" variant="ghost" :disabled="index === 0" @click="advance(-1)">上一步</AppButton>
        <AppButton size="sm" variant="ghost" @click="emit('close')">跳过</AppButton>
        <AppButton size="sm" @click="advance(1)">{{ index === steps.length - 1 ? '完成' : '下一步' }}</AppButton>
      </div>
    </section>
  </div>
</template>

<style scoped>
.home-tour, .home-tour__shade { position: fixed; inset: 0; }
.home-tour__shade { width: 100%; height: 100%; }
/* 聚光灯遮罩在两个主题下都保持暗色；描边跟当前主题的告警色（与原型琥珀一脉，且对 70% 黑色遮罩在两种主题下都过 3:1）。 */
.home-tour__scrim { fill: rgb(0 0 0 / 0.7); }
.home-tour__outline { fill: none; stroke: var(--color-warning); stroke-width: 2; }
.home-tour__marker { fill: var(--color-warning); }
.home-tour__card {
  position: absolute;
  inset: 0 auto auto 0;
  width: min(350px, calc(100vw - 24px));
  max-height: calc(100dvh - 24px);
  overflow: auto;
  pointer-events: auto;
  background: var(--color-dialog-bg);
  color: var(--color-text-primary);
  border: 1px solid var(--color-border-subtle);
  border-radius: 12px;
  box-shadow: var(--shadow-strong);
  padding: 12px 16px;
}
.home-tour__header, .home-tour__actions { display: flex; align-items: center; gap: 8px; }
.home-tour__header { justify-content: space-between; color: var(--color-text-secondary); font-variant-numeric: tabular-nums; }
.home-tour__actions { justify-content: flex-end; margin-top: 12px; }
.home-tour h2 { margin: 0; font-size: 1rem; font-weight: 650; }
.home-tour p { margin: 6px 0 0; }
.home-tour__note { color: var(--color-text-secondary); }
</style>

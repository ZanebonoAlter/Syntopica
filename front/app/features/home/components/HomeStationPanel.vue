<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { HomeMapDataKey, HomeMapSnapshot, HomeReportGaps } from '~/api'
import { Z_INDEX } from '~/components/ui/layout-contract'
import { tierLabel } from '~/features/tags/components/console/boardRadarHelpers'
import { DAILY_REPORT_DESTINATION, SETTINGS_PATH_FEEDS, settingsPathRuntimeQueue, type HomeMapDerivation, type StationAlertAction } from '../composables/deriveHomeMap'
import type { HomeRecentArticles } from '../composables/useHomeMapData'
import { stationById, stationTitle } from '../scene/stations'
import type { HomeSceneHandle } from '../scene/useHomeScene'
import { fitStationCard, placeStationCard } from './homeStationPlacement'
import { activeBoards, count, percent, stationSummary, timeLabel, type PanelStation } from './homeStationSummary'

const props = defineProps<{
  station: PanelStation
  mode: 'preview' | 'full'
  map: HTMLElement
  scene: HomeSceneHandle
  snapshot: HomeMapSnapshot
  derived: HomeMapDerivation
  loading?: boolean
  recent?: HomeRecentArticles | null
  reportGaps?: HomeReportGaps | null
}>()
const emit = defineEmits<{
  'open-reading': [payload: { feedId?: string; articleId?: string }]
  'open-daily-report': [payload: { boardId?: string; date: string }]
  'open-queue': [kind: 'tag' | 'embedding']
  navigate: [path: string]
}>()

const card = ref<HTMLElement | null>(null)
const scroller = ref<HTMLElement | null>(null)
const body = ref<HTMLElement | null>(null)
const compact = ref(0)
const full = computed(() => props.mode === 'full' && compact.value === 0)
const summary = computed(() => stationSummary(props.station, props.snapshot, props.derived))
const heading = computed(() => stationTitle(props.station))
const stationMark = computed(() => stationById(props.station).mark)
const alerts = computed(() => props.derived.alerts.filter(a => a.station === props.station))
const actionLabels: Record<StationAlertAction, string> = {
  configure_ai: '去配 AI', view_queue: '看队列', view_feeds: '看信源', read_latest_report: '读最近一期',
  view_schedulers: '看调度器', go_workbench: '去叙事工坊', retry: '重试',
}
const notes = computed(() => props.derived.notes.filter(note => note.station === props.station))
const emptyFeeds = computed(() => props.station === 1 && props.snapshot.feeds?.total === 0)
const actions = computed(() => {
  if (emptyFeeds.value) return [[SETTINGS_PATH_FEEDS, '去添加订阅源']] as const
  const destinations = new Map(alerts.value.map(a => [a.actionPath, actionLabels[a.action]]))
  if (props.station === 2 && !alerts.value.length && !notes.value.length) destinations.set(SETTINGS_PATH_FEEDS, '看订阅源')
  if (props.station === 5) destinations.set('/tags', '进叙事工坊')
  if (props.station === 3 && props.snapshot.tagQueue) destinations.set(settingsPathRuntimeQueue('tag'), '看队列')
  if (props.station === 4 && props.snapshot.embeddingQueue) destinations.set(settingsPathRuntimeQueue('embedding'), '看队列')
  return [...destinations]
})
const visibleActions = computed(() => {
  if (full.value) return actions.value
  return props.mode === 'full' && compact.value === 1 ? actions.value.slice(0, 1) : []
})
const explanatoryStatus = computed(() => alerts.value[0]?.message)
const status = computed(() => {
  if (explanatoryStatus.value) return explanatoryStatus.value
  if (showLoading.value) return null
  if (summary.value.status) return summary.value.status
  if (props.mode !== 'full') return null
  return summary.value.main || summary.value.rows?.length ? '当前没有站点告警' : '该站暂无数据'
})
const visibleNotes = computed(() => notes.value.flatMap((note) => {
  const message = note.message === status.value ? null : note.message
  const action = note.action && (note.action !== 'read_latest_report' || props.derived.latestReportDate)
    ? actionLabels[note.action] : null
  if (!message && !action) return []
  return [{ kind: note.kind, message, action, path: note.actionPath }]
}))
const rows = computed(() => {
  const source = summary.value.rows ?? []
  if (full.value) return props.station === 2 ? source.filter(([label]) => label === '来自') : source
  if (compact.value === 2) return []
  const hoverRows = props.station === 4 ? source.filter(([label]) => label !== '在岗') : source
  return hoverRows.slice(0, 3)
})

const errorFeeds = computed(() => props.snapshot.feeds?.items.filter(f => f.refreshStatus === 'error') ?? [])
const hitRows = computed(() => props.snapshot.boardHitStats?.items ?? [])
const lowestHitFeed = computed(() => hitRows.value.reduce<(typeof hitRows.value)[number] | null>(
  (lowest, row) => row.articles > 0 && (!lowest || row.hitRate < lowest.hitRate) ? row : lowest, null,
))
const hitDistribution = computed(() => {
  const bins = ['0%', '1–25%', '26–50%', '51–75%', '76–99%', '100%'].map(label => ({ label, total: 0 }))
  for (const { hitRate } of hitRows.value) {
    const i = hitRate === 0 ? 0 : hitRate <= 0.25 ? 1 : hitRate <= 0.5 ? 2 : hitRate <= 0.75 ? 3 : hitRate < 1 ? 4 : 5
    bins[i]!.total++
  }
  return bins
})
const zeroHit = computed(() => hitRows.value.filter(row => row.hitRate === 0).length)
const ingestRows = computed(() => {
  const names = new Map(props.snapshot.feeds?.items.map(feed => [feed.id, feed.title]))
  return props.snapshot.ingestStats?.feeds.flatMap((row) => {
    const title = names.get(row.feedId)
    return title ? [{ ...row, title }] : []
  }) ?? []
})
const completion = computed(() => props.snapshot.contentCompletion)
const completionRows = computed(() => {
  const s = completion.value
  return s ? [['待补全', s.pending], ['处理中', s.processing], ['受阻', s.blocked], ['已补全', s.completed], ['失败', s.failed]] as const : []
})
const blockedRows = computed(() => {
  const reasons = completion.value?.blockedReasons
  if (!reasons) return []
  return ([['等正文抓取', reasons.waitingForFirecrawl], ['源未开启', reasons.feedDisabled], ['未配 AI', reasons.aiUnconfigured], ['缺正文', reasons.readyButMissingContent]] as const)
    .filter(([, n]) => n > 0)
})
const boards = computed(() => activeBoards(props.snapshot) ?? [])
const boardRows = computed(() => {
  const overview = new Map(props.snapshot.overview?.boards.map(row => [row.boardId, row]))
  return boards.value.map((board) => {
    const radar = overview.get(board.id)
    return {
      ...board,
      date: radar?.reportDate,
      tier: radar && !radar.dataUnavailable ? tierLabel(radar.attention) : null,
      delayed: radar?.dataDelayed || props.snapshot.overview?.topLanes?.laggingBoardIds.includes(board.id),
    }
  })
})
type StationDataKey = Exclude<HomeMapDataKey, 'recentArticles' | 'reportGaps' | 'recommendations'>
const relevantKeys: Record<PanelStation, HomeMapDataKey[]> = {
  1: ['boardHitStats', 'recentArticles'], 2: ['ingestStats', 'contentCompletion'], 3: [], 4: [],
  5: ['boardHitStats', 'boards', 'auxiliaryLabels', 'compositeLabels'], 7: ['boards', 'overview'],
  8: ['overview', 'todayReports', 'reportGaps'], 10: ['overview', 'annotations'],
}
const loadingKeys: Record<PanelStation, StationDataKey[]> = {
  1: ['boardHitStats'], 2: ['ingestStats', 'contentCompletion'], 3: [], 4: [],
  5: ['boardHitStats', 'boards', 'auxiliaryLabels', 'compositeLabels'], 7: ['boards', 'overview'],
  8: ['overview', 'todayReports'], 10: ['overview', 'annotations'],
}
const snapshotKeys: Record<StationDataKey, keyof HomeMapSnapshot> = {
  articles: 'articles', boards: 'boards', overview: 'overview', todayReports: 'todayReports',
  contentCompletion: 'contentCompletion', catalogStatus: 'catalogStatus', ingestStats: 'ingestStats',
  annotations: 'annotationCount', boardHitStats: 'boardHitStats',
  auxiliaryLabels: 'activeAuxiliaryLabelCount', compositeLabels: 'compositeLabelCount',
}
const showLoading = computed(() => {
  if (!props.loading || props.mode !== 'full' || summary.value.main) return false
  if (props.station === 1 && props.snapshot.feeds === null) return true
  if (!props.snapshot.pollReconciled) return true
  return loadingKeys[props.station].some(key => props.snapshot[snapshotKeys[key]] === null)
})
const stale = computed(() => relevantKeys[props.station].some(key => (full.value || !['recentArticles', 'reportGaps'].includes(key)) && props.snapshot.stale[key]))
const asOf = computed(() => timeLabel(props.snapshot.dataAsOf))

function runStationAction(path: string) {
  const queue = props.station === 3 ? 'tag' : props.station === 4 ? 'embedding' : null
  if (queue && path === settingsPathRuntimeQueue(queue)) {
    emit('open-queue', queue)
    return
  }
  if (path === DAILY_REPORT_DESTINATION) {
    const date = props.derived.latestReportDate
    if (date) emit('open-daily-report', { date })
    return
  }
  goTo(path)
}

function goTo(path: string) {
  emit('navigate', path)
}

function openBoard(id: string) {
  goTo(`/tags?board=${encodeURIComponent(id)}`)
}

let observer: ResizeObserver | undefined
let unsubscribe: (() => void) | undefined
let focusPending = props.mode === 'full'
let placementSignature = ''
let fullWidth = 0
let fullHeight = 0

function place() {
  // compact=1 是“还能做最关键动作”的退路，只留首条告警；compact=2 才放弃交互。
  // 因此 mode=full 时指针事件不能跟着 full(=compact=0) 一起消失。
  const el = card.value
  const content = body.value
  if (!el || !content) return
  if (!full.value && !content.textContent?.trim()) {
    el.style.visibility = 'hidden'
    placementSignature = ''
    return
  }
  const badges = [...props.map.querySelectorAll<HTMLElement>('[data-home-station]')]
  const control = props.map.querySelector('[data-home-control]')?.getBoundingClientRect()
  const rects = badges.map(b => b.getBoundingClientRect())
  const anchor = rects[badges.findIndex(b => b.dataset.homeStation === String(props.station))]
  const mapRect = props.map.getBoundingClientRect()
  if (!anchor?.width || !anchor.height || !mapRect.width) return
  const area = { left: mapRect.left + 48, right: mapRect.right - 48, top: mapRect.top + 84, bottom: mapRect.bottom - 48 }
  const obstacles = control?.width ? [...rects, control] : rects
  const width = el.offsetWidth
  const natural = content.offsetHeight + 2
  const signature = [width, natural, mapRect.width, mapRect.height, compact.value,
    ...obstacles.flatMap(r => [r.left - mapRect.left, r.top - mapRect.top, r.width, r.height])].join(':')
  // place 会改 style，ResizeObserver 又会回调 place；签名挡住同几何条件下的重入，避免互相触发震荡。
  if (signature === placementSignature) return
  placementSignature = signature

  if (full.value) {
    fullWidth = width
    fullHeight = natural
  } else if (props.mode === 'full' && fullWidth && (fitStationCard(anchor, obstacles, area, fullWidth, fullHeight)?.height ?? 0) >= Math.min(fullHeight, 176)) {
    compact.value = 0
    return
  }

  const fit = full.value ? fitStationCard(anchor, obstacles, area, width, natural) : null
  const position = full.value ? (fit && fit.height >= Math.min(natural, 176) ? fit : null)
    : placeStationCard(anchor, obstacles, area, width, natural)
  if (position) {
    const height = fit?.height ?? natural
    el.style.transform = `translate(${position.x - mapRect.left}px, ${position.y - mapRect.top}px)`
    el.style.maxHeight = `${height}px`
    el.style.visibility = 'visible'
    if (full.value && focusPending) {
      focusPending = false
      scroller.value?.focus({ preventScroll: true })
    }
    return
  }
  el.style.visibility = 'hidden'
  if (full.value) compact.value = 1
  else if (compact.value !== 2) compact.value = 2
}

onMounted(() => {
  place()
  if (typeof ResizeObserver !== 'undefined' && body.value) {
    observer = new ResizeObserver(place)
    observer.observe(body.value)
    observer.observe(props.map)
    const control = props.map.querySelector('[data-home-control]')
    if (control) observer.observe(control)
  }
  unsubscribe = props.scene.onFrame(place)
})
watch(compact, place, { flush: 'post' })
onBeforeUnmount(() => {
  observer?.disconnect()
  unsubscribe?.()
})
</script>

<template>
  <section
    ref="card" class="station-panel" :class="{ 'station-panel--full': mode === 'full' }"
    :data-home-panel="mode" :data-panel-station="station"
    :style="{ zIndex: Z_INDEX.homeStationPanel }"
    :aria-label="mode === 'full' ? heading : undefined" role="group"
  >
    <div ref="scroller" class="station-panel__scroll" :tabindex="mode === 'full' ? -1 : undefined">
      <div ref="body" class="station-panel__body">
        <header v-if="full" class="station-panel__heading">
          <h3>{{ stationMark }} {{ heading }}</h3>
        </header>
        <p v-if="status" :class="explanatoryStatus ? 'station-panel__cause' : 'station-panel__chip'" :data-panel-cause="explanatoryStatus !== undefined || undefined">{{ status }}</p>
        <p v-if="showLoading" class="station-panel__loading" data-panel-loading role="status">还在取…</p>
        <p v-if="summary.main" class="station-panel__main">{{ summary.main }}</p>
        <dl v-if="rows.length" class="station-panel__rows">
          <div v-for="[label, value] in rows" :key="label"><dt>{{ label }}</dt><dd>{{ value }}</dd></div>
        </dl>
        <div v-if="visibleActions.length" class="station-panel__actions">
          <AppButton v-for="[path, label] in visibleActions" :key="path" size="sm" variant="secondary" @click="runStationAction(path)">{{ label }}</AppButton>
        </div>
        <template v-if="full">
          <div v-for="note in visibleNotes" :key="note.kind" class="station-panel__actions">
            <small v-if="note.message">{{ note.message }}</small>
            <AppButton v-if="note.action && note.path" size="sm" variant="ghost" @click="runStationAction(note.path)">{{ note.action }}</AppButton>
          </div>
          <template v-if="station === 1">
            <section v-if="errorFeeds.length" class="station-panel__block">
              <h4>报错源</h4>
              <ul><li v-for="feed in errorFeeds" :key="feed.id"><strong>{{ feed.title }}</strong><span v-if="feed.refreshError">{{ feed.refreshError }}</span></li></ul>
            </section>
            <section v-if="lowestHitFeed" class="station-panel__block">
              <h4>入板块率最低的源</h4>
              <p>{{ lowestHitFeed.title }} · {{ percent(lowestHitFeed.hitRate) }}</p>
            </section>
            <section v-if="recent?.items.length" class="station-panel__block">
              <h4>最近文章</h4>
              <ul>
                <li v-for="article in recent.items" :key="article.id">
                  <AppButton class="station-panel__row-button" size="sm" variant="ghost" @click="emit('open-reading', { feedId: article.feedId, articleId: article.id })">
                    <strong>{{ article.title }}</strong><span v-if="timeLabel(article.pubDate)">{{ timeLabel(article.pubDate) }}</span>
                  </AppButton>
                </li>
              </ul>
            </section>
            <AppButton v-if="!emptyFeeds" size="sm" variant="secondary" @click="emit('open-reading', {})">阅读全部文章</AppButton>
          </template>
          <template v-if="station === 2">
            <section v-if="ingestRows.length" class="station-panel__block">
              <h4>各源近 {{ snapshot.ingestStats?.hours }} 小时入库</h4>
              <dl class="station-panel__rows"><div v-for="feed in ingestRows" :key="feed.feedId"><dt>{{ feed.title }}</dt><dd>{{ count(feed.count) }} 篇</dd></div></dl>
            </section>
            <section v-if="completion" class="station-panel__block">
              <h4>补全队列 <small>只数自动总结源</small></h4>
              <dl class="station-panel__rows">
                <div v-for="[label, n] in completionRows" :key="label"><dt>{{ label }}</dt><dd>{{ count(n) }} 篇</dd></div>
              </dl>
              <dl v-if="blockedRows.length" class="station-panel__rows">
                <div v-for="[label, n] in blockedRows" :key="label"><dt>{{ label }}</dt><dd>{{ count(n) }} 篇</dd></div>
              </dl>
            </section>
          </template>
          <template v-if="station === 5">
            <section v-if="snapshot.boardHitStats" class="station-panel__block">
              <h4>归板率分布 · 近 {{ snapshot.boardHitStats.windowDays }} 天</h4>
              <dl class="station-panel__histogram">
                <div v-for="bin in hitDistribution" :key="bin.label">
                  <dt>{{ bin.label }}</dt>
                  <dd><span class="station-panel__bar" aria-hidden="true"><i :style="{ width: percent(hitRows.length ? bin.total / hitRows.length : 0) }" /></span>{{ count(bin.total) }} 个源</dd>
                </div>
              </dl>
            </section>
            <section v-if="snapshot.boardHitStats || snapshot.activeAuxiliaryLabelCount !== null || snapshot.compositeLabelCount !== null" class="station-panel__block">
              <h4>标签库构成</h4>
              <dl class="station-panel__rows">
                <div v-if="snapshot.activeAuxiliaryLabelCount !== null"><dt>辅助标签</dt><dd>{{ count(snapshot.activeAuxiliaryLabelCount) }} 个</dd></div>
                <div v-if="snapshot.compositeLabelCount !== null"><dt>复合标签</dt><dd>{{ count(snapshot.compositeLabelCount) }} 个</dd></div>
                <div v-if="snapshot.boardHitStats"><dt>0 命中源</dt><dd>{{ count(zeroHit) }} / {{ count(hitRows.length) }}</dd></div>
              </dl>
            </section>
            <section v-if="boards.length" class="station-panel__block">
              <h4>{{ boards.length }} 板挂载分布</h4>
              <dl class="station-panel__rows"><div v-for="board in boards" :key="board.id"><dt>{{ board.label }}</dt><dd>{{ count(board.tagCount) }}</dd></div></dl>
              <small>关系条数，可重复计</small>
            </section>
          </template>
          <template v-if="station === 7">
            <ul v-if="boardRows.length" class="station-panel__block">
              <li v-for="board in boardRows" :key="board.id">
                <AppButton class="station-panel__row-button" size="sm" variant="ghost" @click="openBoard(board.id)">
                  <strong>{{ board.label }}</strong><span>挂载 {{ count(board.tagCount) }}</span>
                  <span v-if="board.tier" class="station-panel__chip" data-panel-tier>{{ board.tier }}</span>
                  <span v-if="board.date">{{ board.date }}</span><span v-if="board.delayed" class="station-panel__chip is-alert">滞后</span>
                </AppButton>
              </li>
            </ul>
            <AppButton size="sm" variant="secondary" @click="goTo('/tags')">进叙事工坊</AppButton>
          </template>
          <template v-if="station === 8">
            <section v-if="derived.headlines.length" class="station-panel__block">
              <h4>头条</h4>
              <ul>
                <li v-for="headline in derived.headlines" :key="headline.boardId">
                  <AppButton class="station-panel__row-button" size="sm" variant="ghost" @click="emit('open-daily-report', { boardId: headline.boardId, date: headline.reportDate })">
                    <strong>{{ headline.boardLabel }} · {{ headline.title }}</strong>
                    <span class="station-panel__chip">{{ headline.tier }}</span><span>{{ headline.reportDate }} · 进详情</span>
                  </AppButton>
                </li>
              </ul>
            </section>
            <div class="station-panel__actions">
              <span v-if="reportGaps">近 {{ reportGaps.days }} 天缺口 {{ count(reportGaps.totalMissing) }} 份</span>
              <AppButton size="sm" variant="secondary" @click="goTo('/tags')">补填入口</AppButton>
            </div>
          </template>
        </template>
        <small v-if="stale" class="station-panel__chip">数据已过期</small>
        <footer v-if="full && asOf && !stale" class="station-panel__footer">数据截至 {{ asOf }}</footer>
      </div>
    </div>
  </section>
</template>

<style scoped>
.station-panel {
  position: absolute;
  inset: 0 auto auto 0;
  width: 252px;
  visibility: hidden;
  pointer-events: none;
  border: 1px solid var(--color-border-strong);
  border-radius: 10px;
  background: var(--color-bg-elevated);
  color: var(--color-text-primary);
  box-shadow: var(--shadow-strong);
  font-size: 12px;
}
/* 外层只负责定位与裁切；滚动和焦点必须交给内层，否则 Chromium 会把浅蓝条重绘到 WebGL 画布上。 */
.station-panel--full { width: 360px; pointer-events: auto; display: grid; grid-template-rows: minmax(0, 1fr); overflow: clip; }
.station-panel--full > .station-panel__scroll { overflow: auto; overscroll-behavior: contain; }
.station-panel__body { display: grid; gap: 8px; padding: 10px 12px; overflow-wrap: anywhere; }
.station-panel__heading, .station-panel__actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.station-panel h3, .station-panel h4, .station-panel ul, .station-panel p, .station-panel dl { margin: 0; }
.station-panel h3 { font-size: 14px; font-weight: 650; }
.station-panel h4 { font-size: 12px; font-weight: 650; margin-bottom: 4px; }
.station-panel__block small { font-weight: 400; color: var(--color-text-secondary); }
.station-panel__histogram > div { display: grid; grid-template-columns: 4.5em 1fr; align-items: center; padding-block: 2px; }
.station-panel__histogram dd { display: flex; gap: 8px; align-items: center; margin: 0; white-space: nowrap; }
.station-panel__bar { flex: 1; height: 6px; border-radius: 3px; background: var(--color-bg-sunken); }
.station-panel__bar i { display: block; height: 100%; border-radius: inherit; background: var(--color-text-muted); }
.station-panel__main { font-size: 18px; font-weight: 650; font-variant-numeric: tabular-nums; line-height: 1.2; }
.station-panel__loading { color: var(--color-text-secondary); font-size: 12px; }
.station-panel__chip { width: fit-content; border-radius: 12px; padding: 1px 7px; background: var(--color-bg-sunken); color: var(--color-text-secondary); font-size: 11px; }
.station-panel__chip.is-alert, .station-panel__cause { background: color-mix(in srgb, var(--color-warning) 26%, var(--color-bg-elevated)); color: var(--color-text-primary); }
.station-panel__cause { padding: 5px 7px; border-radius: 4px; }
.station-panel__block, .station-panel__footer, .station-panel__rows { border-top: 1px solid var(--color-border-subtle); padding-top: 5px; }
.station-panel__rows > div { display: flex; justify-content: space-between; gap: 8px; padding-block: 2px; }
.station-panel__rows dd { margin: 0; white-space: nowrap; font-variant-numeric: tabular-nums; }
.station-panel ul { list-style: none; padding-inline-start: 0; }
.station-panel li > span { display: block; color: var(--color-text-secondary); }
.station-panel li { padding-block: 2px; }
.station-panel__row-button { width: 100%; justify-content: flex-start; flex-wrap: wrap; text-align: start; white-space: normal; }
.station-panel__row-button strong { flex: 1 1 7em; min-width: 0; }
.station-panel :deep(button) { color: var(--color-text-primary); }
.station-panel :deep(button:hover) { background: var(--color-bg-hover); }
.station-panel__footer { font-size: 11px; color: var(--color-text-secondary); }
</style>

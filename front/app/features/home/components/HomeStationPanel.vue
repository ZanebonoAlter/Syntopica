<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { HomeMapDataKey, HomeMapSnapshot, HomeReportGaps } from '~/api'
import AppGlassSurface from '~/components/ui/AppGlassSurface.vue'
import AppSkeleton from '~/components/ui/AppSkeleton.vue'
import AppTooltip from '~/components/common/AppTooltip.vue'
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
  errors?: Partial<Record<HomeMapDataKey, string>>
}>()
const emit = defineEmits<{
  'open-reading': [payload: { feedId?: string; articleId?: string }]
  'open-daily-report': [payload: { boardId?: string; date: string }]
  'open-queue': [kind: 'tag' | 'embedding']
  navigate: [path: string]
  retry: []
}>()

const card = ref<InstanceType<typeof AppGlassSurface> | null>(null)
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
  if (emptyFeeds.value) return [{ path: SETTINGS_PATH_FEEDS, label: '去添加订阅源', key: `add_feed@${SETTINGS_PATH_FEEDS}` }]
  // 去重键 = 动作 + 去向（稳定标识，不拿展示文案当键）；同一去向只留一个按钮
  const destinations = new Map<string, { action: string; label: string }>()
  for (const alert of alerts.value) destinations.set(alert.actionPath, { action: alert.action, label: actionLabels[alert.action] })
  if (props.station === 2 && !alerts.value.length && !notes.value.length) destinations.set(SETTINGS_PATH_FEEDS, { action: 'view_feeds', label: '看订阅源' })
  if (props.station === 5) destinations.set('/tags', { action: 'go_workbench', label: '进叙事工坊' })
  if (props.station === 3 && props.snapshot.tagQueue) destinations.set(settingsPathRuntimeQueue('tag'), { action: 'view_queue', label: '看队列' })
  if (props.station === 4 && props.snapshot.embeddingQueue) destinations.set(settingsPathRuntimeQueue('embedding'), { action: 'view_queue', label: '看队列' })
  return [...destinations].map(([path, { action, label }]) => ({ path, label, key: `${action}@${path}` }))
})
const visibleActions = computed(() => {
  if (full.value) return actions.value
  return props.mode === 'full' && compact.value === 1 ? actions.value.slice(0, 1) : []
})
const explanatoryStatus = computed(() => alerts.value[0]?.message)
const status = computed(() => {
  if (explanatoryStatus.value) return explanatoryStatus.value
  if (readProblem.value) return readProblem.value
  if (emptyFeeds.value) return '还没有订阅源，添加后才能收文章。'
  if (showLoading.value) return null
  if (notes.value[0]?.message) return notes.value[0].message
  if (summary.value.status) return summary.value.status
  if (props.mode !== 'full') return null
  return summary.value.main || summary.value.rows?.length ? '当前没有站点告警' : '该站暂无数据'
})
const visibleNotes = computed(() => notes.value.flatMap((note) => {
  const message = note.message === status.value ? null : note.message
  const action = note.action && (note.action !== 'read_latest_report' || props.derived.latestReportDate)
    ? actionLabels[note.action] : null
  if (!message && !action) return []
  return [{ kind: note.kind, message, action, actionKey: note.action, path: note.actionPath }]
}))
const rows = computed(() => {
  const source = summary.value.rows ?? []
  if (full.value) {
    if (props.station === 2 && completion.value) {
      return ['待补全', '失败', '处理中'].flatMap(label =>
        completionRows.value.filter(([name]) => name === label).map(([name, n]) => [name, `${count(n)} 篇`]))
    }
    if (props.station === 4 && source.length > 3) return [...source.slice(0, 2), ...source.slice(-1)]
    if (props.station === 5 && boards.value.length) return [...source.slice(0, 2), ['挂载分布', '关系条数，可重复计']]
    return source.slice(0, 3)
  }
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
const readLabels: Partial<Record<HomeMapDataKey, string>> = {
  boardHitStats: '归板率', recentArticles: '最近文章', ingestStats: '入库统计', contentCompletion: '补全队列',
  boards: '版块清单', auxiliaryLabels: '辅助标签统计', compositeLabels: '复合标签统计', overview: '版块概览',
  todayReports: '今日出报记录', reportGaps: '日报缺口', annotations: '页边注统计',
}
const readProblem = computed(() => {
  const labels = relevantKeys[props.station]
    .filter(key => (full.value || (key !== 'recentArticles' && key !== 'reportGaps')) && props.errors?.[key] != null)
    .map(key => readLabels[key]).filter(Boolean)
  if (props.snapshot.pollFailed && !props.snapshot.pollReconciled && (props.station === 3 || props.station === 4)) labels.push('队列状态')
  return labels.length ? `${labels.join('、')}读取失败` : null
})
const showLoading = computed(() => {
  if (readProblem.value || !props.loading || props.mode !== 'full' || summary.value.main) return false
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

type DetailRow = { id: string; title: string; meta?: string; badge?: string | null; run?: () => void }
const detailRows = computed<DetailRow[]>(() => {
  switch (props.station) {
    case 1:
      return [
        ...errorFeeds.value.map(feed => ({ id: `feed:${feed.id}`, title: feed.title, meta: feed.refreshError || undefined })),
        ...(props.recent?.items ?? []).map(article => ({
          id: `article:${article.id}`, title: article.title, meta: timeLabel(article.pubDate) ?? undefined,
          run: () => emit('open-reading', { feedId: article.feedId, articleId: article.id }),
        })),
      ]
    case 5:
      return [
        ...(props.snapshot.activeAuxiliaryLabelCount == null ? [] : [{ id: 'aux', title: '辅助标签', meta: `${count(props.snapshot.activeAuxiliaryLabelCount)} 个` }]),
        ...(props.snapshot.compositeLabelCount == null ? [] : [{ id: 'combined', title: '复合标签', meta: `${count(props.snapshot.compositeLabelCount)} 个` }]),
        ...(props.snapshot.boardHitStats ? [{ id: 'zero', title: '0 命中源', meta: `${count(zeroHit.value)} / ${count(hitRows.value.length)}` }] : []),
      ]
    case 7:
      return boardRows.value.map(board => ({
        id: board.id, title: board.label, badge: board.tier,
        meta: [`挂载 ${count(board.tagCount)}`, board.date, board.delayed ? '滞后' : null].filter(Boolean).join(' · '),
        run: () => goTo(`/tags?board=${encodeURIComponent(board.id)}`),
      }))
    case 8:
      return props.derived.headlines.map(headline => ({
        id: headline.boardId, title: `${headline.boardLabel} · ${headline.title}`, badge: headline.tier, meta: `${headline.reportDate} · 进详情`,
        run: () => emit('open-daily-report', { boardId: headline.boardId, date: headline.reportDate }),
      }))
    default: return []
  }
})
const showHistogram = computed(() => full.value && props.station === 5 && !!props.snapshot.boardHitStats)
const hoverDetails = computed(() => {
  if (!full.value) return ''
  const lines = [
    readProblem.value && explanatoryStatus.value ? readProblem.value : null,
    ...visibleNotes.value.map(note => note.message),
    ...(summary.value.rows ?? []).filter(([label]) => {
      const cardLabel = props.station === 2 && label === '待补全（仅自动总结）' ? '待补全' : label
      return !rows.value.some(([visible]) => visible === cardLabel)
    }).map(([label, value]) => `${label} · ${value}`),
    ...detailRows.value.slice(3).map(row => [row.title, row.badge, row.meta].filter(Boolean).join(' · ')),
  ]
  switch (props.station) {
    case 1:
      if (lowestHitFeed.value) lines.push(`入板块率最低的源：${lowestHitFeed.value.title} · ${percent(lowestHitFeed.value.hitRate)}`)
      break
    case 2:
      lines.push(...completionRows.value.filter(([label]) => !rows.value.some(([visible]) => visible === label)).map(([label, n]) => `${label} · ${count(n)} 篇`))
      lines.push(...blockedRows.value.map(([label, n]) => `${label} · ${count(n)} 篇`))
      lines.push(...ingestRows.value.map(feed => `${feed.title} · 入库 ${count(feed.count)} 篇`))
      break
    case 5:
      if (showHistogram.value && summary.value.main) lines.push(summary.value.main)
      if (boards.value.length) lines.push('挂载分布（关系条数，可重复计）', ...boards.value.map(board => `${board.label} · ${count(board.tagCount)}`))
      break
    case 8:
      if (props.reportGaps) lines.push(`近 ${props.reportGaps.days} 天缺口 ${count(props.reportGaps.totalMissing)} 份`)
      break
  }
  return lines.filter(Boolean).join('\n')
})
/**
 * 卡上动作。动作不属于「≤3 组 × ≤3 行」的数据分组，不占行配额，也 MUST NOT 截断：
 * 读取失败的「重试」在前，脚注级动作（看信源 / 重试 / 看调度器）与指定动作（阅读全部文章 / 补填入口）排在后面，
 * 一截先丢的就是它们（spec：脚注级问题 MUST NOT 因为没打徽章而消失）。
 * 去重键 = 动作 + 去向（稳定标识），不用展示文案：读失败的「重试」重读站点数据，脚注的「重试」开队列，
 * 文案相同、去向不同，按文案去重会让后者盖掉前者（R-16）。
 */
const panelActions = computed(() => {
  const result = new Map<string, { label: string; run: () => void }>()
  if (readProblem.value && props.mode === 'full' && compact.value !== 2) result.set(`retry@station-${props.station}`, { label: '重试', run: () => emit('retry') })
  for (const { path, label, key } of visibleActions.value) result.set(key, { label, run: () => runStationAction(path) })
  if (full.value) {
    for (const { action, actionKey, path } of visibleNotes.value) {
      if (action && actionKey && path) result.set(`${actionKey}@${path}`, { label: action, run: () => runStationAction(path) })
    }
    if (props.station === 1 && !emptyFeeds.value) result.set('open-reading', { label: '阅读全部文章', run: () => emit('open-reading', {}) })
    if (props.station === 7) result.set('workbench', { label: '进叙事工坊', run: () => goTo('/tags') })
    if (props.station === 8) result.set('report-gap-entry', { label: '补填入口', run: () => goTo('/tags') })
  }
  return [...result].map(([key, { label, run }]) => ({ key, label, run }))
})

let observer: ResizeObserver | undefined
let unsubscribe: (() => void) | undefined
let focusPending = props.mode === 'full'
let placementSignature = ''
let fullWidth = 0
let fullHeight = 0

function place() {
  // compact=1 是“还能做最关键动作”的退路，只留首条告警；compact=2 才放弃交互。
  // 因此 mode=full 时指针事件不能跟着 full(=compact=0) 一起消失。
  const el = card.value?.$el as HTMLElement | undefined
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
    el.style.setProperty('--glass-position', `translate(${position.x - mapRect.left}px, ${position.y - mapRect.top}px)`)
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
  const content = body.value
  if (typeof ResizeObserver !== 'undefined' && content) {
    observer = new ResizeObserver(place)
    observer.observe(content)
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
  <AppGlassSurface
    ref="card" as="section" class="station-panel" :class="{ 'station-panel--full': mode === 'full' }"
    :data-home-panel="mode" :data-panel-station="station"
    :style="{ zIndex: Z_INDEX.homeStationPanel }"
    :aria-label="mode === 'full' ? heading : undefined" role="group"
  >
    <div ref="scroller" class="station-panel__scroll" :tabindex="mode === 'full' ? -1 : undefined">
      <div ref="body" class="station-panel__body">
        <header v-if="full" class="station-panel__heading">
          <h3>{{ stationMark }} {{ heading }}</h3>
          <small v-if="stale" class="station-panel__chip is-warning">数据已过期</small>
        </header>
        <div v-if="status || showLoading" class="glass-state-stack">
          <Transition name="glass-state">
            <div :key="readProblem ? 'error' : showLoading ? 'loading' : emptyFeeds ? 'empty' : 'ready'">
              <p
                v-if="status" :class="explanatoryStatus || readProblem || notes[0]?.message === status ? 'station-panel__cause' : 'station-panel__status'"
                :data-panel-cause="explanatoryStatus !== undefined || undefined"
                :data-read-error="!explanatoryStatus && !!readProblem || undefined"
              >{{ status }}</p>
              <div v-if="showLoading" data-panel-loading role="status" aria-label="正在读取站点数据">
                <p>还在取…</p>
                <AppSkeleton variant="rect" width="65%" :height="28" />
              </div>
            </div>
          </Transition>
        </div>
        <AppTooltip v-if="!emptyFeeds && (summary.main || showHistogram)" :content="hoverDetails" multiline>
          <div class="station-panel__visual" :tabindex="hoverDetails ? 0 : undefined">
            <template v-if="showHistogram">
              <h4>归板率分布 · 近 {{ snapshot.boardHitStats?.windowDays }} 天</h4>
              <p v-if="!hitRows.length" class="station-panel__status">这段时间还没有信源归板记录。</p>
              <dl v-else class="station-panel__histogram">
                <div v-for="bin in hitDistribution" :key="bin.label">
                  <dt>{{ bin.label }}</dt>
                  <dd><span class="station-panel__bar" aria-hidden="true"><i :style="{ width: percent(bin.total / hitRows.length) }" /></span>{{ count(bin.total) }} 个源</dd>
                </div>
              </dl>
            </template>
            <Transition v-else name="station-number">
              <p :key="summary.main" class="station-panel__main">{{ summary.main }}</p>
            </Transition>
          </div>
          <template v-if="hoverDetails" #content>
            <span class="home-glass-tooltip block">{{ hoverDetails }}</span>
          </template>
        </AppTooltip>
        <div class="station-panel__groups">
          <dl v-if="rows.length" class="station-panel__rows">
            <div v-for="[label, value] in rows" :key="label"><dt>{{ label }}</dt><dd>{{ value }}</dd></div>
          </dl>
          <ul v-if="full && detailRows.length" class="station-panel__rows">
            <li v-for="row in detailRows.slice(0, 3)" :key="row.id">
              <AppButton v-if="row.run" class="station-panel__row-button" size="sm" variant="ghost" @click="row.run">
                <strong :title="row.title">{{ row.title }}</strong>
                <span v-if="row.badge" class="station-panel__chip" data-panel-tier>{{ row.badge }}</span>
                <span v-if="row.meta" class="station-panel__meta" :title="row.meta">{{ row.meta }}</span>
              </AppButton>
              <div v-else class="station-panel__row">
                <strong :title="row.title">{{ row.title }}</strong>
                <span v-if="row.meta" class="station-panel__meta" :title="row.meta">{{ row.meta }}</span>
              </div>
            </li>
          </ul>
          <div v-if="panelActions.length || (full && hoverDetails && !summary.main && !showHistogram)" class="station-panel__actions">
            <AppButton v-for="action in panelActions" :key="action.key" size="sm" variant="secondary" class="station-panel__action" @click="action.run">{{ action.label }}</AppButton>
            <AppTooltip v-if="full && hoverDetails && !summary.main && !showHistogram" :content="hoverDetails" multiline>
              <span tabindex="0" class="station-panel__chip">更多数据</span>
              <template #content>
                <span class="home-glass-tooltip block">{{ hoverDetails }}</span>
              </template>
            </AppTooltip>
          </div>
        </div>
        <small v-if="stale && !full" class="station-panel__chip is-warning">数据已过期</small>
        <footer v-if="full && asOf && !stale" class="station-panel__footer">数据截至 {{ asOf }}</footer>
      </div>
    </div>
  </AppGlassSurface>
</template>

<style scoped>
/* 外层只负责定位与裁切；滚动和焦点必须交给内层，否则 Chromium 会把浅蓝条重绘到 WebGL 画布上。 */
.station-panel {
  position: absolute;
  inset: 0 auto auto 0;
  width: 252px;
  visibility: hidden;
  pointer-events: none;
  font: 12px var(--font-sans);
  color: var(--glass-text);
}
.station-panel--full { width: 360px; pointer-events: auto; display: grid; grid-template-rows: minmax(0, 1fr); overflow: clip; }
.station-panel--full > .station-panel__scroll { overflow: auto; overscroll-behavior: contain; border-radius: inherit; }
.station-panel__body { display: grid; gap: 8px; padding: 12px; overflow-wrap: anywhere; }
.station-panel__body :deep(.app-skeleton__line) { background-color: var(--color-panel-skeleton); }
.station-panel__body :deep(.app-skeleton__sheen) { animation-iteration-count: 1; }
.station-panel__heading, .station-panel__actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
/* 次级按钮底色走面板冷白：Nuxt UI outline 的底色读 --ui-bg，hover / 按下读 --ui-bg-elevated，全局值是暖米色。
   只在按钮自身重绑，全局 token 与主按钮不动（R-24）。 */
.station-panel__action { --ui-bg: var(--panel-paper); --ui-bg-elevated: var(--glass-card); }
/* 明细行 ghost 按钮静息透明，只有 hover / 按下读 --ui-bg-elevated（全局是暖米色）：只重绑自身（R-25）。
   行卡本身就是 --glass-card，hover 取下一档冷白 --panel-paper（白上白会看不出反馈）。 */
.station-panel__row-button { --ui-bg-elevated: var(--panel-paper); }
.station-panel h3, .station-panel h4, .station-panel ul, .station-panel p, .station-panel dl { margin: 0; }
.station-panel h3 { font-size: 15px; font-weight: 650; }
.station-panel h4 { font-size: 12px; font-weight: 650; }
.station-panel__visual, .station-panel__rows { border-radius: 12px; background: var(--glass-card); padding-inline: 8px; }
.station-panel__visual {
  padding-block: 6px;
  transition: transform var(--duration-fast) var(--ease-standard),
    box-shadow var(--duration-fast) var(--ease-standard);
}
@media (hover: hover) {
  .station-panel__visual:hover { transform: translateY(-1px); box-shadow: var(--shadow-subtle); }
}
.station-number-enter-active {
  animation: station-number-flash calc(var(--duration-base) + var(--duration-slow)) var(--ease-standard);
}
@keyframes station-number-flash {
  25% { opacity: 0.68; }
}
@media (prefers-reduced-motion: reduce) {
  .station-number-enter-active { animation: none; }
  .station-panel__visual, .station-panel__visual:hover { transition: none; transform: none; }
}
/* 回退态（两处条件与 AppGlassSurface 的回退分支保持一致）：面板底与这两张卡同为不透明 --glass-card，白上白分不出边界，
   补一圈细描边；正常玻璃态靠模糊后的面板底区分，不加（R-23）。 */
@supports not (backdrop-filter: blur(1px)) {
  .station-panel__visual, .station-panel__rows { border: 1px solid var(--glass-edge); }
}

@media (prefers-reduced-transparency: reduce) {
  .station-panel__visual, .station-panel__rows { border: 1px solid var(--glass-edge); }
}
.station-panel__histogram { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: 12px; }
.station-panel__histogram > div { display: grid; grid-template-columns: 4em 1fr; align-items: center; gap: 2px; min-height: 28px; }
.station-panel__histogram dd { display: flex; gap: 4px; align-items: center; margin: 0; white-space: nowrap; }
.station-panel__bar { flex: 1; height: 6px; border-radius: 3px; background: var(--color-panel-sunken); }
.station-panel__bar i { display: block; height: 100%; border-radius: inherit; background: var(--glass-text-secondary); }
.station-panel__main { font-size: 18px; font-weight: 650; font-variant-numeric: tabular-nums; line-height: 1.2; }
.station-panel__chip { width: fit-content; border-radius: 6px; padding: 1px 6px; background: var(--color-panel-sunken); color: var(--glass-text-secondary); font-size: 12px; }
.station-panel__chip.is-warning { color: var(--color-warning-text); }
.station-panel__status, .station-panel__footer { color: var(--glass-text-secondary); }
.station-panel__cause {
  padding: 5px 7px;
  border-inline-start: 2px solid var(--color-warning);
  border-radius: 6px;
  background: var(--color-warning-subtle);
  color: var(--color-warning-text);
}
.station-panel__cause[data-read-error] {
  border-color: var(--color-error);
  background: var(--color-error-subtle);
  color: var(--color-error-text);
}
.station-panel__groups { display: grid; gap: 16px; }
.station-panel__groups:empty { display: none; }
.station-panel__rows > div, .station-panel__row, .station-panel__row-button {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  height: 30px;
  min-width: 0;
}
.station-panel__rows dt, .station-panel__row strong, .station-panel__row-button strong, .station-panel__meta {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.station-panel__rows dd { margin: 0; white-space: nowrap; font-variant-numeric: tabular-nums; }
.station-panel__rows li + li, .station-panel__rows > div + div { border-block-start: 1px solid var(--glass-edge); }
.station-panel ul { list-style: none; }
.station-panel__row-button { width: 100%; padding-inline: 0; text-align: start; }
.station-panel__row-button strong { flex: 1; }
.station-panel__footer { font-size: 12px; }
</style>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, provide, ref, shallowRef, watch } from 'vue'
import { usePreferredReducedMotion } from '@vueuse/core'
import { createQueueApi } from '~/api/createQueueApi'
import { useDailyReportsApi } from '~/api/dailyReports'
import { normalizeTodayReports } from '~/api/normalizers/homeMap'
import AddFeedDialog from '~/components/dialog/AddFeedDialog.vue'
import AppDrawer from '~/components/ui/AppDrawer.vue'
import AppGlassSurface from '~/components/ui/AppGlassSurface.vue'
import { Z_INDEX } from '~/components/ui/layout-contract'
import { useAnalysisPauseFavicon } from '~/composables/useAnalysisPauseFavicon'
import { useIsNarrowViewport } from '~/composables/useMediaQuery'
import { useNotify } from '~/composables/useNotify'
import { usePollBundle } from '~/composables/usePollBundle'
import { useSchedulerStatus } from '~/composables/useSchedulerStatus'
import EmbeddingQueuePanel from '~/features/ai/components/EmbeddingQueuePanel.vue'
import TagQueuePanel from '~/features/settings/components/TagQueuePanel.vue'
import { deriveHomeMap, type GlobalStatusAction } from '../composables/deriveHomeMap'
import { useHomeMapData } from '../composables/useHomeMapData'
import { getSceneCameraControls } from '../scene/sceneRuntime'
import { STATION_DEFS, type StationId } from '../scene/stations'
import type { BoardBays } from '../scene/stationHall'
import { useHomeScene, type SceneDailyReport } from '../scene/useHomeScene'
import HomeBadgesLayer from './HomeBadgesLayer.vue'
import HomeBoardBaysLayer from './HomeBoardBaysLayer.vue'
import HomeMoverBubbles from './HomeMoverBubbles.vue'
import HomeControlBar, { HOME_READING_CLOSE } from './HomeControlBar.vue'
import HomeForegroundDock from './HomeForegroundDock.vue'
import HomeFunctionDialog from './HomeFunctionDialog.vue'
import HomeStationPanel from './HomeStationPanel.vue'
import HomeTour from './HomeTour.vue'
import { isPanelStation } from './homeStationSummary'

const props = withDefaults(defineProps<{
  overlayActive?: boolean
  controlTheme?: 'editorial' | 'dark'
}>(), { overlayActive: false })

defineSlots<{
  'reading-layer'(): unknown
  'daily-report-layer'(): unknown
  dialogs(): unknown
  tour(): unknown
}>()

const emit = defineEmits<{
  'open-reading': [payload: { feedId?: string; articleId?: string; boardId?: string }]
  'open-daily-report': [payload: { boardId?: string; date?: string }]
  'navigate-daily-report': [payload: { boardId: string; date: string }]
  'open-function': [which: 'search' | 'discovery']
  'tour-request': []
}>()

// The page owns the slotted layer; its registration distinguishes reading from other overlays.
const closeReading = shallowRef<(() => void) | null>(null)
provide(HOME_READING_CLOSE, (close) => {
  closeReading.value = close
  return () => {
    if (closeReading.value === close) closeReading.value = null
  }
})

const map = ref<HTMLElement | null>(null)
const canvasHost = ref<HTMLElement | null>(null)
const control = ref<HTMLElement | null>(null)
const overview = ref<HTMLElement | null>(null)
const mounted = ref(false)
const narrow = useIsNarrowViewport()
const motion = usePreferredReducedMotion()
const showAddFeed = ref(false)
const functionStation = ref<6 | 9 | null>(null)
const tourOpen = ref(false)
const dockCollapsed = ref(false)
const queueRetrying = ref({ tag: false, embedding: false })
const queueApis = { tag: createQueueApi('tag-queue'), embedding: createQueueApi('embedding/queue') }
const queueKind = ref<'tag' | 'embedding' | null>(null)
const queueOpen = ref(false)
const queueTitle = computed(() => queueKind.value === 'embedding' ? '④ 向量炉 · 向量队列' : '③ 打标车间 · 打标队列')
const queueHeading = ref<HTMLElement | null>(null)
let queueTrigger: HTMLElement | null = null
const overlayActive = computed(() => props.overlayActive || showAddFeed.value || functionStation.value !== null)
const mapBlocked = computed(() => overlayActive.value || queueKind.value !== null)
const activeStation = ref<StationId | null>(null)
const hoveredStation = ref<StationId | null>(null)
const analysisLoading = ref(false)
const notify = useNotify()
const { getTodayReports } = useDailyReportsApi()
const { setAnalysisPaused } = useSchedulerStatus()
useAnalysisPauseFavicon()

const data = useHomeMapData()
const derived = computed(() => deriveHomeMap(data.snapshot.value))
const analysisPaused = computed(() => data.snapshot.value.analysisPaused)
const controlSnapshot = computed(() => {
  if (data.snapshotReadFailed.value) return data.loading.value ? undefined : null
  if (!mounted.value || (data.loading.value && !data.snapshot.value.overview && !data.snapshot.value.articles)) return undefined
  return data.snapshot.value
})
const stageCut = computed(() => {
  const sample = data.pollSample.value
  if (!sample?.hasSchedulers) return null
  // 旧响应没给路由表不是「没有配置」。只有确认的卡住才能清空路段。
  return derived.value.stageAlerts.find(({ stage, level }) => level === 'halted' && (
    stage !== 2 || sample.hasHealthRoutes || (sample.hasAnalysisState && data.snapshot.value.analysisPaused)
  ))?.stage ?? null
})
const sceneReport = computed<SceneDailyReport | null>(() => {
  const { todayReports, now, stale } = data.snapshot.value
  const sample = data.pollSample.value
  // 最近一期可以是昨天；只有当天接口的新鲜答复能作送报凭证。
  if (!sample || !todayReports?.date || stale.todayReports || todayReports.date !== now?.slice(0, 10)) return null
  const today = derived.value.dailyReport
  if (today === 'out') return { date: todayReports.date, state: 'out' }
  // 兜底执行但队列未清时，派生仍是「等待」；不拿 isExecuting 或 nextRun 补猜成稿。
  const printing = today === 'generating' && sample.hasSchedulers && sample.hasBothQueueLoads
  return { date: todayReports.date, state: printing ? 'printing' : 'idle' }
})
/** ⑦ 工位数据驱动：活跃板按 display_order 排、泳道数取 overview 同名板（缺段时泳道数 0）。 */
const bayBoards = computed<BoardBays>(() => {
  const active = data.snapshot.value.boards
  if (!active) return null
  const lanesById = new Map((data.snapshot.value.overview?.boards ?? []).map(board => [board.boardId, board.lanes]))
  return active
    .toSorted((a, b) => a.displayOrder - b.displayOrder)
    .map(board => ({ id: board.id, lanes: lanesById.get(board.id) ?? [] }))
})
const scene = useHomeScene(canvasHost, () => mounted.value && !narrow.value, {
  spaceHotkey: () => !mapBlocked.value,
  flow: {
    poll: data.pollSample,
    ingest: data.ingestSample,
    stageCut,
    report: sceneReport,
    boards: bayBoards,
    readSnapshot: () => data.snapshot.value,
  },
})
const bubbles = ref<InstanceType<typeof HomeMoverBubbles> | null>(null)
const { ready, failed, hour, playing, clockMode } = scene
const cameraFocused = ref(false)

function focusStation(id: StationId): boolean {
  if (!ready.value || narrow.value) return false
  if (!getSceneCameraControls(canvasHost.value)?.focusStation(id)) return false
  cameraFocused.value = true
  return true
}

function returnToOverview(): void {
  getSceneCameraControls(canvasHost.value)?.resetCamera()
  cameraFocused.value = false
}

function onReturnToOverview(): void {
  returnToOverview()
  map.value?.focus({ preventScroll: true })
}

watch(ready, (value) => {
  if (!value) cameraFocused.value = false
})

defineExpose({ focusStation, returnToOverview })

onMounted(() => {
  mounted.value = true
  void data.load()
})

function badgeFor(id: StationId) {
  return map.value?.querySelector<HTMLButtonElement>(`[data-home-station="${id}"]`)
}

const panelStation = computed(() => {
  if (overlayActive.value) return null
  const id = activeStation.value ?? hoveredStation.value
  return isPanelStation(id) ? id : null
})

function closeStation() {
  activeStation.value = null
  hoveredStation.value = null
}

function finishPanelAction() {
  if (activeStation.value !== null) badgeFor(activeStation.value)?.focus({ preventScroll: true })
  closeStation()
}

function closeFunction(restoreFocus = true) {
  const id = functionStation.value
  functionStation.value = null
  if (id !== null && restoreFocus) void nextTick(() => badgeFor(id)?.focus({ preventScroll: true }))
}

function startTour() {
  if (overlayActive.value) return
  closeStation()
  tourOpen.value = true
  emit('tour-request')
}

function closeTour(restoreFocus = true) {
  tourOpen.value = false
  if (restoreFocus) void nextTick(() => map.value?.querySelector<HTMLElement>('[data-home-target="tour"]')?.focus({ preventScroll: true }))
}

function openSearchResult(payload: { articleId: string; feedId: string }) {
  closeFunction(false)
  emit('open-reading', payload)
}

function openStation(id: StationId, loadDetails = true) {
  if (mapBlocked.value) return
  closeStation()
  if (!loadDetails && !isPanelStation(id)) return
  switch (id) {
    case 6:
    case 9:
      functionStation.value = id
      emit('open-function', id === 6 ? 'search' : 'discovery')
      break
    case 10: openLatestDailyReport(); break
    default:
      activeStation.value = id
      if (loadDetails && id === 1 && recentFeedId.value) void data.loadRecentArticles(recentFeedId.value)
      if (loadDetails && id === 8) void data.loadReportGaps()
  }
}

function focusAndOpenStation(id: StationId) {
  if (mapBlocked.value) return
  // In the static scene fallback, the station card is still useful.
  focusStation(id)
  openStation(id, false)
}

async function retrySnapshot() {
  // load() shares work within a poll cycle; request a fresh reconciliation on explicit retry.
  await usePollBundle().reconcileNow()
  await data.load()
}

async function retryStationReads() {
  const tasks: Promise<unknown>[] = [retrySnapshot()]
  if (activeStation.value === 1 && data.errors.recentArticles && recentFeedId.value) tasks.push(data.loadRecentArticles(recentFeedId.value))
  if (activeStation.value === 8 && data.errors.reportGaps) tasks.push(data.loadReportGaps())
  await Promise.all(tasks)
}

async function retryQueue(kind: keyof typeof queueApis) {
  if (queueRetrying.value[kind]) return
  queueRetrying.value[kind] = true
  try {
    const response = await queueApis[kind].retryFailed()
    if (!response.success) {
      notify.error(response.error || '重试失败')
      return
    }
    // 失败数因内容级原因再次不变时，用户要能区分「没点动」与「点了又失败」
    notify.success(response.message || '重试请求已完成，请查看队列结果')
    await retrySnapshot()
  } catch (error) {
    notify.error(error instanceof Error ? error.message : '重试失败')
  } finally {
    queueRetrying.value[kind] = false
  }
}

function navigateToDestination(path: string) {
  void navigateTo(path)
}

function openBoards() {
  navigateToDestination('/tags')
}

// 关闭分两拍：先把 open 置假让 AppDrawer 播退场，抽屉卸载后再清队列态、把焦点交还触发按钮。
function openQueue(kind: 'tag' | 'embedding' = 'tag') {
  if (queueKind.value === null) queueTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : null
  queueKind.value = kind
  queueOpen.value = true
  void nextTick(() => queueHeading.value?.focus())
}

function finishQueueClose() {
  const trigger = queueTrigger
  queueKind.value = null
  queueTrigger = null
  void nextTick(() => {
    if (!queueOpen.value && !narrow.value) trigger?.focus({ preventScroll: true })
  })
}

watch([overlayActive, narrow], (blocked) => {
  if (blocked.some(Boolean)) {
    closeStation()
    bubbles.value?.hide()
  }
  if (narrow.value) {
    closeFunction(false)
    closeTour(false)
    queueOpen.value = false
    queueKind.value = null
    queueTrigger = null
  }
})
const recentFeedId = computed(() => {
  if (activeStation.value !== 1) return undefined
  let latest = -Infinity
  let id: string | undefined
  for (const feed of data.snapshot.value.feeds?.items ?? []) {
    id ??= feed.id
    const time = feed.lastRefreshAt ? Date.parse(feed.lastRefreshAt) : NaN
    if (time > latest) {
      latest = time
      id = feed.id
    }
  }
  return id
})

function onMapPointerMove(event: PointerEvent) {
  if (activeStation.value || mapBlocked.value || event.buttons || event.pointerType === 'touch') {
    hoveredStation.value = null
    return
  }
  if (!(event.target instanceof Element)) return
  const badge = event.target.closest<HTMLElement>('[data-home-station]')
  const id = badge ? Number(badge.dataset.homeStation)
    : event.target === canvasHost.value?.firstElementChild ? scene.pickStationAt(event.clientX, event.clientY) : null
  hoveredStation.value = STATION_DEFS.find(station => station.id === id)?.id ?? null
}

function onCanvasClick(event: MouseEvent) {
  if (mapBlocked.value) return
  if (event.target !== canvasHost.value?.firstElementChild) return
  // 滑翔机比站体小，优先响应（否则末段整截被 ⑥ 的包围盒吃掉）。
  if (scene.pickGlider(event.clientX, event.clientY)) {
    bubbles.value?.toggleGliderNote()
    return
  }
  const bayIndex = scene.pickBay(event.clientX, event.clientY)
  if (bayIndex !== null) {
    const boardId = bayBoards.value?.[bayIndex]?.id
    if (boardId) {
      bubbles.value?.hide()
      emit('open-reading', { boardId })
      return
    }
  }
  if (scene.pickStationAt(event.clientX, event.clientY) !== null) return
  if (bubbles.value?.hide()) event.preventDefault()
}

const unsubscribePick = scene.onStationPick((id) => {
  const station = STATION_DEFS.find(station => station.id === id)
  if (!station) {
    closeStation()
    return
  }
  badgeFor(station.id)?.focus({ preventScroll: true })
  openStation(station.id)
})
onBeforeUnmount(unsubscribePick)

function onMapKey(event: KeyboardEvent) {
  // The scene listens on window; Space on a focused button must keep its native activation.
  if (event.code === 'Space' && event.target instanceof Element && event.target.closest('button')) {
    event.stopPropagation()
  }
  if (event.key !== 'Escape' || event.defaultPrevented || mapBlocked.value) return
  if (bubbles.value?.hide()) {
    event.preventDefault()
    return
  }
  const id = activeStation.value
  if (id === null) return
  event.preventDefault()
  closeStation()
  badgeFor(id)?.focus({ preventScroll: true })
}

async function changeAnalysisPause(paused: boolean) {
  if (analysisLoading.value) return
  analysisLoading.value = true
  try {
    const result = await setAnalysisPaused(paused)
    if (result.ok) notify.success(result.message)
    else notify.error(result.message)
  } finally {
    analysisLoading.value = false
  }
}

function toggleAnalysis() {
  void changeAnalysisPause(!analysisPaused.value)
}

function openLatestDailyReport() {
  const date = derived.value.latestReportDate
  emit('open-daily-report', date ? { date } : {})
}

async function navigateLatestDailyReport() {
  const date = derived.value.latestReportDate
  if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
    const parsed = new Date(`${date}T00:00:00Z`)
    if (!Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date) {
      let boardId = data.snapshot.value.overview?.boards.find(board => board.reportDate === date)?.boardId
      if (!isReportBoardId(boardId)) {
        try {
          const response = await getTodayReports(date)
          if (response.success && response.data) boardId = normalizeTodayReports(response.data).reports[0]?.boardId
        } catch {
          // The snapshot has no usable board ID and the fallback could not resolve it.
        }
      }
      if (isReportBoardId(boardId)) {
        emit('navigate-daily-report', { boardId, date })
        return
      }
    }
  }
  notify.error('暂时找不到这期日报，请稍后再试。')
}

function isReportBoardId(id: string | undefined): id is string {
  return !!id && /^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id))
}

function runStatusAction(action: GlobalStatusAction) {
  switch (action) {
    case 'add_feed': showAddFeed.value = true; break
    case 'resume_analysis': void changeAnalysisPause(false); break
    case 'create_board':
    case 'generate_report': void navigateTo('/tags'); break
    case 'view_report': openLatestDailyReport(); break
  }
}
</script>

<template>
  <div
    class="home-map-shell" :style="{ '--home-dock-height': narrow ? '0px' : dockCollapsed ? '52px' : '200px' }"
    @keydown="onMapKey"
  >
    <section
      ref="map" class="home-map" aria-label="脉络地图" tabindex="-1"
      @pointermove="onMapPointerMove" @pointerleave="hoveredStation = null" @click.self="closeStation"
    >
      <template v-if="!narrow">
        <div
          v-if="!failed" ref="canvasHost" class="home-canvas-host" data-home-target="scene"
          :style="{ zIndex: Z_INDEX.homeCanvas }" @click.self="closeStation" @click="onCanvasClick"
        />
        <div v-if="cameraFocused && ready" ref="overview" class="home-overview" :style="{ zIndex: Z_INDEX.header }">
          <AppButton class="home-overview-button" variant="secondary" size="sm" @click="onReturnToOverview">
            <span aria-hidden="true">↶</span> 回全景
          </AppButton>
        </div>
        <div ref="control" class="home-control" :style="{ zIndex: Z_INDEX.header }" data-home-control>
          <HomeControlBar
            :status="derived.global" :derivation="derived" :snapshot="controlSnapshot" :hour="hour" :playing="playing" :clock-mode="clockMode" :scene-ready="ready"
            :loading="!mounted || data.loading.value"
            :analysis-paused="analysisPaused" :analysis-loading="analysisLoading" :theme="controlTheme" :reading-open="closeReading !== null"
            @focus-station="focusAndOpenStation"
            @status-action="runStatusAction" @toggle-play="scene.togglePlay()" @set-hour="scene.setHour($event)"
            @toggle-demo="scene.toggleDemo()" @go-now="scene.goNow()"
            @toggle-analysis="toggleAnalysis" @open-reading="emit('open-reading', {})" @close-reading="closeReading?.()" @tour-request="startTour"
          />
        </div>
        <HomeBoardBaysLayer
          :scene="scene" :boards="data.snapshot.value.overview?.boards ?? null" :bay-boards="bayBoards"
          @open-reading="emit('open-reading', { boardId: $event.boardId })"
        />
        <HomeBadgesLayer
          :scene="scene" :control="control" :overview="overview" :alerts="derived.alerts" :active-station="activeStation"
          @open-station="openStation($event)"
        />
        <HomeMoverBubbles ref="bubbles" :scene="scene" :recent-ingests="data.recentIngests" :failed="data.failed" />
        <Transition
          name="home-station" type="animation" :css="motion !== 'reduce'"
          @before-leave="el => el.setAttribute('inert', '')"
        >
          <HomeStationPanel
            v-if="panelStation && map" :key="`${panelStation}:${activeStation === null ? 'preview' : 'full'}`"
            :station="panelStation" :mode="activeStation === null ? 'preview' : 'full'"
            :map="map" :scene="scene" :snapshot="data.snapshot.value" :derived="derived" :loading="data.loading.value"
            :errors="data.errors" @retry="retryStationReads"
            :recent="data.recentArticles.value?.feedId === recentFeedId ? data.recentArticles.value : null"
            :report-gaps="data.reportGaps.value"
            @open-reading="finishPanelAction(); emit('open-reading', $event)"
            @open-daily-report="finishPanelAction(); emit('open-daily-report', $event)"
            @open-queue="openQueue" @navigate="navigateToDestination"
          />
        </Transition>
        <AppDrawer
          v-if="queueKind !== null" :open="queueOpen" animated :label="queueTitle" width="480px"
          @close="queueOpen = false" @closed="finishQueueClose"
        >
          <template #head>
            <AppGlassSurface class="home-queue-glass" aria-hidden="true" />
            <h2 ref="queueHeading" class="home-queue-heading" tabindex="-1">{{ queueTitle }}</h2>
          </template>
          <TagQueuePanel v-if="queueKind === 'tag'" :auto-refresh="false" :allow-retag-today="false" />
          <EmbeddingQueuePanel v-else :auto-refresh="false" />
        </AppDrawer>
      </template>
      <!-- TODO(批次E): 窄屏直接显示单栏阅读壳。 -->
      <div v-else class="home-narrow">
        <p>手机上直接阅读文章。</p>
        <AppButton @click="emit('open-reading', {})">打开阅读</AppButton>
      </div>

      <!-- 批次 E：三栏阅读层。 -->
      <slot name="reading-layer" />
      <!-- 批次 F：日报阅读层。 -->
      <slot name="daily-report-layer" />
      <slot name="dialogs">
        <HomeFunctionDialog
          v-if="functionStation !== null && !narrow" :kind="functionStation === 6 ? 'search' : 'discovery'" :data="data"
          @close="closeFunction()" @open-reading="openSearchResult"
        />
      </slot>
      <slot name="tour">
        <HomeTour v-if="tourOpen && map && !narrow" :map="map" :scene="scene" :paused="overlayActive" @close="closeTour()" />
      </slot>
      <AddFeedDialog v-if="showAddFeed" @close="showAddFeed = false" />
    </section>
    <HomeForegroundDock
      v-if="!narrow" v-model:collapsed="dockCollapsed" :snapshot="data.snapshot.value" :derived="derived" :errors="data.errors"
      :loading="!mounted || data.loading.value" :snapshot-failed="data.snapshotReadFailed.value" :retrying="queueRetrying"
      @retry="retrySnapshot" @retry-queue="retryQueue" @open-reading="emit('open-reading', $event)"
      @manage-feeds="focusAndOpenStation(1)" @open-queue="openQueue" @navigate="navigateToDestination"
      @open-boards="openBoards" @open-report="navigateLatestDailyReport"
    />
  </div>
</template>

<style scoped>
.home-map-shell {
  position: relative;
  height: 100dvh;
  overflow: hidden;
  background: var(--color-bg-base);
}

.home-map {
  position: relative;
  height: calc(100% - var(--home-dock-height));
  /* 与坞高同一条曲线同步过渡（D2），两边声明一字不差。 */
  transition: height var(--duration-base) var(--ease-spring);
}
.home-canvas-host { position: absolute; inset: 0; }
.home-overview {
  position: absolute;
  inset: 100px auto auto 24px;
  display: flex;
}
.home-overview-button { background: var(--color-bg-base); }
.home-control { position: absolute; inset: 16px 48px auto; max-width: 980px; margin-inline: auto; }
.home-narrow {
  display: grid;
  height: 100%;
  place-content: center;
  justify-items: center;
  gap: 12px;
  padding: 16px;
  color: var(--color-text-primary);
  background: var(--color-bg-base);
}
/* AppDrawer 保留自己的关闭、焦点与滚动；只替换首页队列抽屉的表面。 */
:global(.ad-panel:has(.home-queue-glass)) {
  background: transparent;
  border: 0;
  box-shadow: none;
  color: var(--glass-text);
  font-family: var(--font-sans);
}
.home-queue-glass { position: absolute; inset: 0; pointer-events: none; }
/* 玻璃抽屉的淡入淡出落在遮罩、玻璃面和各内容层上，不落在它们的祖先上：
   祖先 opacity<1 会让 backdrop-filter 只模糊到抽屉内部的遮罩，抽屉先发灰再淡出。
   根节点不跑动画时 Vue 探不到结束，AppDrawer 按显式时长收尾。 */
@media (prefers-reduced-motion: no-preference) {
  :global(.ad.app-drawer-enter-active:has(.home-queue-glass)),
  :global(.ad.app-drawer-leave-active:has(.home-queue-glass)) { animation: none; }
  :global(.app-drawer-enter-active:has(.home-queue-glass) :is(.ad-scrim, .home-queue-glass, .home-queue-heading, .ad-close, .ad-body, .ad-foot)) {
    animation: home-queue-fade-in var(--duration-base) var(--ease-spring) backwards;
  }
  :global(.app-drawer-leave-active:has(.home-queue-glass) :is(.ad-scrim, .home-queue-glass, .home-queue-heading, .ad-close, .ad-body, .ad-foot)) {
    animation: home-queue-fade-out var(--duration-base) var(--ease-standard) both;
  }
}
@keyframes home-queue-fade-in { from { opacity: 0; } }
@keyframes home-queue-fade-out { to { opacity: 0; } }
.home-queue-heading,
:global(.ad-panel:has(.home-queue-glass) :is(.ad-close, .ad-body)) { position: relative; }

@media (prefers-reduced-motion: reduce) {
  .home-map { transition: none; }
}
</style>

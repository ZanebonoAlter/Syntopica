<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import { Icon } from '@iconify/vue'
import type { HomeMapDataKey, HomeMapSnapshot } from '~/api'
import AppTooltip from '~/components/common/AppTooltip.vue'
import AppButton from '~/components/ui/AppButton.vue'
import AppGlassSurface from '~/components/ui/AppGlassSurface.vue'
import { Z_INDEX } from '~/components/ui/layout-contract'
import {
  SETTINGS_PATH_RUNTIME_SCHEDULERS, STAGE_STATIONS,
  dockReportCoverage, reportsOnLatest, type DockStage, type HomeMapDerivation, type HomeStageId,
} from '../composables/deriveHomeMap'
import HomeDockArticles from './HomeDockArticles.vue'
import HomeDockBoards from './HomeDockBoards.vue'
import HomeDockMetricSkeleton from './HomeDockMetricSkeleton.vue'
import HomeDockReport from './HomeDockReport.vue'
import HomeDockTagging from './HomeDockTagging.vue'
import { activeBoards, count } from './homeStationSummary'

const props = withDefaults(defineProps<{
  snapshot: HomeMapSnapshot
  derived: HomeMapDerivation
  loading: boolean
  snapshotFailed: boolean
  errors: Partial<Record<HomeMapDataKey, string>>
  retrying?: Record<'tag' | 'embedding', boolean>
}>(), { retrying: () => ({ tag: false, embedding: false }) })
const emit = defineEmits<{
  'manage-feeds': []
  retry: []
  'retry-queue': [kind: 'tag' | 'embedding']
  'open-reading': [{ feedId?: string }]
  'open-queue': [kind?: 'tag' | 'embedding']
  navigate: [path: string]
  'open-boards': []
  'open-report': []
}>()

// 首页是 SPA（nuxt.config ssr:false），setup 阶段就能读偏好：首帧直接渲染成偏好高度，
// 不在 onMounted 翻转——那会播一段 200→52 过渡并多分配一次画布缓冲（review R-7）。
const storageKey = 'syntopica-home-dock'
function readPreference(): boolean {
  try {
    return localStorage.getItem(storageKey) === 'collapsed'
  } catch {
    return false
  }
}
const collapsed = defineModel<boolean>('collapsed', { required: true })
const requestedCollapsed = ref(collapsed.value || readPreference())
collapsed.value = requestedCollapsed.value
const contentId = useId()

// 高度与内容并行：坞高 / 地图高与 dock-view 各自走同一条 200ms 曲线，互不等待。
// 不用 @after-leave 串行——慢机器上 Vue 的离场超时兑底会把两次过渡排成一次跳变（实机 trace 复现）。
// 不叠骨架意 out-in 自己挡（旧内容完全离场才挂新内容），与高度何时变无关。
watch(requestedCollapsed, (next) => {
  collapsed.value = next
})

function toggle() {
  requestedCollapsed.value = !requestedCollapsed.value
  try {
    localStorage.setItem(storageKey, requestedCollapsed.value ? 'collapsed' : 'expanded')
  } catch {
    // The in-memory preference is already applied.
  }
}

const failed = computed(() => props.snapshotFailed || (!props.snapshot.pollReconciled && props.snapshot.pollFailed === true))
// 全局重试的触发条件：首屏全失败，或任一格的端点读不到——重试只在把手，格内不放（主 spec「格内 MUST NOT 各放重试」）
const showRetry = computed(() => failed.value || stages.value.some((stage) => stage.problem))
const stageReads: Record<HomeStageId, [HomeMapDataKey, string][]> = {
  1: [['articles', '文章统计']],
  2: [],
  3: [['overview', '版块概览'], ['boards', '版块清单']],
  4: [['todayReports', '今日出报记录'], ['overview', '最近一期日报']],
}
const stages = computed(() => props.derived.dockStages.map((stage) => {
  const missing = stage.level === 'unknown'
  const unreadable = stageReads[stage.stage].filter(([key]) => props.errors[key] != null).map(([, label]) => label)
  if (props.snapshot.pollFailed && !props.snapshot.pollReconciled) unreadable.push('流程状态')
  const problem = unreadable.length ? `${unreadable.join('、')}读取失败` : null
  const loading = missing && props.loading && !failed.value && !problem
  const emptyLibrary = props.snapshot.feeds?.total === 0
  const emptyBoards = activeBoards(props.snapshot)?.length === 0
  const empty = stage.stage === 1 && emptyLibrary ? '还没有订阅源，添加后才能收文章。'
    : stage.stage === 3 && emptyBoards ? '还没有版块，暂无排行可看。'
      : stage.stage === 4 && (emptyLibrary || emptyBoards) && props.snapshot.todayReports?.reports.length === 0
        && !reportsOnLatest(props.snapshot) && stage.level === 'schedule' ? '还没出过报，没有往期可读。' : null
  const pill = stage.stage === 4 && stage.level === 'schedule' && props.derived.dailyReport === 'empty-run'
    ? '已跑未出报' : stage.pill
  return { ...stage, missing, loading, empty, problem, hideAction: !!empty && stage.stage === 4,
    status: loading ? '读取中' : failed.value || problem || missing ? '读取失败' : empty ? null : pill }
}))
const primary = computed(() => failed.value ? null : stages.value.find(stage =>
  stage.stage === props.derived.primaryStage && !stage.hideAction && !stage.problem))

function stageAction(stage: DockStage): { label: string; run: () => void } {
  const go = (label: string, path: string) => ({ label, run: () => emit('navigate', path) })
  switch (stage.stage) {
    case 1:
      if (props.snapshot.feeds?.total === 0) return { label: '去添加订阅源', run: () => emit('manage-feeds') }
      if (stage.level === 'halted') {
        const halted = props.derived.alerts.filter(item => item.station === 1 && item.level === 'halted')
        // 全部源报错（all_feeds_error）先去订阅源；自动刷新停摆才去调度器。
        const feedsAlert = halted.find(item => item.action === 'view_feeds')
        if (feedsAlert) return go('看订阅源', feedsAlert.actionPath)
        const schedulerAlert = halted.find(item => item.action === 'view_schedulers')
        if (schedulerAlert) return go('看调度器', schedulerAlert.actionPath)
      }
      return { label: '读文章', run: () => emit('open-reading', {}) }
    case 2: {
      const stations: readonly number[] = STAGE_STATIONS[2]
      const alert = props.derived.alerts.find(item => item.level === 'halted' && stations.includes(item.station))
      if (alert?.action === 'configure_ai' && alert.kind.endsWith('_unconfigured')) return go('去配 AI', alert.actionPath)
      return { label: '看队列', run: () => emit('open-queue', alert?.station === 4 ? 'embedding' : 'tag') }
    }
    case 3: return { label: '进叙事工坊', run: () => emit('open-boards') }
    case 4:
      if (props.derived.dailyReport === 'stopped') return go('看调度器', SETTINGS_PATH_RUNTIME_SCHEDULERS)
      if (stage.level === 'halted') return { label: '处理日报', run: () => emit('open-boards') }
      if (props.derived.reportAiPath) return go('去配 AI', props.derived.reportAiPath)
      return { label: '读日报', run: () => emit('open-report') }
  }
}

function detail(stage: HomeStageId) {
  const s = props.snapshot
  switch (stage) {
    case 1: return s.articles?.unread == null ? '' : `未读 ${count(s.articles.unread)} 篇`
    case 2: return [
      s.tagQueue && `打标排队 ${count(s.tagQueue.pending)} 篇`,
      s.embeddingQueue && `向量排队 ${count(s.embeddingQueue.pending)} 个标签`,
    ].filter(Boolean).join('\n')
    case 3: {
      const active = activeBoards(s)?.length
      return active == null ? '' : `活跃版块 ${count(active)}`
    }
    case 4: return dockReportCoverage(s) ?? ''
  }
}
</script>

<template>
  <AppGlassSurface
    as="section" class="foreground-dock" :class="{ 'is-collapsed': collapsed }"
    :style="{ '--glass-surface-radius': '0px', zIndex: Z_INDEX.homeDock }" aria-label="首页流程"
  >
    <div class="dock-handle" data-testid="dock-handle" role="group" aria-label="坞控制">
      <AppTooltip :content="requestedCollapsed ? '点击展开' : '点击收起'" :placement="requestedCollapsed ? 'right' : 'top'" :delay="400" multiline>
        <AppButton
          size="sm" variant="ghost" icon-only class="dock-handle-button" :aria-expanded="!requestedCollapsed"
          :aria-controls="contentId" :aria-label="requestedCollapsed ? '展开前景坞' : '折叠前景坞'" @click="toggle"
        >
          <Icon :icon="requestedCollapsed ? 'mdi:chevron-up' : 'mdi:chevron-down'" class="size-4" aria-hidden="true" />
        </AppButton>
      </AppTooltip>
      <AppButton
        v-if="showRetry" size="sm" variant="ghost" icon-only class="dock-handle-button dock-retry"
        aria-label="读取失败，重试" @click="emit('retry')"
      >
        <Icon icon="mdi:refresh" class="size-4" aria-hidden="true" />
      </AppButton>
    </div>
    <div class="dock-scroll scroll-thin">
      <div class="dock-track">
        <div :id="contentId" class="dock-content" role="region" aria-label="四阶段流程">
          <Transition name="dock-view" mode="out-in">
            <div v-if="requestedCollapsed" key="summary" class="dock-summary" data-testid="dock-summary">
              <ol>
                <li v-for="stage in stages" :key="stage.stage" :data-alert="failed ? 'unknown' : stage.level">
                  <AppTooltip :content="stage.problem || (stage.empty ? '' : detail(stage.stage))" :delay="400" multiline>
                    <span>{{ stage.name }}</span>
                  </AppTooltip>
                </li>
              </ol>
              <AppButton
                v-if="primary" size="sm" variant="primary" class="dock-summary-action" data-home-dock-primary
                @click="stageAction(primary).run()"
              >
                <span>{{ stageAction(primary).label }}</span>
                <Icon icon="mdi:arrow-right" class="size-3.5" aria-hidden="true" />
              </AppButton>
            </div>
            <ol v-else key="expanded" class="dock-stages">
              <li
                v-for="stage in stages" :key="stage.stage" class="dock-stage"
                :data-stage="stage.stage"
                :data-alert="!failed && (stage.level === 'attention' || stage.level === 'halted') ? stage.level : undefined"
              >
                <header class="dock-stage-head">
                  <h2 class="dock-stage-title">
                    <span class="dock-stage-index" aria-hidden="true">{{ String(stage.stage).padStart(2, '0') }}</span>
                    <span>{{ stage.name }}</span>
                  </h2>
                  <span class="dock-connector" aria-hidden="true" />
                  <div class="dock-stage-action">
                    <span v-if="stage.status" class="dock-stage-status" :data-error="!!stage.problem || failed || undefined">{{ stage.status }}<span v-if="!stage.problem && !stage.hideAction" aria-hidden="true"> ·</span></span>
                    <AppTooltip v-if="!stage.hideAction && !stage.problem" :content="stage.empty ? '' : detail(stage.stage)" :delay="400" multiline>
                      <AppButton
                        size="sm" :variant="primary?.stage === stage.stage ? 'primary' : 'ghost'"
                        :data-home-dock-primary="primary?.stage === stage.stage ? '' : undefined"
                        :disabled="failed || (stage.missing && stage.stage !== 2) || stage.loading"
                        class="dock-action" @click="stageAction(stage).run()"
                      >
                        <span>{{ stageAction(stage).label }}</span>
                        <Icon icon="mdi:arrow-right" class="dock-action-arrow size-3.5" aria-hidden="true" />
                      </AppButton>
                    </AppTooltip>
                  </div>
                </header>
                <div class="dock-stage-metric glass-state-stack">
                  <Transition name="glass-state">
                    <HomeDockMetricSkeleton v-if="stage.loading" :stage="stage.stage" />
                    <div v-else-if="stage.problem && !failed" class="dock-problem" role="status">
                      <span>{{ stage.problem }}</span>
                    </div>
                    <div v-else-if="!stage.missing || stage.stage === 2 || stage.stage === 4" class="dock-stage-metric" :data-failed="failed || undefined">
                      <div v-if="stage.empty" class="dock-empty">{{ stage.empty }}</div>
                      <HomeDockArticles
                        v-else-if="stage.stage === 1" :snapshot="snapshot" :failed="failed"
                        @navigate="emit('navigate', $event)" @open-reading="emit('open-reading', $event)"
                      />
                      <HomeDockTagging
                        v-else-if="stage.stage === 2" :snapshot="snapshot" :retrying="retrying"
                        @retry="emit('retry')" @retry-queue="emit('retry-queue', $event)" @navigate="emit('navigate', $event)"
                      />
                      <HomeDockBoards
                        v-else-if="stage.stage === 3" :snapshot="snapshot" :overview-boards="snapshot.overview?.boards ?? []"
                      />
                      <HomeDockReport v-else-if="!stage.empty" :snapshot="snapshot" :ai-missing="stage.level === 'attention'" />
                    </div>
                  </Transition>
                </div>
              </li>
            </ol>
          </Transition>
        </div>
      </div>
    </div>
  </AppGlassSurface>
</template>

<style scoped>
.foreground-dock {
  --dock-visual-height: 128px;
  /* 坞里唯一的实色块是墨色：只在坞作用域内把库里 primary 变体重绑到墨色。 */
  --ui-primary: var(--color-text-primary);
  --ui-text-inverted: var(--color-text-inverted);
  position: absolute;
  inset: auto 0 0;
  height: var(--home-dock-height, 200px);
  border-radius: 0;
  color: var(--glass-text);
  font-family: var(--font-sans);
}

/* 坞高跟地图高同一条曲线同步过渡（D2）：提高权重，不被 AppGlassSurface 的 box-shadow 过渡覆掉。 */
.foreground-dock.foreground-dock {
  /* 与 AppGlassSurface 的 box-shadow 过渡并列（简写会整个覆盖掉它） */
  transition:
    height var(--duration-base) var(--ease-spring),
    box-shadow var(--duration-fast) var(--ease-standard);
}

.foreground-dock.is-collapsed { height: var(--home-dock-height, 52px); }
.dock-scroll { height: 100%; overflow-x: auto; overscroll-behavior-inline: contain; }

.dock-track {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  min-width: 960px;
  height: 100%;
}

.is-collapsed .dock-track { min-width: 0; }

/* 把手骑在坞上沿正中，不占栅格：20px 高的条重叠只占 10px，留在格头 16px padding 内，不压格头。 */
.dock-handle {
  position: absolute;
  top: -10px;
  left: 50%;
  display: flex;
  align-items: center;
  gap: 2px;
  box-sizing: border-box;
  min-width: 32px;
  height: 20px;
  padding: 0 4px;
  transform: translateX(-50%);
  border: 1px solid var(--glass-edge);
  border-block-end: 0;
  border-radius: 8px 8px 0 0;
  background: var(--glass-bg);
  box-shadow: var(--shadow-subtle);
}

.dock-handle-button {
  width: 24px;
  height: 16px;
  min-height: 0;
  padding: 0;
  border-radius: 4px;
}

.dock-retry { color: var(--color-error-text); }

.dock-content { grid-column: 1 / -1; min-width: 0; min-height: 0; }
.dock-stages {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  height: 100%;
  margin: 0;
  padding: 0;
  list-style: none;
}

.dock-stage {
  container-type: inline-size;
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
  min-height: 0;
  padding: 16px;
  border-inline-end: 1px solid var(--color-border-subtle);
}

.dock-stage:last-child { border-inline-end: 0; }
[data-alert='attention'] {
  --dock-rule: var(--color-warning);
  --dock-heading: var(--color-warning-text);
  background: linear-gradient(to right, var(--color-warning-subtle), transparent 70%);
}
[data-alert='halted'] {
  --dock-rule: var(--color-error);
  --dock-heading: var(--color-error-text);
  background: linear-gradient(to right, var(--color-error-subtle), transparent 70%);
}

.dock-stage:is([data-alert='attention'], [data-alert='halted']) { border-inline-start: 2px solid var(--dock-rule); }

.dock-stage-head {
  display: flex;
  flex: 0 0 28px;
  align-items: center;
  min-width: 0;
  gap: 8px;
  white-space: nowrap;
}

.dock-stage-title {
  display: inline-flex;
  align-items: baseline;
  gap: 7px;
  min-width: 0;
  margin: 0;
  color: var(--dock-heading, var(--color-text-primary));
  font-family: var(--font-sans);
  font-size: 16px;
  font-weight: 650;
  line-height: 22px;
  letter-spacing: -0.01em;
}

.dock-stage-index {
  color: var(--color-text-secondary);
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.04em;
}

.dock-connector {
  flex: 1;
  min-width: 8px;
  height: 1px;
  background: linear-gradient(to right, var(--color-border-medium), transparent);
}

.dock-stage-action { display: flex; flex: none; align-items: center; gap: 4px; font-size: 13px; }
.dock-stage-status {
  padding-inline: 6px;
  border-radius: 6px;
  background: var(--color-panel-sunken);
  color: var(--dock-heading, var(--glass-text-secondary));
  font-size: 12px;
  font-weight: 500;
}
.dock-stage-status[data-error] { color: var(--color-error-text); }
.dock-problem {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 8px;
  border-inline-start: 2px solid var(--color-error);
  border-radius: 6px;
  background: var(--color-error-subtle);
  color: var(--color-error-text);
  font-size: 13px;
}

.dock-action {
  gap: 4px;
  min-height: 28px;
  padding: 3px 7px;
  border-radius: 6px;
  font-size: 13px;
  font-weight: 500;
  white-space: nowrap;
}

.dock-action:not([data-home-dock-primary]) { color: var(--color-text-secondary); }
/* 主动作字色由 AppButton primary（坞内重绑为墨底反白字）决定，A2 第九轮：曾被上一行盖成次级墨 */
.dock-action:not([data-home-dock-primary]):hover {
  color: var(--color-text-primary);
  background-color: color-mix(in srgb, var(--color-text-primary) 6%, transparent);
}

.foreground-dock :deep([data-home-dock-primary]) {
  padding-inline: 10px;
  box-shadow: var(--shadow-subtle);
}

.foreground-dock :deep([data-home-dock-primary]:hover) {
  background-color: color-mix(in srgb, var(--color-text-primary) 88%, var(--color-bg-base));
  box-shadow: var(--shadow-medium);
}

.foreground-dock :deep([data-home-dock-primary]:active) {
  background-color: color-mix(in srgb, var(--color-text-primary) 78%, var(--color-bg-base));
}

.dock-stage-metric {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
}
/* 读取失败时四格保留旧快照（不清空），内容降透明示意「这是旧值」；瓦片由 :disabled 挡住不发请求 */
.dock-stage-metric[data-failed] { opacity: 0.55; }
.foreground-dock :deep(.app-skeleton__sheen) { animation-iteration-count: 1; }
.dock-empty {
  display: grid;
  flex: 1;
  place-items: center;
  color: var(--color-text-secondary);
  font-size: 13px;
  font-weight: 500;
}

.dock-summary,
.dock-summary ol {
  display: flex;
  align-items: center;
  gap: 12px;
}

.dock-summary {
  height: 100%;
  justify-content: space-between;
  padding-inline: 16px;
}

.dock-summary ol { margin: 0; padding: 0; list-style: none; }
.dock-summary li { padding: 4px 8px; color: var(--dock-heading, var(--color-text-secondary)); font-size: 13px; font-weight: 600; }
.dock-summary li[data-alert='halted'] { border-inline-start: 2px solid var(--dock-rule); }
.dock-summary-action { gap: 5px; font-size: 13px; font-weight: 500; box-shadow: var(--shadow-subtle); }

.dock-view-enter-active {
  transition: opacity var(--duration-base) var(--ease-spring), transform var(--duration-base) var(--ease-spring);
}
.dock-view-leave-active {
  transition: opacity var(--duration-base) var(--ease-spring), transform var(--duration-base) var(--ease-spring);
}
.dock-view-enter-from, .dock-view-leave-to { opacity: 0; }
.dock-summary.dock-view-enter-from, .dock-summary.dock-view-leave-to { transform: translateY(-4px); }
.dock-stages.dock-view-enter-from, .dock-stages.dock-view-leave-to { transform: translateY(6px); }

@container (max-width: 280px) {
  .dock-stage-status { display: none; }
  .dock-stage { padding-inline: 12px; }
  .dock-stage-head { gap: 6px; }
  .dock-action { padding-inline: 5px; }
}

@media (prefers-reduced-motion: reduce) {
  .foreground-dock.foreground-dock { transition: none; }
  .dock-view-enter-active,
  .dock-view-leave-active { transition: none; }
  .dock-summary.dock-view-enter-from, .dock-stages.dock-view-enter-from { opacity: 1; transform: none; }
}
</style>

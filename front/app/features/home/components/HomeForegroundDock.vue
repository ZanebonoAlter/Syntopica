<script setup lang="ts">
import { computed, onMounted, useId } from 'vue'
import { Icon } from '@iconify/vue'
import type { HomeMapDataKey, HomeMapSnapshot } from '~/api'
import AppButton from '~/components/ui/AppButton.vue'
import { Z_INDEX } from '~/components/ui/layout-contract'
import { isLaggingAnchor, tierLabel } from '~/features/tags/components/console/boardRadarHelpers'
import {
  HOME_STATION_MARK, STAGE_STATIONS, nextStep, reportsOnLatest,
  type HomeMapDerivation, type HomeStageId, type NextStep, type StageLevel,
} from '../composables/deriveHomeMap'
import HomeDockArticles from './HomeDockArticles.vue'
import HomeDockBoards from './HomeDockBoards.vue'
import HomeDockNextStep from './HomeDockNextStep.vue'
import HomeDockReport from './HomeDockReport.vue'
import HomeDockTagging from './HomeDockTagging.vue'
import HomeStagePill from './HomeStagePill.vue'
import { activeBoards, count } from './homeStationSummary'

const props = defineProps<{
  snapshot: HomeMapSnapshot
  derived: HomeMapDerivation
  loading: boolean
  snapshotFailed: boolean
  errors: Partial<Record<HomeMapDataKey, string>>
}>()
const emit = defineEmits<{
  action: [step: NextStep]
  retry: []
  'open-reading': []
  'manage-feeds': []
  'open-queue': [kind?: 'tag' | 'embedding']
  navigate: [path: string]
  'open-boards': []
  'open-report': []
}>()
const collapsed = defineModel<boolean>('collapsed', { required: true })
const storageKey = 'syntopica-home-dock'
const contentId = useId()

onMounted(() => {
  try {
    collapsed.value = localStorage.getItem(storageKey) === 'collapsed'
  } catch {
    // Storage can be unavailable; the dock still works in this tab.
  }
})

function toggle() {
  const next = !collapsed.value
  collapsed.value = next
  try {
    localStorage.setItem(storageKey, next ? 'collapsed' : 'expanded')
  } catch {
    // The in-memory preference is already applied.
  }
}

const step = computed(() => props.snapshotFailed ? nextStep(null) : props.derived.nextStep)
const loadingStep = computed(() => props.loading && !props.snapshotFailed && (!props.snapshot.pollReconciled || step.value.kind === 'retry'))
const highlighted = computed(() => props.derived.highlightedStage)
const emptyLibrary = computed(() => props.snapshot.feeds?.total === 0)
const latest = computed(() => reportsOnLatest(props.snapshot))

const badges = {
  normal: { label: '在流', tone: 'success' },
  attention: { label: '关注', tone: 'warning' },
  halted: { label: '卡住', tone: 'error' },
  unknown: { label: '读取失败', tone: 'neutral' },
} as const
const emptyLabels = { 1: '等首批', 2: '等文章进来', 3: '还没有版块', 4: '还没出过报' } as const

function stageBadge(stage: HomeStageId, level: StageLevel, empty: boolean) {
  if (empty) return { label: emptyLabels[stage], tone: 'neutral' } as const
  if (level !== 'normal') return badges[level]
  if (stage === 3) return { label: '今日最热', tone: 'neutral' } as const
  if (stage === 4) {
    switch (props.derived.dailyReport) {
      case 'not-due': return { label: '今晚出报', tone: 'neutral' } as const
      case 'waiting-queue': return { label: '等队列', tone: 'neutral' } as const
      case 'generating': return { label: '生成中', tone: 'neutral' } as const
      case 'out':
      case 'empty-run': return { label: '已出', tone: 'success' } as const
    }
  }
  return badges.normal
}

const stages = computed(() => props.derived.stageAlerts.map(({ stage, name, level }) => {
  const s = props.snapshot
  const stations: readonly number[] = STAGE_STATIONS[stage]
  const alerts = props.derived.alerts.filter(alert => stations.includes(alert.station))
  const fetchFailed = (stage === 1 && ((!s.articles && props.errors.articles) || (!s.ingestStats && props.errors.ingestStats)))
    || ((stage === 3 || stage === 4) && !s.overview && props.errors.overview)
    || (stage === 4 && !s.todayReports && props.errors.todayReports)
  const loading = props.loading && !props.snapshotFailed && !fetchFailed && level === 'unknown'
  const activeCount = activeBoards(s)?.length ?? s.overview?.boards.length
  const empty = stage === 1 || stage === 2 ? emptyLibrary.value
    : stage === 3 ? level === 'normal' && activeCount === 0
      : level === 'normal' && !latest.value && props.derived.dailyReport !== 'out' && (emptyLibrary.value || activeCount === 0)
  return {
    stage, name, level, loading, empty,
    badge: stageBadge(stage, level, empty),
    alert: alerts.find(alert => alert.level === level),
    notes: props.derived.notes.filter(note => note.stage === stage),
  }
}))

const hotspots = computed(() => {
  const overview = props.snapshot.overview
  if (!overview || overview.boards.some(row => row.dataUnavailable)) return null
  return overview.boards.filter(row => !isLaggingAnchor(row.anchorDate, overview.date) && tierLabel(row.attention) === '热点').length
})

const summary = computed(() => {
  const s = props.snapshot
  const coverage = latest.value
  return [
    loadingStep.value ? '正在读取态势' : step.value.reason,
    s.ingestStats ? `近 24 小时入库 ${count(s.ingestStats.total)} 篇` : null,
    hotspots.value ? `${count(hotspots.value)} 个板块值得关注` : null,
    coverage ? `日报 ${count(coverage.boardsWithReport)}/${count(coverage.boardsTotal)}` : null,
  ].filter(Boolean).join(' · ')
})
</script>

<template>
  <section class="foreground-dock" :class="{ 'is-collapsed': collapsed }" aria-label="首页流程">
    <div v-show="!collapsed" :id="contentId" class="dock-track" role="region" aria-label="四阶段流程">
      <ol class="dock-stages">
        <li
          v-for="stage in stages" :key="stage.stage" class="dock-stage"
          :data-stage="stage.stage" :data-highlight="highlighted === stage.stage ? 'halted' : undefined"
          :data-alert="!stage.empty && (stage.level === 'attention' || stage.level === 'halted') ? stage.level : undefined"
        >
          <header class="dock-stage-head">
            <h2 class="dock-stage-title">
              <span><span aria-hidden="true">{{ HOME_STATION_MARK[stage.stage] }}</span> {{ stage.name }}</span>
              <span v-if="stage.stage !== 4" class="dock-connector" aria-hidden="true" />
            </h2>
            <HomeStagePill v-if="!stage.loading" v-bind="stage.badge" />
          </header>
          <HomeDockArticles
            v-if="stage.stage === 1" :snapshot="snapshot" :loading="stage.loading" :empty="stage.empty"
            :alert="stage.alert" :notes="stage.notes" @navigate="emit('navigate', $event)"
            @open-reading="emit('open-reading')" @manage-feeds="emit('manage-feeds')"
          />
          <HomeDockTagging
            v-else-if="stage.stage === 2" :snapshot="snapshot" :loading="stage.loading" :empty="stage.empty"
            :alert="stage.alert" :alerts="derived.alerts" :notes="stage.notes"
            @retry="emit('retry')" @open-queue="emit('open-queue', $event)" @navigate="emit('navigate', $event)"
          />
          <HomeDockBoards
            v-else-if="stage.stage === 3" :snapshot="snapshot" :level="stage.level" :loading="stage.loading" :empty="stage.empty"
            @open-boards="emit('open-boards')"
          />
          <HomeDockReport
            v-else :snapshot="snapshot" :level="stage.level" :loading="stage.loading" :empty="stage.empty"
            :alert="stage.alert" :latest="latest" @navigate="emit('navigate', $event)"
            @open-report="emit('open-report')" @open-boards="emit('open-boards')"
          />
        </li>
      </ol>
      <HomeDockNextStep :step="step" :loading="loadingStep" @action="emit('action', $event)" />
    </div>
    <p v-if="collapsed" class="dock-summary">{{ summary }}</p>
    <AppButton
      class="dock-toggle size-8" size="sm" variant="ghost" :style="{ zIndex: Z_INDEX.homeBadges }" :aria-expanded="!collapsed"
      :aria-controls="contentId" :aria-label="collapsed ? '展开前景坞' : '折叠前景坞'" @click="toggle"
    >
      <Icon :icon="collapsed ? 'mdi:chevron-up' : 'mdi:chevron-down'" class="size-4" aria-hidden="true" />
    </AppButton>
  </section>
</template>

<style scoped>
.foreground-dock {
  position: absolute;
  inset: auto 0 0;
  height: var(--home-dock-height, 208px);
  border-block-start: 1px solid var(--color-border-strong);
  background: var(--color-bg-base);
  color: var(--color-text-primary);
  font-variant-numeric: tabular-nums;
}

.foreground-dock.is-collapsed { height: var(--home-dock-height, 52px); }
.dock-track {
  display: grid;
  grid-template-columns: minmax(960px, 1fr) 280px;
  height: 100%;
  overflow-x: auto;
  overscroll-behavior-inline: contain;
}

.dock-stages {
  display: grid;
  grid-template-columns: repeat(4, minmax(240px, 1fr));
  list-style: none;
  margin: 0;
  padding: 0;
}

.dock-stage, .dock-track :deep(.dock-next) {
  position: relative;
  display: flex;
  flex-direction: column;
  min-width: 0;
  padding: 12px 12px 10px;
  border-inline-end: 1px solid var(--color-border-medium);
}

.dock-stage {
  container-type: inline-size;
  padding-block: 10px 3px;
}

.dock-stage[data-alert]::before {
  position: absolute;
  inset: 0 auto 0 0;
  width: 2px;
  background: var(--dock-rule);
  content: '';
}

.dock-stage[data-alert='attention'] {
  --dock-rule: var(--color-warning);
  --dock-heading: var(--color-warning-text);
  background: var(--color-warning-subtle);
}

.dock-stage[data-alert='halted'] {
  --dock-rule: var(--color-error);
  --dock-heading: var(--color-error-text);
  background: var(--color-error-subtle);
}

.dock-stage-head {
  display: flex;
  flex: 0 0 20px;
  align-items: center;
  gap: calc(var(--spacing) * 2);
  white-space: nowrap;
}

.dock-stage-title {
  display: flex;
  flex: 1;
  align-items: center;
  gap: calc(var(--spacing) * 2);
  margin: 0;
  color: var(--dock-heading, var(--color-text-primary));
  font-family: var(--font-serif);
  font-size: var(--text-base);
  font-weight: var(--font-weight-bold);
  line-height: 20px;
}

.dock-connector {
  position: relative;
  flex: 1;
  block-size: 1px;
  background: var(--color-border-strong);
  pointer-events: none;
}

.dock-connector::after {
  position: absolute;
  inset-block-start: 50%;
  inset-inline-end: 0;
  inline-size: calc(var(--spacing) * 2);
  block-size: calc(var(--spacing) * 2);
  border-block-start: 1px solid var(--color-border-strong);
  border-inline-end: 1px solid var(--color-border-strong);
  transform: translateY(-50%) rotate(45deg);
  content: '';
}

.dock-track :deep(.dock-verdict) {
  flex: 0 0 28px;
  min-block-size: 0;
  margin: 0;
  color: var(--dock-heading, var(--color-text-secondary));
  font-size: 12px;
  line-height: 14px;
  overflow-wrap: anywhere;
}

.dock-track :deep(.dock-visual) {
  flex: 0 0 96px;
  min-inline-size: 0;
}

.dock-track :deep(.dock-visual-split) {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  white-space: nowrap;
}

.dock-track :deep(.dock-big-number) {
  font-family: var(--font-serif);
  font-size: 28px;
  font-weight: var(--font-weight-bold);
  line-height: 32px;
}

.dock-track :deep(.dock-visual-label),
.dock-track :deep(.dock-meta),
.dock-track :deep(.dock-action-sub) {
  color: var(--color-text-secondary);
  font-size: 11px;
  line-height: 14px;
  white-space: nowrap;
}

.dock-track :deep(.dock-meta) {
  display: flex;
  flex: 0 0 26px;
  align-items: center;
  line-height: 13px;
}

.dock-track :deep(.meta-link + .meta-link)::before,
.dock-track :deep(.meta-secondary + .meta-secondary)::before,
.dock-track :deep(.dock-meta-group + .dock-meta-group)::before,
.dock-track :deep(.meta-refresh:has(+ .meta-link))::after,
.dock-track :deep(.meta-queue-object)::after {
  content: ' · ' / '';
  white-space: pre;
  text-decoration: none;
}

.dock-track :deep(.meta-link) {
  flex: none;
  gap: 0;
  padding: 0;
  color: inherit;
  font: inherit;
  text-decoration: underline;
  text-underline-offset: 2px;
}

.dock-track :deep(.dock-meta-group) {
  display: inline-flex;
  flex: none;
  align-items: center;
}

.dock-track :deep(.dock-stage-action) {
  display: flex;
  flex: 0 0 24px;
  margin-block-start: auto;
  white-space: nowrap;
}

@container (width < 300px) {
  .dock-track :deep(.meta-refresh-prefix) { display: none; }
}

@container (width < 285px) {
  .dock-track :deep(.meta-qualifier-terminal) { display: none; }
}

@container (width < 245px) {
  .dock-track :deep(.meta-qualifier-label) { display: none; }
  .dock-track :deep(.meta-refresh) { display: none; }
}

@media (width < 1240px) {
  .dock-stage,
  .dock-track :deep(.dock-next) { padding-block: 6px 3px; }
  .dock-track :deep(.dock-meta) { flex-basis: 14px; }
  .dock-track :deep(.meta-secondary),
  .dock-track :deep(.meta-qualifier-terminal),
  .dock-track :deep(.meta-qualifier-label) { display: none; }
}

.dock-track :deep(.dock-note) {
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
}

.dock-track :deep(.dock-next) {
  border-block-start: 2px solid var(--dock-next-rule, var(--color-border-strong));
  border-inline-end: 0;
  background: var(--color-bg-elevated);
}

.foreground-dock:has([data-highlight='halted'][data-alert='halted']) { --dock-next-rule: var(--color-error); }

.dock-track :deep(.dock-next-label) {
  padding-inline-end: calc(var(--spacing) * 9);
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
  font-weight: var(--font-weight-semibold);
}

.dock-track :deep(.dock-reason) {
  margin-block-start: calc(var(--spacing) * 2);
  font-family: var(--font-serif);
  font-size: var(--text-2xl);
  font-weight: var(--font-weight-bold);
  line-height: var(--text-2xl--line-height);
}

.dock-track :deep(.dock-secondary), .dock-track :deep(.dock-primary) {
  transition: border-color var(--duration-fast), opacity var(--duration-fast);
}

.dock-track :deep(.dock-secondary) {
  flex: none;
  padding: 0;
  background: transparent;
  color: var(--color-text-primary);
  font-weight: var(--font-weight-semibold);
  text-decoration: underline;
  text-underline-offset: calc(var(--spacing) * 1);
}

.dock-track :deep(.dock-primary) {
  justify-content: center;
  margin-block-start: auto;
  min-height: calc(var(--spacing) * 9);
  border: 1px solid var(--color-accent);
  background: var(--color-text-primary);
  color: var(--color-bg-base);
  font-weight: var(--font-weight-semibold);
}

.dock-track :deep(.dock-secondary:hover), .dock-track :deep(.dock-primary:hover) { opacity: .82; }
/*
 * 坞的折叠 / 展开是工具按钮，不是主动作：只给一条 1px 边框 + 不透明坞底色，
 * 不做实心高亮块。边框与图标都取正文级 token，两主题同一组声明随 data-theme 换算。
 * 边框不用 --color-border-* 系列：暗色下 rgba(255,255,255,.10) 对坞底只有约 1.3:1，
 * 折叠态只剩这一圈轮廓时几乎看不见（非文本对比度下限 3:1）。
 */
.dock-toggle {
  position: absolute;
  inset: calc(var(--spacing) * 2) calc(var(--spacing) * 3) auto auto;
  border: 1px solid var(--color-text-secondary);
  background: var(--color-bg-base);
  color: var(--color-text-primary);
  transition: border-color var(--duration-fast), background-color var(--duration-fast);
}
.dock-toggle:hover {
  border-color: var(--color-text-primary);
  background: var(--color-bg-hover);
}
/* 库的 focus-visible:outline-none 会盖掉 AppButton 基底里的 outline，这里按
 * 项目焦点环口径（--color-accent）补回来；2px 环 + 2px 偏移仍在 52px 坞高内。 */
.dock-toggle:focus-visible {
  outline: 2px solid var(--color-accent);
  outline-offset: 2px;
}

.dock-summary {
  height: 100%;
  align-content: center;
  padding-inline: calc(var(--spacing) * 6) calc(var(--spacing) * 14);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--text-sm);
}

@media (prefers-reduced-motion: reduce) {
  .dock-track :deep(.dock-primary), .dock-toggle { transform: none !important; }
}
</style>

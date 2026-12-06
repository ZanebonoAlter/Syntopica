<script setup lang="ts">
import { computed, onMounted, useId } from 'vue'
import { Icon } from '@iconify/vue'
import type { HomeMapDataKey, HomeMapSnapshot } from '~/api'
import AppButton from '~/components/ui/AppButton.vue'
import { isLaggingAnchor, tierLabel } from '~/features/tags/components/console/boardRadarHelpers'
import { HOME_STATION_MARK, nextStep, reportsOnLatest, type HomeMapDerivation, type NextStep, type StageAlert } from '../composables/deriveHomeMap'
import HomeDockArticles from './HomeDockArticles.vue'
import HomeDockBoards from './HomeDockBoards.vue'
import HomeDockNextStep from './HomeDockNextStep.vue'
import HomeDockReport from './HomeDockReport.vue'
import HomeDockTagging from './HomeDockTagging.vue'
import { count } from './homeStationSummary'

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
  'open-queue': []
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

const hasStageData = computed(() => {
  if (props.snapshotFailed) return false
  const s = props.snapshot
  return s.feeds?.total === 0 || !!(s.articles || s.ingestStats || s.tagQueue || s.boards || s.overview || s.todayReports)
})
const reportReadFailed = computed(() => (
  (props.snapshot.overview === null && props.errors.overview !== undefined)
  || (props.snapshot.todayReports === null && props.errors.todayReports !== undefined)
))
const step = computed(() => hasStageData.value && !reportReadFailed.value ? props.derived.nextStep : nextStep(null))
const loadingStep = computed(() => props.loading && !reportReadFailed.value && step.value.kind === 'retry')
const highlighted = computed(() => {
  if (step.value.kind === 'retry') return null
  if (props.snapshot.feeds?.total === 0) return 1
  return props.derived.stageAlerts.find(stage => stage.level !== 'normal')?.stage ?? null
})
function highlight(stage: StageAlert) {
  return highlighted.value === stage.stage ? (stage.level === 'halted' ? 'halted' : 'attention') : undefined
}

const hotspots = computed(() => {
  const overview = props.snapshot.overview
  if (!overview || overview.boards.some(row => row.dataUnavailable)) return null
  return overview.boards.filter(row => !isLaggingAnchor(row.anchorDate, overview.date) && tierLabel(row.attention) === '热点').length
})

const summary = computed(() => {
  const s = props.snapshot
  const latest = reportsOnLatest(s)
  return [
    loadingStep.value ? '正在读取态势' : step.value.reason,
    s.ingestStats ? `今日入库 ${count(s.ingestStats.total)}` : null,
    hotspots.value ? `${count(hotspots.value)} 个板块值得关注` : null,
    latest ? `日报 ${count(latest.boardsWithReport)}/${count(latest.boardsTotal)}` : null,
  ].filter(Boolean).join(' · ')
})
</script>

<template>
  <section class="foreground-dock" :class="{ 'is-collapsed': collapsed }" aria-label="首页流程">
    <div v-show="!collapsed" :id="contentId" class="dock-track" role="region" aria-label="四阶段流程">
      <ol class="dock-stages">
        <li
          v-for="stage in derived.stageAlerts" :key="stage.stage" class="dock-stage"
          :data-stage="stage.stage" :data-highlight="highlight(stage)"
          :data-alert="stage.level === 'normal' ? highlight(stage) : stage.level"
        >
          <h2 class="dock-stage-title">
            <span><span aria-hidden="true">{{ HOME_STATION_MARK[stage.stage] }}</span> {{ stage.name }}</span>
            <span v-if="stage.stage !== 4" class="dock-connector" aria-hidden="true" />
          </h2>
          <HomeDockArticles
            v-if="stage.stage === 1" :snapshot="snapshot" :loading="loading"
            :failed="snapshotFailed || !!(errors.articles || errors.ingestStats)"
            @retry="emit('retry')" @open-reading="emit('open-reading')" @manage-feeds="emit('manage-feeds')"
          />
          <HomeDockTagging
            v-else-if="stage.stage === 2" :snapshot="snapshot" :loading="loading" :failed="!hasStageData"
            :derived="derived" @retry="emit('retry')" @open-queue="emit('open-queue')"
          />
          <HomeDockBoards
            v-else-if="stage.stage === 3" :snapshot="snapshot" :loading="loading"
            :hotspots="hotspots" :failed="snapshotFailed || !!(errors.boards || errors.overview)"
            @retry="emit('retry')" @open-boards="emit('open-boards')"
          />
          <HomeDockReport
            v-else :snapshot="snapshot" :loading="loading"
            :failed="snapshotFailed || !!(errors.overview || errors.todayReports)"
            @open-report="emit('open-report')" @open-boards="emit('open-boards')"
          />
        </li>
      </ol>
      <HomeDockNextStep :step="step" :loading="loadingStep" @action="emit('action', $event)" />
    </div>
    <p v-if="collapsed" class="dock-summary">{{ summary }}</p>
    <AppButton
      class="dock-toggle size-8" size="sm" variant="ghost" :aria-expanded="!collapsed"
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
  padding: calc(var(--spacing) * 4) calc(var(--spacing) * 5) calc(var(--spacing) * 3);
  border-inline-end: 1px solid var(--color-border-medium);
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
}

.dock-stage[data-alert='halted'] {
  --dock-rule: var(--color-error);
  --dock-heading: var(--color-error-text);
}

.dock-stage[data-highlight='attention'] { background: var(--color-warning-subtle); }
.dock-stage[data-highlight='halted'] { background: var(--color-error-subtle); }

.dock-stage-title {
  display: flex;
  align-items: center;
  gap: calc(var(--spacing) * 3);
  margin: 0 0 calc(var(--spacing) * 1);
  color: var(--dock-heading, var(--color-text-secondary));
  font-family: var(--font-serif);
  font-size: var(--text-lg);
  font-weight: var(--font-weight-bold);
}

.dock-connector {
  position: relative;
  flex: 1;
  margin-inline-end: calc(var(--spacing) * -3);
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

.dock-track :deep(.dock-metrics), .dock-track :deep(.dock-reason) {
  font-family: var(--font-serif);
  font-size: var(--text-base);
  font-weight: var(--font-weight-semibold);
  line-height: var(--text-base--line-height);
}

.dock-track :deep(.dock-note) {
  margin-block-start: calc(var(--spacing) * 1);
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
  line-height: var(--text-sm--line-height);
}

.dock-track :deep(.dock-next) {
  border-block-start: 2px solid var(--dock-next-rule, var(--color-border-strong));
  border-inline-end: 0;
  background: var(--color-bg-elevated);
}

.foreground-dock:has([data-highlight='attention']) { --dock-next-rule: var(--color-warning); }
.foreground-dock:has([data-highlight='halted']) { --dock-next-rule: var(--color-error); }

.dock-track :deep(.dock-next-label) {
  padding-inline-end: calc(var(--spacing) * 9);
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
  font-weight: var(--font-weight-semibold);
}

.dock-track :deep(.dock-reason) {
  margin-block-start: calc(var(--spacing) * 2);
  font-size: var(--text-xl);
  line-height: var(--text-xl--line-height);
}

.dock-track :deep(.dock-secondary), .dock-track :deep(.dock-primary) {
  transition: border-color var(--duration-fast), opacity var(--duration-fast);
}

.dock-track :deep(.dock-secondary) {
  align-self: flex-start;
  margin-block-start: calc(var(--spacing) * 2);
  padding-inline: 0;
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
  z-index: 2;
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

<script setup lang="ts">
import { computed } from 'vue'
import type { HomeMapSnapshot } from '~/api'
import AppButton from '~/components/ui/AppButton.vue'
import AppSkeleton from '~/components/ui/AppSkeleton.vue'
import {
  dailyReportTodayLabel, dailyReportTodayView, type DailyTodayState, type LatestReportCoverage,
  type StageLevel, type StationAlert,
} from '../composables/deriveHomeMap'
import HomeDotMatrix from './HomeDotMatrix.vue'
import HomeStepBar from './HomeStepBar.vue'
import { count } from './homeStationSummary'

const props = defineProps<{
  snapshot: HomeMapSnapshot
  level: StageLevel
  loading: boolean
  empty: boolean
  latest: LatestReportCoverage | null
  alert?: StationAlert
}>()
const emit = defineEmits<{ 'open-report': []; 'open-boards': []; navigate: [path: string] }>()

const today = computed(() => dailyReportTodayView(props.snapshot))
const halt = computed(() => props.alert?.station === 8 && props.alert.level === 'halted' ? props.alert : undefined)
const verdict = computed(() => {
  if (props.loading) return ''
  if (halt.value) return halt.value.message
  if (props.empty) return '有版块、有日报后这里显示进度'
  if (props.level === 'unknown') return ''
  return dailyReportTodayLabel(props.snapshot)
})
const schedule = computed(() => props.snapshot.dailyReportScheduler)
const now = computed(() => props.snapshot.now?.match(/T(\d{2}:\d{2})/)?.[1])
const scheduleMeta = computed(() => {
  const time = schedule.value?.scheduleTime
  const deadline = schedule.value?.scheduleDeadline
  if (!time && !deadline) return null
  return `日报调度 · ${[time, deadline && `兜底 ${deadline}`].filter(Boolean).join(' / ')}`
})
const coverage = computed(() => {
  const latest = props.latest
  return latest ? `${count(latest.boardsWithReport)} / ${count(latest.boardsTotal)} 板有报` : ''
})

function stepState(state: DailyTodayState) {
  switch (state) {
    case 'waiting-queue': return 'waiting'
    case 'empty-run': return 'out'
    case 'out':
    case 'generating':
    case 'overdue':
    case 'failed': return state
    default: return 'before'
  }
}
</script>

<template>
  <p class="dock-verdict">{{ verdict }}</p>
  <div class="dock-visual report-visual">
    <AppSkeleton v-if="loading" variant="rect" height="100%" aria-hidden="true" />
    <template v-else-if="!empty">
      <div class="dock-visual-split report-main">
        <div v-if="today.state !== 'unknown'">
          <div class="dock-big-number">{{ today.headline }}</div>
          <div v-if="today.detail" class="dock-visual-label">
            {{ today.state === 'not-due' ? '出报 · ' : '' }}{{ today.detail }}
          </div>
        </div>
        <HomeDotMatrix
          v-if="latest" :total="latest.boardsTotal" :filled="latest.boardsWithReport" variant="coverage"
          :label="coverage" :caption="`${coverage} · 最近 ${latest.date.slice(5).replace('-', '/')}`"
        />
      </div>
      <HomeStepBar
        v-if="today.state !== 'unknown' && schedule" :now="now" :schedule-time="schedule.scheduleTime"
        :schedule-deadline="schedule.scheduleDeadline" :state="stepState(today.state)"
      />
    </template>
  </div>
  <div class="dock-meta">
    <span v-if="!loading && !empty && scheduleMeta" class="meta-secondary">{{ scheduleMeta }}</span>
  </div>
  <div class="dock-stage-action">
    <template v-if="!loading && !empty">
      <AppButton v-if="halt" class="dock-secondary" size="sm" variant="ghost" @click="emit('navigate', halt.actionPath)">
        {{ halt.action === 'view_schedulers' ? '看调度器' : '处理日报' }}
      </AppButton>
      <AppButton
        v-else-if="latest || (level !== 'unknown' && today.state === 'out')"
        class="dock-secondary" size="sm" variant="ghost" @click="emit('open-report')"
      >
        {{ level !== 'unknown' && today.state === 'out' ? '读日报' : '读最近一期' }}
      </AppButton>
      <AppButton v-else-if="level !== 'unknown'" class="dock-secondary" size="sm" variant="ghost" @click="emit('open-boards')">
        进叙事工坊
      </AppButton>
    </template>
  </div>
</template>

<style scoped>
.report-visual {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}
.report-main { flex: 1; }
</style>

<script setup lang="ts">
import { computed } from 'vue'
import type { HomeMapSnapshot } from '~/api'
import { dailyReportTodayView, dockReportCoverage, reportsOnLatest, type DailyTodayState } from '../composables/deriveHomeMap'
import HomeStepBar from './HomeStepBar.vue'

const props = defineProps<{ snapshot: HomeMapSnapshot; aiMissing: boolean }>()
const today = computed(() => dailyReportTodayView(props.snapshot))
const schedule = computed(() => {
  const now = props.snapshot.now?.match(/T(\d{2}:\d{2})/)?.[1]
  const due = props.snapshot.dailyReportScheduler?.scheduleTime
  const fallback = props.snapshot.dailyReportScheduler?.scheduleDeadline
  return now && due && fallback ? { now, due, fallback } : null
})
const latest = computed(() => {
  const report = reportsOnLatest(props.snapshot)
  return report ? { date: report.date, boards: report.boardsWithReport } : null
})
const statusLabel: Record<DailyTodayState, string | null> = {
  'not-due': '未到点', 'waiting-queue': '待出报', generating: '成稿中', out: '已出报',
  'empty-run': '0 板成稿', failed: '跑失败', overdue: '没出报', stopped: '定时没开', unknown: null,
}
const current = computed(() => {
  const { state, detail } = today.value
  const status = statusLabel[state]
  if (!status) return null
  if (state === 'out' && props.snapshot.todayReports) {
    const boards = new Set(props.snapshot.todayReports.reports.map(report => report.boardId))
    return `今天 ${status} ${boards.size} 板`
  }
  return `今天 ${status}${state === 'waiting-queue' && detail ? ` · ${detail}` : ''}`
})
</script>

<template>
  <HomeStepBar
    v-if="schedule || latest || current"
    :schedule="schedule" :latest="latest" :current="current"
    :state="today.state" :description="today.sentence" :coverage="dockReportCoverage(snapshot)" :ai-missing="aiMissing"
  />
</template>

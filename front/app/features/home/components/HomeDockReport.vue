<script setup lang="ts">
import { computed } from 'vue'
import type { HomeMapSnapshot } from '~/api'
import AppButton from '~/components/ui/AppButton.vue'
import AppSkeleton from '~/components/ui/AppSkeleton.vue'
import { dailyReportTodayState, reportsOnLatest } from '../composables/deriveHomeMap'
import { count } from './homeStationSummary'

const props = defineProps<{ snapshot: HomeMapSnapshot; loading: boolean; failed: boolean }>()
const emit = defineEmits<{ 'open-report': []; 'open-boards': [] }>()

const latest = computed(() => reportsOnLatest(props.snapshot))
const today = computed(() => dailyReportTodayState(props.snapshot))
const neverReported = computed(() => !!props.snapshot.overview && !latest.value && today.value !== 'out')
const unavailable = computed(() => !latest.value && !neverReported.value && !today.value)
const todayLabel = computed(() => {
  if (today.value === 'out') return '今天已出报'
  if (today.value === 'generating') return '正在生成日报'
  if (today.value === 'notOut') return `今天未出报（${props.snapshot.dailyReportScheduler?.scheduleTime || '21:00'} 生成）`
  return null
})
</script>

<template>
  <template v-if="unavailable && loading">
    <p class="dock-note">正在读取日报状态</p>
    <AppSkeleton class="mt-2 h-4 w-24" aria-hidden="true" />
  </template>
  <template v-else-if="unavailable">
    <p class="dock-metrics">{{ failed ? '读取失败' : '拿不到日报状态' }}</p>
  </template>
  <template v-else>
    <div>
      <p v-if="neverReported" class="dock-metrics">还没有成过稿</p>
      <p v-else-if="latest" class="dock-metrics">
        最近一期 {{ latest.date.slice(5) }} · {{ count(latest.boardsWithReport) }}/{{ count(latest.boardsTotal) }} 板有报
      </p>
      <p v-if="todayLabel && !neverReported" class="dock-note">{{ todayLabel }}</p>
    </div>
    <AppButton v-if="neverReported" class="dock-secondary" size="sm" variant="ghost" @click="emit('open-boards')">
        去生成
      </AppButton>
      <AppButton v-else class="dock-secondary" size="sm" variant="ghost" @click="emit('open-report')">
        {{ latest && today === 'notOut' ? '读最近一期' : '读日报' }}
      </AppButton>
  </template>
</template>

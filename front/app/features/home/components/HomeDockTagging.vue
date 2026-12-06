<script setup lang="ts">
import { computed } from 'vue'
import type { HomeMapSnapshot } from '~/api'
import AppButton from '~/components/ui/AppButton.vue'
import AppSkeleton from '~/components/ui/AppSkeleton.vue'
import type { HomeMapDerivation } from '../composables/deriveHomeMap'
import { count } from './homeStationSummary'

const props = defineProps<{ snapshot: HomeMapSnapshot; loading: boolean; failed: boolean; derived: HomeMapDerivation }>()
const emit = defineEmits<{ retry: []; 'open-queue': [] }>()

const queue = computed(() => props.snapshot.tagQueue)
const unavailable = computed(() => !queue.value)
const status = computed(() => {
  if (props.derived.halted) return props.snapshot.analysisPaused ? '分析已暂停' : '分析引擎不可达'
  if (props.derived.alerts.some(a => a.kind === 'tag_failed')) return '有打标任务失败'
  if (props.derived.alerts.some(a => a.kind === 'tag_backlog')) return '打标队列积压'
  if (props.snapshot.embeddingQueue === null) return '拿不到向量队列'
  return null
})
</script>

<template>
  <template v-if="unavailable && loading">
    <p class="dock-note">正在读取队列</p>
    <AppSkeleton class="mt-2 h-4 w-24" aria-hidden="true" />
  </template>
  <template v-else-if="unavailable">
    <p class="dock-metrics">{{ failed ? '读取失败' : '拿不到队列' }}</p>
  </template>
  <template v-else>
    <div>
      <p v-if="queue" class="dock-metrics">排队 {{ count(queue.pending) }} · 今日完成 {{ count(queue.completedToday) }}</p>
      <p v-if="status" class="dock-note">{{ status }}</p>
    </div>
    <AppButton class="dock-secondary" size="sm" variant="ghost" @click="emit('open-queue')">
        看队列
      </AppButton>
  </template>
</template>

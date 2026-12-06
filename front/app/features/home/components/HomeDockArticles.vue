<script setup lang="ts">
import { computed } from 'vue'
import type { HomeMapSnapshot } from '~/api'
import AppButton from '~/components/ui/AppButton.vue'
import AppSkeleton from '~/components/ui/AppSkeleton.vue'
import { count } from './homeStationSummary'

const props = defineProps<{ snapshot: HomeMapSnapshot; loading: boolean; failed: boolean }>()
const emit = defineEmits<{ retry: []; 'open-reading': []; 'manage-feeds': [] }>()

const ingest = computed(() => props.snapshot.ingestStats?.total)
const unread = computed(() => props.snapshot.articles?.unread)
const empty = computed(() => !ingest.value && (props.snapshot.feeds?.total === 0 || props.snapshot.articles?.unarchived === 0))
const metrics = computed(() => [
  ingest.value == null ? null : `今日入库 ${count(ingest.value)} 篇`,
  unread.value == null ? null : `未读 ${count(unread.value)}`,
].filter(Boolean).join(' · '))
const status = computed(() => {
  if (props.snapshot.feeds?.errors) return '订阅源抓取报错'
  if (props.snapshot.contentCompletion?.failed) return '有正文补全失败'
  if (empty.value && props.snapshot.feeds?.total) return '等首批文章'
  return null
})
const unavailable = computed(() => !empty.value && !metrics.value)
</script>

<template>
  <template v-if="unavailable && loading">
    <p class="dock-note">正在读取入库</p>
    <AppSkeleton class="mt-2 h-4 w-24" aria-hidden="true" />
  </template>
  <template v-else-if="unavailable">
    <p class="dock-metrics">{{ failed ? '读取失败' : '拿不到入库状态' }}</p>
  </template>
  <template v-else>
    <div>
      <p v-if="empty" class="dock-metrics">还没有文章</p>
      <p v-else-if="metrics" class="dock-metrics">{{ metrics }}</p>
      <p v-if="status" class="dock-note">{{ status }}</p>
    </div>
    <AppButton v-if="empty" class="dock-secondary" size="sm" variant="ghost" @click="emit('manage-feeds')">
        去添加订阅源
      </AppButton>
      <AppButton v-else class="dock-secondary" size="sm" variant="ghost" @click="emit('open-reading')">
        读文章
      </AppButton>
  </template>
</template>

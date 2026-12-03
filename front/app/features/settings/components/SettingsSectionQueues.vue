<script setup lang="ts">
import { ref } from 'vue'
import AppSegmentedControl from '~/components/ui/AppSegmentedControl.vue'
import EmbeddingQueuePanel from '~/features/ai/components/EmbeddingQueuePanel.vue'
import TagQueuePanel from '~/features/settings/components/TagQueuePanel.vue'

// 支持 ?queue=tag|embedding 预选（tag-queue-progress-chip 点击跳转直达标签队列）
const route = useRoute()
const initialQueue = route.query.queue === 'tag' ? 'tag' : 'embedding'
const activeQueue = ref<'embedding' | 'tag'>(initialQueue)
const queueItems = [
  { label: 'Embedding 队列', value: 'embedding' },
  { label: '标签队列', value: 'tag' },
]
</script>

<template>
  <div class="space-y-4">
    <AppSegmentedControl
      v-model="activeQueue"
      :items="queueItems"
      aria-label="队列切换"
    />

    <EmbeddingQueuePanel v-if="activeQueue === 'embedding'" />
    <TagQueuePanel v-else />
  </div>
</template>

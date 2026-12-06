<script setup lang="ts">
import { computed } from 'vue'
import type { HomeMapSnapshot } from '~/api'
import AppButton from '~/components/ui/AppButton.vue'
import AppSkeleton from '~/components/ui/AppSkeleton.vue'
import { activeBoards, count, percent } from './homeStationSummary'

const props = defineProps<{ snapshot: HomeMapSnapshot; loading: boolean; failed: boolean; hotspots: number | null }>()
const emit = defineEmits<{ retry: []; 'open-boards': [] }>()

const empty = computed(() => activeBoards(props.snapshot)?.length === 0)
const noHotspots = computed(() => props.hotspots === 0)
const rate = computed(() => {
  const totals = props.snapshot.boardHitStats?.items.reduce((acc, row) => ({
    articles: acc.articles + row.articles,
    inBoard: acc.inBoard + row.inBoard,
  }), { articles: 0, inBoard: 0 })
  return totals?.articles ? percent(totals.inBoard / totals.articles) : null
})
const unavailable = computed(() => !empty.value && props.hotspots === null && rate.value === null)
const label = computed(() => empty.value ? '去创建' : noHotspots.value ? '看全部板块' : '进叙事工坊')
</script>

<template>
  <template v-if="unavailable && loading">
    <p class="dock-note">正在读取板块</p>
    <AppSkeleton class="mt-2 h-4 w-24" aria-hidden="true" />
  </template>
  <template v-else-if="unavailable">
    <p class="dock-metrics">{{ failed ? '读取失败' : '拿不到板块状态' }}</p>
  </template>
  <template v-else>
    <p class="dock-metrics">
      <template v-if="empty">还没有版块</template>
      <template v-else>
        <template v-if="hotspots">{{ count(hotspots) }} 个板块值得关注</template>
        <template v-else-if="noHotspots">今天没有板块达到热点阈值</template>
        <template v-if="rate !== null">{{ hotspots !== null ? ' · ' : '' }}归板率 {{ rate }}</template>
      </template>
    </p>
    <AppButton class="dock-secondary" size="sm" variant="ghost" @click="emit('open-boards')">
        {{ label }}
      </AppButton>
  </template>
</template>

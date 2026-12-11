<script setup lang="ts">
import { computed } from 'vue'
import type { HomeMapSnapshot, RadarBoard } from '~/api'
import HomeBoardRanking from './HomeBoardRanking.vue'
import { activeBoards } from './homeStationSummary'

const props = withDefaults(defineProps<{
  snapshot: HomeMapSnapshot
  overviewBoards?: RadarBoard[]
}>(), { overviewBoards: () => [] })

const boards = computed(() => {
  const active = activeBoards(props.snapshot)
  const activeIds = active && new Set(active.map(board => board.id))
  const source = props.overviewBoards.length ? props.overviewBoards : (props.snapshot.overview?.boards ?? [])
  return activeIds ? source.filter(board => activeIds.has(board.boardId)) : source
})
</script>

<template>
  <HomeBoardRanking v-if="boards.length" :boards="boards" />
</template>

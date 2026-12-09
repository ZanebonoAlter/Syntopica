<script setup lang="ts">
import { computed } from 'vue'
import { HOME_AI_CAPABILITY, type HomeMapSnapshot } from '~/api'
import { aiConfigDestination, capabilityRoutes, capabilityState, isPipelineHalted } from '../composables/deriveHomeMap'
import HomeEngineCard from './HomeEngineCard.vue'

const props = defineProps<{
  snapshot: HomeMapSnapshot
  retrying: Record<'tag' | 'embedding', boolean>
}>()
const emit = defineEmits<{ retry: []; 'retry-queue': [kind: 'tag' | 'embedding']; navigate: [path: string] }>()

const engines = [
  { kind: 'tag', capability: HOME_AI_CAPABILITY.topicTagging },
  { kind: 'embedding', capability: HOME_AI_CAPABILITY.embedding },
] as const

const cards = computed(() => engines.map(({ kind, capability }) => {
  const snapshot = props.snapshot
  const queue = kind === 'tag' ? snapshot.tagQueue : snapshot.embeddingQueue
  const routes = capabilityRoutes(snapshot, capability)
  const status = capabilityState(snapshot, capability)
  const route = routes.find(item => item.reachable) ?? routes[0]
  const state = status === 'unconfigured' ? 'unconfigured'
    : status === 'unknown' || !queue ? 'missing'
      : status === 'unreachable' ? 'unreachable'
        : isPipelineHalted(snapshot) ? 'paused'
          : snapshot.feeds?.total === 0 ? 'waiting' : 'ready'
  return { kind, state, route, queue, configPath: aiConfigDestination(snapshot, capability) } as const
}))
</script>

<template>
  <div class="dock-engine-cards">
    <HomeEngineCard
      v-for="card in cards" :key="card.kind" :kind="card.kind" :state="card.state"
      :model="card.route?.primaryModel" :route="card.route?.routeName" :queue="card.queue" :retrying="retrying[card.kind]"
      @retry-queue="emit('retry-queue', card.kind)" @retry="emit('retry')" @configure="emit('navigate', card.configPath)"
    />
  </div>
</template>

<style scoped>
.dock-engine-cards {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  height: var(--dock-visual-height, 128px);
}
</style>

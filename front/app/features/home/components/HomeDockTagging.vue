<script setup lang="ts">
import { computed } from 'vue'
import { HOME_AI_CAPABILITY, type HomeMapSnapshot } from '~/api'
import AppButton from '~/components/ui/AppButton.vue'
import AppSkeleton from '~/components/ui/AppSkeleton.vue'
import {
  aiConfigDestination, capabilityRoutes, capabilityState,
  type StageNote, type StationAlert,
} from '../composables/deriveHomeMap'
import HomeEngineCard from './HomeEngineCard.vue'

const props = defineProps<{
  snapshot: HomeMapSnapshot
  loading: boolean
  empty: boolean
  alert?: StationAlert
  alerts: StationAlert[]
  notes: StageNote[]
}>()
const emit = defineEmits<{ retry: []; 'open-queue': [kind?: 'tag' | 'embedding']; navigate: [path: string] }>()

const engines = [
  { kind: 'tag', capability: HOME_AI_CAPABILITY.topicTagging, station: 3 },
  { kind: 'embedding', capability: HOME_AI_CAPABILITY.embedding, station: 4 },
] as const

const cards = computed(() => engines.map(({ kind, capability, station }) => {
  const snapshot = props.snapshot
  const queue = kind === 'tag' ? snapshot.tagQueue : snapshot.embeddingQueue
  const routes = capabilityRoutes(snapshot, capability)
  const capabilityStatus = capabilityState(snapshot, capability)
  const alert = props.alerts.find(item => item.station === station)
  const state: 'unconfigured' | 'missing' | 'unreachable' | 'paused' | 'waiting' | 'ready' = capabilityStatus === 'unconfigured' ? 'unconfigured'
    : capabilityStatus === 'unknown' || !queue ? 'missing'
      : capabilityStatus === 'unreachable' ? 'unreachable'
        : alert?.kind === 'analysis_paused' ? 'paused'
          : props.empty ? 'waiting' : 'ready'
  return {
    kind, state,
    model: (routes.find(route => route.reachable) ?? routes[0])?.primaryModel,
    queue,
    tone: alert?.level === 'attention' ? 'warning' as const : undefined,
    configPath: aiConfigDestination(snapshot, capability),
  }
}))

const noteParts = computed(() => props.notes.map((note) => {
  const match = note.message.match(/^(?:(\d+ 篇打标)|(\d+ 个)(标签)(向量))(终态)(失败)$/)
  return { note, match }
}))

const halt = computed(() => props.alert?.level === 'halted' ? props.alert : undefined)
const haltLabel = computed(() => {
  const alert = halt.value
  if (alert?.action !== 'configure_ai') return '看队列'
  return alert.kind.endsWith('_unconfigured') ? '去配 AI' : '去供应商'
})

function openHaltedAction(alert: StationAlert) {
  if (alert.action === 'view_queue') emit('open-queue', alert.queue)
  else emit('navigate', alert.actionPath)
}
</script>

<template>
  <p class="dock-verdict">{{ loading ? '' : empty ? '文章进来后才会排队打标' : alert?.message }}</p>
  <div class="dock-visual engine-cards">
    <template v-if="loading">
      <AppSkeleton v-for="engine in engines" :key="engine.kind" variant="rect" height="100%" aria-hidden="true" />
    </template>
    <HomeEngineCard
      v-for="card in loading ? [] : cards" :key="card.kind" :kind="card.kind" :state="card.state"
      :model="card.model" :pending="card.queue?.pending" :completed-today="card.queue?.completedToday" :tone="card.tone"
    >
      <template #action>
        <AppButton v-if="card.state === 'unconfigured'" size="sm" variant="secondary" @click="emit('navigate', card.configPath)">
          去配 AI
        </AppButton>
        <AppButton v-else-if="card.state === 'missing'" size="sm" variant="ghost" @click="emit('retry')">
          重试
        </AppButton>
      </template>
    </HomeEngineCard>
  </div>
  <div class="dock-meta">
    <template v-if="!loading && !empty">
      <span v-for="{ note, match } in noteParts" :key="note.kind" class="dock-meta-group">
        <span class="meta-queue-object"><template v-if="match">{{ match[1] || match[2] }}<span v-if="match[3]" class="meta-qualifier-label">{{ match[3] }}</span>{{ match[4] }}<span class="meta-qualifier-terminal">{{ match[5] }}</span>{{ match[6] }}</template><template v-else>{{ note.message }}</template></span>
        <AppButton
          class="meta-link" size="sm" variant="ghost" :aria-label="`${note.message} · 重试`"
          @click="emit('open-queue', note.kind === 'embedding_failed' ? 'embedding' : 'tag')"
        >
          重试
        </AppButton>
      </span>
    </template>
  </div>
  <div class="dock-stage-action">
    <template v-if="!loading && !empty">
      <AppButton v-if="halt" class="dock-secondary" size="sm" variant="ghost" @click="openHaltedAction(halt)">
        {{ haltLabel }}
      </AppButton>
      <AppButton v-else class="dock-secondary" size="sm" variant="ghost" @click="emit('open-queue', alert?.queue ?? 'tag')">
        看队列
      </AppButton>
    </template>
  </div>
</template>

<style scoped>
.engine-cards {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
</style>

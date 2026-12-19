<script setup lang="ts">
import { computed } from 'vue'
import type { AIModel } from '~/types'
import { routeConsequences, routeDescriptions, routeLabels, type RouteTier } from '../composables/useAIRoutes'
import type { useRouteHealth } from '../composables/useRouteHealth'
import CapabilitySwimlane, { type Binding } from './CapabilitySwimlane.vue'

const props = defineProps<{
  capability: string
  tier: RouteTier
  models: AIModel[]
  health: ReturnType<typeof useRouteHealth>
  fanout: Record<number, number>
  disabled: boolean
}>()
const chain = defineModel<Binding[]>({ required: true })
const summary = computed(() => props.health.rowHealth(props.capability, chain.value.length > 1))
const cards = computed(() => {
  const names = chain.value.map(item => item.model.name)
  return names.map((_, index) => props.health.cardHealth(props.capability, index, names))
})
</script>

<template>
  <article class="cap-detail" :data-tier="tier.key">
    <header>
      <h2>{{ routeLabels[capability] || capability }}</h2>
      <span>{{ tier.label }}</span>
      <span v-if="!chain.length" class="unbound">未配置</span>
      <span v-else-if="health.error.value">健康状态不可用</span>
      <span v-else-if="health.loaded.value" class="health" :data-level="summary.level">{{ summary.text }}</span>
    </header>
    <section v-if="routeDescriptions[capability]" class="description">
      <h3>供血对象</h3>
      <p>{{ routeDescriptions[capability] }}</p>
    </section>
    <section
      v-if="!chain.length && routeConsequences[capability]"
      class="consequence"
      :data-tone="tier.key === 'optional' ? 'neutral' : 'warning'"
    >
      <h3>未配置会怎样</h3>
      <ul>
        <li v-for="item in routeConsequences[capability]" :key="item">{{ item }}</li>
      </ul>
    </section>
    <CapabilitySwimlane
      v-model="chain"
      :capability="capability"
      :models="models"
      :health="cards"
      :fanout="fanout"
      :disabled="disabled"
    />
  </article>
</template>

<style scoped>
.cap-detail {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 24px;
  max-width: 980px;
  font-size: 14px;
  line-height: 1.65;
  color: var(--color-text-primary);
  overflow-wrap: anywhere;
}
header { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; color: var(--color-text-secondary); font-size: 12px; }
h2 { color: var(--color-text-primary); font-size: 17px; font-weight: 600; }
h3 { font-size: 12px; font-weight: 600; margin-bottom: 5px; }
.description h3 { color: var(--color-text-secondary); }
.health::before {
  content: "";
  display: inline-block;
  width: 7px;
  height: 7px;
  margin-inline-end: 6px;
  border-radius: 50%;
  background: var(--color-success);
}
.health[data-level="warn"]::before { background: var(--color-warning); }
.health[data-level="err"]::before { background: var(--color-error); }
.consequence { background: var(--color-bg-sunken); padding: 14px 16px; border-radius: 10px; }
.consequence ul { list-style: disc; padding-inline-start: 1.25em; }
.cap-detail:has(.unbound)[data-tier="required"] { --signal: var(--color-error-text); }
.cap-detail:has(.unbound)[data-tier="critical"] { --signal: var(--color-warning-text); }
.unbound { color: var(--signal, var(--color-text-secondary)); }
.consequence[data-tone="warning"] { color: var(--signal); background: var(--color-error-subtle); }
[data-tier="critical"] .consequence { background: var(--color-warning-subtle); }
</style>

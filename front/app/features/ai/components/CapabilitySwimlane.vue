<script setup lang="ts">
import { Icon } from '@iconify/vue'
import { computed, ref } from 'vue'
import AppButton from '~/components/ui/AppButton.vue'
import type { AIModel, AIRouteModelBinding, ThinkingLevel } from '~/types'
import type { CardHealth } from '../composables/useRouteHealth'
import ModelPoolStrip from './ModelPoolStrip.vue'
import ThinkingLevelSelect from './ThinkingLevelSelect.vue'

export type Binding = Pick<AIRouteModelBinding, 'model_id' | 'model' | 'vendor' | 'thinking_level'>

const props = defineProps<{
  capability: string
  models: AIModel[]
  disabled: boolean
  health: CardHealth[]
  fanout: Record<number, number>
}>()
const chain = defineModel<Binding[]>({ required: true })
const bound = computed(() => chain.value.map(item => item.model_id))
const poolDrag = ref<AIModel | null>(null)
const source = ref<number | null>(null)
const target = ref<number | null>(null)

function add(model: AIModel) {
  const kind = props.capability === 'embedding' ? 'embedding' : 'llm'
  if (props.disabled || !model.vendor || !model.usable || model.model_kind !== kind || bound.value.includes(model.id)) return
  chain.value = [...chain.value, { model_id: model.id, model, vendor: model.vendor, thinking_level: null }]
}

function move(from: number, to: number) {
  if (props.disabled || from === to || to < 0 || to >= chain.value.length) return
  const next = chain.value.slice()
  const [item] = next.splice(from, 1)
  if (!item) return
  next.splice(to, 0, item)
  chain.value = next
}

function setLevel(index: number, level: ThinkingLevel | null) {
  chain.value = chain.value.map((item, i) => i === index ? { ...item, thinking_level: level } : item)
}

function start(event: DragEvent, index: number) {
  event.dataTransfer?.setData('text/plain', String(index))
  source.value = index
}

function reset() {
  source.value = null
  target.value = null
  poolDrag.value = null
}

function drop() {
  if (poolDrag.value) add(poolDrag.value)
  else if (source.value !== null && target.value !== null) move(source.value, target.value)
  reset()
}
</script>

<template>
  <section
    class="chain"
    :class="{ receiving: poolDrag }"
    @dragover.prevent
    @drop.prevent="drop"
  >
    <header>
      <h3>降级链</h3>
      <ModelPoolStrip
        :capability="capability"
        :models="models"
        :bound="bound"
        :disabled="disabled"
        @pick="add"
        @drag="poolDrag = $event"
      />
    </header>
    <p v-if="!chain.length" class="empty">未配置</p>
    <ol v-else aria-label="降级顺序">
      <li
        v-for="({ model, model_id, vendor, thinking_level }, index) in chain"
        :key="model_id"
        :class="{ over: target === index, failed: health[index]?.fail }"
        :draggable="!disabled"
        @dragstart="start($event, index)"
        @dragover.prevent="source !== null && (target = index)"
        @dragend="reset"
      >
        <span class="rank">
          <Icon icon="mdi:drag-vertical" aria-hidden="true" />
          {{ index + 1 }}
        </span>
        <div class="identity" :title="fanout[model_id] ? `另承载 ${fanout[model_id]} 个能力` : '未承载其他能力'">
          <span class="model">{{ model.name }}</span>
          <span class="vendor">{{ vendor.name }}</span>
          <span v-if="health[index]?.fail" class="failure" :title="health[index]?.lastErr ?? undefined">
            24h 失败 {{ health[index]?.fail }}
          </span>
          <span v-if="health[index]?.takeover" class="takeover">接管 {{ health[index]?.takeover }}</span>
        </div>
        <div class="controls">
          <ThinkingLevelSelect
            v-if="capability !== 'embedding'"
            :model-value="thinking_level"
            :model-default="model.thinking_level"
            :supports-xhigh-max="model.supports_xhigh_max"
            :disabled="disabled"
            @update:model-value="setLevel(index, $event)"
          />
          <AppButton
            variant="ghost" size="sm" icon-only aria-label="上移"
            :disabled="disabled || !index" @click="move(index, index - 1)"
          >
            <Icon icon="mdi:arrow-up" />
          </AppButton>
          <AppButton
            variant="ghost" size="sm" icon-only aria-label="下移"
            :disabled="disabled || index === chain.length - 1" @click="move(index, index + 1)"
          >
            <Icon icon="mdi:arrow-down" />
          </AppButton>
          <AppButton
            variant="ghost" size="sm" icon-only aria-label="移除"
            :disabled="disabled" @click="chain = chain.filter(item => item.model_id !== model_id)"
          >
            <Icon icon="mdi:close" />
          </AppButton>
        </div>
      </li>
    </ol>
  </section>
</template>

<style scoped>
.chain { container: chain / inline-size; }
header { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 12px; }
h3 { font-size: 14px; font-weight: 600; }
.empty { padding-block: 16px; text-align: center; color: var(--color-text-secondary); }
ol { border: 1px solid var(--color-border-subtle); border-radius: 12px; background: var(--color-bg-elevated); }
li {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  padding: 12px;
  gap: 12px;
  font-size: 14px;
}
li + li { border-top: 1px solid var(--color-border-subtle); }
.rank, .controls { display: flex; align-items: center; gap: 4px; }
.rank { color: var(--color-text-secondary); cursor: grab; font-variant-numeric: tabular-nums; }
.rank svg { font-size: 20px; }
.identity { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 12px; overflow-wrap: anywhere; }
.model { font-weight: 500; }
.vendor, .failure, .takeover { font-size: 12px; color: var(--color-text-secondary); }
.failed { box-shadow: inset 2px 0 var(--color-error); }
.failure { color: var(--color-error-text); }
.takeover { color: var(--color-warning-text); }
.controls { flex-wrap: wrap; }
.controls :deep([aria-label="上移"]),
.controls :deep([aria-label="下移"]),
.controls :deep([aria-label="移除"]) { width: 32px; height: 32px; font-size: 17px; }
.controls :deep([aria-label="移除"]:hover) { color: var(--color-error-text); }
.over, .receiving { background: var(--color-accent-subtle); }
@container chain (width < 500px) {
  li { grid-template-columns: auto minmax(0, 1fr); gap: 8px; padding: 10px; }
  .controls { grid-column: 2; }
}
</style>

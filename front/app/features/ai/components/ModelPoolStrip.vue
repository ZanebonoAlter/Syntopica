<script setup lang="ts">
import { Icon } from '@iconify/vue'
import { computed, ref } from 'vue'
import AppButton from '~/components/ui/AppButton.vue'
import type { AIModel } from '~/types'
import RouteModelPopover from './RouteModelPopover.vue'

const props = defineProps<{
  capability: string
  models: AIModel[]
  bound: number[]
  disabled: boolean
}>()
const emit = defineEmits<{
  pick: [model: AIModel]
  drag: [model: AIModel | null]
}>()

const dragging = ref(false)
const groups = computed(() => {
  const kind = props.capability === 'embedding' ? 'embedding' : 'llm'
  const vendors = new Map<number, { name: string, items: { model: AIModel, reason: string }[] }>()
  for (const model of props.models) {
    if (!model.vendor) continue
    const reason = props.bound.includes(model.id) ? '已在链中' : model.model_kind !== kind ? '不收该类型' : ''
    const group = vendors.get(model.vendor_id) ?? { name: model.vendor.name, items: [] }
    group.items.push({ model, reason })
    vendors.set(model.vendor_id, group)
  }
  return vendors
})

function start(event: DragEvent, model: AIModel) {
  event.dataTransfer?.setData('text/plain', model.name)
  dragging.value = true
  emit('drag', model)
}

function end(close: () => void) {
  dragging.value = false
  emit('drag', null)
  close()
}
</script>

<template>
  <RouteModelPopover label="添加模型" :disabled="disabled" :dragging="dragging">
    <template #trigger>
      <Icon icon="mdi:plus" aria-hidden="true" />添加模型
    </template>
    <template #default="{ close }">
      <p v-if="!groups.size" class="p-3 text-sm">暂无可用模型，请先在「AI 模型」中启用模型。</p>
      <section v-for="[vendorId, group] in groups" :key="vendorId" class="vendor">
        <h4>{{ group.name }}</h4>
        <AppButton
          v-for="{ model, reason } in group.items"
          :key="model.id"
          variant="ghost"
          size="sm"
          class="candidate"
          :data-model="model.id"
          :disabled="disabled || !!reason"
          :draggable="!disabled && !reason"
          @click="emit('pick', model); close()"
          @dragstart="start($event, model)"
          @dragend="end(close)"
        >
          <span>{{ model.name }}</span>
          <small v-if="reason">{{ reason }}</small>
        </AppButton>
      </section>
    </template>
  </RouteModelPopover>
</template>

<style scoped>
.vendor { width: min(310px, 80vw); max-width: 100%; overflow-wrap: anywhere; }
.vendor + .vendor { border-top: 1px solid var(--color-border-subtle); margin-top: 4px; }
.vendor h4 { padding: 8px 10px 4px; color: var(--color-text-secondary); font-size: 12px; }
.candidate { width: 100%; justify-content: space-between; gap: 8px; padding: 9px 10px; }
.candidate span { min-width: 0; white-space: normal; text-align: start; }
.candidate small { flex: none; font-size: 12px; }
.candidate:disabled { color: var(--color-text-secondary); opacity: 1; }
</style>

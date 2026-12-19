<script setup lang="ts">
/**
 * 思考档下拉（ai-provider-model-overhaul 4.3 交付 1，specs/ai-thinking-levels）。
 * 空值=继承模型默认档（选项文案带模型默认档中文，未配置回退全局默认 medium）；
 * 模型未声明 supports_xhigh_max 时不暴露 xhigh/max 两档（可用性钳制）。
 * 选中非继承档时 emit('override')，触发按钮显示当前覆盖档。
 */
import { Icon } from '@iconify/vue'
import AppButton from '~/components/ui/AppButton.vue'
import RouteModelPopover from './RouteModelPopover.vue'
import { computed } from 'vue'
import type { ThinkingLevel } from '~/types'

const ALL_LEVELS: ThinkingLevel[] = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']
const LEVEL_LABELS: Record<ThinkingLevel, string> = {
  off: '关闭',
  minimal: '微',
  low: '低',
  medium: '中',
  high: '高',
  xhigh: '超高',
  max: '极',
}

const props = withDefaults(defineProps<{
  modelValue: ThinkingLevel | null
  /** 该模型默认档（继承项显示「模型默认 N」；null 回退全局默认 medium） */
  modelDefault?: ThinkingLevel | null
  /** 模型未声明支持 xhigh/max 时下拉不出现这两档（spec 钳制） */
  supportsXhighMax?: boolean
  disabled?: boolean
}>(), {
  modelDefault: null,
  supportsXhighMax: true,
  disabled: false,
})

const emit = defineEmits<{
  'update:modelValue': [value: ThinkingLevel | null]
  /** 选中非继承档时触发（父层显示「覆盖」徽章用） */
  override: [value: ThinkingLevel]
}>()

const levels = computed<ThinkingLevel[]>(() =>
  props.supportsXhighMax ? ALL_LEVELS : ALL_LEVELS.filter(lv => lv !== 'xhigh' && lv !== 'max'),
)

const inheritLabel = computed(() => `继承（模型默认 ${LEVEL_LABELS[props.modelDefault ?? 'medium']}）`)

const items = computed(() => [
  { value: 'inherit', label: inheritLabel.value },
  ...levels.value.map(lv => ({ value: lv, label: LEVEL_LABELS[lv] })),
])

function onChange(raw: string) {
  const value = raw === 'inherit' ? null : raw as ThinkingLevel
  emit('update:modelValue', value)
  if (value !== null) emit('override', value)
}
</script>

<template>
  <RouteModelPopover label="思考档（留空继承模型默认档）" :disabled="disabled">
    <template #trigger>
      <span class="thinking-label">思考档</span>
      <span class="thinking-short">思考：</span>
      <span :class="{ override: modelValue }">{{ modelValue ? LEVEL_LABELS[modelValue] : '继承' }}</span>
      <Icon icon="mdi:chevron-down" aria-hidden="true" />
    </template>
    <template #default="{ close }">
      <AppButton
        v-for="item in items"
        :key="item.value"
        variant="ghost"
        size="sm"
        class="level"
        :disabled="disabled"
        :data-level="item.value"
        :aria-pressed="item.value === (modelValue ?? 'inherit')"
        @click="onChange(item.value); close()"
      >
        {{ item.label }}
      </AppButton>
    </template>
  </RouteModelPopover>
</template>

<style scoped>
.thinking-short { display: none; }
@container chain (width < 500px) {
  .thinking-label { display: none; }
  .thinking-short { display: inline; }
}
.level { display: flex; width: 100%; justify-content: flex-start; padding: 8px 12px; }
.level[aria-pressed="true"] { background: var(--color-accent-subtle); }
.override, .level[aria-pressed="true"] { color: var(--color-accent-hover); font-weight: 600; }
</style>

<script setup lang="ts">
import { computed, useSlots } from 'vue'
import { Z_INDEX } from '~/components/ui/layout-contract'

interface Props {
  content?: string
  open?: boolean
  disabled?: boolean
  placement?: 'top' | 'bottom' | 'left' | 'right'
  delay?: number
  multiline?: boolean
  /** `surface` = 纸色浮层（给自绘卡片，配合 `#content` 插槽）；默认深色 tooltip。 */
  tone?: 'tooltip' | 'surface'
}

const props = withDefaults(defineProps<Props>(), {
  content: '',
  open: undefined,
  disabled: false,
  // 保留未指定方向时 Nuxt UI 原有的向下弹出行为。
  placement: 'bottom',
  delay: 400,
  multiline: false,
  tone: 'tooltip',
})

const emit = defineEmits<{ 'update:open': [open: boolean] }>()
const slots = useSlots()
// 有自绘内容插槽时忽略纯文本 content / multiline。
const hasSlot = computed(() => Boolean(slots.content))
const textOnly = computed(() => !hasSlot.value)

// Nuxt UI 将 content 原样转发给 Reka TooltipContent；style 未写入其 d.ts。
const tooltipContent = computed(() => ({
  side: props.placement,
  sideOffset: 8,
  style: { zIndex: Z_INDEX.toast },
}))
const contentUi = computed(() => [
  'h-auto',
  props.tone === 'surface'
    ? 'max-w-[300px] rounded-xl bg-(--color-bg-elevated) text-(--color-text-primary) ring-1 ring-(--color-border-subtle) shadow-(--shadow-medium)'
    : `max-w-[280px] ${props.multiline ? 'whitespace-pre-line break-words' : 'truncate'} rounded-md bg-(--color-tooltip-bg) px-2.5 py-1.5 text-[13px] text-(--color-tooltip-text) shadow-lg ring-1 ring-white/10`,
])
</script>

<template>
  <UTooltip
    :open="open"
    :text="textOnly && !multiline ? content : undefined"
    :disabled="disabled || (textOnly && !content)"
    :delay-duration="delay"
    :content="tooltipContent"
    :ui="{ content: contentUi.join(' ') }"
    @update:open="emit('update:open', $event)"
  >
    <slot />
    <template v-if="hasSlot || multiline" #content>
      <!-- text prop 会被 Nuxt UI 内层 data-slot="text" 的 truncate 压成单行；多行 / 自绘内容走 content 插槽 -->
      <slot name="content">
        <span class="block whitespace-pre-line break-words">{{ content }}</span>
      </slot>
    </template>
  </UTooltip>
</template>

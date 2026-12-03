<script setup lang="ts">
import { Z_INDEX } from '~/components/ui/layout-contract'

interface Props {
  content?: string
  disabled?: boolean
  placement?: 'top' | 'bottom' | 'left' | 'right'
  delay?: number
}

withDefaults(defineProps<Props>(), {
  content: '',
  disabled: false,
  placement: 'top',
  delay: 400,
})

// Nuxt UI 将 content 原样转发给 Reka TooltipContent；style 未写入其 d.ts。
const tooltipContent = { sideOffset: 8, style: { zIndex: Z_INDEX.toast } }
</script>

<template>
  <UTooltip
    :text="content"
    :disabled="disabled || !content"
    :placement="placement"
    :delay-duration="delay"
    :content="tooltipContent"
    :ui="{ content: 'max-w-[280px] truncate rounded-md bg-(--color-tooltip-bg) px-2.5 py-1.5 text-[13px] text-(--color-tooltip-text) shadow-lg ring-1 ring-white/10' }"
  >
    <slot />
  </UTooltip>
</template>

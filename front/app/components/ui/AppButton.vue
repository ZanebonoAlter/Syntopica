<script setup lang="ts">
import { computed } from 'vue'

interface Props {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger'
  size?: 'sm' | 'md' | 'lg'
  disabled?: boolean
  loading?: boolean
  iconOnly?: boolean
  type?: 'button' | 'submit' | 'reset'
}

const props = withDefaults(defineProps<Props>(), {
  variant: 'primary',
  size: 'md',
  disabled: false,
  loading: false,
  type: 'button',
})

/**
 * 自有 variant → 库的 (color, variant)。
 * 只透传 variant 名不够：库的 compoundVariants 按 color（默认 primary）上色，会把
 * ghost / secondary 染成主色（2026-12-03 实机抓到设置页顶栏图标按钮全红）。这里显式给
 * color，命中库自带的 neutral / error 配色，再由 main.css 的 `--ui-*` 映射接到语义 token。
 */
type LibColor = 'primary' | 'neutral' | 'error'
type LibVariant = 'solid' | 'outline' | 'ghost'

const LIB_VARIANT: Record<NonNullable<Props['variant']>, { color: LibColor, variant: LibVariant }> = {
  primary: { color: 'primary', variant: 'solid' },
  secondary: { color: 'neutral', variant: 'outline' },
  ghost: { color: 'neutral', variant: 'ghost' },
  danger: { color: 'error', variant: 'solid' },
}
const libStyle = computed(() => LIB_VARIANT[props.variant])

const PRESS_BACKGROUND = {
  primary: 'active:bg-primary/90',
  secondary: 'active:bg-[color-mix(in_srgb,var(--ui-bg-elevated),var(--ui-text)_12%)]',
  ghost: 'active:bg-[color-mix(in_srgb,var(--ui-bg-elevated),var(--ui-text)_12%)]',
  danger: 'active:bg-error/90',
} as const
</script>

<template>
  <UButton
    :type="type"
    :color="libStyle.color"
    :variant="libStyle.variant"
    :size="size"
    :disabled="disabled || loading"
    :loading="loading"
    :class="[PRESS_BACKGROUND[variant], variant !== 'ghost' && !iconOnly && 'active:scale-[.98]']"
  >
    <template #leading>
      <span
        v-if="loading"
        class="inline-block size-3.5 shrink-0 animate-spin rounded-full border-2 border-current border-r-transparent"
        aria-hidden="true"
      />
    </template>
    <template #default>
      <slot />
    </template>
  </UButton>
</template>

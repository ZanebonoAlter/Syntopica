<script setup lang="ts">
import { computed, useAttrs } from 'vue'
import { useScopeAttrs } from './useScopeAttrs'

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

/**
 * 方形图标按钮：调用点写 `class="size-9"` / `w-7 h-7` 表示固定方形，此时库的尺寸档
 * padding（md = px-3.5 py-1.5）会把 20px 图标挤成 8px（2026-12-03 实机：设置页顶栏图标
 * 被压成一条竖线）。识别到方形尺寸就清掉内边距，再兜底禁止图标被 flex 压缩。
 */
const attrs = useAttrs()
const scopeAttrs = useScopeAttrs()
const hasSquareSize = computed(() => {
  const cls = String(attrs.class ?? '')
  return /(^|\s)size-\d/.test(cls)
    || /(^|\s)w-\d.*\sh-\d/.test(cls)
    || /(^|\s)h-\d.*\sw-\d/.test(cls)
})

const isIconOnly = computed(() => props.iconOnly || hasSquareSize.value)
const uiSlots = computed(() => ({
  base: `[&>svg]:shrink-0${isIconOnly.value ? ' px-0! py-0! justify-center' : ''}`,
}))

const PRESS_BACKGROUND = {
  primary: 'active:bg-primary/90',
  secondary: 'active:bg-[color-mix(in_srgb,var(--ui-bg-elevated),var(--ui-text)_12%)]',
  ghost: 'active:bg-[color-mix(in_srgb,var(--ui-bg-elevated),var(--ui-text)_12%)]',
  danger: 'active:bg-error/90',
} as const
</script>

<template>
  <UButton
    v-bind="scopeAttrs"
    :type="type"
    :color="libStyle.color"
    :variant="libStyle.variant"
    :size="size"
    :disabled="disabled || loading"
    :loading="loading"
    :class="[PRESS_BACKGROUND[variant], variant !== 'ghost' && !iconOnly && 'active:scale-[.98]']"
    :ui="uiSlots"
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

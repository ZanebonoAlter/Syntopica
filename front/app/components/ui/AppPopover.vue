<script setup lang="ts">
import { Fragment, cloneVNode, computed, useAttrs, useSlots } from 'vue'
import { nestedOverlayZ, Z_INDEX } from './layout-contract'

interface Props {
  open?: boolean
  hostZ?: number
  disabled?: boolean
  mode?: 'click' | 'hover'
}

const props = withDefaults(defineProps<Props>(), {
  mode: 'click',
})

const emit = defineEmits<{
  'update:open': [value: boolean]
}>()

const slots = useSlots()
const attrs = useAttrs()
const contentZ = computed(() => props.hostZ === undefined ? Z_INDEX.popover : nestedOverlayZ(props.hostZ))

// Nuxt UI 的 Root 是多根节点，$attrs 不会落到 Trigger；克隆首个触发器 VNode 显式合并。
const trigger = computed(() => {
  const node = slots.default?.()[0]
  if (!node) return undefined
  const root = node.type === Fragment
    ? (Array.isArray(node.children) ? node.children[0] : undefined)
    : node
  if (!root || typeof root !== 'object' || !('type' in root)) return root
  return cloneVNode(root as ReturnType<typeof cloneVNode>, props.disabled
    ? { ...attrs, disabled: true, 'aria-disabled': true }
    : { ...attrs })
})

function updateOpen(value: boolean) {
  if (!props.disabled) emit('update:open', value)
}
</script>

<template>
  <UPopover
    :open="disabled ? false : open"
    :mode="mode"
    :modal="false"
    :content="{ style: { zIndex: contentZ } }"
    :ui="{ content: 'rounded-lg border border-default bg-elevated text-default shadow-lg' }"
    @update:open="updateOpen"
  >
    <template #default>
      <component :is="trigger" />
    </template>
    <template #content>
      <slot name="content" />
    </template>
  </UPopover>
</template>

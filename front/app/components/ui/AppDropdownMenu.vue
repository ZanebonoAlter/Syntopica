<script setup lang="ts">
import { Fragment, cloneVNode, computed, useAttrs, useSlots } from 'vue'
import { nestedOverlayZ, Z_INDEX } from './layout-contract'

interface Props {
  open?: boolean
  hostZ?: number
  disabled?: boolean
}

const props = defineProps<Props>()
const emit = defineEmits<{
  'update:open': [value: boolean]
}>()

const slots = useSlots()
const attrs = useAttrs()
const contentZ = computed(() => props.hostZ === undefined ? Z_INDEX.popover : nestedOverlayZ(props.hostZ))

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
</script>

<template>
  <UDropdownMenu
    :open="disabled ? false : open"
    :disabled="disabled"
    :modal="false"
    :content="{ style: { zIndex: contentZ } }"
    :ui="{ content: 'min-w-44 rounded-lg border border-default bg-elevated p-1.5 text-default shadow-lg' }"
    @update:open="!disabled && emit('update:open', $event)"
  >
    <template #default>
      <component :is="trigger" />
    </template>
    <template #content>
      <slot name="content" />
    </template>
    <template #item="itemProps">
      <slot name="item" v-bind="itemProps" />
    </template>
  </UDropdownMenu>
</template>

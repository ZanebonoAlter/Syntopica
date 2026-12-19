<script setup lang="ts">
import { ref, useId } from 'vue'
import AppButton from '~/components/ui/AppButton.vue'
import { Z_INDEX } from '~/components/ui/layout-contract'

defineProps<{ label: string, disabled?: boolean, dragging?: boolean }>()
const id = useId()
const anchor = `--route-model-${id}`
const panel = ref<HTMLElement>()

function close() {
  panel.value?.hidePopover?.()
}
</script>

<template>
  <AppButton
    variant="secondary"
    size="sm"
    :aria-label="label"
    :popovertarget="id"
    :style="{ anchorName: anchor }"
    :disabled="disabled"
  >
    <slot name="trigger" />
  </AppButton>
  <div
    :id="id"
    ref="panel"
    popover="auto"
    class="route-popover"
    :class="{ dragging }"
    :style="{ positionAnchor: anchor, zIndex: Z_INDEX.popover }"
    :aria-label="label"
    role="group"
  >
    <slot :close="close" />
  </div>
</template>

<style scoped>
.route-popover {
  position: fixed;
  inset: auto;
  position-area: bottom span-left;
  position-try-fallbacks: flip-inline, flip-block, flip-block flip-inline, bottom, top;
  margin: 6px 0;
  width: max-content;
  max-width: min(360px, 92vw);
  max-height: min(380px, 48dvh);
  overflow: auto;
  overscroll-behavior: contain;
  padding: 6px;
  background: var(--color-bg-elevated);
  color: var(--color-text-primary);
  border: 1px solid var(--color-border-medium);
  border-radius: 12px;
  box-shadow: var(--shadow-strong);
}
.route-popover.dragging { opacity: 0; pointer-events: none; }
</style>

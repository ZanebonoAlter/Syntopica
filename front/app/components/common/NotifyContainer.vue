<script setup lang="ts">
import { Icon } from '@iconify/vue'
import { useNotify, type Toast, type ToastType } from '~/composables/useNotify'
import { Z_INDEX } from '~/components/ui/layout-contract'

const { toasts, dismiss } = useNotify()

const iconMap: Record<ToastType, string> = {
  success: 'mdi:check-circle',
  error: 'mdi:alert-circle',
  warn: 'mdi:alert',
}

function iconFor(toast: Toast): string {
  return iconMap[toast.type]
}

const accentMap: Record<ToastType, string> = {
  success: 'border-l-success',
  error: 'border-l-error',
  warn: 'border-l-warning',
}
</script>

<template>
  <div
    class="fixed top-[68px] right-4 flex max-w-sm flex-col gap-2 pointer-events-none"
    :style="{ zIndex: Z_INDEX.toast }"
  >
    <TransitionGroup name="toast">
      <div
        v-for="toast in toasts"
        :key="toast.id"
        class="pointer-events-auto flex items-start gap-2 rounded-lg border border-l-[3px] border-default bg-elevated px-4 py-3 text-default shadow-lg"
        :class="accentMap[toast.type]"
      >
        <Icon :icon="iconFor(toast)" width="20" height="20" class="mt-0.5 shrink-0" />
        <span class="flex-1 text-sm">{{ toast.message }}</span>
        <button
          type="button"
          aria-label="关闭通知"
          class="shrink-0 text-current opacity-60 hover:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-input-focus)"
          @click="dismiss(toast.id)"
        >
          <Icon icon="mdi:close" width="16" height="16" />
        </button>
      </div>
    </TransitionGroup>
  </div>
</template>

<style scoped>
.toast-enter-active,
.toast-leave-active {
  transition: opacity var(--duration-base) ease-out, transform var(--duration-base) ease-out;
}
.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translateY(-6px);
}
.toast-leave-active {
  transition-duration: var(--duration-fast);
  transition-timing-function: ease-in;
}
</style>

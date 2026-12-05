<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, useTemplateRef, watch } from 'vue'
import { Z_INDEX } from '~/components/ui/layout-contract'
import ThemeToggle from '~/components/ui/ThemeToggle.vue'
import FeedLayoutShell from '~/features/shell/components/FeedLayoutShell.vue'

const props = defineProps<{ target: { feedId?: string; articleId?: string } }>()
const emit = defineEmits<{ close: [] }>()
const shell = useTemplateRef('shell')
const layer = useTemplateRef<HTMLElement>('layer')

function openTarget() {
  void shell.value?.openReading(props.target)
}

function onEscape(event: KeyboardEvent) {
  if (event.key !== 'Escape' || event.defaultPrevented || event.repeat || document.fullscreenElement) return
  if (event.target instanceof Element && event.target.closest('[role="dialog"], [role="menu"]')) return
  const handled = shell.value?.dismissReadingStep()
  event.preventDefault()
  if (!handled) emit('close')
}

onMounted(() => {
  openTarget()
  void nextTick(() => layer.value?.focus({ preventScroll: true }))
  document.addEventListener('keydown', onEscape)
})
watch(() => props.target, openTarget)
onBeforeUnmount(() => document.removeEventListener('keydown', onEscape))
</script>

<template>
  <section
    ref="layer" class="home-reading-layer" aria-label="文章阅读" tabindex="-1"
    :style="{ zIndex: Z_INDEX.inplaceFullscreen }"
  >
    <FeedLayoutShell ref="shell" embedded>
      <template #embedded-actions>
        <ThemeToggle size="sm" />
        <AppButton variant="ghost" size="sm" @click="emit('close')">返回地图</AppButton>
      </template>
    </FeedLayoutShell>
  </section>
</template>

<style scoped>
.home-reading-layer {
  position: absolute;
  inset: var(--home-control-height, 0px) 0 auto;
  height: calc(100dvh - var(--home-control-height, 0px));
  overflow: hidden;
  background: var(--color-bg-base);
}
</style>

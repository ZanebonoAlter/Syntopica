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
/* 本层只用于首页 embedded 阅读壳，自身不铺底色：左栏/列表的玻璃面板要透出底下地图。
   独立阅读页不经过这里，保持 shell 自己的不透明底色。
   底边锚在定位父级 .home-map 的底边（= 坞顶，随 --home-dock-height 的 200 / 52 两档走），
   不按整个视口高算：压到坞上时玻璃透出的是坞的白内容而不是地图；且不透明正文面板
   一旦伸出地图画布底边，Chromium 会把画布上方一块当成已遮挡不画，露出米色页面底。 */
.home-reading-layer {
  position: absolute;
  top: var(--home-control-height, 0px);
  right: 0;
  bottom: 0;
  left: 0;
  overflow: hidden;
  background: transparent;
}
</style>

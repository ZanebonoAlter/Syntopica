<script setup lang="ts">
import { computed, inject, nextTick, onBeforeUnmount, onMounted, useTemplateRef, watch } from 'vue'
import AppTooltip from '~/components/common/AppTooltip.vue'
import ThemeToggle from '~/components/ui/ThemeToggle.vue'
import { useTheme } from '~/composables/useTheme'
import { Z_INDEX } from '~/components/ui/layout-contract'
import FeedLayoutShell from '~/features/shell/components/FeedLayoutShell.vue'
import { HOME_READING_CLOSE } from './HomeControlBar.vue'

const props = defineProps<{ target: { feedId?: string; articleId?: string; boardId?: string } }>()
const emit = defineEmits<{ close: [] }>()
const registerClose = inject(HOME_READING_CLOSE, undefined)
let unregisterClose: (() => void) | undefined
const shell = useTemplateRef('shell')
const layer = useTemplateRef<HTMLElement>('layer')
const { isDark } = useTheme()
const themeLabel = computed(() => isDark.value ? '切换为浅色模式' : '切换为深色模式')

function openTarget() {
  void shell.value?.openReading(props.target)
}

function closeReading() {
  emit('close')
}

function onEscape(event: KeyboardEvent) {
  if (event.key !== 'Escape' || event.defaultPrevented || event.repeat || document.fullscreenElement) return
  if (event.target instanceof Element && event.target.closest('[role="dialog"], [role="menu"]')) return
  const handled = shell.value?.dismissReadingStep()
  event.preventDefault()
  if (!handled) closeReading()
}

onMounted(() => {
  unregisterClose = registerClose?.(closeReading)
  openTarget()
  void nextTick(() => layer.value?.focus({ preventScroll: true }))
  document.addEventListener('keydown', onEscape)
})
watch(() => props.target, openTarget)
onBeforeUnmount(() => {
  unregisterClose?.()
  document.removeEventListener('keydown', onEscape)
})
</script>

<template>
  <section
    ref="layer" class="home-reading-layer" aria-label="文章阅读" tabindex="-1"
    :style="{ zIndex: Z_INDEX.inplaceFullscreen }"
  >
    <FeedLayoutShell ref="shell" embedded @close-reading="closeReading">
      <template #narrow-actions>
        <AppTooltip :content="themeLabel" tone="surface" placement="bottom">
          <ThemeToggle class="narrow-reading-action" size="sm" :title="null" />
        </AppTooltip>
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

.narrow-reading-action { width: 40px; height: 40px; }
.narrow-reading-action:focus-visible { outline: 2px solid var(--color-input-focus); outline-offset: -2px; }
</style>

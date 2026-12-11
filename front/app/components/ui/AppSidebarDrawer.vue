<script setup lang="ts">
import { onUnmounted, watch } from 'vue'
import { nestedOverlayZ, Z_INDEX } from './layout-contract'

/**
 * 窄屏导航抽屉容器（mobile-viewport-stage1，ui-design.md Component Reuse）：
 * 只做容器壳——Teleport + 遮罩 + 滑入面板，内容由默认 slot 供给
 * （宽屏常驻侧栏与窄屏抽屉渲染同一份信息结构，见 design.md D3：不复用 AppDialog）。
 */
interface Props {
  /** 打开态：驱动面板滑入/滑出与遮罩淡入/淡出 */
  open: boolean
  /** 抽屉侧别（daily-report-margin-notes）：默认 left 维持既有行为；right = 右侧滑入。 */
  side?: 'left' | 'right'
  /** 面板可访问名：抽屉是无标题容器，role=dialog 必须有名字，否则读屏只报「dialog」 */
  label?: string
}

const props = withDefaults(defineProps<Props>(), {
  side: 'left',
  label: '侧栏',
})

const emit = defineEmits<{
  close: []
}>()

/** 抽屉宽度契约：min(80vw, 320px)（ui-design.md Layout Contract「抽屉」行） */
const PANEL_WIDTH = 'min(80vw, 320px)'
const drawerZ = Z_INDEX.dialog
const panelZ = nestedOverlayZ(drawerZ)

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape') emit('close')
}

watch(() => props.open, (open) => {
  if (open) {
    window.addEventListener('keydown', onKeydown)
  } else {
    window.removeEventListener('keydown', onKeydown)
  }
}, { immediate: true })

onUnmounted(() => {
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <Teleport to="body">
    <!-- 根只做定位与开合过渡壳；遮罩与面板为兄弟层（aria-hidden 祖先不得包裹 role=dialog 面板） -->
    <div class="app-sidebar-drawer" :class="{ 'is-open': open }" :style="{ zIndex: drawerZ }">
      <div class="app-sidebar-drawer__scrim" :style="{ zIndex: drawerZ }" aria-hidden="true" @click="emit('close')"></div>
      <div
        class="app-sidebar-drawer__panel"
        :class="{ 'is-right': side === 'right' }"
        role="dialog"
        aria-modal="true"
        :aria-label="label"
        :style="{ zIndex: panelZ, '--drawer-w': PANEL_WIDTH }"
      >
        <slot />
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.app-sidebar-drawer {
  position: fixed;
  inset: 0;
  visibility: hidden;
  /* 关闭时延迟挂起 visibility：等遮罩淡出走完再隐藏，防止关闭动效被截断闪烁 */
  transition: visibility 0s linear var(--duration-base);
}

.app-sidebar-drawer.is-open {
  visibility: visible;
  transition: visibility 0s;
}

.app-sidebar-drawer__scrim {
  position: absolute;
  inset: 0;
  background: var(--color-bg-overlay);
  opacity: 0;
  transition: opacity var(--duration-base) ease-out;
}

.app-sidebar-drawer.is-open .app-sidebar-drawer__scrim {
  opacity: 1;
}

.app-sidebar-drawer__panel {
  position: absolute;
  top: 0;
  left: 0;
  bottom: 0;
  width: var(--drawer-w);
  background: var(--color-bg-elevated);
  border-right: 1px solid var(--color-border-medium);
  box-shadow: var(--shadow-strong);
  overflow-y: auto;
  transform: translateX(-100%);
  transition: transform var(--duration-base) ease-out;
}

.app-sidebar-drawer.is-open .app-sidebar-drawer__panel {
  transform: translateX(0);
}

/* 右侧形态（daily-report-margin-notes 窄屏批注抽屉）：右缘停靠、自右滑入；遮罩/开合态行为与左形态完全一致。 */
.app-sidebar-drawer__panel.is-right {
  right: 0;
  left: auto;
  border-right: 0;
  border-left: 1px solid var(--color-border-medium);
  transform: translateX(100%);
}

.app-sidebar-drawer.is-open .app-sidebar-drawer__panel.is-right {
  transform: translateX(0);
}
</style>

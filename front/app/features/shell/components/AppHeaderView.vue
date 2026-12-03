<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { Icon } from '@iconify/vue'
import { useTheme } from '~/composables/useTheme'
import { useOnboarding } from '~/composables/useOnboarding'
import { useSchedulerStatus } from '~/composables/useSchedulerStatus'
import { useAnalysisPauseFavicon } from '~/composables/useAnalysisPauseFavicon'
import { useNotify } from '~/composables/useNotify'
import { useIsNarrowViewport } from '~/composables/useMediaQuery'
import { Z_INDEX } from '~/components/ui/layout-contract'
import NotificationBell from '~/components/ui/NotificationBell.vue'
import TagQueueProgressChip from './TagQueueProgressChip.vue'

const { toggleTheme, isDark } = useTheme()
const { startTour } = useOnboarding()
const { analysisPaused, aiHealthy, loadSchedulersStatus, setAnalysisPaused } = useSchedulerStatus()
const isNarrowViewport = useIsNarrowViewport()
useAnalysisPauseFavicon()
const notify = useNotify()
const analysisPauseToggling = ref(false)

async function toggleAnalysisPause() {
  if (analysisPauseToggling.value) return
  analysisPauseToggling.value = true
  try {
    const result = await setAnalysisPaused(!analysisPaused.value)
    if (result.ok) {
      notify.success(result.message)
    } else {
      notify.error(result.message)
    }
  } finally {
    analysisPauseToggling.value = false
  }
}

function goToAiHealthSettings() {
  return navigateTo('/settings?section=ai-health')
}

const overflowOpen = ref(false)
const overflowRoot = ref<HTMLElement | null>(null)

function onDocumentClick(e: MouseEvent) {
  if (!overflowOpen.value) return
  if (overflowRoot.value && !overflowRoot.value.contains(e.target as Node)) {
    overflowOpen.value = false
  }
}

interface OverflowItem {
  label: string
  icon: string
  iconClass?: string
  onSelect: () => void
}

const overflowItems = computed<OverflowItem[]>(() => {
  const run = (handler: () => unknown) => () => {
    overflowOpen.value = false
    void handler()
  }
  return [
    {
      label: analysisPaused.value ? '恢复分析' : '暂停分析',
      icon: analysisPaused.value ? 'mdi:play' : 'mdi:pause',
      onSelect: run(toggleAnalysisPause),
    },
    {
      label: 'AI 模型健康',
      icon: 'mdi:heart-pulse',
      iconClass: aiHealthy.value ? 'ai-health-icon--ok' : 'ai-health-icon--down',
      onSelect: run(goToAiHealthSettings),
    },
    { label: '刷新', icon: 'mdi:refresh', onSelect: run(() => emit('refresh')) },
    { label: '全部标为已读', icon: 'mdi:email-open-multiple', onSelect: run(() => emit('markAllRead')) },
    { label: '设置', icon: 'mdi:cog', onSelect: run(() => emit('settings')) },
    { label: '新手引导', icon: 'mdi:compass-outline', onSelect: run(startTour) },
    {
      label: isDark.value ? '切换为浅色模式' : '切换为深色模式',
      icon: isDark.value ? 'mdi:white-balance-sunny' : 'mdi:weather-night',
      onSelect: run(toggleTheme),
    },
  ]
})

onMounted(() => {
  loadSchedulersStatus()
  document.addEventListener('click', onDocumentClick)
})

onUnmounted(() => {
  document.removeEventListener('click', onDocumentClick)
})

const emit = defineEmits<{
  toggleSidebar: []
  refresh: []
  markAllRead: []
  settings: []
  openDrawer: []
}>()

import '~/components/layout/AppHeader.css'
</script>

<style scoped>
.ai-health-icon--ok {
  color: var(--color-success);
}

.ai-health-icon--down {
  color: var(--color-warning);
}

.drawer-menu-btn {
  display: none;
}

.wide-only-group {
  display: contents;
}

.mobile-overflow {
  position: relative;
  display: none;
}

@media (max-width: 767.98px) {
  .app-header {
    height: 56px;
    padding: 0 0.75rem;
  }

  .logo-container {
    display: none;
  }

  .drawer-menu-btn {
    display: flex;
  }

  .mobile-overflow {
    display: block;
  }

  .wide-only-group {
    display: none;
  }
}
</style>

<template>
  <header class="app-header" :style="isNarrowViewport ? { zIndex: Z_INDEX.header } : undefined">
    <div class="header-left">
      <AppTooltip content="打开导航" placement="bottom">
        <AppButton
          class="menu-btn drawer-menu-btn"
          variant="ghost"
          size="sm"
          aria-label="打开导航菜单"
          @click="emit('openDrawer')"
        >
          <Icon icon="mdi:menu" width="20" height="20" />
        </AppButton>
      </AppTooltip>
      <div class="logo-container">
        <AppTooltip content="切换侧栏" placement="bottom">
          <AppButton
            class="menu-btn"
            variant="ghost"
            size="sm"
            aria-label="切换侧栏"
            @click="emit('toggleSidebar')"
          >
            <Icon icon="mdi:menu" width="20" height="20" />
          </AppButton>
        </AppTooltip>
        <div class="logo">
          <div class="logo-icon">
            <img src="/favicon.png" alt="Syntopica" width="32" height="32" />
          </div>
          <span class="logo-text">Syntopica</span>
        </div>
      </div>
    </div>

    <div class="header-right">
      <div class="wide-only-group">
        <AppTooltip :content="analysisPaused ? '分析已暂停 · 点击恢复' : '暂停分析'" placement="bottom">
          <AppButton
            class="header-btn"
            variant="ghost"
            size="sm"
            :aria-label="analysisPaused ? '恢复分析' : '暂停分析'"
            :loading="analysisPauseToggling"
            @click="toggleAnalysisPause"
          >
            <Icon
              :icon="analysisPaused ? 'mdi:play' : 'mdi:pause'"
              width="20"
              height="20"
              :class="analysisPaused ? 'text-amber-500' : ''"
            />
          </AppButton>
        </AppTooltip>
        <AppTooltip :content="aiHealthy ? 'AI 模型健康' : 'AI 模型未就绪（LLM/Embedding 未连通）'" placement="bottom">
          <AppButton
            class="header-btn ai-health-btn"
            variant="ghost"
            size="sm"
            :aria-label="aiHealthy ? 'AI 模型健康' : 'AI 模型未就绪'"
            @click="goToAiHealthSettings"
          >
            <Icon
              icon="mdi:heart-pulse"
              width="20"
              height="20"
              :class="aiHealthy ? 'ai-health-icon--ok' : 'ai-health-icon--down'"
            />
          </AppButton>
        </AppTooltip>
        <AppTooltip content="刷新" placement="bottom">
          <AppButton class="header-btn" variant="ghost" size="sm" aria-label="刷新" @click="emit('refresh')">
            <Icon icon="mdi:refresh" width="20" height="20" />
          </AppButton>
        </AppTooltip>
        <AppTooltip content="全部标为已读" placement="bottom">
          <AppButton class="header-btn" variant="ghost" size="sm" aria-label="全部标为已读" @click="emit('markAllRead')">
            <Icon icon="mdi:email-open-multiple" width="20" height="20" />
          </AppButton>
        </AppTooltip>
      </div>

      <TagQueueProgressChip />
      <NotificationBell />

      <div class="wide-only-group">
        <div class="header-divider" />
        <AppTooltip content="设置" placement="bottom">
          <AppButton class="header-btn" variant="ghost" size="sm" aria-label="设置" @click="emit('settings')">
            <Icon icon="mdi:cog" width="20" height="20" />
          </AppButton>
        </AppTooltip>
        <AppTooltip content="新手引导" placement="bottom">
          <AppButton class="header-btn" variant="ghost" size="sm" aria-label="新手引导" @click="startTour">
            <Icon icon="mdi:compass-outline" width="20" height="20" />
          </AppButton>
        </AppTooltip>
        <AppTooltip :content="isDark ? '切换为浅色模式' : '切换为深色模式'" placement="bottom">
          <AppButton
            class="header-btn"
            variant="ghost"
            size="sm"
            :aria-label="isDark ? '切换为浅色模式' : '切换为深色模式'"
            @click="toggleTheme"
          >
            <Icon :icon="isDark ? 'mdi:white-balance-sunny' : 'mdi:weather-night'" width="20" height="20" />
          </AppButton>
        </AppTooltip>
      </div>

      <div ref="overflowRoot" class="mobile-overflow">
        <AppDropdownMenu v-model:open="overflowOpen" :items="overflowItems">
          <template #default>
            <AppButton class="header-btn" variant="ghost" size="sm" aria-label="更多操作">
              <Icon icon="mdi:dots-horizontal" width="20" height="20" />
            </AppButton>
          </template>
          <template #item="{ item }">
            <AppButton class="overflow-item w-full justify-start" variant="ghost" size="sm" role="menuitem">
              <Icon :icon="item.icon" width="18" height="18" :class="item.iconClass" />
              <span>{{ item.label }}</span>
            </AppButton>
          </template>
        </AppDropdownMenu>
      </div>
    </div>
  </header>
</template>

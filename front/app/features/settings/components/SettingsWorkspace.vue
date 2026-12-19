<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { Icon } from '@iconify/vue'
import AppButton from '~/components/ui/AppButton.vue'
import AppTooltip from '~/components/common/AppTooltip.vue'
import type { Component } from 'vue'
import { useTheme } from '~/composables/useTheme'
import { useOnboarding } from '~/composables/useOnboarding'
import { LEGACY_SECTION_REDIRECT, LEGACY_TAB_REDIRECT } from '~/features/settings/legacyRedirects'
import { useSettingsNavAlerts } from '~/features/settings/composables/useSettingsNavAlerts'
import AppPageShell from '~/components/ui/AppPageShell.vue'
import SettingsSectionScheduleSettings from './SettingsSectionScheduleSettings.vue'
import SettingsSidebar from './SettingsSidebar.vue'
import SettingsSectionFeeds from './SettingsSectionFeeds.vue'
import SettingsSectionPreferences from './SettingsSectionPreferences.vue'
import SettingsSectionMarginNotes from './SettingsSectionMarginNotes.vue'
import AIProviderManagement from '~/features/ai/components/AIProviderManagement.vue'
import SettingsSectionCapabilityRoutes from './SettingsSectionCapabilityRoutes.vue'
import SettingsSectionDatasourcesNetwork from './SettingsSectionDatasourcesNetwork.vue'
import SettingsSectionRuntimeStatus from './SettingsSectionRuntimeStatus.vue'

export type SectionKey =
  | 'feeds'
  | 'preferences'
  | 'margin-notes'
  | 'ai-providers'
  | 'capability-routes'
  | 'datasources-network'
  | 'schedule-settings'
  | 'runtime-status'

export interface SectionMeta {
  key: SectionKey
  zone: 'content' | 'config' | 'diagnostics'
  label: string
  description: string
  icon: string
  component: Component
  /** 导航项未配置告警（仅 ai-providers / capability-routes 由 workspace 注入） */
  alert?: boolean
}

/** sections 单一来源（D3）：导航元数据与渲染组件收敛于此，pages/settings.vue 不再维护映射 */
const sections: SectionMeta[] = [
  { key: 'feeds', zone: 'content', label: '订阅源', description: '管理 RSS 订阅源的刷新、抓取和标签配置', icon: 'mdi:rss', component: SettingsSectionFeeds },
  { key: 'preferences', zone: 'content', label: '兴趣画像', description: '按版块查看兴趣标签与权重，驱动订阅源推荐', icon: 'mdi:account-heart-outline', component: SettingsSectionPreferences },
  { key: 'margin-notes', zone: 'content', label: '页边注', description: '跨报告的日报划词批注与问答：筛选、跳原日报定位、删除', icon: 'mdi:notebook-outline', component: SettingsSectionMarginNotes },
  { key: 'ai-providers', zone: 'config', label: 'AI 模型', description: '管理供应商、模型清单与能力路由', icon: 'mdi:brain', component: AIProviderManagement },
  { key: 'capability-routes', zone: 'config', label: '能力路由', description: '按能力分配模型优先级与降级顺序', icon: 'mdi:routes', component: SettingsSectionCapabilityRoutes },
  { key: 'datasources-network', zone: 'config', label: '数据源与网络', description: 'Firecrawl、博查、网页搜索、RSSHub、研究数据源与出站代理配置', icon: 'mdi:lan-connect', component: SettingsSectionDatasourcesNetwork },
  { key: 'schedule-settings', zone: 'config', label: '定时与自动化', description: '设置日报与版块升级建议的自动生成时刻', icon: 'mdi:clock-outline', component: SettingsSectionScheduleSettings },
  { key: 'runtime-status', zone: 'diagnostics', label: '运行状态', description: '查看 AI 健康、队列、调度器和数据源连通状态', icon: 'mdi:monitor-dashboard', component: SettingsSectionRuntimeStatus },
]

// 旧 section 键深链重定向（D2）与旧子 tab 键重定向（switch-margin-note-search-to-deepseek D6）
// 的映射单一来源在 ~/features/settings/legacyRedirects.ts，本文件只消费、不再本地维护字面拷贝。
const router = useRouter()
const route = useRoute()
const { toggleTheme, isDark } = useTheme()
const { startSettingsTour } = useOnboarding()

const sidebarOpen = ref(false)
const navAlerts = useSettingsNavAlerts()

const sectionsWithAlerts = computed<SectionMeta[]>(() => sections.map((section) => {
  if (section.key === 'ai-providers') return { ...section, alert: navAlerts.alerts.value['ai-providers'] }
  if (section.key === 'capability-routes') return { ...section, alert: navAlerts.alerts.value['capability-routes'] }
  return section
}))

function onSectionChanged() {
  void navAlerts.refresh()
}

const redirect = computed(() => {
  const { section, tab } = route.query
  if (typeof section === 'string' && Object.hasOwn(LEGACY_SECTION_REDIRECT, section)) {
    return LEGACY_SECTION_REDIRECT[section]
  }
  if (section === 'datasources-network' && typeof tab === 'string' && Object.hasOwn(LEGACY_TAB_REDIRECT, tab)) {
    return LEGACY_TAB_REDIRECT[tab]
  }
})

watch(redirect, (target) => {
  if (target) router.replace({ query: { ...route.query, ...target } })
}, { immediate: true })

const activeSection = computed<SectionKey>(() => {
  const key = redirect.value?.section ?? route.query.section
  if (key === 'ai-models') return 'ai-providers'
  return sections.find(s => s.key === key)?.key ?? 'feeds'
})

watch(activeSection, () => {
  void navAlerts.refresh()
})

onMounted(() => {
  void navAlerts.refresh()
})

const currentMeta = computed(() => {
  const found = sections.find(s => s.key === activeSection.value)
  return found ?? sections[0]!
})

function navigateSection(key: SectionKey) {
  sidebarOpen.value = false
  const navigate = async () => {
    await router.replace({ query: { ...route.query, section: key, tab: undefined } })
  }
  if (typeof document.startViewTransition === 'function') document.startViewTransition(navigate)
  else void navigate()
}

function goHome() {
  router.push('/')
}
</script>

<template>
  <header class="settings-header">
    <div class="settings-header__left">
      <AppTooltip content="返回首页">
        <AppButton variant="ghost" aria-label="返回首页" class="size-9" @click="goHome">
          <Icon icon="mdi:arrow-left" width="20" height="20" />
        </AppButton>
      </AppTooltip>
      <div class="settings-header__title-group">
        <h1 class="settings-header__title">{{ currentMeta.label }}</h1>
        <p class="settings-header__desc">{{ currentMeta.description }}</p>
      </div>
    </div>
    <div class="settings-header__right">
      <AppTooltip content="切换导航">
        <AppButton variant="ghost" aria-label="切换导航" class="settings-header__mobile-nav size-9" @click="sidebarOpen = !sidebarOpen">
          <Icon icon="mdi:menu" width="20" height="20" />
        </AppButton>
      </AppTooltip>
      <AppTooltip content="设置引导">
        <AppButton variant="ghost" aria-label="设置引导" class="size-9" @click="startSettingsTour">
          <Icon icon="mdi:compass-outline" width="20" height="20" />
        </AppButton>
      </AppTooltip>
      <AppTooltip :content="isDark ? '切换为浅色模式' : '切换为深色模式'">
        <AppButton variant="ghost" :aria-label="isDark ? '切换为浅色模式' : '切换为深色模式'" class="size-9" @click="toggleTheme">
          <Icon :icon="isDark ? 'mdi:white-balance-sunny' : 'mdi:weather-night'" width="20" height="20" />
        </AppButton>
      </AppTooltip>
    </div>
  </header>

  <AppPageShell
    as="main" mode="split" full-height aside-side="left" aside-min="200px"
    :gutter="0" class="settings-shell"
  >
    <template #aside>
      <SettingsSidebar
        :sections="sectionsWithAlerts"
        :active-section="activeSection"
        :mobile-open="sidebarOpen"
        @select="navigateSection"
        @close="sidebarOpen = false"
      />
    </template>
    <div :key="activeSection" class="settings-content">
      <component :is="currentMeta.component" v-if="!redirect" @changed="onSectionChanged" />
    </div>
  </AppPageShell>
</template>

<style scoped>
.settings-header,
.settings-shell {
  --settings-header-height: 64px;
}

.settings-shell {
  --shell-header-offset: var(--settings-header-height);
  --aside-max: 280px;
  --shell-gap: 0px;
  container-type: inline-size;
  background: var(--color-bg-base);
  color: var(--color-text-primary);
}

.settings-shell :deep(> .app-page-shell__inner > .app-page-shell__aside) {
  width: clamp(var(--aside-min), 20cqw, var(--aside-max));
  background: var(--color-bg-elevated);
  border-right: 1px solid var(--color-border-subtle);
}

/* Header */
.settings-header {
  height: var(--settings-header-height);
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 20px;
  border-bottom: 1px solid var(--color-border-subtle);
  background: var(--color-bg-elevated);
  flex-shrink: 0;
}

.settings-header__left {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}


.settings-header__title-group {
  min-width: 0;
}

.settings-header__title {
  font-size: 16px;
  font-weight: 600;
  color: var(--color-text-primary);
  margin: 0;
  line-height: 1.3;
}

.settings-header__desc {
  font-size: 12px;
  color: var(--color-text-secondary);
  margin: 0;
  line-height: 1.4;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.settings-header__right {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.settings-header__mobile-nav {
  display: none;
}

.settings-content {
  --settings-padding: 24px;

  height: 100%;
  padding: var(--settings-padding);
}

@container (width < 1000px) {
  .settings-content {
    --settings-padding: 16px;
  }
}

@media (width < 768px) {
  .settings-header__mobile-nav {
    display: inline-flex;
  }

  .settings-header__desc,
  .settings-shell :deep(> .app-page-shell__inner > .app-page-shell__aside) {
    display: none;
  }
}
</style>

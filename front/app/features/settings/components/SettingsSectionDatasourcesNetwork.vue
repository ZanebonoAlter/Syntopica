<script setup lang="ts">
import { computed, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { Component } from 'vue'
import { LEGACY_TAB_REDIRECT } from '~/features/settings/legacyRedirects'
import SettingsTabsNav from './SettingsTabsNav.vue'
import FirecrawlConfigPanel from '~/components/dialog/FirecrawlConfigPanel.vue'
import BochaConfigPanel from '~/components/dialog/BochaConfigPanel.vue'
import WebSearchConfigPanel from '~/components/dialog/WebSearchConfigPanel.vue'
import SettingsSectionRsshub from './SettingsSectionRsshub.vue'
import SettingsSectionDatasources from './SettingsSectionDatasources.vue'
import SettingsSectionProxy from './SettingsSectionProxy.vue'

// 旧 tab=datasources 已指向诊断区，订阅 Key 使用独立的新键。
interface SubTab {
  key: string
  label: string
  component: Component
}

const tabs: SubTab[] = [
  { key: 'firecrawl', label: 'Firecrawl', component: FirecrawlConfigPanel },
  { key: 'bocha', label: '博查', component: BochaConfigPanel },
  { key: 'web-search', label: '网页搜索', component: WebSearchConfigPanel },
  { key: 'rsshub', label: 'RSSHub', component: SettingsSectionRsshub },
  { key: 'proxy', label: '出站代理', component: SettingsSectionProxy },
  { key: 'research-data-sources', label: '研究数据源', component: SettingsSectionDatasources },
]

const route = useRoute()
const router = useRouter()

const activeTab = computed<string>(() => {
  const raw = route.query.tab as string | undefined
  const t = raw ? (LEGACY_TAB_REDIRECT[raw]?.tab ?? raw) : undefined
  return t && tabs.some(tab => tab.key === t) ? t : tabs[0]!.key
})

// 非法/空 tab 值回默认并清参数；旧 tab 键归一为新键（settings-workspace spec：非法 tab 值回退）
watch(
  () => route.query.tab,
  (t) => {
    if (route.query.section !== 'datasources-network') return
    if (t === undefined) return
    if (typeof t === 'string') {
      const redirect = LEGACY_TAB_REDIRECT[t]
      if (redirect?.section) router.replace({ query: { ...route.query, ...redirect } })
      else if (tabs.some(tab => tab.key === t)) return
      else router.replace({ query: { ...route.query, tab: undefined } })
      return
    }
    router.replace({ query: { ...route.query, tab: undefined } })
  },
  { immediate: true },
)

function selectTab(key: string) {
  router.replace({ query: { ...route.query, tab: key } })
}

const activeComponent = computed(() => {
  return tabs.find(tab => tab.key === activeTab.value)?.component ?? tabs[0]!.component
})
</script>

<template>
  <div class="space-y-5">
    <SettingsTabsNav :tabs="tabs" :model-value="activeTab" @update:model-value="selectTab" />
    <component :is="activeComponent" :key="activeTab" />
  </div>
</template>

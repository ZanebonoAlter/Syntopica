<script setup lang="ts">
import { computed } from 'vue'
import { Icon } from '@iconify/vue'
import AppButton from '~/components/ui/AppButton.vue'
import AppSidebarDrawer from '~/components/ui/AppSidebarDrawer.vue'
import type { SectionKey, SectionMeta } from './SettingsWorkspace.vue'

/**
 * 设置导航侧栏（restructure-settings-navigation）：
 * 按分组渲染导航项（组标题不可点击，仅导航项可点）；
 * 桌面侧栏与移动抽屉结构同构。
 */
const props = defineProps<{
  sections: SectionMeta[]
  activeSection: SectionKey
  mobileOpen: boolean
}>()

const emit = defineEmits<{
  select: [key: SectionKey]
  close: []
}>()

const zones = {
  content: '内容',
  config: '配置',
  diagnostics: '诊断',
}

const groups = computed(() => Object.entries(zones).map(([zone, group]) => ({
  group,
  items: props.sections.filter(section => section.zone === zone),
})))

/** 仅「AI 模型」与「能力路由」两项可能亮红点（其余 section 即使带 alert 也不渲染） */
function hasAlert(section: SectionMeta): boolean {
  return section.alert === true && (section.key === 'ai-providers' || section.key === 'capability-routes')
}
</script>

<template>
  <!-- Desktop sidebar -->
  <div class="settings-sidebar">
    <nav class="settings-sidebar__nav" data-onboarding="settings-nav">
      <template v-for="group in groups" :key="group.group">
        <p class="settings-sidebar__group-title" aria-hidden="true">{{ group.group }}</p>
        <AppButton
          v-for="section in group.items"
          :key="section.key"
          variant="ghost"
          class="settings-sidebar__item w-full justify-start"
          :data-onboarding="`settings-nav-${section.key}`"
          :class="{ 'settings-sidebar__item--active': activeSection === section.key }"
          :aria-current="activeSection === section.key ? 'page' : undefined"
          @click="emit('select', section.key)"
        >
          <Icon :icon="section.icon" width="18" height="18" />
          <span>{{ section.label }}</span>
          <template v-if="hasAlert(section)">
            <span class="settings-sidebar__dot" title="未配置" aria-hidden="true" />
            <span class="sr-only">未配置</span>
          </template>
        </AppButton>
      </template>
    </nav>
  </div>

  <!-- Mobile overlay + drawer -->
  <AppSidebarDrawer :open="mobileOpen" label="设置导航" @close="emit('close')">
    <div v-if="mobileOpen" class="settings-sidebar-drawer">
      <nav class="settings-sidebar__nav settings-sidebar__nav--drawer">
        <template v-for="group in groups" :key="group.group">
          <p class="settings-sidebar__group-title" aria-hidden="true">{{ group.group }}</p>
          <AppButton
            v-for="section in group.items"
            :key="section.key"
            variant="ghost"
            class="settings-sidebar__item w-full justify-start"
            :class="{ 'settings-sidebar__item--active': activeSection === section.key }"
            :aria-current="activeSection === section.key ? 'page' : undefined"
            @click="emit('select', section.key)"
          >
            <Icon :icon="section.icon" width="18" height="18" />
            <span>{{ section.label }}</span>
            <template v-if="hasAlert(section)">
              <span class="settings-sidebar__dot" title="未配置" aria-hidden="true" />
              <span class="sr-only">未配置</span>
            </template>
          </AppButton>
        </template>
      </nav>
    </div>
  </AppSidebarDrawer>
</template>

<style scoped>
/* Desktop sidebar */
.settings-sidebar {
  padding: 12px 8px;
}

.settings-sidebar__nav {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.settings-sidebar__nav--drawer {
  padding: 16px 12px;
}

/* 分组标题：纯展示不可点击（settings-workspace spec：分组导航渲染） */
.settings-sidebar__group-title {
  margin: 14px 12px 4px;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: var(--color-text-muted);
  user-select: none;
}

.settings-sidebar__group-title:first-child {
  margin-top: 2px;
}

.settings-sidebar__item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 12px;
  font-size: 13px;
  font-weight: 500;
  text-align: left;
  white-space: nowrap;
}

/* 悬停：库的 ghost 悬停用的是 --ui-bg-elevated，和侧栏背景同色看不出来，这里显式给一层 */
.settings-sidebar__item:hover {
  background: var(--color-bg-hover);
  color: var(--color-text-primary);
}

.settings-sidebar__item--active {
  background: var(--color-accent-subtle);
  color: var(--color-accent);
  font-weight: 600;
}

.settings-sidebar__item--active:hover {
  background: var(--color-accent-subtle);
  color: var(--color-accent);
}

.settings-sidebar__dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--color-error);
  flex-shrink: 0;
  margin-left: auto;
}

</style>

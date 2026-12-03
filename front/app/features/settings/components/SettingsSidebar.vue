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

interface SectionGroup {
  group: string
  items: SectionMeta[]
}

/** sections 按 group 顺序聚合（保持 sections 数组声明顺序） */
const groups = computed<SectionGroup[]>(() => {
  const ordered: SectionGroup[] = []
  for (const section of props.sections) {
    const last = ordered[ordered.length - 1]
    if (last && last.group === section.group) {
      last.items.push(section)
    } else {
      ordered.push({ group: section.group, items: [section] })
    }
  }
  return ordered
})
</script>

<template>
  <!-- Desktop sidebar -->
  <aside class="settings-sidebar">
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
        </AppButton>
      </template>
    </nav>
  </aside>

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
          </AppButton>
        </template>
      </nav>
    </div>
  </AppSidebarDrawer>
</template>

<style scoped>
/* Desktop sidebar */
.settings-sidebar {
  width: 200px;
  flex-shrink: 0;
  border-right: 1px solid var(--color-border-subtle);
  background: var(--color-bg-elevated);
  overflow-y: auto;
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

/* Hide desktop sidebar on narrow screens */
@media (max-width: 767.98px) {
  .settings-sidebar {
    display: none;
  }
}
</style>

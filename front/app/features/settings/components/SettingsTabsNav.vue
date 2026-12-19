<script setup lang="ts">
import { computed } from 'vue'
import { Z_INDEX } from '~/components/ui/layout-contract'
import AppTabs from '~/components/ui/AppTabs.vue'

/**
 * 复合 section 子 tab 条（restructure-settings-navigation ui-design Layout Contract）：
 * sticky 贴内容滚动区顶、横向滚动不换行、bg 遮罩防内容透出。
 * 状态由父容器承载（tab 参数入 URL），本组件纯展示。
 */
const props = defineProps<{
  tabs: { key: string, label: string }[]
  modelValue: string
}>()

const emit = defineEmits<{
  'update:modelValue': [key: string]
}>()

const tabItems = computed(() => props.tabs.map(tab => ({ label: tab.label, value: tab.key })))
</script>

<template>
  <div class="settings-tabs-nav" :style="{ zIndex: Z_INDEX.header }">
    <div class="settings-tabs-nav__track scroll-thin">
      <AppTabs
        :model-value="modelValue"
        :items="tabItems"
        aria-label="设置分区"
        @update:model-value="emit('update:modelValue', $event)"
      />
    </div>
  </div>
</template>

<style scoped>
.settings-tabs-nav {
  position: sticky;
  top: 0;
  margin: calc(-1 * var(--settings-padding)) calc(-1 * var(--settings-padding)) 16px;
  padding-inline: var(--settings-padding);
  background: var(--color-bg-base);
}

.settings-tabs-nav__track {
  overflow-x: auto;
}

.settings-tabs-nav__track :deep(.app-tabs) {
  flex-wrap: nowrap;
  border-bottom: 1px solid var(--color-border-subtle);
}

.settings-tabs-nav__track :deep(.app-tabs__trigger) {
  flex-shrink: 0;
}
</style>

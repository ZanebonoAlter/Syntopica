<script setup lang="ts">
import { Icon } from '@iconify/vue'
import AppButton from '~/components/ui/AppButton.vue'
import AppDropdownMenu from '~/components/ui/AppDropdownMenu.vue'
import AppTooltip from '~/components/common/AppTooltip.vue'

interface Props {
  feedId: string
  feedTitle: string
}

const props = defineProps<Props>()

const emit = defineEmits<{
  markAsRead: [feedId: string]
  edit: [feedId: string]
}>()

const isOpen = ref(false)

const menuItems = computed(() => [
  { label: '标记为全部已读', icon: 'mdi:check-all' },
  { label: '编辑订阅源', icon: 'mdi:pencil' },
])

function handleMenuSelect(item: { label: string }) {
  if (item.label === '标记为全部已读') emit('markAsRead', props.feedId)
  if (item.label === '编辑订阅源') emit('edit', props.feedId)
  isOpen.value = false
}
</script>

<template>
  <AppDropdownMenu v-model:open="isOpen" :items="menuItems" @select="handleMenuSelect">
    <AppTooltip content="更多操作">
      <AppButton
        variant="ghost"
        size="sm"
        class="feed-action-trigger"
        aria-label="更多操作"
      >
        <Icon icon="mdi:dots-vertical" width="16" height="16" class="text-gray-500" />
      </AppButton>
    </AppTooltip>
  </AppDropdownMenu>
</template>

<style scoped>
.feed-action-trigger {
  width: 24px;
  height: 24px;
  min-height: 24px;
  padding: 0;
}
</style>

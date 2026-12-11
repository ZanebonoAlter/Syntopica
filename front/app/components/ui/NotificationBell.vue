<script setup lang="ts">
import { Icon } from '@iconify/vue'
import NotificationPanel from './NotificationPanel.vue'
import { useNotifications } from '~/composables/useNotifications'
import { useSchedulerStatus } from '~/composables/useSchedulerStatus'

withDefaults(defineProps<{ badge?: 'count' | 'dot' }>(), { badge: 'count' })

const open = ref(false)
const confirmingClear = ref(false)
const { unreadCount, openPanel, closePanel } = useNotifications()

const { analysisPaused, aiHealthy } = useSchedulerStatus()
const aiUnready = computed(() => !analysisPaused.value && !aiHealthy.value)
const bellLabel = computed(() => aiUnready.value ? '通知（AI 模型未就绪）' : '通知')

const badgeText = computed(() => {
  if (unreadCount.value <= 0) return ''
  return unreadCount.value > 99 ? '99+' : String(unreadCount.value)
})

async function handleOpenChange(value: boolean) {
  if (confirmingClear.value || open.value === value) return
  open.value = value
  if (value) {
    await openPanel()
  } else {
    closePanel()
  }
}

function onOutsideClick(e: MouseEvent) {
  if (!open.value || confirmingClear.value) return
  const target = e.target
  if (!(target instanceof Element)) return
  if (target.closest('.notif-bell-wrap, .notif-panel')) return
  open.value = false
  closePanel()
}

function onEscape(e: KeyboardEvent) {
  if (e.key === 'Escape' && open.value && !confirmingClear.value) {
    open.value = false
    closePanel()
  }
}

onMounted(() => {
  document.addEventListener('click', onOutsideClick)
  document.addEventListener('keydown', onEscape)
})

onUnmounted(() => {
  document.removeEventListener('click', onOutsideClick)
  document.removeEventListener('keydown', onEscape)
})
</script>

<template>
  <div class="notif-bell-wrap">
    <AppPopover :open="open" @update:open="handleOpenChange">
      <template #default>
        <AppTooltip :content="bellLabel" placement="bottom">
          <AppButton
            class="header-btn"
            variant="ghost"
            size="sm"
            data-testid="notification-bell"
            :aria-label="bellLabel"
          >
            <Icon
              :icon="aiUnready ? 'mdi:bell-alert' : 'mdi:bell-outline'"
              width="20"
              height="20"
              :class="aiUnready ? 'notif-bell--warning' : ''"
            />
            <span
              v-if="badge === 'dot' && unreadCount > 0"
              class="notif-dot"
              data-testid="notification-badge"
              aria-hidden="true"
            />
            <span
              v-else-if="badge === 'count' && badgeText"
              class="notif-badge"
              data-testid="notification-badge"
            >{{ badgeText }}</span>
          </AppButton>
        </AppTooltip>
      </template>
      <template #content>
        <NotificationPanel @close="handleOpenChange(false)" @confirming="confirmingClear = $event" />
      </template>
    </AppPopover>
  </div>
</template>

<style scoped>
.notif-bell-wrap {
  position: relative;
  display: inline-flex;
}

.notif-bell--warning {
  color: var(--color-warning);
}

.notif-dot {
  position: absolute;
  inset: 3px 3px auto auto;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--raw-red-500);
}

.notif-badge {
  position: absolute;
  top: 2px;
  right: 0;
  min-width: 1rem;
  height: 1rem;
  padding: 0 0.25rem;
  background: var(--color-accent);
  color: var(--color-text-inverted, #fff);
  border-radius: 0.5rem;
  font-size: 0.625rem;
  font-weight: 700;
  line-height: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 2px solid var(--color-bg-elevated);
  box-sizing: content-box;
}
</style>

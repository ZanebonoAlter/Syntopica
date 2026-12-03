<script setup lang="ts">
import AppSkeleton from '~/components/ui/AppSkeleton.vue'
import { Icon } from '@iconify/vue'
import NotificationItem from './NotificationItem.vue'
import { useNotifications } from '~/composables/useNotifications'
import { useSchedulerStatus } from '~/composables/useSchedulerStatus'
import { useHealthReprobe } from '~/composables/useHealthReprobe'
import { useConfirm } from '~/composables/useConfirm'
import type { AppNotification } from '~/api/notifications'

const emit = defineEmits<{ close: []; confirming: [value: boolean] }>()
const { confirm: confirmDialog } = useConfirm()

const {
  view,
  unreadCount,
  markRead,
  markAllRead,
  clearAll,
  hasMore,
  pageSize,
  fetchList,
  browsingSessionActive,
} = useNotifications()

const { analysisPaused, aiHealthy, loadSchedulersStatus } = useSchedulerStatus()
const { reprobing, reprobeHealth } = useHealthReprobe()

const aiUnready = computed(() => !analysisPaused.value && !aiHealthy.value)

async function onReprobe() {
  await reprobeHealth()
  await loadSchedulersStatus()
}

const markingAll = ref(false)
const loadingMore = ref(false)
const listEl = ref<HTMLElement | null>(null)

async function loadMore() {
  if (loadingMore.value || !hasMore()) return
  loadingMore.value = true
  try {
    await fetchList(view.value.list.length)
  } finally {
    loadingMore.value = false
  }
}

function onListScroll() {
  const el = listEl.value
  if (!el) return
  if (el.scrollTop + el.clientHeight >= el.scrollHeight - 24) {
    void loadMore()
  }
}

async function onMarkAllRead() {
  markingAll.value = true
  try {
    await markAllRead()
  } finally {
    markingAll.value = false
  }
}

async function onClear() {
  emit('confirming', true)
  let confirmed: boolean
  try {
    confirmed = await confirmDialog({
      title: '清空全部通知',
      message: '确认清空全部通知？此操作不可恢复。',
      confirmText: '清空',
      danger: true,
    })
  } finally {
    emit('confirming', false)
  }
  if (confirmed && await clearAll()) emit('close')
}

function onItemClick(item: AppNotification) {
  if (!item.is_read) void markRead(item.id)
  if (item.link_type === 'daily-report') {
    void navigateTo('/tags')
  }
  emit('close')
}

function relativeTime(created: string): string {
  const ts = new Date(created).getTime()
  if (Number.isNaN(ts)) return ''
  const diff = Date.now() - ts
  const min = Math.floor(diff / 60_000)
  if (min < 1) return '刚刚'
  if (min < 60) return `${min} 分钟前`
  const hour = Math.floor(min / 60)
  if (hour < 24) return `${hour} 小时前`
  const day = Math.floor(hour / 24)
  if (day === 1) return '昨天'
  return new Date(created).toLocaleDateString('zh-CN')
}
</script>

<template>
  <div class="notif-panel" data-testid="notification-panel" role="dialog" aria-label="通知">
    <div class="notif-panel__head">
      <h3 class="notif-panel__title">
        通知
        <span v-if="browsingSessionActive" class="notif-panel__hint" data-testid="panel-browsing-hint">已全部浏览</span>
      </h3>
      <AppButton
        class="notif-panel__mark-all"
        variant="ghost"
        size="sm"
        data-testid="mark-all-read"
        :loading="markingAll"
        @click="onMarkAllRead"
      >
        全部已读
      </AppButton>
    </div>

    <div v-if="aiUnready" class="notif-panel__status" data-testid="panel-system-status" role="alert">
      <Icon icon="mdi:alert" width="16" height="16" class="shrink-0" />
      <span class="notif-panel__status-text">AI 模型未就绪（LLM/Embedding 未连通），分析暂停运行</span>
      <div class="notif-panel__status-actions">
        <AppButton
          class="notif-panel__status-action"
          variant="ghost"
          size="sm"
          data-testid="panel-system-reprobe"
          :loading="reprobing"
          @click="onReprobe"
        >
          {{ reprobing ? '检测中…' : '重新检测' }}
        </AppButton>
        <NuxtLink
          to="/settings?section=ai-health"
          class="notif-panel__status-action"
          data-testid="panel-system-config"
          @click="emit('close')"
        >
          去配置
        </NuxtLink>
      </div>
    </div>

    <div ref="listEl" class="notif-panel__list" @scroll.passive="onListScroll">
      <template v-if="view.loading && view.list.length === 0">
        <AppSkeleton v-for="i in 3" :key="i" variant="rect" :height="64" class="notif-skeleton" data-testid="panel-skeleton" />
      </template>

      <div v-else-if="view.error" class="notif-empty" data-testid="panel-error">
        <Icon icon="mdi:alert-circle-outline" width="32" height="32" />
        <p>{{ view.error }}</p>
        <AppButton variant="secondary" size="sm" @click="fetchList(0)">重试</AppButton>
      </div>

      <div v-else-if="view.list.length === 0" class="notif-empty" data-testid="panel-empty">
        <Icon icon="mdi:bell-off-outline" width="32" height="32" />
        <p>暂无通知</p>
        <p class="notif-empty__sub">任务完成/失败时会出现通知</p>
      </div>

      <template v-else>
        <NotificationItem
          v-for="item in view.list"
          :key="item.id"
          :item="item"
          :highlight-unread="browsingSessionActive && !item.is_read"
          @click="onItemClick(item)"
          @mark-read="markRead(item.id)"
        />
        <div v-if="loadingMore" class="notif-panel__loading-more" data-testid="panel-loading-more">加载中…</div>
      </template>
    </div>

    <div class="notif-panel__foot">
      <AppButton variant="ghost" size="sm" data-testid="panel-view-all" @click="$router.push('/settings?section=queues')">
        设置
      </AppButton>
      <AppButton class="notif-panel__danger" variant="ghost" size="sm" data-testid="panel-clear" @click="onClear">
        清空
      </AppButton>
    </div>
  </div>
</template>

<style scoped>
.notif-panel {
  width: min(380px, 92vw);
  max-height: 480px;
  display: flex;
  flex-direction: column;
  background: var(--color-bg-elevated);
  overflow: hidden;
}

.notif-panel__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.75rem 1rem;
  border-bottom: 1px solid var(--color-border-subtle);
}

.notif-panel__title {
  font-size: 0.9375rem;
  font-weight: 700;
  color: var(--color-text-primary);
  margin: 0;
}

.notif-panel__hint {
  font-size: 0.75rem;
  font-weight: 400;
  color: var(--color-text-muted);
  margin-left: 0.375rem;
}

.notif-panel__mark-all {
  color: var(--color-text-secondary);
}

.notif-panel__status {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 10px;
  margin: 0.5rem 1rem 0;
  padding: 8px 12px;
  border-radius: 8px;
  font-size: 0.8125rem;
  background: var(--color-warning-bg, rgba(196, 136, 60, 0.12));
  border: 1px solid var(--color-warning-border, rgba(196, 136, 60, 0.35));
  color: var(--color-warning);
}

.notif-panel__status-text {
  flex: 1;
  min-width: 0;
}

.notif-panel__status-actions {
  display: flex;
  gap: 10px;
  flex-shrink: 0;
}

.notif-panel__status-action {
  flex-shrink: 0;
  font-weight: 600;
  color: var(--color-link);
  text-decoration: underline;
  white-space: nowrap;
  font-size: 0.8125rem;
}

.notif-panel__list {
  overflow-y: auto;
  flex: 1;
  min-height: 0;
}

.notif-skeleton {
  margin: 0.5rem 1rem;
}

.notif-empty {
  padding: 2.5rem 1rem;
  text-align: center;
  color: var(--color-text-muted);
  font-size: 0.8125rem;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.5rem;
}

.notif-empty__sub {
  font-size: 0.6875rem;
  opacity: 0.8;
}

.notif-panel__loading-more {
  text-align: center;
  padding: 0.5rem;
  font-size: 0.75rem;
  color: var(--color-text-muted);
}

.notif-panel__foot {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 0.5rem 1rem;
  border-top: 1px solid var(--color-border-subtle);
}

.notif-panel__danger {
  color: var(--color-error);
}
</style>

<script setup lang="ts">
import { Icon } from '@iconify/vue'
import AppButton from '~/components/ui/AppButton.vue'
import AppPagination from '~/components/ui/AppPagination.vue'
import AppSkeleton from '~/components/ui/AppSkeleton.vue'
import AppTooltip from '~/components/common/AppTooltip.vue'
import { useTagQueueApi, type TagQueueStatus, type TagQueueTask } from '~/api'
import { useEventStream } from '~/composables/useEventStream'
import { EVENT_TYPES } from '~/utils/eventTypes'

const props = withDefaults(defineProps<{
  autoRefresh?: boolean
  allowRetagToday?: boolean
}>(), { autoRefresh: true, allowRetagToday: true })

const loading = ref(false)
const error = ref<string | null>(null)
const statusError = ref<string | null>(null)
const status = ref<TagQueueStatus | null>(null)
const listLoaded = ref(false)
const tasks = ref<TagQueueTask[]>([])
const totalTasks = ref(0)
const statusFilter = ref('')
const currentPage = ref(1)
const pageSize = 20
const retrying = ref(false)
const retaggingToday = ref(false)

let refreshTimer: ReturnType<typeof setInterval> | null = null
let disposed = false
let refreshDebounce: ReturnType<typeof setTimeout> | null = null

const api = useTagQueueApi()

// 通过统一事件流订阅标签事件，触发队列刷新
const refreshOnEvent = () => {
  if (refreshDebounce) clearTimeout(refreshDebounce)
  refreshDebounce = setTimeout(() => {
    loadStatus()
    loadTasks()
  }, 500)
}

const stream = props.autoRefresh ? useEventStream() : null
const unsubCompleted = stream?.on(EVENT_TYPES.TAG_COMPLETED, refreshOnEvent)
const unsubFailed = stream?.on(EVENT_TYPES.TAG_FAILED, refreshOnEvent)

async function loadStatus() {
  try {
    const response = await api.getStatus()
    if (!response.success || !response.data) throw new Error(response.error || '未收到队列状态')
    status.value = response.data
    statusError.value = null
  } catch (err) {
    statusError.value = err instanceof Error ? err.message : '读取失败'
  }
}

let tasksRequestId = 0

async function loadTasks() {
  const requestId = ++tasksRequestId
  const filter = statusFilter.value || undefined
  const page = currentPage.value
  const requestPage = (offset: number) => api.getTasks({ status: filter, limit: pageSize, offset })

  loading.value = true
  error.value = null
  try {
    let response = await requestPage((page - 1) * pageSize)
    if (requestId !== tasksRequestId) return
    if (response.success && response.data?.tasks.length === 0 && page > 1) {
      currentPage.value = 1
      response = await requestPage(0)
      if (requestId !== tasksRequestId) return
    }
    if (response.success && response.data) {
      tasks.value = response.data.tasks
      totalTasks.value = response.data.total
      listLoaded.value = true
    } else {
      throw new Error(response.error || '加载任务列表失败')
    }
  } catch (err) {
    if (requestId === tasksRequestId) error.value = err instanceof Error ? err.message : '加载失败'
  } finally {
    if (requestId === tasksRequestId) loading.value = false
  }
}

async function retryFailed() {
  if (retrying.value) return
  retrying.value = true
  try {
    const response = await api.retryFailed()
    if (response.success) {
      await Promise.all([loadStatus(), loadTasks()])
    }
  } catch (err) {
    console.error('Failed to retry:', err)
  } finally {
    retrying.value = false
  }
}

async function retagToday() {
  retaggingToday.value = true
  try {
    const response = await api.retagToday()
    if (response.success) {
      await Promise.all([loadStatus(), loadTasks()])
    }
  } catch (err) {
    console.error('Failed to retag today:', err)
  } finally {
    retaggingToday.value = false
  }
}

function getStatusStyle(s: string) {
  switch (s) {
    case 'pending': return { background: 'var(--color-warning-subtle)', color: 'var(--color-warning-text)' }
    case 'leased': return { background: 'var(--color-link-subtle)', color: 'var(--color-link)' }
    case 'completed': return { background: 'var(--color-success-subtle)', color: 'var(--color-success-text)' }
    case 'failed': return { background: 'var(--color-error-subtle)', color: 'var(--color-error-text)' }
    default: return { background: 'var(--color-panel-sunken)', color: 'var(--glass-text-secondary)' }
  }
}

function getStatusLabel(s: string) {
  switch (s) {
    case 'pending': return '待处理'
    case 'leased': return '打标中'
    case 'completed': return '已完成'
    case 'failed': return '失败'
    default: return s
  }
}

function formatDate(dateStr: string | null) {
  if (!dateStr) return ''
  return new Date(dateStr).toLocaleString('zh-CN')
}

/** 面板计数语义（notification-center/tag-queue-progress-chip）：活跃量=pending+leased 主展示；今日完成取 completed_today（旧后端未合入时回退显示累计 completed 并在标签注明累计） */
const activeCount = computed(() => {
  const current = status.value
  return current?.pending != null && current.processing != null ? current.pending + current.processing : null
})
const hasCompletedToday = computed(() => status.value?.completed_today != null)
const completedDisplay = computed(() => status.value?.completed_today ?? status.value?.completed)

/** 列表已对账：只在抽屉的手动刷新模式下判空态，设置页的自动刷新模式保持原样。 */
const listSettled = computed(() => !props.autoRefresh && listLoaded.value && !loading.value && !error.value)
/** 真空库：一条任务都没有。优先信状态接口的 total；状态读不到时只有「无筛选 + 列表为空」才算。 */
const queueEmpty = computed(() => listSettled.value && totalTasks.value === 0
  && (status.value?.total != null ? status.value.total === 0 : !statusFilter.value))
/** 筛选后为空：队列里有任务，只是没有符合当前筛选的（与真空库是两种态）。 */
const filterEmpty = computed(() => listSettled.value && !!statusFilter.value && tasks.value.length === 0 && !queueEmpty.value)
/** 两种空态下三数卡与「重试失败 (N)」一律随态降级：不显示读数，也不填 0。 */
const readingsHidden = computed(() => (!props.autoRefresh && loading.value) || queueEmpty.value || filterEmpty.value)
const list = ref<HTMLElement | null>(null)
const moreBelow = ref(false)

function updateFade() {
  const el = list.value
  moreBelow.value = !!el && el.scrollHeight - el.clientHeight - el.scrollTop > 1
}

watch(list, (el, _, onCleanup) => {
  updateFade()
  if (!el || typeof ResizeObserver === 'undefined') return
  const observer = new ResizeObserver(updateFade)
  observer.observe(el)
  onCleanup(() => observer.disconnect())
}, { flush: 'post' })
watch(tasks, updateFade, { flush: 'post' })

const totalPages = computed(() => Math.max(1, Math.ceil(totalTasks.value / pageSize)))

function changePage(page: number) {
  currentPage.value = page
  loadTasks()
}

function changeFilter(value: string) {
  statusFilter.value = value
  currentPage.value = 1
  loadTasks()
}

async function refreshAll() {
  await Promise.all([loadStatus(), loadTasks()])
}

onMounted(async () => {
  await refreshAll()
  if (!disposed && props.autoRefresh) refreshTimer = setInterval(loadStatus, 30000)
})

onUnmounted(() => {
  disposed = true
  unsubCompleted?.()
  unsubFailed?.()
  if (refreshTimer) {
    clearInterval(refreshTimer)
  }
  if (refreshDebounce) {
    clearTimeout(refreshDebounce)
  }
})
</script>

<template>
  <div class="queue-panel space-y-4">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <AppSectionHeader title="标签打标队列" description="追踪文章自动打标进度" icon-name="mdi:tag-multiple" />
      <div class="flex items-center gap-2">
        <AppButton v-if="allowRetagToday" :loading="retaggingToday" @click="retagToday">重打今日标签</AppButton>
        <AppTooltip content="刷新队列">
          <AppButton variant="ghost" class="queue-panel__ghost" aria-label="刷新队列" @click="refreshAll">
            <Icon icon="mdi:refresh" width="16" height="16" />
          </AppButton>
        </AppTooltip>
        <AppButton
          v-if="!statusError && !readingsHidden && status?.failed != null && status.failed > 0"
          :loading="retrying"
          @click="retryFailed"
        >
          重试失败 ({{ status.failed }})
        </AppButton>
      </div>
    </div>

    <div v-if="statusError" class="queue-problem" role="status">
      <span>读取打标队列统计失败：{{ statusError }}</span>
      <AppButton size="sm" variant="secondary" class="queue-panel__secondary" @click="loadStatus">重试</AppButton>
    </div>
    <div v-if="status && !statusError && !readingsHidden" class="grid grid-cols-3 gap-3">
      <div v-if="activeCount != null" class="rounded-lg p-3" style="background: var(--glass-card); border: 1px solid var(--color-border-subtle)" data-testid="queue-active-count">
        <div class="text-2xl font-bold" style="color: var(--color-link)">{{ activeCount }}</div>
        <div class="text-xs" style="color: var(--glass-text-secondary)">活跃任务（待处理+打标中）</div>
      </div>
      <div v-if="completedDisplay != null" class="rounded-lg p-3" style="background: var(--glass-card); border: 1px solid var(--color-border-subtle)" data-testid="queue-completed-today">
        <div class="text-2xl font-bold" style="color: var(--color-success-text)">{{ completedDisplay }}</div>
        <div class="text-xs" style="color: var(--glass-text-secondary)">{{ hasCompletedToday ? '今日完成' : '已完成（累计）' }}</div>
      </div>
      <div v-if="status.failed != null" class="rounded-lg p-3" style="background: var(--glass-card); border: 1px solid var(--color-border-subtle)" data-testid="queue-failed-count">
        <div class="text-2xl font-bold" style="color: var(--color-error-text)">{{ status.failed }}</div>
        <div class="text-xs" style="color: var(--glass-text-secondary)">失败</div>
      </div>
    </div>

    <div v-if="!queueEmpty" class="flex flex-wrap items-center gap-2">
      <span class="text-sm" style="color: var(--color-text-muted)">筛选:</span>
      <AppButton
        v-for="s in ['', 'pending', 'leased', 'completed', 'failed']"
        :key="s"
        size="sm"
        :variant="statusFilter === s ? 'primary' : 'ghost'"
        :aria-pressed="statusFilter === s"
        :class="['rounded-full', statusFilter === s ? '' : 'queue-panel__ghost']"
        @click="changeFilter(s)"
      >
        {{ s === '' ? '全部' : getStatusLabel(s) }}
      </AppButton>
    </div>

    <div class="glass-state-stack">
      <Transition name="glass-state">
        <div v-if="loading" role="status" aria-label="正在读取任务列表">
          <AppSkeleton v-for="row in 3" :key="row" variant="rect" width="100%" :height="76" class="queue-skeleton mb-3 rounded-xl" />
        </div>

        <div v-else-if="error" class="queue-problem" role="status">
          <span>读取打标任务列表失败：{{ error }}</span>
          <AppButton size="sm" variant="secondary" class="queue-panel__secondary" @click="loadTasks">重试</AppButton>
        </div>

        <div v-else-if="tasks.length === 0" class="py-6 text-sm text-(--glass-text-secondary)">
          <p v-if="filterEmpty">没有符合当前筛选的打标任务。</p>
          <p v-else>没有打标任务入队，当前没有任务可处理。</p>
          <AppButton v-if="filterEmpty" size="sm" variant="secondary" class="queue-panel__secondary mt-2" @click="changeFilter('')">看全部</AppButton>
        </div>

        <div v-else class="queue-list-frame" :data-more="moreBelow || undefined">
          <ul ref="list" class="queue-list scroll-thin" aria-label="打标任务" tabindex="0" @scroll.passive="updateFade">
            <li v-for="(task, index) in tasks" :key="task.id" class="queue-row"
              :class="{ 'queue-row--entering': index < 9 }" :style="index < 9 ? { '--queue-row-index': index } : undefined">
              <p class="queue-title line-clamp-2">{{ task.article_title || '未命名文章' }}</p>
              <p class="queue-meta truncate">
                <span v-if="task.feed_name_snapshot">{{ task.feed_name_snapshot }} · </span>
                <time v-if="task.created_at" :datetime="task.created_at">{{ formatDate(task.created_at) }}</time>
              </p>
              <div class="queue-row-status">
                <span class="queue-pill" :style="getStatusStyle(task.status)">{{ getStatusLabel(task.status) }}</span>
                <span v-if="task.attempt_count != null && task.max_attempts != null" class="queue-attempts">重试 {{ task.attempt_count }} / {{ task.max_attempts }}</span>
                <span v-if="task.last_error" class="queue-task-error truncate" :title="task.last_error">{{ task.last_error }}</span>
              </div>
            </li>
          </ul>
        </div>
      </Transition>
    </div>

    <AppPagination
      v-if="!loading && !error && totalPages > 1"
      class="queue-panel__secondary"
      :page="currentPage"
      :total="totalTasks"
      :per-page="pageSize"
      aria-label="标签队列分页"
      @update:page="changePage"
    />
  </div>
</template>

<style scoped>
.queue-panel { font-family: var(--font-sans); color: var(--glass-text); }
/* 次级按钮底色走面板冷白：Nuxt UI outline 的底色读 --ui-bg，hover / 按下读 --ui-bg-elevated，全局值是暖米色。
   只在这几个按钮自身重绑（分页挂在 nav 上往下继承），全局 token 与主按钮不动（R-24）。 */
.queue-panel__secondary { --ui-bg: var(--panel-paper); --ui-bg-elevated: var(--glass-card); }
/* ghost 按钮静息透明，只有 hover / 按下读 --ui-bg-elevated（全局是暖米色）：只重绑这几个按钮自身（R-25）。 */
.queue-panel__ghost { --ui-bg-elevated: var(--glass-card); }
.queue-problem {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 12px;
  border-inline-start: 2px solid var(--color-error);
  border-radius: 6px;
  background: var(--color-error-subtle);
  color: var(--color-error-text);
  font-size: 13px;
}
.queue-skeleton :deep(.app-skeleton__line) { background-color: var(--color-panel-skeleton); }
.queue-skeleton :deep(.app-skeleton__sheen) { animation-iteration-count: 1; }
.queue-list-frame { position: relative; }
.queue-list-frame[data-more]::after {
  content: '';
  position: absolute;
  pointer-events: none;
  inset: auto 0 0;
  height: 24px;
  background: linear-gradient(to bottom, transparent, var(--glass-card));
}
.queue-list {
  display: grid;
  gap: 12px;
  max-height: min(480px, 42dvh);
  overflow-y: auto;
  overscroll-behavior: contain;
  margin: 0;
  padding: 0 2px;
}
.queue-row {
  display: grid;
  grid-template-rows: 28px 14px 16px;
  align-content: center;
  gap: 2px;
  height: 76px;
  padding: 0 10px;
  border: 1px solid var(--glass-edge);
  border-radius: 12px;
  background: var(--glass-card);
  font-size: 12px;
}
.queue-row {
  opacity: 1;
  transform: none;
  transition: transform var(--duration-fast) var(--ease-standard),
    box-shadow var(--duration-fast) var(--ease-standard);
}
.queue-row--entering {
  animation: queue-row-enter var(--duration-base) var(--ease-spring)
    calc(var(--queue-row-index, 0) * var(--duration-fast) / 3) backwards;
}
@keyframes queue-row-enter {
  from { opacity: 0; transform: translateY(8px); }
}
@media (hover: hover) {
  .queue-row:hover { transform: translateY(-1px); box-shadow: var(--shadow-subtle); }
}
@media (prefers-reduced-motion: reduce) {
  .queue-row--entering { animation: none; }
  .queue-row, .queue-row:hover { transition: none; transform: none; }
}
.queue-title { overflow-wrap: anywhere; font-size: 13px; font-weight: 600; line-height: 14px; }
.queue-meta { color: var(--glass-text-secondary); line-height: 14px; }
.queue-row-status { display: flex; align-items: center; gap: 8px; min-width: 0; line-height: 16px; }
.queue-pill { flex: none; padding-inline: 6px; border-radius: 6px; }
.queue-attempts { flex: none; font-variant-numeric: tabular-nums; }
.queue-task-error { min-width: 0; color: var(--color-error-text); }
</style>

<script setup lang="ts">
import { Icon } from '@iconify/vue'
import AppButton from '~/components/ui/AppButton.vue'
import AppPagination from '~/components/ui/AppPagination.vue'
import AppSkeleton from '~/components/ui/AppSkeleton.vue'
import AppTooltip from '~/components/common/AppTooltip.vue'
import { useEmbeddingQueueApi, type EmbeddingQueueStatus, type EmbeddingQueueTask } from '~/api'

const props = withDefaults(defineProps<{ autoRefresh?: boolean }>(), { autoRefresh: true })

const loading = ref(false)
const error = ref<string | null>(null)
const statusError = ref<string | null>(null)
const status = ref<EmbeddingQueueStatus | null>(null)
const listLoaded = ref(false)
const tasks = ref<EmbeddingQueueTask[]>([])
const totalTasks = ref(0)
const statusFilter = ref('')
const currentPage = ref(1)
const pageSize = 20
const retrying = ref(false)

let refreshTimer: ReturnType<typeof setInterval> | null = null
let disposed = false

const api = useEmbeddingQueueApi()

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

function getStatusStyle(s: string) {
  switch (s) {
    case 'pending': return { background: 'var(--color-warning-subtle)', color: 'var(--color-warning-text)' }
    case 'processing': return { background: 'var(--color-link-subtle)', color: 'var(--color-link)' }
    case 'completed': return { background: 'var(--color-success-subtle)', color: 'var(--color-success-text)' }
    case 'failed': return { background: 'var(--color-error-subtle)', color: 'var(--color-error-text)' }
    default: return { background: 'var(--color-panel-sunken)', color: 'var(--glass-text-secondary)' }
  }
}

function getStatusLabel(s: string) {
  switch (s) {
    case 'pending': return '待处理'
    case 'processing': return '处理中'
    case 'completed': return '已完成'
    case 'failed': return '失败'
    default: return s
  }
}

function formatDate(dateStr: string | null) {
  if (!dateStr) return ''
  return new Date(dateStr).toLocaleString('zh-CN')
}

const activeCount = computed(() => {
  const current = status.value
  return current?.pending != null && current.processing != null ? current.pending + current.processing : null
})

const progressPercent = computed(() => {
  const current = status.value
  if (current?.total == null || current.total <= 0 || current.completed == null) return null
  return Math.round((current.completed / current.total) * 100)
})

/** 列表已对账：只在抽屉的手动刷新模式下判空态，设置页的自动刷新模式保持原样。 */
const listSettled = computed(() => !props.autoRefresh && listLoaded.value && !loading.value && !error.value)
/** 真空库：一条任务都没有。优先信状态接口的 total；状态读不到时只有「无筛选 + 列表为空」才算。 */
const queueEmpty = computed(() => listSettled.value && totalTasks.value === 0
  && (status.value?.total != null ? status.value.total === 0 : !statusFilter.value))
/** 筛选后为空：队列里有任务，只是没有符合当前筛选的（与真空库是两种态）。 */
const filterEmpty = computed(() => listSettled.value && !!statusFilter.value && tasks.value.length === 0 && !queueEmpty.value)
/** 两种空态下三数卡、「重试失败 (N)」与进度读数一律随态降级：不显示读数，也不填 0。 */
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
  if (!disposed && props.autoRefresh) refreshTimer = setInterval(loadStatus, 5000)
})

onUnmounted(() => {
  disposed = true
  if (refreshTimer) {
    clearInterval(refreshTimer)
  }
})
</script>

<template>
  <div class="queue-panel space-y-4">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <AppSectionHeader title="Embedding 队列" :description="props.autoRefresh ? '实时追踪embedding生成进度' : '手动刷新 · embedding 生成进度'" icon-name="mdi:playlist-check" />
      <div class="flex items-center gap-2">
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
      <span>读取向量队列统计失败：{{ statusError }}</span>
      <AppButton size="sm" variant="secondary" class="queue-panel__secondary" @click="loadStatus">重试</AppButton>
    </div>
    <div v-if="status && !statusError && !readingsHidden" class="grid gap-3" :class="props.autoRefresh ? 'grid-cols-4' : 'grid-cols-3'">
      <div v-if="!props.autoRefresh && activeCount != null" class="rounded-lg p-3" style="background: var(--glass-card); border: 1px solid var(--color-border-subtle)" :title="`待处理 ${status.pending} · 处理中 ${status.processing}`">
        <div class="text-2xl font-bold" style="color: var(--color-link)">{{ activeCount }}</div>
        <div class="text-xs" style="color: var(--glass-text-secondary)">活跃任务</div>
      </div>
      <div v-if="(props.autoRefresh || activeCount == null) && status.pending != null" class="rounded-lg p-3" style="background: var(--glass-card); border: 1px solid var(--color-border-subtle)">
        <div class="text-2xl font-bold" style="color: var(--color-warning-text)">{{ status.pending }}</div>
        <div class="text-xs" style="color: var(--glass-text-secondary)">待处理</div>
      </div>
      <div v-if="(props.autoRefresh || activeCount == null) && status.processing != null" class="rounded-lg p-3" style="background: var(--glass-card); border: 1px solid var(--color-border-subtle)">
        <div class="text-2xl font-bold" style="color: var(--color-link)">{{ status.processing }}</div>
        <div class="text-xs" style="color: var(--glass-text-secondary)">处理中</div>
      </div>
      <div v-if="status.completed != null" class="rounded-lg p-3" style="background: var(--glass-card); border: 1px solid var(--color-border-subtle)">
        <div class="text-2xl font-bold" style="color: var(--color-success-text)">{{ status.completed }}</div>
        <div class="text-xs" style="color: var(--glass-text-secondary)">已完成</div>
      </div>
      <div v-if="status.failed != null" class="rounded-lg p-3" style="background: var(--glass-card); border: 1px solid var(--color-border-subtle)">
        <div class="text-2xl font-bold" style="color: var(--color-error-text)">{{ status.failed }}</div>
        <div class="text-xs" style="color: var(--glass-text-secondary)">失败</div>
      </div>
    </div>

    <div v-if="status && !statusError && !readingsHidden && progressPercent != null" class="space-y-1">
      <div class="flex justify-between text-xs" style="color: var(--glass-text-secondary)">
        <span>总体进度</span>
        <span>{{ progressPercent }}% ({{ status.completed }}/{{ status.total }})</span>
      </div>
      <div class="h-2 rounded-full overflow-hidden" style="background: var(--color-panel-sunken)">
        <div
          class="h-full "
          style="background: var(--color-accent)"
          :style="{ width: `${progressPercent}%` }"
        />
      </div>
    </div>

    <div v-if="!queueEmpty" class="flex flex-wrap items-center gap-2">
      <span class="text-sm" style="color: var(--color-text-muted)">筛选:</span>
      <AppButton
        v-for="s in ['', 'pending', 'processing', 'completed', 'failed']"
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
          <span>读取向量任务列表失败：{{ error }}</span>
          <AppButton size="sm" variant="secondary" class="queue-panel__secondary" @click="loadTasks">重试</AppButton>
        </div>

        <div v-else-if="tasks.length === 0" class="py-6 text-sm text-(--glass-text-secondary)">
          <p v-if="filterEmpty">没有符合当前筛选的向量任务。</p>
          <p v-else>没有向量任务入队，当前没有任务可处理。</p>
          <AppButton v-if="filterEmpty" size="sm" variant="secondary" class="queue-panel__secondary mt-2" @click="changeFilter('')">看全部</AppButton>
        </div>

        <div v-else class="queue-list-frame" :data-more="moreBelow || undefined">
          <ul ref="list" class="queue-list scroll-thin" aria-label="向量任务" tabindex="0" @scroll.passive="updateFade">
            <li v-for="(task, index) in tasks" :key="task.id" class="queue-row"
              :class="{ 'queue-row--entering': index < 9 }" :style="index < 9 ? { '--queue-row-index': index } : undefined">
              <p class="queue-title line-clamp-2">{{ task.tag?.label || '未命名标签' }}</p>
              <p class="queue-meta truncate">
                <span v-if="task.tag?.category">{{ task.tag.category }} · </span>
                <time v-if="task.created_at" :datetime="task.created_at">{{ formatDate(task.created_at) }}</time>
                <time v-if="task.completed_at" :datetime="task.completed_at"> · 完成 {{ formatDate(task.completed_at) }}</time>
              </p>
              <div class="queue-row-status">
                <span class="queue-pill" :style="getStatusStyle(task.status)">{{ getStatusLabel(task.status) }}</span>
                <span v-if="task.retry_count != null" class="queue-attempts">重试 {{ task.retry_count }}</span>
                <span v-if="task.error_message" class="queue-task-error truncate" :title="task.error_message">{{ task.error_message }}</span>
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
      aria-label="Embedding 队列分页"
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

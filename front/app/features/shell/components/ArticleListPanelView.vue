<script setup lang="ts">
import { inject, ref, watch } from 'vue'
import { Icon } from '@iconify/vue'
import { useVirtualList } from '@vueuse/core'
import AppTooltip from '~/components/common/AppTooltip.vue'
import AppGlassSurface from '~/components/ui/AppGlassSurface.vue'
import { ArticleCardView as ArticleCard } from '~/features/articles/public'
import { FEED_LIST_SCROLL_BRIDGE } from './feedListScrollBridge'
import type { Article } from '~/types'

interface Props {
  embedded?: boolean
  articles: Article[]
  selectedCategory?: string | null
  selectedFeed?: string | null
  selectedArticle?: Article | null
  loading?: boolean
  failed?: boolean
  hasMore?: boolean
  total?: number
  scopeLabel?: string
  markAllReadBlock?: string | null
  markAllReadReasonId?: string
  startDate?: string
  endDate?: string
}

const props = withDefaults(defineProps<Props>(), {
  embedded: false,
  selectedCategory: null,
  selectedFeed: null,
  selectedArticle: null,
  loading: false,
  hasMore: false,
  total: 0,
  startDate: '',
  endDate: '',
})

const emit = defineEmits<{
  refresh: []
  markAllRead: []
  retry: []
  articleClick: [article: Article]
  articleFavorite: [id: string]
  loadMore: []
  dateFilterChange: [startDate: string, endDate: string]
  dateFilterClear: []
}>()

const markAllReadTooltipOpen = ref(false)
watch(() => props.markAllReadBlock, () => { markAllReadTooltipOpen.value = false })

function onMarkAllReadClick() {
  if (props.markAllReadBlock) {
    markAllReadTooltipOpen.value = true
    return
  }
  emit('markAllRead')
}

const feedsStore = useFeedsStore()

const ROW_HEIGHT = 100
const ROW_GAP = 8

const listContainerRef = ref<HTMLElement | null>(null)

const { list, containerProps, wrapperProps } = useVirtualList(
  toRef(() => props.articles),
  { itemHeight: ROW_HEIGHT + ROW_GAP, overscan: 5 }
)

// 窄屏滚动记忆桥（任务 3.1，design.md D4）：把虚拟列表滚动容器注册给 FeedLayoutShell，
// 供列表/阅读切换时记忆与恢复 scrollTop；宽屏无 provide 方，inject 落空即不注册
const scrollBridge = inject(FEED_LIST_SCROLL_BRIDGE, null)

function onContainerScroll(event: Event) {
  const target = event.target as HTMLElement
  if (!target) return

  const scrollBottom = target.scrollHeight - target.scrollTop - target.clientHeight
  if (scrollBottom < 100 && props.hasMore && !props.loading && !props.failed) {
    emit('loadMore')
  }
}

watch(containerProps.ref, (el) => {
  if (el) {
    el.addEventListener('scroll', onContainerScroll)
  }
  if (scrollBridge) {
    scrollBridge.el = el
  }
}, { immediate: true })

onUnmounted(() => {
  if (containerProps.ref.value) {
    containerProps.ref.value.removeEventListener('scroll', onContainerScroll)
  }
  if (scrollBridge) {
    scrollBridge.el = null
  }
})

interface QuickDateOption {
  label: string
  days: number
}

const quickDateOptions: QuickDateOption[] = [
  { label: '1天内', days: 1 },
  { label: '3天内', days: 3 },
  { label: '7天内', days: 7 },
  { label: '30天内', days: 30 },
]

const currentFeed = computed(() => props.selectedFeed ? feedsStore.feeds.find(feed => feed.id === props.selectedFeed) ?? null : null)

watch(() => props.startDate, (val) => {
  localStartDate.value = val
})

watch(() => props.endDate, (val) => {
  localEndDate.value = val
})

const panelTitle = computed(() => {
  if (currentFeed.value) return currentFeed.value.title
  if (props.selectedCategory === 'favorites') return '收藏夹'
  if (props.selectedCategory === 'uncategorized') return '未分类文章'
  if (props.selectedCategory) return '分类文章'
  return '全部文章'
})

// ---------- 头部浮层（日期面板 / 订阅状态 popover） ----------
const showDateFilter = ref(false)
const localStartDate = ref(props.startDate)
const localEndDate = ref(props.endDate)
const selectedQuickDate = ref<number | null>(null)
const feedPopOpen = ref(false)

watch(feedPopOpen, (open) => {
  if (open) showDateFilter.value = false
})
watch(showDateFilter, (open) => {
  if (open) feedPopOpen.value = false
})

const datePickerValue = computed<[string, string] | null>(() => (
  localStartDate.value && localEndDate.value
    ? [localStartDate.value, localEndDate.value]
    : null
))

const dateFilterActive = computed(() => Boolean(localStartDate.value || localEndDate.value || selectedQuickDate.value))

const dateFilterLabel = computed(() => {
  if (selectedQuickDate.value) return `${selectedQuickDate.value}天内`
  if (localStartDate.value && localEndDate.value) return `${localStartDate.value} ~ ${localEndDate.value}`
  return localStartDate.value || localEndDate.value || ''
})

function onDateRangeChange(value: string | [string, string]) {
  if (!Array.isArray(value)) return
  const [start, end] = value
  localStartDate.value = start
  localEndDate.value = end
  selectedQuickDate.value = null
}

const feedStatusItems = computed(() => {
  if (!currentFeed.value) return []

  const refresh = currentFeed.value.refreshStatus
  return [
    {
      label: '刷新',
      value: refresh === 'refreshing'
        ? '进行中'
        : refresh === 'success'
          ? '正常'
          : refresh === 'error'
            ? '失败'
            : '空闲',
      tone: refresh === 'error' ? 'danger' : refresh === 'success' ? 'success' : refresh === 'refreshing' ? 'info' : 'neutral',
      spinning: refresh === 'refreshing',
    },
    {
      label: '总结',
      value: currentFeed.value.articleSummaryEnabled ? '开启' : '关闭',
      tone: currentFeed.value.articleSummaryEnabled ? 'success' : 'neutral',
      spinning: false,
    },
    {
      label: '抓取',
      value: currentFeed.value.firecrawlEnabled ? '开启' : '关闭',
      tone: currentFeed.value.firecrawlEnabled ? 'info' : 'neutral',
      spinning: false,
    },
  ]
})

// ---------- 日期筛选 ----------
function applyQuickDateFilter(days: number) {
  if (selectedQuickDate.value === days) {
    selectedQuickDate.value = null
    clearDateFilter()
    return
  }

  selectedQuickDate.value = days
  const end = new Date()
  const start = new Date()
  start.setDate(start.getDate() - days)

  localStartDate.value = start.toISOString().split('T')[0] || ''
  localEndDate.value = end.toISOString().split('T')[0] || ''
  emit('dateFilterChange', localStartDate.value, localEndDate.value)
}

function applyCustomDateFilter() {
  showDateFilter.value = false
  emit('dateFilterChange', localStartDate.value, localEndDate.value)
}

function clearDateFilter() {
  localStartDate.value = ''
  localEndDate.value = ''
  showDateFilter.value = false
  selectedQuickDate.value = null
  emit('dateFilterClear')
}

// ---------- 行交互 ----------
function handleArticleClick(article: Article) {
  emit('articleClick', article)
}

function handleFavorite(id: string) {
  emit('articleFavorite', id)
}

import '~/components/layout/ArticleListPanel.css'
</script>

<template>
  <AppGlassSurface class="article-list-panel">
    <div class="panel-header">
      <h2 class="header-title">{{ scopeLabel ?? panelTitle }}</h2>
      <span v-if="props.articles.length && props.total > 0" class="article-count" :class="{ 'shrink-0': scopeLabel }">{{ scopeLabel && scopeLabel !== '全部文章' ? `· ${props.total} 篇` : props.total }}</span>

      <span v-if="dateFilterActive" class="filter-chip">
        <span class="filter-chip-text">{{ dateFilterLabel }}</span>
        <AppButton variant="ghost" size="sm" class="filter-chip-clear" aria-label="清除日期筛选" @click="clearDateFilter">
          <Icon icon="mdi:close" width="11" height="11" />
        </AppButton>
      </span>

      <span class="header-spacer"></span>

      <AppButton
        v-if="embedded" variant="ghost" size="sm" class="header-icon-btn"
        aria-label="刷新文章" @click="emit('refresh')"
      >
        <Icon icon="mdi:refresh" width="16" height="16" />
      </AppButton>

      <template v-if="embedded">
        <AppTooltip
          v-model:open="markAllReadTooltipOpen"
          :content="markAllReadBlock ? `全部标记已读\n${markAllReadBlock}` : '全部标记已读'"
          :multiline="Boolean(markAllReadBlock)" tone="surface" placement="top"
        >
          <AppButton
            variant="ghost" size="sm" class="header-icon-btn mark-all-read" aria-label="全部标记已读"
            :aria-disabled="markAllReadBlock ? 'true' : undefined"
            :aria-describedby="markAllReadBlock ? markAllReadReasonId : undefined"
            @click="onMarkAllReadClick"
          >
            <Icon icon="mdi:check-all" width="18" height="18" aria-hidden="true" />
          </AppButton>
        </AppTooltip>
        <span v-if="markAllReadBlock" :id="markAllReadReasonId" class="sr-only">{{ markAllReadBlock }}</span>
      </template>

      <AppPopover v-model:open="feedPopOpen" :disabled="!currentFeed">
        <template #default>
          <AppButton
            v-if="currentFeed"
            variant="ghost"
            size="sm"
            class="header-icon-btn"
            :class="{ on: feedPopOpen }"
            aria-label="订阅源状态"
          >
            <Icon icon="mdi:information-slab-circle" width="16" height="16" />
          </AppButton>
        </template>
        <template #content>
          <div class="feed-status-panel">
            <div class="hp-section-label">订阅源状态（只读）</div>
            <div v-for="item in feedStatusItems" :key="item.label" class="feed-line">
              <span
                v-if="item.spinning"
                class="feed-dot feed-dot-spin"
                role="status"
              ></span>
              <span v-else class="feed-dot" :class="`feed-dot-${item.tone}`"></span>
              <span class="feed-key">{{ item.label }}</span>
              <span class="feed-value" :class="`feed-value-${item.tone}`">{{ item.value }}</span>
            </div>
            <div class="feed-hint">改开关请前往 设置 → 订阅源管理</div>
          </div>
        </template>
      </AppPopover>

      <AppPopover v-model:open="showDateFilter">
        <template #default>
          <AppButton
            variant="ghost"
            size="sm"
            class="header-icon-btn"
            :class="{ on: showDateFilter }"
            aria-label="日期筛选"
          >
            <Icon icon="mdi:calendar-filter" width="16" height="16" />
          </AppButton>
        </template>
        <template #content>
          <div class="date-filter-panel" aria-label="日期筛选面板">
            <div class="date-panel-head">
              <strong>日期筛选</strong>
              <AppButton variant="ghost" size="sm" class="header-icon-btn" aria-label="关闭日期筛选" @click="showDateFilter = false">
                <Icon icon="mdi:close" width="14" height="14" />
              </AppButton>
            </div>
            <div class="hp-section-label">快速选择</div>
            <div class="quick-options">
              <AppButton
                v-for="option in quickDateOptions"
                :key="option.days"
                size="sm"
                class="quick-option-btn"
                :class="{ active: selectedQuickDate === option.days }"
                :variant="selectedQuickDate === option.days ? 'primary' : 'secondary'"
                @click="applyQuickDateFilter(option.days)"
              >
                {{ option.label }}
              </AppButton>
            </div>

            <AppDatePicker
              :model-value="datePickerValue"
              range
              embedded
              aria-label="选择日期区间"
              data-testid="article-list-date-range"
              @update:model-value="onDateRangeChange"
            />

            <div class="panel-actions">
              <AppButton variant="ghost" size="sm" @click="clearDateFilter">清除筛选</AppButton>
              <AppButton variant="primary" size="sm" :disabled="!localStartDate || !localEndDate" @click="applyCustomDateFilter">应用筛选</AppButton>
            </div>
          </div>
        </template>
      </AppPopover>
    </div>

    <div ref="listContainerRef" class="panel-content glass-state-stack">
      <Transition name="glass-state">
        <div v-if="props.loading && props.articles.length === 0" class="list-skeletons" role="status">
          <span class="sr-only">正在读取文章列表</span>
          <AppSkeleton v-for="row in 3" :key="row" variant="rect" :height="ROW_HEIGHT" />
        </div>

        <div v-else-if="props.failed && props.articles.length === 0" class="list-error">
          <p role="alert">文章列表读取失败</p>
          <AppButton variant="ghost" size="sm" @click="emit('retry')">重试读取文章列表</AppButton>
        </div>

        <div v-else-if="props.articles.length > 0" class="articles-list">
          <div v-bind="containerProps" class="virtual-list scroll-thin">
            <div v-bind="wrapperProps">
              <div
                v-for="{ data: article, index } in list" :key="article.id" class="virtual-item"
                :class="{ 'virtual-item--entering': index < 6 }"
                :style="index < 6 ? { '--row-index': index } : undefined"
              >
                <ArticleCard
                  :article="article"
                  :selected="props.selectedArticle?.id === article.id"
                  :show-feed-title="!currentFeed"
                  :show-retag-menu="embedded"
                  compact
                  @click="handleArticleClick"
                  @favorite="handleFavorite"
                />
              </div>
            </div>
          </div>

          <div v-if="props.loading" class="loading-more" role="status">
            <span class="text-sm" style="color: var(--glass-text-secondary)">正在加载更多文章</span>
          </div>

          <div v-else-if="props.failed" class="list-error">
            <p role="alert">后续文章读取失败</p>
            <AppButton variant="ghost" size="sm" @click="emit('retry')">重新读取文章列表</AppButton>
          </div>
          <div v-else-if="!props.hasMore && props.articles.length > 0" class="no-more">
            <span class="text-xs" style="color: var(--color-text-muted)">已加载全部文章</span>
          </div>
        </div>

        <div v-else class="empty-state">
          <div class="text-center">
            <Icon icon="mdi:file-document-outline" width="48" height="48" class="mx-auto mb-2" style="color: var(--color-text-muted)" />
            <h3 class="mb-1 text-base font-semibold" style="color: var(--color-text-secondary)">暂无文章</h3>
            <p class="text-sm" style="color: var(--color-text-muted)">
              {{ localStartDate || localEndDate ? '所选日期内没有文章。' : '当前范围内没有文章。' }}
            </p>
          </div>
        </div>
      </Transition>
    </div>
  </AppGlassSurface>
</template>

<style scoped>
.article-list-panel {
  color: var(--glass-text);
  font-family: var(--font-sans);
}
.panel-header .article-count { color: var(--glass-text-secondary); }
.panel-header .header-icon-btn { transition: none; }
.panel-header .mark-all-read:focus-visible { outline: 2px solid var(--color-input-focus); outline-offset: 2px; }
.list-skeletons {
  display: grid;
  gap: 8px;
  padding: 8px;
  overflow: hidden;
}
.list-skeletons :deep(.app-skeleton__line) { background: var(--color-panel-skeleton); }
.list-skeletons :deep(.app-skeleton__sheen) { animation-iteration-count: 1; }
.articles-list.glass-state-leave-active { block-size: 100%; }
.list-error {
  display: grid;
  justify-items: center;
  gap: 8px;
  padding: 16px;
  color: var(--color-error-text);
}
.virtual-list {
  flex: 1;
  overflow-y: auto;
}

.virtual-item {
  padding: 0 8px 8px;
  position: relative;
}

.virtual-item :deep(.article-row) {
  border: 1px solid var(--glass-edge);
  border-inline-start: 2px solid var(--glass-edge);
  border-radius: 10px;
  background: var(--glass-card);
  box-shadow: none;
  transition: transform var(--duration-fast) var(--ease-standard),
    box-shadow var(--duration-fast) var(--ease-standard);
}
@media (hover: hover) {
  .virtual-item :deep(.article-row:hover) {
    border-color: var(--glass-text-muted);
    transform: translateY(-1px);
    box-shadow: var(--shadow-subtle);
  }
}
.virtual-item :deep(.article-row.selected) {
  border-inline-start-color: var(--color-accent);
  background: linear-gradient(var(--color-accent-subtle), var(--color-accent-subtle)), var(--glass-card);
}
.virtual-item :deep(.row-cover) { background: var(--color-panel-sunken); }
.virtual-item--entering {
  opacity: 1;
  transform: none;
  animation: reading-row-enter var(--duration-base) var(--ease-spring)
    calc(var(--row-index, 0) * var(--duration-fast) / 3) backwards;
}
@keyframes reading-row-enter {
  from { opacity: 0; transform: translateY(8px); }
}
@media (prefers-reduced-motion: reduce) {
  .virtual-item--entering { animation: none; }
  .virtual-item :deep(.article-row), .virtual-item :deep(.article-row:hover) {
    transition: none;
    transform: none;
  }
}

.loading-more {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  padding: 1rem;
  flex-shrink: 0;
}

.no-more {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1rem;
  flex-shrink: 0;
}
</style>

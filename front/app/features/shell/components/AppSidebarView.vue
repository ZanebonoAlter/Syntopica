<script setup lang="ts">
import { Icon } from '@iconify/vue'
import { useRefreshPolling } from '~/features/feeds/public'
import { SIDEBAR_MIN_WIDTH, SIDEBAR_MAX_WIDTH } from '~/utils/constants'
import AppTooltip from '~/components/common/AppTooltip.vue'
import AppButton from '~/components/ui/AppButton.vue'
import AppGlassSurface from '~/components/ui/AppGlassSurface.vue'
import FeedActionMenu from '~/components/feed/FeedActionMenu.vue'
import type { WatchedTag } from '~/api/watchedTags'
import type { HomeBoard } from '~/api/normalizers/homeMap'


interface Props {
  embedded?: boolean
  favoritesOnly?: boolean
  categoriesLoading?: boolean
  categoriesFailed?: boolean
  boards?: HomeBoard[]
  boardsState?: 'loading' | 'ready' | 'error'
  selectedBoard?: string | null
  sidebarCollapsed?: boolean
  sidebarWidth?: number
  selectedCategory?: string | null
  selectedFeed?: string | null
  globalUnreadCount?: number
  watchedTags?: WatchedTag[]
  selectedWatchedTagId?: string | null
}

const props = withDefaults(defineProps<Props>(), {
  embedded: false,
  favoritesOnly: false,
  boards: () => [],
  boardsState: 'ready',
  selectedBoard: null,
  sidebarCollapsed: false,
  sidebarWidth: 256,
  selectedCategory: null,
  selectedFeed: null,
  globalUnreadCount: 0,
  watchedTags: () => [],
  selectedWatchedTagId: null,
})

const emit = defineEmits<{
  closeReading: []
  'update:sidebarWidth': [value: number]
  categoryClick: [categoryId: string]
  feedClick: [feedId: string]
  favoritesClick: []
  allArticlesClick: []
  editCategory: [categoryId: string]
  editFeed: [feedId: string]
  deleteCategory: [categoryId: string, categoryName: string]
  markFeedAsRead: [feedId: string]
  startResizing: [event: MouseEvent]
  stopResizing: []
  watchedTagsClick: []
  watchedTagClick: [tagId: string]
  retryCategories: []
  retryBoards: []
  boardClick: [boardId: string]
}>()

const apiStore = useApiStore()
const feedsStore = useFeedsStore()
const articlesStore = useArticlesStore()
const isResizing = ref(false)
const { updateSelection } = useRefreshPolling()

const uncategorizedFeeds = computed(() => feedsStore.feeds.filter((f) => !f.category))

const activeFolder = computed(() => {
  if (!props.embedded || !props.selectedCategory) return null
  if (props.selectedCategory === 'uncategorized') return { name: '未分类', count: uncategorizedFeeds.value.length }
  const category = feedsStore.categories.find(category => category.id === props.selectedCategory)
  return category ? { name: category.name, count: feedsStore.getFeedsByCategory(category.id).length } : null
})
const visibleFolders = computed(() => activeFolder.value
  ? feedsStore.categories.filter(category => category.id === props.selectedCategory)
  : feedsStore.categories)

function startResizing(event: MouseEvent) {
  isResizing.value = true
  document.body.style.cursor = 'col-resize'
  document.body.style.userSelect = 'none'
  document.addEventListener('mousemove', onResizing)
  document.addEventListener('mouseup', stopResizing)
}

function onResizing(event: MouseEvent) {
  if (!isResizing.value) return

  const newWidth = event.clientX
  if (newWidth >= SIDEBAR_MIN_WIDTH && newWidth <= SIDEBAR_MAX_WIDTH) {
    emit('update:sidebarWidth', newWidth)
  }
}

function stopResizing() {
  isResizing.value = false
  document.body.style.cursor = ''
  document.body.style.userSelect = ''
  document.removeEventListener('mousemove', onResizing)
  document.removeEventListener('mouseup', stopResizing)
}

function handleCategoryClick(categoryId: string) {
  updateSelection(categoryId, null)
  emit('categoryClick', categoryId)
}

function handleFeedClick(feedId: string) {
  updateSelection(props.selectedCategory, feedId)
  emit('feedClick', feedId)
}

function handleFavoritesClick() {
  if (props.embedded && props.favoritesOnly) {
    updateSelection(props.selectedCategory, props.selectedFeed)
  } else {
    updateSelection('favorites', null)
  }
  emit('favoritesClick')
}

function handleAllArticlesClick() {
  updateSelection(null, null)
  emit('allArticlesClick')
}

const returnsToMap = computed(() => props.embedded && !activeFolder.value)
const showReadingBack = computed(() => !props.sidebarCollapsed && (
  props.embedded || props.selectedCategory || props.selectedFeed
))
const readingBackLabel = computed(() => {
  if (!props.embedded) return '返回全部文章'
  return returnsToMap.value ? '返回地图' : '返回文件夹'
})

function handleReadingBack() {
  if (returnsToMap.value) emit('closeReading')
  else handleAllArticlesClick()
}

async function handleMarkFeedAsRead(feedId: string) {
  const response = await articlesStore.markAllAsRead({ feedId })
  if (!response.success) return

  const feed = feedsStore.feeds.find(f => f.id === feedId)
  if (feed && feed.unreadCount) {
    feed.unreadCount = 0
  }
}

import '~/components/layout/AppSidebar.css'

const navigateTo = useNuxtApp().$router ? (path: string) => useNuxtApp().$router.push(path) : () => {}
</script>

<style scoped>
.app-sidebar {
  margin: 0;
  color: var(--glass-text);
  font-family: var(--font-sans);
}
.app-sidebar :is(.resize-handle, .sidebar-item, .category-item, .action-btn, .feed-item) {
  transition: none;
}
@media (prefers-reduced-motion: reduce) {
  .app-sidebar .resize-handle::after, .app-sidebar .category-actions { transition: none; }
}
.sidebar-section-title {
  padding: 0.5rem;
  font-size: 0.8rem;
  font-weight: 700;
}
.sidebar-state {
  display: grid;
  justify-items: start;
  gap: 0.5rem;
  padding: 0 0.5rem 0.5rem;
  color: var(--glass-text-secondary);
  font-size: 0.8rem;
}
.sidebar-state [role='alert'] { color: var(--color-error-text); }
.sidebar-state :deep(.app-skeleton__line) { background: var(--color-panel-skeleton); }
.sidebar-state :deep(.app-skeleton__sheen) { animation-iteration-count: 1; }
.reading-sidebar-top { display: grid; grid-template-columns: minmax(0, 1fr); justify-items: start; gap: 0.35rem; padding: 0.5rem; }
.reading-folder-name { display: flex; width: 100%; align-items: baseline; gap: 0.5rem; }
.reading-folder-name span { flex: none; white-space: nowrap; font-size: 0.75rem; color: var(--color-text-muted); }
.watched-tags-section {
  padding: 0 0.5rem;
}
.watched-tags-header {
  display: flex;
  color: var(--glass-text-secondary);
  align-items: center;
  gap: 0.35rem;
  padding: 0.5rem 0.5rem 0.25rem;
}
.sidebar-item--sm {
  padding: 0.3rem 0.5rem;
  font-size: 0.82rem;
  gap: 0.4rem;
}
.watched-tags-empty {
  padding: 0.5rem 0.5rem 0.75rem;
  border-radius: 10px;
  background: var(--color-accent-subtle);
  margin: 0.25rem 0;
}
.watched-tags-go-btn {
  display: inline-block;
  margin-top: 0.35rem;
  padding: 0.2rem 0.6rem;
  border: 1px solid var(--color-border-medium);
  border-radius: 999px;
  background: none;
  color: var(--color-accent);
  font-size: 0.72rem;
  cursor: pointer;
}
.watched-tags-go-btn:hover {
  background: var(--color-bg-hover);
  border-color: var(--color-accent);
}
</style>

<template>
  <AppGlassSurface as="aside" class="app-sidebar" :style="sidebarCollapsed ? 'width: 48px' : `width: ${sidebarWidth}px`">
    <div v-if="!sidebarCollapsed" class="resize-handle" :class="{ active: isResizing }" @mousedown="startResizing" />

    <div class="sidebar-content scroll-thin">
      <div v-if="showReadingBack" class="reading-sidebar-top">
        <AppButton variant="ghost" size="sm" :aria-label="readingBackLabel" @click="handleReadingBack">
          <Icon :icon="returnsToMap ? 'mdi:map' : 'mdi:arrow-left'" width="16" height="16" aria-hidden="true" />
          {{ readingBackLabel }}
        </AppButton>
        <div v-if="activeFolder" class="reading-folder-name">
          <strong class="min-w-0 flex-1 truncate">{{ activeFolder.name }}</strong>
          <span>{{ activeFolder.count }} 个源</span>
        </div>
      </div>
      <AppButton v-if="!embedded" variant="ghost" class="sidebar-item justify-start" :class="{ active: !selectedCategory && !selectedFeed }" aria-label="全部文章" @click="handleAllArticlesClick">
        <Icon icon="mdi:inbox" width="20" height="20" />
        <span v-if="!sidebarCollapsed" class="min-w-0 flex-1 truncate text-left font-medium">全部文章</span>
        <span v-if="!sidebarCollapsed && globalUnreadCount > 0" class="badge">{{ globalUnreadCount }}</span>
      </AppButton>

      <AppButton v-if="!embedded" variant="ghost" class="sidebar-item justify-start" :class="{ active: selectedCategory === 'favorites' }" aria-label="收藏夹" @click="handleFavoritesClick">
        <Icon icon="mdi:star" width="20" height="20" />
        <span v-if="!sidebarCollapsed" class="min-w-0 flex-1 truncate text-left font-medium">收藏夹</span>
        <span v-if="!sidebarCollapsed && articlesStore.favoriteCount > 0" class="badge badge-amber">{{ articlesStore.favoriteCount }}</span>
      </AppButton>

      <!--
        三个跳转项（叙事工坊 / 发现订阅源 / 文章搜索）：首页阅读层 embedded 模式也保留（1.5），
        不因内嵌而隐藏；只在点开文件夹后的二级列表让位（左栏整体换成只有 feed 的列表）。
      -->
      <AppButton v-if="!activeFolder" variant="ghost" class="sidebar-item justify-start" data-onboarding="nav-tags" aria-label="叙事工坊" @click="navigateTo('/tags')">
        <Icon icon="mdi:tag-multiple" width="20" height="20" class="text-[var(--color-text-secondary)]" />
        <span v-if="!sidebarCollapsed" class="min-w-0 flex-1 truncate text-left font-medium">叙事工坊</span>
      </AppButton>

      <AppButton v-if="!activeFolder" variant="ghost" class="sidebar-item justify-start" aria-label="发现订阅源" @click="navigateTo('/discovery')">
        <Icon icon="mdi:compass-outline" width="20" height="20" class="text-[var(--color-text-secondary)]" />
        <span v-if="!sidebarCollapsed" class="min-w-0 flex-1 truncate text-left font-medium">发现订阅源</span>
      </AppButton>

      <!-- 站内文章搜索入口（add-article-search）：发现订阅源之后、分隔线之前，同款交互 -->
      <AppButton v-if="!activeFolder" variant="ghost" class="sidebar-item justify-start" data-onboarding="nav-search" aria-label="文章搜索" @click="navigateTo('/search')">
        <Icon icon="mdi:magnify" width="20" height="20" class="text-[var(--color-text-secondary)]" />
        <span v-if="!sidebarCollapsed" class="min-w-0 flex-1 truncate text-left font-medium">文章搜索</span>
      </AppButton>

      <div v-if="!sidebarCollapsed && !activeFolder" class="divider" />

      <template v-if="embedded && !sidebarCollapsed && !activeFolder">
        <h2 class="sidebar-section-title">我的关注</h2>
        <AppButton
          variant="ghost" class="sidebar-item justify-start" :class="{ active: favoritesOnly }"
          aria-label="收藏" :aria-pressed="favoritesOnly" @click="handleFavoritesClick"
        >
          <Icon icon="mdi:star" width="18" height="18" />
          <span class="min-w-0 flex-1 truncate text-left font-medium">收藏</span>
          <span v-if="articlesStore.favoriteCount > 0" class="badge badge-amber">{{ articlesStore.favoriteCount }}</span>
        </AppButton>
      </template>
      <div v-if="!sidebarCollapsed && !activeFolder" class="watched-tags-section">
        <div class="watched-tags-header" data-onboarding="watched-tags">
          <Icon icon="mdi:heart-outline" width="14" />
          <span class="text-xs font-medium">关注标签</span>
        </div>

        <template v-if="watchedTags.length > 0">
          <AppButton
            variant="ghost"
            class="sidebar-item sidebar-item--sm justify-start"
            :class="{ active: selectedCategory === 'watched-tags' && !selectedWatchedTagId }"
            @click="emit('watchedTagsClick')"
          >
            <Icon icon="mdi:heart-outline" width="16" height="16" style="color: var(--color-accent)" />
            <span class="min-w-0 flex-1 truncate text-left">全部关注</span>
          </AppButton>
          <AppButton
            v-for="tag in watchedTags"
            :key="tag.id"
            variant="ghost"
            class="sidebar-item sidebar-item--sm justify-start"
            :class="{ active: selectedCategory === 'watched-tags' && selectedWatchedTagId === String(tag.id) }"
            @click="emit('watchedTagClick', String(tag.id))"
          >
            <Icon :icon="tag.isAbstract ? 'mdi:tag-multiple' : 'mdi:tag'" width="16" height="16" :style="{ color: tag.isAbstract ? 'var(--color-info)' : 'var(--color-text-muted)' }" />
            <span class="min-w-0 flex-1 truncate text-left">{{ tag.label }}</span>
          </AppButton>
        </template>

        <div v-else class="watched-tags-empty">
          <p class="text-xs" style="color: var(--color-text-muted)">关注标签可获取个性化文章推送</p>
          <AppButton v-if="!embedded" variant="secondary" size="sm" class="watched-tags-go-btn" @click="navigateTo('/tags')">
            前往关注
          </AppButton>
        </div>
      </div>

      <div v-if="!sidebarCollapsed && !activeFolder" class="divider" />

      <section v-if="embedded && !sidebarCollapsed && !activeFolder">
        <h2 class="sidebar-section-title">版块</h2>
        <div class="glass-state-stack">
          <Transition name="glass-state">
            <div v-if="boardsState === 'loading'" class="sidebar-state" role="status">
              <span class="sr-only">正在读取版块</span>
              <AppSkeleton :lines="3" />
            </div>
            <div v-else-if="boardsState === 'error'" class="sidebar-state">
              <p role="alert">版块读取失败</p>
              <AppButton variant="ghost" size="sm" @click="emit('retryBoards')">重试读取版块</AppButton>
            </div>
            <p v-else-if="boards.length === 0" class="sidebar-state">没有活跃版块</p>
            <div v-else>
              <div v-for="board in boards" :key="board.id" class="category-item" :class="{ active: selectedBoard === board.id }">
                <AppButton
                  variant="ghost" class="category-btn justify-start" :class="{ active: selectedBoard === board.id }"
                  :aria-pressed="selectedBoard === board.id" @click="emit('boardClick', board.id)"
                >
                  <span class="min-w-0 flex-1 truncate text-left text-sm font-medium">{{ board.label }}</span>
                  <span v-if="Number.isFinite(board.tagCount)" class="count">{{ board.tagCount }}<span class="sr-only"> 个标签</span></span>
                </AppButton>
              </div>
            </div>
          </Transition>
        </div>      </section>

      <div v-if="!sidebarCollapsed" class="categories" data-onboarding="sidebar-feeds">
        <h2 v-if="!activeFolder" class="sidebar-section-title">分类</h2>
        <div v-if="activeFolder ? selectedCategory === 'uncategorized' : uncategorizedFeeds.length > 0" class="uncategorized">
          <div v-if="!activeFolder" class="category-item" :class="{ active: selectedCategory === 'uncategorized' }">
            <AppButton variant="ghost" class="category-btn justify-start" :class="{ active: selectedCategory === 'uncategorized' }" @click="handleCategoryClick('uncategorized')">
              <Icon icon="mdi:folder-off" width="18" height="18" />
              <span class="min-w-0 flex-1 truncate text-sm font-medium">未分类</span>
              <span class="count">{{ uncategorizedFeeds.length }}</span>
            </AppButton>
          </div>

          <div v-if="selectedCategory === 'uncategorized'" class="feeds-list">
            <div v-for="feed in uncategorizedFeeds" :key="feed.id" class="feed-item" :class="{ active: selectedFeed === feed.id }">
              <AppTooltip :content="`${feedsStore.unreadCountsByFeed[feed.id] || 0} 篇未读文章`" :disabled="(feedsStore.unreadCountsByFeed[feed.id] || 0) <= 0">
                <span v-if="(feedsStore.unreadCountsByFeed[feed.id] || 0) > 0" class="badge badge-sm">
                  {{ feedsStore.unreadCountsByFeed[feed.id] || 0 }}
                </span>
              </AppTooltip>

              <AppButton variant="ghost" class="feed-btn justify-start" @click="handleFeedClick(feed.id)">
                <FeedIcon :icon="feed.icon" :feed-id="feed.id" :size="16" />
                <AppTooltip :content="feed.title">
                  <span class="truncate">{{ feed.title }}</span>
                </AppTooltip>
              </AppButton>

              <div class="feed-action-wrapper">
                <FeedActionMenu :feed-id="feed.id" :feed-title="feed.title" @mark-as-read="handleMarkFeedAsRead" @edit="$emit('editFeed', $event)" />
              </div>
            </div>
          </div>
        </div>

        <div class="glass-state-stack">
          <Transition name="glass-state">
            <div v-if="categoriesLoading" class="sidebar-state" role="status">
              <span class="sr-only">正在读取分类</span>
              <AppSkeleton :lines="3" />
            </div>
            <div v-else-if="categoriesFailed" class="sidebar-state">
              <p role="alert">分类读取失败</p>
              <AppButton variant="ghost" size="sm" @click="emit('retryCategories')">重试读取分类</AppButton>
            </div>
            <p v-else-if="visibleFolders.length === 0" class="sidebar-state">还没有创建分类</p>
            <div v-else>
              <div v-for="category in visibleFolders" :key="category.id" class="category-group">
                <div v-if="!activeFolder" class="category-item" :class="{ active: selectedCategory === category.id }">
                  <AppButton variant="ghost" class="category-btn justify-start" :class="{ active: selectedCategory === category.id }" @click="handleCategoryClick(category.id)">
                    <Icon :icon="category.icon" width="18" height="18" />
                    <span class="min-w-0 flex-1 truncate text-sm font-medium">{{ category.name }}</span>
                    <span class="count">{{ category.feedCount }}</span>
                  </AppButton>
                  <div class="category-actions">
                    <AppTooltip content="编辑分类">
                      <AppButton variant="ghost" size="sm" class="action-btn" aria-label="编辑分类" @click.stop="$emit('editCategory', category.id)">
                        <Icon icon="mdi:pencil" width="15" height="15" style="color: var(--color-text-muted)" />
                      </AppButton>
                    </AppTooltip>
                    <AppTooltip content="删除分类">
                      <AppButton variant="ghost" size="sm" class="action-btn" aria-label="删除分类" @click.stop="$emit('deleteCategory', category.id, category.name)">
                        <Icon icon="mdi:delete" width="15" height="15" style="color: var(--color-text-muted)" />
                      </AppButton>
                    </AppTooltip>
                  </div>
                </div>

                <div v-if="selectedCategory === category.id" class="feeds-list">
                  <div v-for="feed in feedsStore.getFeedsByCategory(category.id)" :key="feed.id" class="feed-item" :class="{ active: selectedFeed === feed.id }">
                    <AppTooltip :content="`${feedsStore.unreadCountsByFeed[feed.id] || 0} 篇未读文章`" :disabled="(feedsStore.unreadCountsByFeed[feed.id] || 0) <= 0">
                      <span v-if="(feedsStore.unreadCountsByFeed[feed.id] || 0) > 0" class="badge badge-sm">
                        {{ feedsStore.unreadCountsByFeed[feed.id] || 0 }}
                      </span>
                    </AppTooltip>

                    <AppButton variant="ghost" class="feed-btn justify-start" @click="handleFeedClick(feed.id)">
                      <FeedIcon :icon="feed.icon" :feed-id="feed.id" :size="16" />
                      <AppTooltip :content="feed.title">
                        <span class="truncate">{{ feed.title }}</span>
                      </AppTooltip>
                    </AppButton>

                    <div class="feed-action-wrapper">
                      <FeedActionMenu :feed-id="feed.id" :feed-title="feed.title" @mark-as-read="handleMarkFeedAsRead" @edit="$emit('editFeed', $event)" />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </Transition>
        </div>
      </div>

      <div v-else class="collapsed-view">
        <div v-for="category in feedsStore.categories" :key="category.id">
          <AppTooltip :content="category.name">
            <AppButton variant="ghost" class="sidebar-item collapsed-item" :class="{ active: selectedCategory === category.id }" :aria-label="category.name" @click="handleCategoryClick(category.id)">
              <Icon :icon="category.icon" width="20" height="20" />
            </AppButton>
          </AppTooltip>
        </div>
      </div>
    </div>
  </AppGlassSurface>
</template>

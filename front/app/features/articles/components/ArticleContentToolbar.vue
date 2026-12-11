<script setup lang="ts">
import { Icon } from '@iconify/vue'
import AppButton from '~/components/ui/AppButton.vue'
import AppTooltip from '~/components/common/AppTooltip.vue'
import type { RssFeed } from '~/types'
import type { ArticleContentSource } from '~/utils/articleContentSource'
import ArticleStatusMenu, { type ArticleStatusMenuProps } from './ArticleStatusMenu.vue'
import '~/components/article/ArticleContent.css'

defineOptions({ inheritAttrs: false })

interface Props {
  feed: RssFeed | null
  articleTitle: string
  articleFavorite: boolean
  viewMode: 'preview' | 'iframe'
  hasPrev: boolean
  hasNext: boolean
  showBackButton: boolean
  showNavButtons: boolean
  /** 状态图标 + ⋯ 菜单数据（ArticleContentView 从 useArticleContentView 直取，不经 PreviewPanel 转发，design D3） */
  statusMenu?: ArticleStatusMenuProps | null
}

withDefaults(defineProps<Props>(), {
  showBackButton: false,
  showNavButtons: false,
  statusMenu: null,
})

const emit = defineEmits<{
  'toggle-favorite': []
  'toggle-view-mode': []
  'toggle-fullscreen': []
  'navigate-prev': []
  'navigate-next': []
  'open-original': []
  'manual-firecrawl': []
  'manual-summary': []
  'manual-tagging': []
  'manual-translation': []
  'manual-ai-detection': [status: 'suspect' | 'not_ai']
  'recheck-ai-detection': []
  'set-content-source': [source: ArticleContentSource]
}>()
</script>

<template>
  <header class="article-header">
    <div class="header-left">
      <AppButton
        v-if="showBackButton"
        variant="ghost"
        size="sm"
        class="flex items-center gap-1 rounded-lg p-2 text-[var(--color-text-secondary)] transition duration-(--duration-base) hover:bg-[var(--color-bg-hover)] hover:text-[var(--color-text-primary)]"
        @click="emit('toggle-fullscreen')"
      >
        <Icon icon="mdi:arrow-left" width="20" height="20" />
        <span class="text-sm">退出全屏</span>
      </AppButton>
      <!-- feed 徽章降噪：图标保留原色，名称改次要文本色（不再用 feed.color 染字） -->
      <div v-if="feed" class="feed-badge">
        <FeedIcon :icon="feed.icon" :color="feed.color" :size="16" />
        <span class="text-sm font-medium text-[var(--color-text-secondary)]">{{ feed.title }}</span>
      </div>
      <span class="article-title">{{ articleTitle }}</span>
    </div>

    <div class="header-actions">
      <template v-if="showNavButtons">
        <AppTooltip content="上一篇文章">
          <AppButton variant="ghost" size="sm" class="action-btn" :disabled="!hasPrev" aria-label="上一篇文章" @click="emit('navigate-prev')">
            <Icon icon="mdi:chevron-up" width="20" height="20" />
          </AppButton>
        </AppTooltip>
        <AppTooltip content="下一篇文章">
          <AppButton variant="ghost" size="sm" class="action-btn" :disabled="!hasNext" aria-label="下一篇文章" @click="emit('navigate-next')">
            <Icon icon="mdi:chevron-down" width="20" height="20" />
          </AppButton>
        </AppTooltip>
        <div class="mx-1 h-5 w-px bg-[var(--color-border-subtle)]" />
      </template>

      <AppTooltip :content="viewMode === 'preview' ? '切换到内嵌网页' : '切换到内容预览'">
        <AppButton variant="ghost" size="sm" class="action-btn" :aria-label="viewMode === 'preview' ? '切换到内嵌网页' : '切换到内容预览'" @click="emit('toggle-view-mode')">
          <Icon :icon="viewMode === 'preview' ? 'mdi:web' : 'mdi:file-document-outline'" width="20" height="20" />
        </AppButton>
      </AppTooltip>

      <AppTooltip :content="articleFavorite ? '取消收藏' : '收藏'">
        <AppButton variant="ghost" size="sm" class="action-btn" :class="{ active: articleFavorite }" :aria-label="articleFavorite ? '取消收藏' : '收藏'" @click="emit('toggle-favorite')">
          <Icon :icon="articleFavorite ? 'mdi:star' : 'mdi:star-outline'" width="20" height="20" />
        </AppButton>
      </AppTooltip>

      <AppTooltip :content="showBackButton ? '退出全屏' : '全屏'">
        <AppButton variant="ghost" size="sm" class="action-btn" :aria-label="showBackButton ? '退出全屏' : '全屏'" @click="emit('toggle-fullscreen')">
          <Icon :icon="showBackButton ? 'mdi:fullscreen-exit' : 'mdi:fullscreen'" width="20" height="20" />
        </AppButton>
      </AppTooltip>

      <AppTooltip content="在新窗口打开原文">
        <AppButton variant="ghost" size="sm" class="action-btn" aria-label="在新窗口打开原文" @click="emit('open-original')">
          <Icon icon="mdi:external-link" width="20" height="20" />
        </AppButton>
      </AppTooltip>

      <!-- 处理状态图标 + ⋯ 更多操作菜单（含处理详情浮层） -->
      <ArticleStatusMenu
        v-if="statusMenu"
        v-bind="statusMenu"
        @manual-firecrawl="emit('manual-firecrawl')"
        @manual-summary="emit('manual-summary')"
        @manual-tagging="emit('manual-tagging')"
        @manual-translation="emit('manual-translation')"
        @manual-ai-detection="emit('manual-ai-detection', $event)"
        @recheck-ai-detection="emit('recheck-ai-detection')"
        @update:active-content-source="emit('set-content-source', $event)"
      />
    </div>
  </header>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Icon } from '@iconify/vue'
import AppButton from '~/components/ui/AppButton.vue'
import AppSelect from '~/components/ui/AppSelect.vue'
import AppTooltip from '~/components/common/AppTooltip.vue'
import FeedIcon from '~/components/feed/FeedIcon.vue'
import FeedSourceQualityBlock from './FeedSourceQualityBlock.vue'
import type { FeedBoardHitStats, RssFeed, Category } from '~/types'
import type { StatsWindowDays } from '../utils/sourceQuality'

const props = withDefaults(defineProps<{
  feed: RssFeed
  categories: Category[]
  refreshOptions: { label: string; value: number }[]
  maxArticlesOptions: { label: string; value: number }[]
  loading: boolean
  /** 即时保存失败：用于回滚组件内非受控草稿 */
  saveError?: string | null
  /** 来源质量块（add-source-board-hit-rate §4.4）：统计/窗口/错误由 SettingsSectionFeeds 提升持有 */
  stats?: FeedBoardHitStats
  statsLoading?: boolean
  statsError?: string | null
  windowDays?: StatsWindowDays
}>(), {
  stats: undefined,
  statsLoading: false,
  statsError: null,
  windowDays: 7,
})

const emit = defineEmits<{
  'update-feed': [feedId: string, setting: 'refresh_interval' | 'max_articles' | 'tagging_enabled' | 'firecrawl_enabled' | 'completion_on_refresh' | 'article_summary_enabled' | 'ai_detection_enabled' | 'auto_translate' | 'max_completion_retries' | 'category_id' | 'url', value: number | boolean | string | null]
  'refresh-feed': [feedId: string]
  'create-category': [name: string]
  'delete-feed': [feedId: string]
  'set-window': [days: StatsWindowDays]
  'retry-stats': []
}>()

// ---- Category management ----
const NEW_CATEGORY_VALUE = '__new__'
const selectedCategory = ref(props.feed.category)
const showCreateCategory = ref(false)
const newCategoryName = ref('')

watch(() => props.feed.category, (v) => { selectedCategory.value = v })
watch(() => props.saveError, (message) => {
  if (!message) return
  selectedCategory.value = props.feed.category
  urlDraft.value = props.feed.url
})

function onCategoryChange() {
  if (selectedCategory.value === NEW_CATEGORY_VALUE) {
    showCreateCategory.value = true
    return
  }
  const categoryId = selectedCategory.value === '' ? null : Number(selectedCategory.value)
  emit('update-feed', props.feed.id, 'category_id', categoryId)
}

function submitNewCategory() {
  const name = newCategoryName.value.trim()
  if (!name) return
  emit('create-category', name)
  showCreateCategory.value = false
  newCategoryName.value = ''
}

function cancelCreateCategory() {
  showCreateCategory.value = false
  newCategoryName.value = ''
  selectedCategory.value = props.feed.category
}

function formatInterval(minutes: number): string {
  const opt = props.refreshOptions.find(o => o.value === minutes)
  return opt?.label || `${minutes} 分钟`
}

function formatMaxArticles(count: number): string {
  if (count <= 0 || count >= 9999) return '无限制'
  const opt = props.maxArticlesOptions.find(o => o.value === count)
  return opt?.label || `${count} 篇`
}

function getIntervalColor(minutes: number): string {
  if (minutes === 0) return 'var(--color-text-muted)'
  if (minutes <= 30) return 'var(--color-success)'
  if (minutes <= 120) return 'var(--color-link)'
  return 'var(--color-text-secondary)'
}

// ---- RSS URL editing (unify-feed-summary-toggles) ----
const urlDraft = ref(props.feed.url)
watch(() => props.feed, (f) => { urlDraft.value = f.url })

const urlDirty = computed(() => {
  const draft = urlDraft.value.trim()
  return draft !== '' && draft !== props.feed.url
})

function saveUrl() {
  if (!urlDirty.value) return
  emit('update-feed', props.feed.id, 'url', urlDraft.value.trim())
}

const completionRetryOptions = [1, 2, 3, 5, 10].map(n => ({ label: `最多 ${n} 次`, value: String(n) }))

function formatStatus(feed: RssFeed): string {
  if (feed.refreshStatus === 'refreshing') return '刷新中…'
  if (feed.refreshStatus === 'error') return feed.refreshError || '刷新失败'
  if (feed.lastRefreshAt) {
    const d = new Date(feed.lastRefreshAt)
    return d.toLocaleString('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  }
  return '未刷新'
}
</script>

<template>
  <div class="feed-detail">
    <!-- Feed header -->
    <div class="feed-detail__header">
      <div
        class="feed-detail__icon"
        :style="{ backgroundColor: (feed.color || '#999') + '15' }"
      >
        <FeedIcon :icon="feed.icon" :feed-id="feed.id" :color="feed.color" :size="24" />
      </div>
      <div class="feed-detail__title-group">
        <h3 class="feed-detail__title">{{ feed.title }}</h3>
        <p class="feed-detail__url">{{ feed.url }}</p>
      </div>
      <div class="feed-detail__header-actions">
        <AppTooltip content="立即刷新">
          <AppButton
            variant="secondary"
            size="sm"
            class="feed-detail__refresh-btn"
            :disabled="loading"
            @click="emit('refresh-feed', feed.id)"
          >
            <Icon
              :icon="loading ? 'mdi:loading' : 'mdi:refresh'"
              :class="{ 'animate-spin': loading }"
              width="16"
              height="16"
            />
            刷新
          </AppButton>
        </AppTooltip>
        <AppTooltip content="删除订阅源">
          <AppButton
            variant="danger"
            size="sm"
            icon-only
            class="size-[34px]"
            aria-label="删除订阅源"
            :disabled="loading"
            @click="emit('delete-feed', feed.id)"
          >
            <Icon icon="mdi:trash-can-outline" width="18" height="18" />
          </AppButton>
        </AppTooltip>
      </div>
    </div>

    <!-- Status bar -->
    <div class="feed-detail__status">
      <span class="feed-detail__status-item" :style="{ color: getIntervalColor(feed.refreshInterval || 0) }">
        <Icon icon="mdi:clock" width="14" height="14" />
        {{ formatInterval(feed.refreshInterval || 0) }}
      </span>
      <span class="feed-detail__status-item">
        <Icon icon="mdi:file-document-multiple" width="14" height="14" />
        {{ formatMaxArticles(feed.maxArticles ?? 100) }}
      </span>
      <span class="feed-detail__status-item">
        <Icon icon="mdi:file-document" width="14" height="14" />
        {{ feed.articleCount }} 篇
      </span>
      <span class="feed-detail__status-item" :class="{ 'feed-detail__status-item--error': feed.refreshStatus === 'error' }">
        <Icon icon="mdi:update" width="14" height="14" />
        {{ formatStatus(feed) }}
      </span>
    </div>

    <!-- 来源质量块（只读观测，位置契约：状态条之后、设置表单之前；失败不阻断下方表单） -->
    <FeedSourceQualityBlock
      :feed="feed"
      :stats="stats"
      :loading="statsLoading"
      :error="statsError"
      :window-days="windowDays"
      @set-window="emit('set-window', $event)"
      @retry="emit('retry-stats')"
    />

    <!-- Settings form -->
    <div class="feed-detail__form">
      <!-- Category selector -->
      <div class="feed-detail__field feed-detail__field--category">
        <label class="feed-detail__label">分类</label>
        <AppSelect
          v-model="selectedCategory"
          class="feed-detail__select"
          :items="[{ label: '无分类', value: '' }, ...categories.map(c => ({ label: c.name, value: String(c.id) })), { label: '＋ 新建分类…', value: NEW_CATEGORY_VALUE }]"
          aria-label="分类"
          @change="onCategoryChange"
        />
        <div v-if="showCreateCategory" class="feed-detail__new-category">
          <input
            v-model="newCategoryName"
            class="feed-detail__input"
            placeholder="输入分类名称"
            @keyup.enter="submitNewCategory"
          />
          <AppButton size="sm" class="feed-detail__mini-btn feed-detail__mini-btn--primary" @click="submitNewCategory">确认</AppButton>
          <AppButton size="sm" variant="ghost" class="feed-detail__mini-btn" @click="cancelCreateCategory">取消</AppButton>
        </div>
      </div>

      <div class="feed-detail__row">
        <div class="feed-detail__field">
          <label class="feed-detail__label">自动刷新</label>
          <AppSelect
            :model-value="String(feed.refreshInterval)"
            class="feed-detail__select"
            :items="refreshOptions.map(option => ({ label: option.label, value: String(option.value) }))"
            aria-label="自动刷新"
            @update:model-value="emit('update-feed', feed.id, 'refresh_interval', Number($event))"
          />
        </div>
        <div class="feed-detail__field">
          <label class="feed-detail__label">最大文章数</label>
          <AppSelect
            :model-value="String(feed.maxArticles)"
            class="feed-detail__select"
            :items="maxArticlesOptions.map(option => ({ label: option.label, value: String(option.value) }))"
            aria-label="最大文章数"
            @update:model-value="emit('update-feed', feed.id, 'max_articles', Number($event))"
          />
          <p class="feed-detail__field-hint">超出后旧文归档保留原文，不再出现在列表中</p>
        </div>
      </div>

      <!-- RSS 地址 + 总结重试上限（保存走 PATCH 单字段） -->
      <div class="feed-detail__row">
        <div class="feed-detail__field">
          <label class="feed-detail__label">RSS 地址</label>
          <div class="feed-detail__url-edit">
            <input
              v-model="urlDraft"
              class="feed-detail__input"
              type="url"
              placeholder="https://example.com/feed.xml"
              @keyup.enter="saveUrl"
            />
            <AppButton
              size="sm"
              class="feed-detail__mini-btn feed-detail__mini-btn--primary"
              :disabled="!urlDirty || loading"
              @click="saveUrl"
            >保存</AppButton>
          </div>
        </div>
        <div class="feed-detail__field">
          <label class="feed-detail__label">总结重试上限</label>
          <AppSelect
            :model-value="String(feed.maxCompletionRetries ?? 3)"
            class="feed-detail__select"
            :items="completionRetryOptions"
            aria-label="总结重试上限"
            @update:model-value="emit('update-feed', feed.id, 'max_completion_retries', Number($event))"
          />
          <p class="feed-detail__field-hint">自动总结失败后的最大重试次数</p>
        </div>
      </div>

      <div class="feed-detail__toggles">
        <div class="feed-detail__toggle-row">
          <div class="feed-detail__toggle-label">
            <Icon icon="mdi:brain" width="16" height="16" style="color: var(--color-warning, #e6a23c)" />
            <div>
              <span class="feed-detail__toggle-name">AI 总结</span>
              <span class="feed-detail__toggle-desc">为文章生成 AI 整理稿；开启后文章页可手动生成</span>
            </div>
          </div>
          <AppToggle
            :model-value="!!feed.articleSummaryEnabled"
            aria-label="AI 总结"
            @update:model-value="emit('update-feed', feed.id, 'article_summary_enabled', $event)"
          />
        </div>

        <div class="feed-detail__toggle-row">
          <div class="feed-detail__toggle-label">
            <Icon icon="mdi:refresh-auto" width="16" height="16" style="color: var(--color-success)" />
            <div>
              <span class="feed-detail__toggle-name">刷新后自动总结</span>
              <span class="feed-detail__toggle-desc">新文章自动排队总结；关闭后仅手动生成</span>
            </div>
          </div>
          <AppToggle
            :model-value="!!feed.completionOnRefresh"
            aria-label="刷新后自动总结"
            @update:model-value="emit('update-feed', feed.id, 'completion_on_refresh', $event)"
          />
        </div>

        <div class="feed-detail__toggle-row">
          <div class="feed-detail__toggle-label">
            <Icon icon="mdi:web" width="16" height="16" style="color: var(--color-link)" />
            <div>
              <span class="feed-detail__toggle-name">全文抓取</span>
              <span class="feed-detail__toggle-desc">用 Firecrawl 抓取完整正文供阅读，与总结独立</span>
            </div>
          </div>
          <AppToggle
            :model-value="!!feed.firecrawlEnabled"
            aria-label="全文抓取"
            @update:model-value="emit('update-feed', feed.id, 'firecrawl_enabled', $event)"
          />
        </div>

        <div class="feed-detail__toggle-row">
          <div class="feed-detail__toggle-label">
            <Icon icon="mdi:tag-multiple" width="16" height="16" style="color: var(--color-secondary)" />
            <div>
              <span class="feed-detail__toggle-name">AI 打标签</span>
              <span class="feed-detail__toggle-desc">自动为文章生成主题标签</span>
            </div>
          </div>
          <AppToggle
            :model-value="!!feed.taggingEnabled"
            aria-label="AI 打标签"
            @update:model-value="emit('update-feed', feed.id, 'tagging_enabled', $event)"
          />
        </div>

        <!-- AI 生成检测（add-ai-generated-article-detection）：与打标互不联动、默认关、就地即时保存 -->
        <div class="feed-detail__toggle-row" data-testid="feed-toggle-ai-detection">
          <div class="feed-detail__toggle-label">
            <Icon icon="mdi:robot-outline" width="16" height="16" style="color: var(--color-text-secondary)" />
            <div>
              <span class="feed-detail__toggle-name">AI 生成检测</span>
              <span class="feed-detail__toggle-desc">判定文章是否疑似 AI 撰写，仅供标记与排序参考</span>
            </div>
          </div>
          <AppToggle
            :model-value="!!feed.aiDetectionEnabled"
            aria-label="AI 生成检测"
            data-testid="feed-toggle-ai-detection-input"
            @update:model-value="emit('update-feed', feed.id, 'ai_detection_enabled', $event)"
          />
        </div>

        <div class="feed-detail__toggle-row" data-testid="feed-toggle-auto-translate">
          <div class="feed-detail__toggle-label">
            <Icon icon="mdi:translate" width="16" height="16" style="color: var(--color-text-secondary)" />
            <div>
              <span class="feed-detail__toggle-name">自动翻译</span>
              <span class="feed-detail__toggle-desc">正文就绪后自动翻译成中文，预览里可切回原文；只影响开启后的新文章</span>
            </div>
          </div>
          <AppToggle
            :model-value="!!feed.autoTranslate"
            aria-label="自动翻译"
            data-testid="feed-toggle-auto-translate-input"
            @update:model-value="emit('update-feed', feed.id, 'auto_translate', $event)"
          />
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.feed-detail {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.feed-detail__header {
  display: flex;
  align-items: center;
  gap: 12px;
}

.feed-detail__icon {
  width: 44px;
  height: 44px;
  border-radius: 10px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.feed-detail__title-group {
  flex: 1;
  min-width: 0;
}

.feed-detail__title {
  font-size: 16px;
  font-weight: 600;
  color: var(--color-text-primary);
  margin: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.feed-detail__url {
  font-size: 12px;
  color: var(--color-text-muted);
  margin: 2px 0 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.feed-detail__refresh-btn {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 6px 12px;
  border: 1px solid var(--color-border-medium);
  border-radius: 8px;
  background: var(--color-bg-elevated);
  color: var(--color-text-secondary);
  font-size: 13px;
  cursor: pointer;
  transition: background var(--duration-fast), color var(--duration-fast);
  flex-shrink: 0;
}

.feed-detail__refresh-btn:hover {
  background: var(--color-bg-hover);
  color: var(--color-text-primary);
}

.feed-detail__refresh-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.feed-detail__header-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.feed-detail__field--category {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.feed-detail__new-category {
  display: flex;
  align-items: center;
  gap: 6px;
}

.feed-detail__input {
  flex: 1;
  min-width: 0;
  padding: 7px 10px;
  font-size: 13px;
  border: 1px solid var(--color-input-border);
  border-radius: 8px;
  background: var(--color-input-bg);
  color: var(--color-text-primary);
  outline: none;
  transition: border-color var(--duration-fast);
}

.feed-detail__input:focus {
  border-color: var(--color-input-focus);
}

.feed-detail__mini-btn {
  padding: 6px 12px;
  font-size: 12px;
  border: 1px solid var(--color-border-medium);
  border-radius: 8px;
  background: var(--color-bg-elevated);
  color: var(--color-text-secondary);
  cursor: pointer;
  transition: background var(--duration-fast);
  flex-shrink: 0;
}

.feed-detail__mini-btn:hover {
  background: var(--color-bg-hover);
}

.feed-detail__mini-btn--primary {
  background: var(--color-link);
  border-color: var(--color-link);
  color: #fff;
}

.feed-detail__mini-btn--primary:hover {
  opacity: 0.9;
  background: var(--color-link);
}

/* Status bar */
.feed-detail__status {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  padding: 10px 14px;
  border-radius: 8px;
  background: var(--color-bg-sunken);
}

.feed-detail__status-item {
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  color: var(--color-text-secondary);
}

.feed-detail__status-item--error {
  color: var(--color-error);
}

/* Form */
.feed-detail__form {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.feed-detail__row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.feed-detail__field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.feed-detail__label {
  font-size: 12px;
  font-weight: 500;
  color: var(--color-text-secondary);
}

.feed-detail__field-hint {
  font-size: 12px;
  color: var(--color-text-secondary);
  opacity: 0.8;
}

.feed-detail__url-edit {
  display: flex;
  align-items: center;
  gap: 6px;
}

.feed-detail__select {
  padding: 7px 10px;
  font-size: 13px;
  border: 1px solid var(--color-input-border);
  border-radius: 8px;
  background: var(--color-input-bg);
  color: var(--color-text-primary);
  outline: none;
  transition: border-color var(--duration-fast);
}

.feed-detail__select:focus {
  border-color: var(--color-input-focus);
}

/* Toggles */
.feed-detail__toggles {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--color-border-subtle);
  border-radius: 10px;
  overflow: hidden;
}

.feed-detail__toggle-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 14px;
  border-bottom: 1px solid var(--color-border-subtle);
}

.feed-detail__toggle-row:last-child {
  border-bottom: none;
}

.feed-detail__toggle-label {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.feed-detail__toggle-name {
  font-size: 13px;
  font-weight: 500;
  color: var(--color-text-primary);
  display: block;
}

.feed-detail__toggle-desc {
  font-size: 11px;
  color: var(--color-text-muted);
  display: block;
}

/* Responsive */
@media (max-width: 600px) {
  .feed-detail__row {
    grid-template-columns: 1fr;
  }
}
</style>

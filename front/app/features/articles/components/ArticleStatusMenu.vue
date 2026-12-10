<script lang="ts">
import type { Article } from '~/types'
import type { ArticleContentSource } from '~/utils/articleContentSource'

/** 工具栏状态图标 + 处理详情浮层 + ⋯ 更多菜单的 props（design D3，数据从 ArticleContentView 直取） */
export interface ArticleStatusMenuProps {
  /** 合并实时处理状态的文章（mergedArticle） */
  article: Article | null
  /** feed 开启 Firecrawl 时出现「手动抓取全文」 */
  showManualFirecrawlAction: boolean
  /** feed 开启 AI 总结时出现「生成 AI 总结」 */
  showManualSummaryAction: boolean
  /** AI 能力开启时出现「手动打标签」 */
  showManualTaggingAction: boolean
  /** 出现「标记为疑似 AI 生成 / 取消疑似 AI 标记」（人工结论不依赖 feed 开关与 AI 能力，由宿主显式开） */
  showManualDetectionAction?: boolean
  /** 任一手动操作进行中（同一时刻至多一个手动操作） */
  actionBusy: boolean
  manualFirecrawlLoading: boolean
  manualSummaryLoading: boolean
  manualTaggingLoading: boolean
  /** 人工标记疑似 AI 的请求进行中 */
  manualDetectionLoading?: boolean
  /** 「判定是否AI生成」的请求进行中（交回模型判定，入队异步作业，不写本地判定字段） */
  manualRecheckLoading?: boolean
  /** 手动翻译请求已入队、等待 translation_completed / failed */
  manualTranslationLoading?: boolean
  manualFirecrawlLabel: string
  manualSummaryLabel: string
  manualTaggingLabel: string
  /** 手动抓取/总结的行内错误（不再占正文上方横幅） */
  manualActionError: string | null
  /** 手动打标签的行内错误 */
  taggingError: string | null
  /** 手动翻译提交失败（如 409 无可翻译正文）的行内错误 */
  translationActionError?: string | null
  /** 抓取/总结时间与尝试次数明细（原 detailLines） */
  detailLines: string[]
  /** 翻译状态非未翻译，或所属 feed 开启自动翻译时显示处理详情「翻译」行 */
  showTranslationDetail?: boolean
  /** 多源可用时出现内容源切换分段控件 */
  showContentSourceToggle: boolean
  activeContentSource: string | null
}
</script>

<script setup lang="ts">
import { Icon } from '@iconify/vue'
import AppButton from '~/components/ui/AppButton.vue'
import AppDropdownMenu from '~/components/ui/AppDropdownMenu.vue'
import AppPopover from '~/components/ui/AppPopover.vue'
import AppTooltip from '~/components/common/AppTooltip.vue'
import {
  getArticlePipelineState,
  getFirecrawlStatusMeta,
  getPipelineStateMeta,
  getSummaryStatusMeta,
  type StatusTone,
} from '~/features/articles/composables/useArticleProcessingStatus'
import { isAiSuspect } from '~/utils/aiDetection'

const props = withDefaults(defineProps<ArticleStatusMenuProps>(), {
  article: null,
  showManualFirecrawlAction: false,
  showManualSummaryAction: false,
  showManualTaggingAction: false,
  showManualDetectionAction: false,
  actionBusy: false,
  manualFirecrawlLoading: false,
  manualSummaryLoading: false,
  manualTaggingLoading: false,
  manualDetectionLoading: false,
  manualRecheckLoading: false,
  manualTranslationLoading: false,
  manualFirecrawlLabel: '手动抓取全文',
  manualSummaryLabel: '手动生成总结',
  manualTaggingLabel: '手动打标签',
  manualActionError: null,
  taggingError: null,
  translationActionError: null,
  detailLines: () => [],
  showTranslationDetail: false,
  showContentSourceToggle: false,
  activeContentSource: null,
})

const emit = defineEmits<{
  'manual-firecrawl': []
  'manual-summary': []
  'manual-tagging': []
  'manual-translation': []
  /** 人工标记/取消疑似 AI：suspect=标记疑似 / not_ai=取消标记（就地生效，不弹确认） */
  'manual-ai-detection': [status: 'suspect' | 'not_ai']
  /** 显式重新判定：交回模型判（绕过人工结论优先），异步作业 */
  'recheck-ai-detection': []
  'update:activeContentSource': [source: ArticleContentSource]
}>()

// ---- 状态图标四态（语义与 reading-list-panel 一致：琥珀时钟/info 旋转/error 警示/淡灰完成） ----
const pipelineState = computed(() => (props.article ? getArticlePipelineState(props.article) : 'done'))
const stateMeta = computed(() => getPipelineStateMeta(pipelineState.value))
const isSuspect = computed(() => isAiSuspect(props.article?.aiDetectionStatus))

// 翻译只在「在途」时算状态信号（否则自动翻译 feed 里每篇都会多出一个图标，违反 A-6：翻译行不进四态聚合）
const hasStatusSignal = computed(() => {
  if (!props.article) return false
  return Boolean(
    props.showManualFirecrawlAction
    || props.showManualSummaryAction
    || props.article.translationStatus === 'pending'
    || props.detailLines.length > 0
    || (props.article.firecrawlStatus && props.article.firecrawlStatus !== 'pending')
    || (props.article.summaryStatus && props.article.summaryStatus !== 'incomplete'),
  )
})

const stateColor = computed(() => {
  switch (stateMeta.value.colorToken) {
    case 'warning': return 'var(--color-warning)'
    case 'info': return 'var(--color-info)'
    case 'error': return 'var(--color-error)'
    default: return 'var(--color-text-muted)'
  }
})

// ---- 处理详情浮层：抓取/总结/标签三行 + 明细 + 失败错误文案（超长滚动） ----
interface DetailRow {
  label: string
  value: string
  tone: StatusTone
}

const detailRows = computed<DetailRow[]>(() => {
  if (!props.article) return []
  const firecrawl = getFirecrawlStatusMeta(props.article)
  const summary = getSummaryStatusMeta(props.article)
  const rows: DetailRow[] = [
    { label: '全文抓取', value: firecrawl.label, tone: firecrawl.tone },
    { label: 'AI 总结', value: summary.label, tone: summary.tone },
    {
      label: '标签',
      value: props.article.tagCount ? `已标记 ${props.article.tagCount}` : '待打标签',
      tone: props.article.tagCount ? 'success' : 'neutral',
    },
  ]
  if (props.showTranslationDetail) {
    rows.push({ label: '翻译', ...getTranslationStatusMeta(props.article) })
  }
  return rows
})

function getTranslationStatusMeta(article: Article): Pick<DetailRow, 'value' | 'tone'> {
  switch (article.translationStatus) {
    case 'pending': return { value: '翻译中', tone: 'info' }
    case 'complete': return { value: '已翻译', tone: 'success' }
    case 'failed': return { value: '失败', tone: 'danger' }
    case 'skipped': return { value: '无需翻译', tone: 'neutral' }
    default: return { value: '未翻译', tone: 'neutral' }
  }
}

const displayDetailLines = computed(() => {
  const lines = [...props.detailLines]
  if (props.article?.translatedAt && !lines.some(line => line.startsWith('翻译时间：'))) {
    lines.push(`翻译时间：${props.article.translatedAt.slice(0, 16).replace('T', ' ')}`)
  }
  return lines
})

const detailError = computed(() => {
  if (!props.article) return ''
  return [
    props.article.completionError,
    props.article.firecrawlError,
    props.article.translationStatus === 'failed' ? props.article.translationError : null,
  ].filter(Boolean).join('；')
})

const detailTitle = computed(() => {
  if (pipelineState.value !== 'failed' || !props.article) return '处理详情'
  return props.article.firecrawlError ? '抓取失败' : '总结失败'
})

function toneColor(tone: StatusTone): string {
  switch (tone) {
    case 'success': return 'var(--color-success)'
    case 'danger': return 'var(--color-error)'
    case 'warning': return 'var(--color-warning)'
    case 'info': return 'var(--color-info)'
    default: return 'var(--color-text-secondary)'
  }
}

// ---- 浮层开合：覆盖式定位，点击外部/再点/Esc 关闭，同一时刻至多一个浮层 ----
const statusOpen = ref(false)
const menuOpen = ref(false)
const rootRef = ref<HTMLElement | null>(null)

const hasValidTranslation = computed(() => Boolean(props.article?.translatedContent?.trim()))
const hasOriginalContent = computed(() => Boolean(props.article?.content?.trim()))
const hasFirecrawlContent = computed(() => Boolean(props.article?.firecrawlContent?.trim()))
const translationBusy = computed(() => props.manualTranslationLoading || props.article?.translationStatus === 'pending')
const translationMenuError = computed(() =>
  props.translationActionError
  || (props.article?.translationStatus === 'failed' ? props.article.translationError : null)
  || '',
)

interface StatusMenuItem {
  label?: string
  icon?: string
  disabled?: boolean
  spinning?: boolean
  type?: 'label' | 'separator'
  kind?: 'heading' | 'action' | 'error' | 'source'
  onSelect?: () => void
}

const menuItems = computed<StatusMenuItem[]>(() => {
  // Nuxt UI uses `slot` to route the item away from #item.
  const items: StatusMenuItem[] = [{ type: 'label', kind: 'heading', label: '手动操作' }]
  if (props.showManualFirecrawlAction) {
    items.push({
      kind: 'action',
      label: props.manualFirecrawlLabel,
      icon: 'mdi:web-sync',
      disabled: props.actionBusy,
      spinning: props.manualFirecrawlLoading,
      onSelect: () => emit('manual-firecrawl'),
    })
  }
  if (props.showManualSummaryAction) {
    items.push({
      kind: 'action',
      label: props.manualSummaryLabel,
      icon: 'mdi:brain',
      disabled: props.actionBusy,
      spinning: props.manualSummaryLoading,
      onSelect: () => emit('manual-summary'),
    })
  }
  if (props.showManualTaggingAction) {
    items.push({
      kind: 'action',
      label: props.manualTaggingLabel,
      icon: 'mdi:tag-plus-outline',
      disabled: props.actionBusy || props.manualTaggingLoading,
      spinning: props.manualTaggingLoading,
      onSelect: () => emit('manual-tagging'),
    })
  }
  items.push({
    kind: 'action',
    label: hasValidTranslation.value ? '重新翻译' : '翻译本篇',
    icon: translationBusy.value ? 'mdi:loading' : 'mdi:translate',
    disabled: props.actionBusy || translationBusy.value,
    spinning: translationBusy.value,
    onSelect: () => emit('manual-translation'),
  })
  if (props.showManualDetectionAction) {
    const cancelMark = isSuspect.value
    items.push(
      {
        kind: 'action',
        label: cancelMark ? '取消疑似 AI 标记' : '标记为疑似 AI 生成',
        icon: cancelMark ? 'mdi:check-circle-outline' : 'mdi:robot-outline',
        disabled: props.actionBusy || props.manualDetectionLoading,
        onSelect: () => emit('manual-ai-detection', cancelMark ? 'not_ai' : 'suspect'),
      },
      {
        kind: 'action',
        label: '判定是否AI生成',
        icon: 'mdi:refresh',
        disabled: props.actionBusy || props.manualRecheckLoading,
        spinning: props.manualRecheckLoading,
        onSelect: () => emit('recheck-ai-detection'),
      },
    )
  }
  if (props.manualActionError) items.push({ type: 'label', kind: 'error', label: props.manualActionError })
  if (props.taggingError) items.push({ type: 'label', kind: 'error', label: props.taggingError })
  if (translationMenuError.value) items.push({ type: 'label', kind: 'error', label: translationMenuError.value })
  if (props.showContentSourceToggle) {
    items.push({ type: 'separator' }, { type: 'label', kind: 'source' })
  }
  return items
})

watch(statusOpen, (open) => {
  if (open) menuOpen.value = false
})
watch(menuOpen, (open) => {
  if (open) statusOpen.value = false
})

function closeAllPopovers() {
  statusOpen.value = false
  menuOpen.value = false
}

function onDocMouseDown(event: MouseEvent) {
  const target = event.target as HTMLElement
  if (target.closest('.asm-status-pop, [role="menu"]')) return
  if (rootRef.value && !rootRef.value.contains(event.target as Node)) closeAllPopovers()
}

function onDocKeyDown(event: KeyboardEvent) {
  if (event.key === 'Escape') closeAllPopovers()
}

watch(
  () => statusOpen.value || menuOpen.value,
  (open) => {
    if (open) {
      document.addEventListener('mousedown', onDocMouseDown)
      document.addEventListener('keydown', onDocKeyDown)
    } else {
      document.removeEventListener('mousedown', onDocMouseDown)
      document.removeEventListener('keydown', onDocKeyDown)
    }
  },
)

// 切换文章时收起浮层，避免详情串文
watch(() => props.article?.id, () => closeAllPopovers())

onUnmounted(() => {
  document.removeEventListener('mousedown', onDocMouseDown)
  document.removeEventListener('keydown', onDocKeyDown)
})
</script>

<template>
  <div ref="rootRef" class="status-menu">
    <!-- 处理状态图标（四态） + 处理详情浮层 -->
    <AppPopover v-if="hasStatusSignal" v-model:open="statusOpen">
      <template #default>
        <AppTooltip :content="stateMeta.title">
          <AppButton
            variant="ghost"
            size="sm"
            class="action-btn status-btn"
            :class="{ 'status-btn-active': statusOpen }"
            :aria-label="stateMeta.title"
          >
            <Icon
              :icon="stateMeta.icon"
              width="18"
              height="18"
              :class="{ 'animate-spin': stateMeta.spinning }"
              :style="{ color: stateColor }"
            />
          </AppButton>
        </AppTooltip>
      </template>
      <template #content>
        <div class="asm-status-pop" role="dialog" aria-label="处理详情">
          <h4 class="asm-status-title" :class="{ 'asm-status-title-error': pipelineState === 'failed' }">
            <Icon :icon="pipelineState === 'failed' ? 'mdi:alert-circle' : 'mdi:information-slab-circle'" width="13" height="13" />
            <span>{{ detailTitle }}</span>
          </h4>
          <div v-for="row in detailRows" :key="row.label" class="asm-row">
            <span>{{ row.label }}</span>
            <span class="asm-row-value" :style="{ color: toneColor(row.tone) }">{{ row.value }}</span>
          </div>
          <div v-if="displayDetailLines.length" class="asm-meta">
            <div v-for="line in displayDetailLines" :key="line">{{ line }}</div>
          </div>
          <div v-if="detailError" class="asm-error">{{ detailError }}</div>
          <AppButton
            v-if="article" class="asm-retag-action" variant="secondary" size="sm"
            :disabled="actionBusy || manualTaggingLoading" :loading="manualTaggingLoading"
            @click="statusOpen = false; emit('manual-tagging')"
          >
            {{ manualTaggingLabel }}
          </AppButton>
        </div>
      </template>
    </AppPopover>

    <!-- ⋯ 更多操作菜单（「翻译本篇」始终在，故入口常驻） -->
    <AppDropdownMenu v-model:open="menuOpen" :items="menuItems">
      <template #default>
        <AppTooltip content="更多操作">
          <AppButton
            variant="ghost"
            size="sm"
            class="action-btn"
            :class="{ active: menuOpen }"
            aria-label="更多操作"
          >
            <Icon icon="mdi:dots-vertical" width="20" height="20" />
          </AppButton>
        </AppTooltip>
      </template>
      <template #item="{ item }">
        <span v-if="item.kind === 'heading'" class="asm-menu-label">{{ item.label }}</span>
        <span v-else-if="item.kind === 'action'" class="asm-menu-item" :class="{ 'is-disabled': item.disabled }">
          <Icon :icon="item.icon" width="15" height="15" :class="{ 'animate-spin': item.spinning }" />
          <span>{{ item.label }}</span>
        </span>
        <div v-else-if="item.kind === 'error'" class="asm-menu-error">{{ item.label }}</div>
        <div v-else-if="item.kind === 'source'" class="asm-menu-source">
          <span>内容源</span>
          <div class="asm-seg" role="group" aria-label="内容源切换">
            <AppButton
              v-if="hasOriginalContent"
              variant="ghost"
              size="sm"
              :class="{ 'asm-seg-on': activeContentSource === 'original' }"
              :aria-pressed="activeContentSource === 'original'"
              @click="emit('update:activeContentSource', 'original')"
            >
              原始内容
            </AppButton>
            <AppButton
              v-if="hasFirecrawlContent"
              variant="ghost"
              size="sm"
              :class="{ 'asm-seg-on': activeContentSource === 'firecrawl' }"
              :aria-pressed="activeContentSource === 'firecrawl'"
              @click="emit('update:activeContentSource', 'firecrawl')"
            >
              Firecrawl 全文
            </AppButton>
            <AppButton
              v-if="hasValidTranslation"
              variant="ghost"
              size="sm"
              :class="{ 'asm-seg-on': activeContentSource === 'translation' }"
              :aria-pressed="activeContentSource === 'translation'"
              @click="emit('update:activeContentSource', 'translation')"
            >
              译文
            </AppButton>
          </div>
        </div>
      </template>
    </AppDropdownMenu>
  </div>
</template>

<style scoped>
.status-menu {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 0.1rem;
}

.status-btn-active {
  color: var(--color-text-primary);
}

/* 浮层内容由 AppPopover / AppDropdownMenu 定位与抬层。 */
.asm-status-pop {
  width: 272px;
  border: 1px solid var(--color-border-subtle);
  border-radius: 0.625rem;
  background: var(--color-bg-elevated);
  box-shadow: var(--shadow-medium);
  /* 极窄视口兜底：不超出视口减两侧留白 */
  max-width: calc(100vw - 2rem);
  padding: 12px 14px;
  font-size: 0.75rem;
  color: var(--color-text-secondary);
}

.asm-status-title {
  display: flex;
  align-items: center;
  gap: 5px;
  margin-bottom: 8px;
  font-size: 0.6875rem;
  font-weight: 600;
  letter-spacing: 0.1em;
  color: var(--color-text-muted);
}

.asm-status-title-error {
  color: var(--color-error);
}

.asm-row {
  display: flex;
  justify-content: space-between;
  padding: 3px 0;
}

.asm-row-value {
  font-weight: 600;
}

.asm-retag-action {
  margin-top: 10px;
}

.asm-meta {
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px dashed var(--color-border-subtle);
  font-size: 0.6875rem;
  color: var(--color-text-muted);
}

.asm-error {
  margin-top: 8px;
  max-height: 120px;
  overflow-y: auto;
  padding: 6px 8px;
  border-radius: 0.5rem;
  background: color-mix(in srgb, var(--color-error) 8%, transparent);
  color: var(--color-error);
  font-size: 0.6875rem;
  line-height: 1.5;
  word-break: break-word;
}

.asm-menu-label {
  padding: 6px 10px 4px;
  font-size: 0.625rem;
  letter-spacing: 0.1em;
  color: var(--color-text-muted);
}

.asm-menu-item {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  justify-content: flex-start;
  font-size: 0.8125rem;
}

.asm-menu-item.is-disabled {
  opacity: 0.45;
}

.asm-menu-item svg {
  flex-shrink: 0;
  color: var(--color-text-secondary);
}

.asm-menu-error {
  margin: 4px 8px;
  max-height: 96px;
  overflow-y: auto;
  padding: 6px 8px;
  border-radius: 0.5rem;
  background: color-mix(in srgb, var(--color-error) 8%, transparent);
  color: var(--color-error);
  font-size: 0.6875rem;
  line-height: 1.5;
  word-break: break-word;
}

.asm-menu-sep {
  height: 1px;
  margin: 5px 8px;
  background: var(--color-border-subtle);
}

.asm-menu-source {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 10px;
  font-size: 0.8125rem;
  color: var(--color-text-primary);
  flex-wrap: nowrap;
}

.asm-menu-source > span {
  white-space: nowrap;
  flex-shrink: 0;
}

.asm-seg {
  display: inline-flex;
  gap: 2px;
  border: 1px solid var(--color-border-subtle);
  border-radius: 0.4375rem;
  overflow: hidden;
}

.asm-seg-on {
  background: var(--color-bg-sunken);
  color: var(--color-text-primary);
  font-weight: 600;
}
</style>

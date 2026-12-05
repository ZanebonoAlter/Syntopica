<script lang="ts">
import type { Article } from '~/types'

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
  /** 任一抓取/总结操作进行中（同一时刻至多一个手动操作） */
  actionBusy: boolean
  manualFirecrawlLoading: boolean
  manualSummaryLoading: boolean
  manualTaggingLoading: boolean
  /** 人工标记疑似 AI 的请求进行中 */
  manualDetectionLoading?: boolean
  /** 「交由模型重新判定」的请求进行中（入队异步作业，不写本地判定字段） */
  manualRecheckLoading?: boolean
  manualFirecrawlLabel: string
  manualSummaryLabel: string
  manualTaggingLabel: string
  /** 手动抓取/总结的行内错误（不再占正文上方横幅） */
  manualActionError: string | null
  /** 手动打标签的行内错误 */
  taggingError: string | null
  /** 抓取/总结时间与尝试次数明细（原 detailLines） */
  detailLines: string[]
  /** 双源可用时出现内容源切换分段控件 */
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
  manualFirecrawlLabel: '手动抓取全文',
  manualSummaryLabel: '手动生成总结',
  manualTaggingLabel: '手动打标签',
  manualActionError: null,
  taggingError: null,
  detailLines: () => [],
  showContentSourceToggle: false,
  activeContentSource: null,
})

const emit = defineEmits<{
  'manual-firecrawl': []
  'manual-summary': []
  'manual-tagging': []
  /** 人工标记/取消疑似 AI：suspect=标记疑似 / not_ai=取消标记（就地生效，不弹确认） */
  'manual-ai-detection': [status: 'suspect' | 'not_ai']
  /** 显式重新判定：交回模型判（绕过人工结论优先），异步作业 */
  'recheck-ai-detection': []
  'update:activeContentSource': [source: string]
}>()

// ---- 状态图标四态（语义与 reading-list-panel 一致：琥珀时钟/info 旋转/error 警示/淡灰完成） ----
const pipelineState = computed(() => (props.article ? getArticlePipelineState(props.article) : 'done'))
const stateMeta = computed(() => getPipelineStateMeta(pipelineState.value))

const hasStatusSignal = computed(() => {
  if (!props.article) return false
  return Boolean(
    props.showManualFirecrawlAction
    || props.showManualSummaryAction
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
  return [
    { label: '全文抓取', value: firecrawl.label, tone: firecrawl.tone },
    { label: 'AI 总结', value: summary.label, tone: summary.tone },
    {
      label: '标签',
      value: props.article.tagCount ? `已标记 ${props.article.tagCount}` : '待打标签',
      tone: props.article.tagCount ? 'success' : 'neutral',
    },
  ]
})

const detailError = computed(() => {
  if (!props.article) return ''
  return props.article.completionError || props.article.firecrawlError || ''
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

const hasMenuContent = computed(() =>
  props.showManualFirecrawlAction
  || props.showManualSummaryAction
  || props.showManualTaggingAction
  || props.showManualDetectionAction
  || props.showContentSourceToggle,
)

interface StatusMenuItem {
  label?: string
  icon?: string
  disabled?: boolean
  spinning?: boolean
  type?: 'label' | 'separator'
  slot?: 'heading' | 'action' | 'error' | 'source'
  onSelect?: () => void
}

const menuItems = computed<StatusMenuItem[]>(() => {
  const items: StatusMenuItem[] = [{ type: 'label', slot: 'heading', label: '手动操作' }]
  if (props.showManualFirecrawlAction) {
    items.push({
      slot: 'action',
      label: props.manualFirecrawlLabel,
      icon: 'mdi:web-sync',
      disabled: props.actionBusy,
      spinning: props.manualFirecrawlLoading,
      onSelect: () => emit('manual-firecrawl'),
    })
  }
  if (props.showManualSummaryAction) {
    items.push({
      slot: 'action',
      label: props.manualSummaryLabel,
      icon: 'mdi:brain',
      disabled: props.actionBusy,
      spinning: props.manualSummaryLoading,
      onSelect: () => emit('manual-summary'),
    })
  }
  if (props.showManualTaggingAction) {
    items.push({
      slot: 'action',
      label: props.manualTaggingLabel,
      icon: 'mdi:tag-plus-outline',
      disabled: props.actionBusy || props.manualTaggingLoading,
      spinning: props.manualTaggingLoading,
      onSelect: () => emit('manual-tagging'),
    })
  }
  if (props.showManualDetectionAction) {
    items.push(
      {
        slot: 'action',
        label: '标记为疑似 AI 生成',
        icon: 'mdi:robot-outline',
        disabled: props.actionBusy || props.manualDetectionLoading,
        onSelect: () => emit('manual-ai-detection', 'suspect'),
      },
      {
        slot: 'action',
        label: '取消疑似 AI 标记',
        icon: 'mdi:check-circle-outline',
        disabled: props.actionBusy || props.manualDetectionLoading,
        onSelect: () => emit('manual-ai-detection', 'not_ai'),
      },
      {
        slot: 'action',
        label: '交由模型重新判定',
        icon: 'mdi:refresh',
        disabled: props.actionBusy || props.manualRecheckLoading,
        spinning: props.manualRecheckLoading,
        onSelect: () => emit('recheck-ai-detection'),
      },
    )
  }
  if (props.manualActionError) items.push({ type: 'label', slot: 'error', label: props.manualActionError })
  if (props.taggingError) items.push({ type: 'label', slot: 'error', label: props.taggingError })
  if (props.showContentSourceToggle) {
    items.push({ type: 'separator' }, { type: 'label', slot: 'source' })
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
          <div v-if="detailLines.length" class="asm-meta">
            <div v-for="line in detailLines" :key="line">{{ line }}</div>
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

    <!-- ⋯ 更多操作菜单 -->
    <AppDropdownMenu v-if="hasMenuContent" v-model:open="menuOpen" :items="menuItems">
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
        <span v-if="item.slot === 'heading'" class="asm-menu-label">{{ item.label }}</span>
        <span v-else-if="item.slot === 'action'" class="asm-menu-item" :class="{ 'is-disabled': item.disabled }">
          <Icon :icon="item.icon" width="15" height="15" :class="{ 'animate-spin': item.spinning }" />
          <span>{{ item.label }}</span>
        </span>
        <div v-else-if="item.slot === 'error'" class="asm-menu-error">{{ item.label }}</div>
        <div v-else-if="item.slot === 'source'" class="asm-menu-source">
          <span>内容源</span>
          <div class="asm-seg" role="group" aria-label="内容源切换">
            <AppButton
              variant="ghost"
              size="sm"
              :class="{ 'asm-seg-on': activeContentSource === 'original' }"
              @click="emit('update:activeContentSource', 'original')"
            >
              原始内容
            </AppButton>
            <AppButton
              variant="ghost"
              size="sm"
              :class="{ 'asm-seg-on': activeContentSource === 'firecrawl' }"
              @click="emit('update:activeContentSource', 'firecrawl')"
            >
              Firecrawl 全文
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

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import AppPageShell from '~/components/ui/AppPageShell.vue'
import DailyReportReader from '../DailyReportReader.vue'
import ArticlePreviewModal from '../ArticlePreviewModal.vue'
import { normalizeArticle, type ArticlePayload } from '~/api/normalizers/article'
import { useSemanticBoardsApi } from '~/api/semanticBoards'
import { useArticlesApi } from '~/api/articles'
import { useArticleFavoriteToggle } from '~/features/articles/composables/useArticleFavoriteToggle'
import { useNotify } from '~/composables/useNotify'
import type { ArticleOpenTarget, RelatedPreviewContext } from '~/utils/threadRelation'
import type { Article } from '~/types'

const props = defineProps<{
  boardId: number
  date: string
  embedded?: boolean
  annotationId?: number | null
  clusterId?: number | null
  legacyStory?: boolean
}>()
const emit = defineEmits<{
  navigate: [target: { boardId: number; date: string }]
  close: []
  dismiss: []
  openLane: [topicId: number]
}>()
const boardsApi = useSemanticBoardsApi()
const articlesApi = useArticlesApi()
const notify = useNotify()
const { toggleFavorite } = useArticleFavoriteToggle()

const boards = ref<{ id: number, label: string }[]>([])
const boardTitle = computed(() => boards.value.find(board => board.id === props.boardId)?.label ?? '')
const readerRevision = ref(0)
const previewOpen = ref(false)
const previewArticle = ref<ReturnType<typeof normalizeArticle> | null>(null)
const loadingPreviewArticle = ref(false)
/** 线索 chip 点击带来的相关度上下文（普通文章行为 null，弹窗不渲染该行）。 */
const previewContext = ref<RelatedPreviewContext | null>(null)

onMounted(async () => {
  const response = await boardsApi.getBoards()
  if (response.success && response.data) {
    boards.value = response.data.items.map(board => ({ id: board.id, label: board.label }))
  }
})

function selectDate(date: string): void {
  if (date !== props.date) emit('navigate', { boardId: props.boardId, date })
}

function openTodayBoard(target: { boardId: number; date: string }): void {
  // 侧栏的「今日」入口直接换目标，不像翻页那样已经在 reader 内选了一期。
  if (props.embedded && target.boardId === props.boardId && target.date !== props.date) readerRevision.value++
  emit('navigate', target)
}

/** 线索文章点击直达站内阅读预览（daily-report-lead-direct-preview）：
 * 先开弹窗呈现加载态（header「正在准备文章预览...」），详情返回后填充；
 * 失败关弹窗 + 全局通知，不留空白弹窗（无抽屉中转层）。
 *
 * 入参兼容两种调用点（review R-1）：数字 = 普通文章行（无线索相关度上下文）；
 * `{ articleId, score, level, periodDate }` = 线索 chip 点击，弹窗里多一行阅读上下文。 */
async function openLeadArticle(target: ArticleOpenTarget): Promise<void> {
  const { articleId, context } = resolveArticleTarget(target)
  previewContext.value = context
  previewArticle.value = null
  previewOpen.value = true
  loadingPreviewArticle.value = true
  try {
    const response = await articlesApi.getArticle(articleId)
    if (!response.success || !response.data) {
      closePreview()
      notify.warn('文章加载失败，请稍后重试')
      return
    }
    previewArticle.value = normalizeArticle(response.data as unknown as ArticlePayload)
  } catch {
    closePreview()
    notify.warn('文章加载失败，请稍后重试')
  } finally {
    loadingPreviewArticle.value = false
  }
}

/** openArticle 入参归一：数字 = 普通文章；对象 = 线索 chip（带相关度上下文）。 */
function resolveArticleTarget(target: ArticleOpenTarget): { articleId: number, context: RelatedPreviewContext | null } {
  if (typeof target === 'number') return { articleId: target, context: null }
  return {
    articleId: target.articleId,
    context: { score: target.score, level: target.level, periodDate: target.periodDate },
  }
}

function closePreview(): void {
  previewOpen.value = false
  previewContext.value = null
}

/** 预览弹窗收藏：乐观翻转 + 失败回滚（此前为空实现，点收藏毫无反应） */
function handlePreviewFavorite(articleId: string): void {
  void toggleFavorite(articleId, {
    get: () => previewArticle.value,
    apply: (article: Article) => { previewArticle.value = article },
  })
}

/** 预览弹窗内文章状态更新回流到当前文章（如已读等） */
function handlePreviewArticleUpdate(articleId: string, updates: Partial<Article>): void {
  if (!previewArticle.value || previewArticle.value.id !== articleId) return
  previewArticle.value = { ...previewArticle.value, ...updates }
}

function switchBoard(nextBoardId: number): void {
  if (!nextBoardId || nextBoardId === props.boardId) return
  emit('navigate', { boardId: nextBoardId, date: props.date })
}
</script>

<template>
  <AppPageShell mode="workspace" :gutter="0" as="div" :class="{ 'desk-shell--embedded': embedded }">
    <div class="desk-page" :class="{ 'desk-page--embedded': embedded }" data-testid="daily-report-desk">
      <DailyReportReader
        :key="embedded ? `${boardId}:${readerRevision}` : 'standalone'"
        mode="desk"
        :embedded="embedded"
        :board-id="boardId"
        :board-title="boardTitle"
        :boards="boards"
        :initial-date="date"
        :initial-annotation-id="annotationId"
        :initial-cluster-id="clusterId"
        :initial-legacy-story="legacyStory"
        @close="emit('close')"
        @dismiss="emit('dismiss')"
        @select-date="selectDate"
        @open-lane="emit('openLane', $event)"
        @open-article="openLeadArticle($event)"
        @open-today-board="openTodayBoard"
        @select-board="switchBoard"
      >
        <template v-if="embedded" #desk-home><slot name="actions" /></template>
      </DailyReportReader>
      <ArticlePreviewModal
        :visible="previewOpen"
        :selected-preview-article="previewArticle"
        :preview-articles="[]"
        :loading-preview-article="loadingPreviewArticle"
        :related-context="previewContext"
        @close="closePreview"
        @favorite="handlePreviewFavorite"
        @article-update="handlePreviewArticleUpdate"
        @navigate="(a) => previewArticle = a"
      />
    </div>
  </AppPageShell>
</template>

<style scoped>
.desk-page {
  min-height: 0;
  overflow: hidden;
  background: var(--color-bg-base);
}

.desk-page:not(.desk-page--embedded) {
  height: 100vh;
  height: 100dvh;
}

.desk-shell--embedded,
.desk-shell--embedded :deep(.app-page-shell__inner),
.desk-shell--embedded :deep(.app-page-shell__main),
.desk-page--embedded {
  height: 100%;
}
</style>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, useId } from 'vue'
import AppButton from '~/components/ui/AppButton.vue'
import AppDialog from '~/components/ui/AppDialog.vue'
import AppInput from '~/components/ui/AppInput.vue'
import { ArticleCardView } from '~/features/articles/public'
import { useSearch } from '~/features/search/composables/useSearch'
import { aiConfigDestination, capabilityState, HOME_AI_CAPABILITY } from '../composables/deriveHomeMap'
import type { HomeMapData } from '../composables/useHomeMapData'

const props = defineProps<{ kind: 'search' | 'discovery'; data: HomeMapData }>()
const emit = defineEmits<{
  close: []
  'open-reading': [payload: { articleId: string; feedId: string }]
}>()

const title = computed(() => props.kind === 'search' ? '站内搜索' : '订阅咨询处')
const capability = computed(() => props.kind === 'search' ? HOME_AI_CAPABILITY.embedding : HOME_AI_CAPABILITY.feedDiscovery)
const snapshot = computed(() => props.data.snapshot.value)
const unreachable = computed(() => capabilityState(snapshot.value, capability.value) === 'unreachable')
const configLink = computed(() => aiConfigDestination(snapshot.value, capability.value))
const recommendations = computed(() => props.data.recommendations.value)
const loadingRecommendations = ref(false)
const content = ref<HTMLElement | null>(null)
const search = props.kind === 'search' ? useSearch() : null
const query = search?.query ?? ref('')
const searchInputId = useId()

function sourceLabel(namespace: string, path: string) {
  const route = path.replace(/^\/+/, '')
  return route === namespace || route.startsWith(`${namespace}/`) ? route : [namespace, route].filter(Boolean).join('/')
}

function trapTab(event: KeyboardEvent) {
  if (event.key !== 'Tab' || event.defaultPrevented) return
  const dialog = content.value?.closest<HTMLElement>('[role="dialog"]')
  if (!dialog) return
  const items = [...dialog.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled])')]
    .filter(el => el.tabIndex >= 0 && el.getClientRects().length > 0)
  const first = items[0]
  const last = items.at(-1)
  if (!first || !last) {
    event.preventDefault()
    return
  }
  const current = document.activeElement
  if (!dialog.contains(current) || current === dialog || current === (event.shiftKey ? first : last)) {
    event.preventDefault()
    const target = event.shiftKey ? last : first
    target.focus()
  }
}

onMounted(async () => {
  document.addEventListener('keydown', trapTab)
  if (props.kind !== 'discovery') return
  loadingRecommendations.value = true
  try {
    // /discovery/recommendations?status=pending 忽略 limit；门面按服务端顺序截取。
    await props.data.loadPendingRecommendations(3)
  } finally {
    loadingRecommendations.value = false
  }
})
onUnmounted(() => document.removeEventListener('keydown', trapTab))
</script>

<template>
  <AppDialog :model-value="true" :title="title" size="lg" semantic-dialog :show-close="false" @update:model-value="emit('close')">
    <template #header>
      <h2 class="home-function__title">{{ title }}</h2>
      <AppButton icon="mdi:close" aria-label="关闭" variant="ghost" size="sm" @click="emit('close')" />
    </template>
    <div ref="content" class="home-function">
      <div v-if="unreachable" class="home-function__notice" data-home-function-notice>
        <p>{{ kind === 'search' ? '语义搜索未配置，仅关键词可用' : '发现引擎未配置 · 刷新与问答会失败，候选目录仍可浏览' }}</p>
        <NuxtLink :to="configLink">去配 AI</NuxtLink>
      </div>

      <template v-if="search">
        <form class="home-function__search" @submit.prevent="search.submit()">
          <label class="sr-only" :for="searchInputId">搜索文章</label>
          <AppInput
            class="home-function__input" :input-id="searchInputId" :model-value="query" placeholder="输入关键词"
            @update:model-value="query = String($event)"
          />
          <AppButton type="submit" :loading="search.loading.value" :disabled="!query.trim() || search.loading.value">搜索</AppButton>
        </form>
        <p v-if="search.status.value === 'loading'" role="status">搜索中…</p>
        <p v-else-if="search.status.value === 'empty'" role="status">没有找到匹配的文章。</p>
        <div v-else-if="search.status.value === 'error'" class="home-function__line" role="status">
          <p>搜索失败，请重试。</p>
          <AppButton variant="secondary" size="sm" @click="search.retry()">重试</AppButton>
        </div>
        <template v-else-if="search.status.value === 'success'">
          <p role="status">共 {{ search.total.value }} 条结果</p>
          <ul class="home-function__results">
            <li v-for="hit in search.hits.value" :key="hit.article.id" class="home-function__result">
              <ArticleCardView
                :article="hit.article" :hit-reasons="hit.hitReasons" :archived="hit.archived"
                @click="emit('open-reading', { articleId: hit.article.id, feedId: hit.article.feedId })"
              />
              <AppButton
                variant="ghost" size="sm" :aria-label="`阅读：${hit.article.title}`"
                @click="emit('open-reading', { articleId: hit.article.id, feedId: hit.article.feedId })"
              >阅读</AppButton>
            </li>
          </ul>
        </template>
        <NuxtLink to="/search">打开完整搜索</NuxtLink>
      </template>

      <template v-else>
        <div>
          <h3>待定推荐</h3>
          <p class="home-function__muted">按入选时间排序，非最相关</p>
        </div>
        <p v-if="loadingRecommendations" role="status">正在读取推荐…</p>
        <p v-else-if="snapshot.stale.recommendations" role="status">{{ recommendations ? '推荐数据已过期' : '暂时取不到推荐，请稍后再试。' }}</p>
        <ul v-if="recommendations?.length" class="home-function__results">
          <li v-for="item in recommendations" :key="item.id" class="home-function__recommendation">
            <strong>{{ sourceLabel(item.routeNamespace, item.routePath) }}</strong>
            <p v-if="item.llmReason">{{ item.llmReason }}</p>
            <p class="home-function__muted">
              <span v-if="item.boardLabel">{{ item.boardLabel }} · </span>评分 {{ item.score.toFixed(2) }}
            </p>
          </li>
        </ul>
        <p v-else-if="recommendations && !loadingRecommendations">暂时没有待定推荐。</p>
        <p v-if="snapshot.catalogStatus">候选目录 {{ snapshot.catalogStatus.total.toLocaleString('zh-CN') }} 条 · 全部未探活<span v-if="snapshot.stale.catalogStatus">（数据已过期）</span></p>
        <NuxtLink to="/discovery">打开订阅发现</NuxtLink>
      </template>
    </div>
  </AppDialog>
</template>

<style scoped>
.home-function__title, .home-function h3, .home-function p { margin: 0; }
.home-function__title { font-size: 1rem; font-weight: 650; }
.home-function { display: grid; gap: 12px; }
.home-function__notice, .home-function__line, .home-function__search { display: flex; align-items: center; gap: 10px; }
.home-function__notice { background: var(--color-warning-subtle); border-inline-start: 2px solid var(--color-warning); padding: 8px 12px; flex-wrap: wrap; }
.home-function__input { flex: 1; min-width: 0; }
.home-function a { justify-self: start; text-decoration: underline; text-underline-offset: 3px; }
.home-function__results { display: grid; margin: 0; padding: 0; list-style: none; }
.home-function__result { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; }
.home-function__result :deep(.row-favorite) { display: none; }
.home-function__recommendation { border-top: 1px solid var(--color-border-subtle); padding: 8px 0; overflow-wrap: anywhere; }
.home-function__muted { color: var(--color-text-secondary); font-size: .875rem; }
</style>

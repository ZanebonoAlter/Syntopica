<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, useId } from 'vue'
import { useDiscoveryApi } from '~/api/discovery'
import AppButton from '~/components/ui/AppButton.vue'
import AppDialog from '~/components/ui/AppDialog.vue'
import AppInput from '~/components/ui/AppInput.vue'
import { Z_INDEX } from '~/components/ui/layout-contract'
import { useConfirm } from '~/composables/useConfirm'
import { ArticleCardView } from '~/features/articles/public'
import { useSearch } from '~/features/search/composables/useSearch'
import type { DiscoveryRecommendation } from '~/types/discovery'
import { aiConfigDestination, capabilityState, HOME_AI_CAPABILITY } from '../composables/deriveHomeMap'
import type { HomeMapData } from '../composables/useHomeMapData'
import { stationTitle } from '../scene/stations'

const props = defineProps<{ kind: 'search' | 'discovery'; data: HomeMapData }>()
const emit = defineEmits<{
  close: []
  'open-reading': [payload: { articleId: string; feedId: string }]
}>()

// ⑥ 文章搜索 / ⑨ 发现订阅源：标题沿用徽章与站面板的「主名 · 副标」，首页里不另起第三套叫法。
const title = computed(() => stationTitle(props.kind === 'search' ? 6 : 9))
const capability = computed(() => props.kind === 'search' ? HOME_AI_CAPABILITY.embedding : HOME_AI_CAPABILITY.feedDiscovery)
const snapshot = computed(() => props.data.snapshot.value)
const engineState = computed(() => capabilityState(snapshot.value, capability.value))
const engineNotice = computed(() => {
  const state = engineState.value
  if (state !== 'unconfigured' && state !== 'unreachable') return null
  const reason = state === 'unconfigured' ? '没配' : '连不上'
  return props.kind === 'search'
    ? `语义搜索引擎${reason}，仅关键词可用`
    : `发现引擎${reason} · 刷新与问答会失败，候选目录仍可浏览`
})
const configLink = computed(() => aiConfigDestination(snapshot.value, capability.value))
type RecommendationAction = 'accept' | 'dismiss'
type RecommendationResult =
  | { status: 'pending' | 'accepted' | 'dismissed' }
  | { status: 'failed'; action: RecommendationAction; reason: string }

const { acceptRecommendation, dismissRecommendation } = useDiscoveryApi()
const { confirm, state: confirmation, settle } = useConfirm()
const results = ref<Partial<Record<string, RecommendationResult>>>({})
const displayedRecommendations = ref(props.data.recommendations.value)
const recommendations = computed(() => displayedRecommendations.value
  ?.map(item => ({ item, result: results.value[item.id] }))
  .filter(({ result }) => result?.status !== 'dismissed'))
const feedback = ref<{ text: string; visible: boolean } | null>(null)
const loadingRecommendations = ref(false)
const content = ref<HTMLElement | null>(null)
let confirmationId: number | undefined
let unmounted = false
const search = props.kind === 'search' ? useSearch() : null
const query = search?.query ?? ref('')
const searchInputId = useId()

function sourceLabel(namespace: string, path: string) {
  const route = path.replace(/^\/+/, '')
  return route === namespace || route.startsWith(`${namespace}/`) ? route : [namespace, route].filter(Boolean).join('/')
}

function activeConfirmation() {
  return [...document.querySelectorAll<HTMLElement>('.app-dialog-overlay')]
    .find(el => el.style.zIndex === String(Z_INDEX.confirm))
}

async function actOnRecommendation(item: DiscoveryRecommendation, action: RecommendationAction, event: MouseEvent) {
  const { id } = item
  const trigger = event.currentTarget as HTMLButtonElement
  const result = results.value[id]
  if (confirmation.value?.open || (result && result.status !== 'failed')) return

  if (action === 'dismiss') {
    const choice = confirm({
      title: '忽略推荐？',
      message: '忽略后这条推荐不再出现。',
      confirmText: '确认忽略',
      danger: true,
    })
    confirmationId = confirmation.value?.id
    await nextTick()
    if (confirmation.value?.open && confirmation.value.id === confirmationId) {
      activeConfirmation()?.querySelector<HTMLButtonElement>('button')?.focus()
    }
    const confirmed = await choice
    confirmationId = undefined
    await nextTick()
    if (unmounted) return
    if (!confirmation.value?.open) trigger.focus({ preventScroll: true })
    if (!confirmed) return
  }

  const row = trigger.closest('li')
  results.value[id] = { status: 'pending' }
  const failure = action === 'accept' ? '订阅失败' : '忽略失败'
  try {
    if (action === 'accept') {
      const res = await acceptRecommendation(id)
      if (!res.success || !res.data) throw new Error(res.error || '未能完成订阅，请重试。')
      results.value[id] = { status: 'accepted' }
      feedback.value = { text: `已订阅「${res.data.title || res.data.url}」。`, visible: false }
    } else {
      const res = await dismissRecommendation(id)
      if (!res.success) throw new Error(res.error || '未能忽略推荐，请重试。')
      results.value[id] = { status: 'dismissed' }
      feedback.value = { text: `已忽略「${sourceLabel(item.routeNamespace, item.routePath)}」。`, visible: true }
    }
    // 弹窗保留本次操作的行状态；下次打开即使读取失败，也不回显已处理的推荐缓存。
    const cached = props.data.recommendations
    if (cached.value) cached.value = cached.value.filter(rec => rec.id !== id)
  } catch (error) {
    const reason = error instanceof Error && error.message ? error.message : '请求未完成，请重试。'
    results.value[id] = { status: 'failed', action, reason: `${failure}：${reason}` }
  }

  await nextTick()
  if (!unmounted && !confirmation.value?.open && (document.activeElement === trigger || document.activeElement === document.body)) {
    const target = row?.isConnected ? row.querySelector<HTMLElement>('a, button[data-retry-recommendation]') : null
    const nextFocus = target ?? content.value?.closest<HTMLElement>('[role="dialog"]')
    nextFocus?.focus({ preventScroll: true })
  }
}

function trapTab(event: KeyboardEvent) {
  if (event.key !== 'Tab' || event.defaultPrevented) return
  const dialog = confirmation.value?.open ? activeConfirmation() : content.value?.closest<HTMLElement>('[role="dialog"]')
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
    displayedRecommendations.value = await props.data.loadPendingRecommendations(3)
  } finally {
    loadingRecommendations.value = false
  }
})
onUnmounted(() => {
  unmounted = true
  document.removeEventListener('keydown', trapTab)
  if (confirmationId !== undefined) settle(confirmationId, false)
})
</script>

<template>
  <AppDialog
    :model-value="true" :title="title" :size="kind === 'discovery' ? 'md' : 'lg'" semantic-dialog :show-close="false"
    :close-on-escape="!confirmation?.open" @update:model-value="emit('close')"
  >
    <template #header>
      <h2 class="home-function__title">{{ title }}</h2>
      <AppButton icon="mdi:close" aria-label="关闭" variant="ghost" size="sm" @click="emit('close')" />
    </template>
    <div ref="content" class="home-function">
      <div v-if="engineNotice" class="home-function__notice" data-home-function-notice>
        <p>{{ engineNotice }}</p>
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
          <li v-for="{ item, result } in recommendations" :key="item.id" class="home-function__recommendation">
            <div v-if="result?.status === 'accepted'" class="home-function__line home-function__accepted">
              <strong>{{ sourceLabel(item.routeNamespace, item.routePath) }}</strong>
              <span>已订阅</span>
              <NuxtLink to="/settings?section=feeds">去订阅源管理</NuxtLink>
            </div>
            <template v-else>
              <strong>{{ sourceLabel(item.routeNamespace, item.routePath) }}</strong>
              <p v-if="item.llmReason">{{ item.llmReason }}</p>
              <p class="home-function__muted">
                <span v-if="item.boardLabel">{{ item.boardLabel }} · </span>评分 {{ item.score.toFixed(2) }}
              </p>
              <div class="home-function__line home-function__actions" :aria-busy="result?.status === 'pending'">
                <AppButton size="sm" :disabled="result?.status === 'pending'" @click="actOnRecommendation(item, 'accept', $event)">采纳</AppButton>
                <AppButton size="sm" variant="secondary" :disabled="result?.status === 'pending'" @click="actOnRecommendation(item, 'dismiss', $event)">忽略</AppButton>
              </div>
              <div v-if="result?.status === 'failed'" class="home-function__line home-function__actions">
                <p role="alert">{{ result.reason }}</p>
                <AppButton size="sm" variant="secondary" data-retry-recommendation @click="actOnRecommendation(item, result.action, $event)">重试</AppButton>
              </div>
            </template>
          </li>
        </ul>
        <p v-else-if="recommendations && !loadingRecommendations">暂时没有待定推荐。</p>
        <p role="status" :class="{ 'sr-only': !feedback?.visible }">{{ feedback?.text }}</p>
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
.home-function__actions { margin-top: 8px; flex-wrap: wrap; }
.home-function__accepted { flex-wrap: wrap; }
.home-function__accepted span { text-decoration: underline var(--color-success); text-underline-offset: 3px; }
.home-function__accepted a { margin-inline-start: auto; }
.home-function__muted { color: var(--color-text-secondary); font-size: .875rem; }
</style>

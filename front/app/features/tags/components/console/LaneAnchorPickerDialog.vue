<script setup lang="ts">
/**
 * 修正工作面 · 挑选首义弹窗（topic-lane-subject-evidence 3.5 / I1 I2 I3 I4 I6 I8 I10）。
 *
 * 契约（ui-design.md「Interaction Contract」+ lane-correction-surface spec）：
 * - `AppDialog size="lg"`，叠加在工作面之上；**不是多步向导**，多选全程保留列表上下文。
 * - 顶部只读「首义来源」可展开区：来源结论（人工 / 自动）、来源节点（不可考时显式不可考，
 *   不虚构）、参与滚动计算的节点（与成员计数分开命名）。读失败只在该区显示「读取失败 · 重试」，
 *   不阻断勾选与确定。
 * - 筛选：标题搜索（300ms 防抖，纯前端）/ 时间范围下拉 / 来源下拉（屏上只显当前值，I8）。
 *   时间范围与来源由宿主持有（`useLaneCorrection` 的 `anchorDateRange` / `anchorScope`），
 *   弹窗只发更新；时间范围切换在数据未到时出骨架，骨架期计数不带 K。
 * - 列表分「窗口内 · N」（默认展开）与「更早成员 · N」（默认折叠）两组；时间范围 = 窗口内时
 *   「更早成员」只给预告数，展开即切到全部时间。跨泳道行带来源泳道**文字徽标**（I3，不只靠
 *   颜色）；无向量行禁用并标注。
 * - 打开时预勾当前首义（含草稿）。「确定」将会话选择交给工作面写入草稿，「取消」不改草稿。
 * - 只改首义定义、不改段落归属（I4）：标题即说明；弹窗内没有「收进本泳道」类动作。
 * - 已选计数「已选 N（其中 K 条不在当前筛选内）」；骨架期只给 N；错误态标「已保留」。
 * - 四态：列表 / 空态（区分「范围无段落」与「筛选无结果」）/ 骨架 / 错误 + 重试（保留已选）。
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import AppButton from '~/components/ui/AppButton.vue'
import AppDialog from '~/components/ui/AppDialog.vue'
import AppInput from '~/components/ui/AppInput.vue'
import AppSelect from '~/components/ui/AppSelect.vue'
import AppSkeleton from '~/components/ui/AppSkeleton.vue'
import { Z_INDEX } from '~/components/ui/layout-contract'
import type {
  LaneAnchorCandidate,
  LaneAnchorDateRange,
  LaneAnchorOriginKind,
  LaneAnchorScope,
  LaneCentroidScope,
} from '~/features/tags/composables/useLaneCorrection'

const props = withDefaults(defineProps<{
  modelValue: boolean
  /** 当前时间范围 + 来源分组下的候选（`anchorPool`）；弹窗再叠加标题搜索。 */
  candidates: LaneAnchorCandidate[]
  /** 全版块候选（不做范围过滤）：「更早成员」预告数的来源。 */
  boardCandidates: LaneAnchorCandidate[]
  /** 当前首义集（含草稿），用于预勾及行内「首义」标记。 */
  anchorIds: string[]
  droppedIds?: string[]
  /** 时间范围 / 来源分组（宿主持有）。 */
  dateRange: LaneAnchorDateRange
  scope: LaneAnchorScope
  /** 整版块时间线取数中 / 取数失败。 */
  loading: boolean
  error: string | null
  /** 列表标题计数「窗口内 N · 全部 M」（M = 版块候选总数）。 */
  windowCount: number
  totalCount: number
  /** 当前首义来源结论；空串 = 未读到 → 该行不渲染（不把猜测当结论）。 */
  sourceLabel: string
  originKind: LaneAnchorOriginKind
  originTitle: string | null
  originDate: string | null
  /** 质心滚动窗口口径；null = 后端未提供 → 该组不渲染。 */
  centroid: LaneCentroidScope | null
}>(), {
  anchorIds: () => [],
  droppedIds: () => [],
  originTitle: null,
  originDate: null,
  centroid: null,
  error: null,
})

const emit = defineEmits<{
  'update:modelValue': [open: boolean]
  /** 「确定」：将会话选择写入工作面草稿。 */
  confirm: [ids: string[], dropped?: string[]]
  'update:dateRange': [range: LaneAnchorDateRange]
  'update:scope': [scope: LaneAnchorScope]
  /** 候选取数失败后的「重试」。 */
  retry: []
  /** 首义来源只读区读失败后的「重试」。 */
  'retryOrigin': []
}>()

const DATE_RANGE_ITEMS: { label: string, value: LaneAnchorDateRange }[] = [
  { label: '窗口内', value: 'window' },
  { label: '更早', value: 'early' },
  { label: '30 天', value: 'd30' },
  { label: '90 天', value: 'd90' },
  { label: '全部时间', value: 'all' },
]
const SOURCE_ITEMS: { label: string, value: LaneAnchorScope }[] = [
  { label: '全部来源', value: 'all' },
  { label: '本泳道', value: 'self' },
  { label: '其它泳道', value: 'other' },
  { label: '无归属', value: 'none' },
]
/** 搜索防抖（ui-design：300ms，纯前端）。 */
const SEARCH_DEBOUNCE_MS = 300

// ── 会话态（每次打开重置） ────────────────────────────────────────────────
const session = ref<Set<string>>(new Set())
const sessionDrops = ref<string[]>([])
const droppedSet = computed(() => new Set(props.droppedIds))
const query = ref('')
const debouncedQuery = ref('')
const originOpen = ref(false)
const centroidOpen = ref(false)
const earlierOpen = ref(false)
/** 窗口内模式下「更早成员」已发过切换（防 toggle 重复触发）。 */
const earlierSwitched = ref(false)
/** 每次打开自增：作为内容区 key，让 <details> 等内部 DOM 状态随之重置。 */
const openEpoch = ref(0)
let searchTimer: ReturnType<typeof setTimeout> | undefined

watch(() => props.modelValue, (open) => {
  if (!open) return
  session.value = new Set([...props.anchorIds, ...props.droppedIds])
  sessionDrops.value = []
  query.value = ''
  debouncedQuery.value = ''
  originOpen.value = false
  centroidOpen.value = false
  earlierOpen.value = props.dateRange === 'early'
  earlierSwitched.value = false
  openEpoch.value += 1
  if (searchTimer) clearTimeout(searchTimer)
}, { immediate: true })

// 切时间范围：窗口内 → 折叠；更早 / 全部 → 展开（折叠态不影响 K 的计算）。
watch(() => props.dateRange, (range) => {
  earlierOpen.value = range === 'early' || range === 'all'
})

function onQuery(value: string | number): void {
  query.value = String(value ?? '')
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    debouncedQuery.value = query.value
  }, SEARCH_DEBOUNCE_MS)
}

onBeforeUnmount(() => {
  if (searchTimer) clearTimeout(searchTimer)
})

function close(): void {
  emit('update:modelValue', false)
}

function confirm(): void {
  if (!session.value.size) return
  if (sessionDrops.value.length) emit('confirm', [...session.value], sessionDrops.value)
  else emit('confirm', [...session.value])
  close()
}

const pendingDrops = computed(() => props.droppedIds.filter(id => !sessionDrops.value.includes(id)))

function dropStaleNodes(): void {
  session.value = new Set([...session.value].filter(id => !droppedSet.value.has(id)))
  sessionDrops.value = [...sessionDrops.value, ...pendingDrops.value]
}

function toggle(id: string): void {
  const next = new Set(session.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  session.value = next
}

// ── 筛选与分组 ───────────────────────────────────────────────────────────
const keyword = computed(() => debouncedQuery.value.trim().toLowerCase())

function matchesSearch(node: LaneAnchorCandidate): boolean {
  return !keyword.value || node.title.toLowerCase().includes(keyword.value)
}

function matchesScope(node: LaneAnchorCandidate): boolean {
  return props.scope === 'all' || node.sourceGroup === props.scope
}

/** 当前可见行（时间范围 + 来源 + 标题搜索）。 */
const visible = computed(() => props.candidates.filter(node => !droppedSet.value.has(node.id) && matchesSearch(node)))
const windowRows = computed(() => visible.value.filter(node => !node.outsideWindow))
const earlierRows = computed(() => visible.value.filter(node => node.outsideWindow))
const visibleIds = computed(() => new Set(visible.value.map(node => node.id)))

/** 时间范围 = 窗口内时，「更早成员」只给预告数（全版块里窗口外且命中来源 + 搜索的行数）。 */
const narrowScope = computed(() => props.dateRange === 'window')
const earlierPreview = computed(() => (narrowScope.value
  ? props.boardCandidates.filter(node => node.outsideWindow && !droppedSet.value.has(node.id) && matchesScope(node) && matchesSearch(node)).length
  : earlierRows.value.length))

/** 当前时间范围（不含搜索）是否有段落：区分「范围无段落」与「筛选无结果」两种空态。 */
const rangeHasItems = computed(() => props.candidates.length > 0)

type View = 'list' | 'empty' | 'loading' | 'error'
const view = computed<View>(() => {
  if (props.loading) return 'loading'
  if (props.error) return 'error'
  return visible.value.length ? 'list' : 'empty'
})

const emptyTitle = computed(() => (rangeHasItems.value ? '没有匹配的段落' : '该时间范围内没有段落'))
const emptyWhy = computed(() => (rangeHasItems.value ? '试试其它关键词，或放宽筛选。' : '扩大时间范围后再试。'))

function clearFilters(): void {
  query.value = ''
  debouncedQuery.value = ''
  if (rangeHasItems.value) {
    if (props.scope !== 'all') emit('update:scope', 'all')
    return
  }
  emit('update:dateRange', 'all')
}

/** 「更早成员」折叠组：窗口内模式下展开 = 切到全部时间；其余按普通折叠处理。 */
function onEarlierToggle(event: Event): void {
  const open = (event.target as HTMLDetailsElement).open
  earlierOpen.value = open
  // 程序化改 open 与用户点击都可能触发 toggle：同一轮只发一次切换。
  if (open && narrowScope.value && !earlierSwitched.value) {
    earlierSwitched.value = true
    emit('update:dateRange', 'all')
  }
}

// ── 已选计数（I6） ───────────────────────────────────────────────────────
const selectedCount = computed(() => session.value.size)
/** 不在当前筛选结果里的已选条数 K（骨架期不计算——列表还没回来，K 没有意义）。 */
const hiddenCount = computed(() => (view.value === 'list' || view.value === 'empty'
  ? [...session.value].filter(id => !visibleIds.value.has(id)).length
  : 0))
const countText = computed(() => {
  const base = `已选 ${selectedCount.value}`
  if (hiddenCount.value) return `${base}（其中 ${hiddenCount.value} 条不在当前筛选内）`
  if (view.value === 'error') return `${base} · 已保留`
  return base
})

// ── 行 ───────────────────────────────────────────────────────────────────
function isChecked(id: string): boolean {
  return session.value.has(id)
}

function isAnchor(id: string): boolean {
  return props.anchorIds.includes(id)
}

function rowLabel(node: LaneAnchorCandidate): string {
  const source = node.topicLabel || '无归属'
  return node.hasEmbedding ? `${node.title} · ${source}` : `${node.title} · ${source}（无向量，不可选）`
}

// ── 只读首义来源区 ───────────────────────────────────────────────────────
const originText = computed(() => {
  if (props.originKind !== 'resolved') return ''
  const title = props.originTitle ?? ''
  const date = props.originDate ?? ''
  if (title && date) return `${title} · ${date}`
  return title || date
})

/** 质心退化提示：两种退化分支落点不同，文案不断言其中一种。 */
const centroidNote = computed(() => {
  const scope = props.centroid
  if (!scope) return ''
  if (scope.degraded) return '质心当前为退化口径（窗口向量不足或首义不可用）'
  if (scope.sectionCount < 2) return '参与滚动的节点不足，质心当前为退化口径（窗口向量不足或首义不可用）'
  return ''
})

const centroidListHidden = computed(() => (props.centroid?.sectionCount ?? 0) < 2)

/** 「参与滚动计算的节点（N/窗口大小）」：与成员计数「窗口内 N · 全部 M」不同名不同数。 */
const centroidCountText = computed(() => {
  const scope = props.centroid
  if (!scope) return ''
  return `参与滚动计算的节点（${scope.sectionCount}/${scope.windowSize}）`
})
</script>

<template>
  <AppDialog
    :model-value="modelValue"
    size="lg"
    title="挑选首义 · 不改变段落归属"
    semantic-dialog
    dialog-label="挑选首义"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div :key="openEpoch" class="lap">
      <!-- 顶部只读区：首义来源 / 质心滚动口径（I10；读端点零写副作用） -->
      <details class="lap-source" data-testid="lane-anchor-picker-source-block" @toggle="originOpen = ($event.target as HTMLDetailsElement).open">
        <summary class="lap-source__summary">首义来源</summary>
        <div class="lap-source__content scroll-thin">
          <p v-if="sourceLabel" class="lap-source__conclusion" data-testid="lane-anchor-picker-source-label">
            当前首义来源：<b>{{ sourceLabel }}</b>
          </p>
          <p class="lap-source__row" data-testid="lane-anchor-picker-origin">
            <span class="lap-source__label">首义来源节点：</span>
            <span v-if="originKind === 'loading'" data-testid="lane-anchor-picker-origin-loading">读取中…</span>
            <AppButton
              v-else-if="originKind === 'error'"
              variant="ghost"
              size="sm"
              data-testid="lane-anchor-picker-origin-retry"
              @click="emit('retryOrigin')"
            >读取失败 · 重试</AppButton>
            <b v-else-if="originKind === 'resolved'" data-testid="lane-anchor-picker-origin-node">{{ originText }}</b>
            <b v-else data-testid="lane-anchor-picker-origin-unresolved">创建时写入 · 来源不可考</b>
          </p>
          <details
            v-if="centroid"
            class="lap-source__roll"
            data-testid="lane-anchor-picker-centroid"
            @toggle="centroidOpen = ($event.target as HTMLDetailsElement).open"
          >
            <summary class="lap-source__summary lap-source__summary--sub">{{ centroidCountText }}</summary>
            <p v-if="centroidNote" class="lap-source__note" data-testid="lane-anchor-picker-centroid-note">{{ centroidNote }}</p>
            <ul v-if="centroidOpen && !centroidListHidden" class="lap-source__list" data-testid="lane-anchor-picker-centroid-list">
              <li v-for="member in centroid.members" :key="member.sectionId" class="lap-source__item">
                <span class="lap-source__title" :title="member.title">{{ member.title }}</span>
                <span class="lap-source__meta">{{ member.periodDate }}</span>
              </li>
            </ul>
          </details>
        </div>
      </details>

      <!-- 失效节点区：只在读出结果后出现（读取态与重试由上方「首义来源」只读块承担，同一个请求不重复给两个重试按钮） -->
      <section
        v-if="pendingDrops.length || sessionDrops.length"
        class="lap-source"
        aria-label="失效节点"
        data-testid="lane-anchor-picker-dropped"
      >
        <div class="lap-source__content scroll-thin">
          <ul v-if="pendingDrops.length" class="lap-source__list">
            <li v-for="id in pendingDrops" :key="id" class="lap-source__item">
              <span class="lap-source__title">#{{ id }}</span>
              <span class="lap-source__meta">已随日报重生成失效</span>
            </li>
          </ul>
          <AppButton
            v-if="pendingDrops.length"
            variant="ghost"
            size="sm"
            data-testid="lane-anchor-picker-drop"
            @click="dropStaleNodes"
          >剔除失效节点</AppButton>
          <p v-if="sessionDrops.length" role="status">
            已剔除 {{ sessionDrops.length }} 个失效节点，首义范围已更新
          </p>
        </div>
      </section>

      <!-- 筛选：搜索（300ms 防抖）/ 时间范围 / 来源；屏上只显当前值（I8） -->
      <div class="lap-filters">
        <AppInput
          input-id="lane-anchor-picker-search"
          type="search"
          :model-value="query"
          placeholder="搜索段落标题"
          data-testid="lane-anchor-picker-search"
          @update:model-value="onQuery"
        />
        <AppSelect
          :model-value="dateRange"
          :items="DATE_RANGE_ITEMS"
          aria-label="时间范围"
          :host-z="Z_INDEX.dialog"
          data-testid="lane-anchor-picker-range"
          @update:model-value="emit('update:dateRange', $event as LaneAnchorDateRange)"
        />
        <AppSelect
          :model-value="scope"
          :items="SOURCE_ITEMS"
          aria-label="来源"
          :host-z="Z_INDEX.dialog"
          data-testid="lane-anchor-picker-source"
          @update:model-value="emit('update:scope', $event as LaneAnchorScope)"
        />
      </div>

      <!-- 列表区：max-height 56vh 内滚，头尾固定 -->
      <div class="lap-list">
        <div class="lap-list__scroll scroll-thin" :aria-busy="loading" data-testid="lane-anchor-picker-scroll">
          <div v-if="view === 'list'" data-testid="lane-anchor-picker-list">
            <section v-if="windowRows.length" class="lap-group" data-testid="lane-anchor-picker-window-group">
              <h3 class="lap-group__head">窗口内 {{ windowRows.length }} · 全部 {{ totalCount }}</h3>
              <ul class="lap-rows">
                <li v-for="node in windowRows" :key="node.id">
                  <label
                    class="lap-row"
                    :class="{ 'is-checked': isChecked(node.id), 'is-disabled': !node.hasEmbedding }"
                    :data-testid="`lane-anchor-pick-${node.id}`"
                  >
                    <input
                      type="checkbox"
                      class="lap-row__check"
                      :checked="isChecked(node.id)"
                      :disabled="!node.hasEmbedding"
                      :aria-label="rowLabel(node)"
                      :data-testid="`lane-anchor-pick-check-${node.id}`"
                      @change="toggle(node.id)"
                    >
                    <time class="lap-row__date" :datetime="node.date">{{ node.date.slice(5) }}</time>
                    <span class="lap-row__title" :title="node.title">{{ node.title }}</span>
                    <span class="lap-row__tags">
                      <span v-if="isAnchor(node.id)" class="lap-tag lap-tag--anchor" data-testid="lane-anchor-pick-anchor-tag">首义</span>
                      <span v-if="node.sourceGroup === 'other'" class="lap-tag" data-testid="lane-anchor-pick-lane">{{ node.topicLabel }}</span>
                      <span v-if="!node.hasEmbedding" class="lap-tag lap-tag--novector" data-testid="lane-anchor-pick-novector">无向量</span>
                    </span>
                  </label>
                </li>
              </ul>
            </section>

            <details
              v-if="earlierPreview"
              class="lap-group lap-group--earlier"
              :open="earlierOpen"
              data-testid="lane-anchor-picker-earlier-group"
              @toggle="onEarlierToggle"
            >
              <summary class="lap-group__head lap-group__summary" data-testid="lane-anchor-picker-earlier-toggle">更早成员 · {{ earlierPreview }}</summary>
              <ul v-if="!narrowScope" class="lap-rows" data-testid="lane-anchor-picker-earlier-list">
                <li v-for="node in earlierRows" :key="node.id">
                  <label
                    class="lap-row"
                    :class="{ 'is-checked': isChecked(node.id), 'is-disabled': !node.hasEmbedding }"
                    :data-testid="`lane-anchor-pick-${node.id}`"
                  >
                    <input
                      type="checkbox"
                      class="lap-row__check"
                      :checked="isChecked(node.id)"
                      :disabled="!node.hasEmbedding"
                      :aria-label="rowLabel(node)"
                      :data-testid="`lane-anchor-pick-check-${node.id}`"
                      @change="toggle(node.id)"
                    >
                    <time class="lap-row__date" :datetime="node.date">{{ node.date.slice(5) }}</time>
                    <span class="lap-row__title" :title="node.title">{{ node.title }}</span>
                    <span class="lap-row__tags">
                      <span v-if="isAnchor(node.id)" class="lap-tag lap-tag--anchor">首义</span>
                      <span v-if="node.sourceGroup === 'other'" class="lap-tag" data-testid="lane-anchor-pick-lane">{{ node.topicLabel }}</span>
                      <span v-if="!node.hasEmbedding" class="lap-tag lap-tag--novector">无向量</span>
                    </span>
                  </label>
                </li>
              </ul>
            </details>
          </div>

          <div v-else-if="view === 'empty'" class="lap-state lap-state--empty" data-testid="lane-anchor-picker-empty">
            <p class="lap-state__title">{{ emptyTitle }}</p>
            <p class="lap-state__why">{{ emptyWhy }}</p>
            <AppButton variant="secondary" size="sm" data-testid="lane-anchor-picker-clear" @click="clearFilters">
              {{ rangeHasItems ? '清空筛选' : '查看全部时间' }}
            </AppButton>
          </div>

          <div v-else-if="view === 'loading'" class="lap-state lap-state--loading" data-testid="lane-anchor-picker-loading">
            <p class="lap-state__label">正在读取版块段落…</p>
            <div class="lap-skel" aria-hidden="true">
              <AppSkeleton v-for="i in 4" :key="i" variant="rect" width="100%" :height="34" />
            </div>
          </div>

          <div v-else class="lap-state lap-state--error" role="alert" data-testid="lane-anchor-picker-error">
            <p class="lap-state__title">段落列表读取失败</p>
            <p class="lap-state__why">{{ error }}</p>
            <AppButton variant="secondary" size="sm" data-testid="lane-anchor-picker-retry" @click="emit('retry')">重试</AppButton>
          </div>
        </div>
      </div>
    </div>

    <template #footer>
      <span class="lap-selcount" role="status" data-testid="lane-anchor-picker-count">{{ countText }}</span>
      <AppButton variant="secondary" data-testid="lane-anchor-picker-cancel" @click="close">取消</AppButton>
      <AppButton
        class="lap-confirm"
        :disabled="selectedCount === 0"
        data-testid="lane-anchor-picker-confirm"
        @click="confirm"
      >确定</AppButton>
    </template>
  </AppDialog>
</template>

<style scoped>
/*
 * 实心主按钮默认背景是 --color-accent（浅色主题 #d94a4a），白字对比度 4.18:1，
 * 低于 4.5:1（2026-12-04 浏览器验收实测 3.91:1）。这一处改用 accent-hover（5.6:1）。
 * 全局 --ui-primary 未动：改它会连带影响全站主按钮与强调色，需单独评审。
 */
.lap-confirm {
  --ui-primary: var(--color-accent-hover);
}

.lap {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-height: 0;
}

/* ---------- 只读首义来源区 ---------- */
.lap-source {
  flex: none;
  border: 1px solid var(--color-border-medium);
  border-radius: var(--radius-md);
  background: var(--color-bg-elevated);
}

.lap-source__summary {
  min-height: 30px;
  padding: 6px 10px;
  color: var(--color-text-primary);
  font-weight: 600;
  font-size: 13px;
  cursor: pointer;
  border-radius: var(--radius-sm);
  transition: background-color var(--duration-fast) ease-out;
}

.lap-source__summary:hover {
  background: var(--color-bg-hover);
}

.lap-source__summary--sub {
  padding-left: 0;
  color: var(--color-text-secondary);
  font-weight: 500;
  font-size: 12px;
}

.lap-source__content {
  max-height: min(232px, 30vh);
  overflow: auto;
  padding: 0 10px 6px;
}

.lap-source__conclusion {
  margin: 4px 0;
  font-size: 12px;
  color: var(--color-text-secondary);
}

.lap-source__row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  margin: 0;
  font-size: 12px;
  color: var(--color-text-secondary);
}

.lap-source__label {
  color: var(--color-text-muted);
}

.lap-source__roll {
  margin-top: 4px;
  padding-top: 2px;
  border-top: 1px dashed var(--color-border-medium);
}

.lap-source__note {
  margin: 2px 0;
  font-size: 11px;
  color: var(--color-text-muted);
}

.lap-source__list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.lap-source__item {
  display: flex;
  gap: 8px;
  padding: 3px 0;
  font-size: 12px;
  color: var(--color-text-secondary);
}

.lap-source__title {
  flex: 1 1 auto;
  min-width: 0;
  overflow-wrap: anywhere;
}

.lap-source__meta {
  flex: none;
  font-variant-numeric: tabular-nums;
}

/* ---------- 筛选 ---------- */
.lap-filters {
  flex: none;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.lap-filters > :first-child {
  flex: 1 1 220px;
  min-width: 0;
}

/* 下拉只显当前值（I8）：收窄到内容宽 */
.lap-filters > :nth-child(2),
.lap-filters > :nth-child(3) {
  flex: none;
  width: auto;
  min-width: 120px;
}

/* ---------- 列表区 ---------- */
.lap-list {
  display: flex;
  flex-direction: column;
  min-height: 0;
  flex: 0 1 auto;
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-md);
}

.lap-list__scroll {
  max-height: 56vh;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
}

.lap-group--earlier {
  border-top: 1px dashed var(--color-border-medium);
  color: var(--color-text-secondary);
}

.lap-group__head {
  margin: 0;
  padding: 6px 10px;
  border-bottom: 1px solid var(--color-border-subtle);
  font-size: 12px;
  font-weight: 500;
  color: var(--color-text-secondary);
}

.lap-group__summary {
  cursor: pointer;
  border-bottom: 0;
  border-radius: var(--radius-sm);
  transition: background-color var(--duration-fast) ease-out;
}

.lap-group__summary:hover {
  background: var(--color-bg-hover);
}

.lap-rows {
  margin: 0;
  padding: 0;
  list-style: none;
}

/* 通用行：复选框 | 日期 | 标题 | 徽标 */
.lap-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 34px;
  padding: 4px 10px;
  border-bottom: 1px solid var(--color-border-subtle);
  font-size: 13px;
  cursor: pointer;
  transition: background-color var(--duration-fast) ease-out;
}

.lap-rows li:last-child .lap-row {
  border-bottom: 0;
}

.lap-row:hover {
  background: var(--color-bg-hover);
}

.lap-row__check {
  flex: none;
  width: 15px;
  height: 15px;
  margin: 0;
  accent-color: var(--color-accent-hover);
  cursor: inherit;
}

.lap-row__date {
  flex: none;
  width: 40px;
  font-size: 11px;
  color: var(--color-text-secondary);
  font-variant-numeric: tabular-nums;
}

.lap-row__title {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--color-text-primary);
}

.lap-row.is-checked {
  background: var(--color-accent-subtle);
}

.lap-row.is-checked:hover {
  background: var(--color-accent-subtle);
}

.lap-row.is-checked .lap-row__title {
  color: var(--color-accent-hover);
}

.lap-row.is-disabled,
.lap-row.is-disabled:hover {
  background: transparent;
  cursor: not-allowed;
}

.lap-row.is-disabled .lap-row__title {
  color: var(--color-text-secondary);
}

.lap-row__tags {
  flex: none;
  display: flex;
  align-items: center;
  gap: 6px;
}

/* 徽标：文字必在（I3：来源不得只靠颜色区分） */
.lap-tag {
  flex: none;
  font-size: 10.5px;
  line-height: 16px;
  padding: 0 5px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border-medium);
  color: var(--color-text-secondary);
  white-space: nowrap;
}

.lap-tag--anchor {
  color: var(--color-accent-hover);
  border-color: var(--color-accent);
  border-style: dashed;
}

.lap-tag--novector {
  color: var(--color-text-secondary);
  border-color: var(--color-warning);
  background: var(--color-warning-subtle);
}

/* ---------- 状态 ---------- */
.lap-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 36px 20px;
  text-align: center;
}

.lap-state--empty {
  min-height: 180px;
}

.lap-state__title {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--color-text-primary);
}

.lap-state__why {
  margin: 0;
  font-size: 12px;
  color: var(--color-text-secondary);
}

.lap-state--error {
  min-height: 160px;
  justify-content: center;
}

.lap-state--error .lap-state__title {
  color: var(--color-error);
}

/* 加载态：说明正在加载什么 + 骨架（非裸 spinner） */
.lap-state--loading {
  padding: 0;
  align-items: stretch;
  text-align: left;
}

.lap-state__label {
  margin: 0;
  padding: 10px 12px;
  font-size: 12px;
  color: var(--color-text-secondary);
}

.lap-skel {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 4px 12px 12px;
}

/* ---------- 底部计数 ---------- */
.lap-selcount {
  flex: 1 1 auto;
  min-width: 0;
  color: var(--color-text-secondary);
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}
</style>

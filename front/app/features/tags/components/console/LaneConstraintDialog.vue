<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue'
import { useTopicTagSearchApi, type TopicTagSearchResult } from '~/api/topicTagSearch'
import AppButton from '~/components/ui/AppButton.vue'
import AppDialog from '~/components/ui/AppDialog.vue'
import AppInput from '~/components/ui/AppInput.vue'
import AppSkeleton from '~/components/ui/AppSkeleton.vue'
import type { LaneConstraintRow, LaneConstraintSelection } from '~/features/tags/composables/useLaneConstraint'

type Mode = LaneConstraintRow['mode']

const props = defineProps<{
  modelValue: boolean
  rows: LaneConstraintRow[]
  deleted: LaneConstraintRow[]
  dirtyTerms: ReadonlySet<string>
  loading: boolean
  error: string | null
  disabled: boolean
}>()

const emit = defineEmits<{
  'update:modelValue': [open: boolean]
  add: [term: string, mode: Mode, selection: LaneConstraintSelection]
  remove: [term: string]
  restore: [term: string]
  mode: [term: string, mode: Mode]
  retry: []
}>()

const term = ref('')
const mode = ref<Mode>('required')
const duplicate = ref(false)
const selection = ref<LaneConstraintSelection | null>(null)
const { searchTags } = useTopicTagSearchApi()
const listId = useId()
const searchState = ref<'closed' | 'loading' | 'ready' | 'error'>('closed')
const results = ref<TopicTagSearchResult[]>([])
const activeIndex = ref(-1)
const expanded = computed(() => searchState.value !== 'closed')
const canSearch = computed(() => props.modelValue && !props.loading && !props.error && !props.disabled)
const options = computed(() => {
  const typed = term.value.trim()
  if (!expanded.value || !typed) return []
  const list = searchState.value === 'ready' ? results.value.map(tag => ({ label: tag.label, tag })) : []
  if (results.value.some(tag => sameName(tag.label, typed))) return list
  return [...list, { label: typed, tag: null }]
})
let timer: ReturnType<typeof setTimeout> | undefined
let generation = 0
let composing = false

function sameName(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase()
}

function dismissSearch(): void {
  clearTimeout(timer)
  generation++
  searchState.value = 'closed'
  activeIndex.value = -1
}

function queueSearch(): void {
  dismissSearch()
  const query = term.value.trim()
  if (!canSearch.value || !query || selection.value || composing) return
  const request = generation
  results.value = []
  searchState.value = 'loading'
  timer = setTimeout(async () => {
    if (request !== generation || !canSearch.value) return
    try {
      const res = await searchTags(query)
      if (request !== generation || !canSearch.value) return
      results.value = res.data ?? []
      searchState.value = res.success ? 'ready' : 'error'
    } catch {
      if (request === generation && canSearch.value) searchState.value = 'error'
    }
  }, 300)
}

function updateTerm(value: string | number): void {
  term.value = String(value)
  duplicate.value = false
  selection.value = null
  queueSearch()
}

function onCompositionEnd(event: CompositionEvent): void {
  composing = false
  if (event.target instanceof HTMLInputElement) updateTerm(event.target.value)
}

function choose(index: number): void {
  const option = options.value[index]
  if (!option) return
  term.value = option.label
  selection.value = option.tag ? 'tag' : 'new'
  dismissSearch()
}

function optionId(index: number): string {
  return `${listId}-${index}`
}

function onSearchKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && expanded.value) {
    event.stopPropagation()
    if (!event.isComposing) {
      event.preventDefault()
      dismissSearch()
    }
    return
  }
  if (event.isComposing || composing) return
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    if (searchState.value !== 'ready') {
      if (!expanded.value) queueSearch()
      return
    }
    event.preventDefault()
    const last = options.value.length - 1
    if (event.key === 'ArrowDown') activeIndex.value = activeIndex.value === last ? 0 : activeIndex.value + 1
    else activeIndex.value = activeIndex.value <= 0 ? last : activeIndex.value - 1
    void nextTick(() => document.getElementById(optionId(activeIndex.value))?.scrollIntoView?.({ block: 'nearest' }))
  } else if (event.key === 'Enter' && expanded.value) {
    event.preventDefault()
    if (activeIndex.value >= 0) choose(activeIndex.value)
    else submit()
  }
}

function clearForm(): void {
  dismissSearch()
  results.value = []
  term.value = ''
  mode.value = 'required'
  selection.value = null
  duplicate.value = false
  composing = false
}

watch(() => props.modelValue, (open) => {
  if (!open) clearForm()
})
watch(canSearch, ready => { if (!ready) dismissSearch() })
onBeforeUnmount(dismissSearch)

function otherMode(value: Mode): Mode {
  return value === 'required' ? 'preferred' : 'required'
}

function modeLabel(value: Mode): string {
  return value === 'required' ? '必须' : '偏好'
}

function submit(): void {
  const value = term.value.trim()
  if (!value || !canSearch.value) return
  duplicate.value = props.rows.some(row => row.term === value)
  if (duplicate.value) return
  const pick = selection.value ?? (results.value.some(tag => sameName(tag.label, value)) ? 'tag' : 'new')
  emit('add', value, mode.value, pick)
  clearForm()
}
</script>

<template>
  <AppDialog
    :model-value="modelValue"
    title="辅助标签"
    size="md"
    semantic-dialog
    @update:model-value="open => { if (!open) clearForm(); emit('update:modelValue', open) }"
  >
    <div data-testid="lane-constraint-dialog">
      <p class="lcd-note">保存后生效</p>
      <AppSkeleton v-if="loading" :lines="3" label="正在读取辅助标签" data-testid="lane-constraint-loading" />
      <div v-else-if="error" class="lcd-error" role="alert" data-testid="lane-constraint-error">
        <span>{{ error }}</span>
        <AppButton variant="secondary" size="sm" data-testid="lane-constraint-retry" @click="emit('retry')">重试</AppButton>
      </div>
      <template v-else>
        <p v-if="!rows.length && !deleted.length" class="lcd-note" data-testid="lane-constraint-empty">尚未设置辅助标签。</p>
        <ul v-else class="lcd-list scroll-thin" aria-label="辅助标签约束">
          <li v-for="row in rows" :key="row.term" class="lcd-row" data-testid="lane-constraint-row">
            <span class="lcd-term">
              {{ row.term }}
              <span v-if="row.selection === 'new'" class="lcd-new">新建词</span>
              <span v-if="row.anchorSource === 'term'" class="lcd-meta" :title="row.anchorHint">裸词近似</span>
            </span>
            <span v-if="dirtyTerms.has(row.term)" class="lcd-draft">未保存</span>
            <AppButton
              variant="secondary"
              size="sm"
              :aria-label="`切换 ${row.term} 为${modeLabel(otherMode(row.mode))}`"
              :aria-pressed="row.mode === 'required'"
              :disabled="disabled"
              data-testid="lane-constraint-mode"
              @click="emit('mode', row.term, otherMode(row.mode))"
            >{{ modeLabel(row.mode) }}</AppButton>
            <AppButton
              variant="ghost"
              size="sm"
              :disabled="disabled"
              :aria-label="`移除约束 ${row.term}`"
              data-testid="lane-constraint-remove"
              @click="emit('remove', row.term)"
            >移除</AppButton>
          </li>
          <li v-for="row in deleted" :key="row.term" class="lcd-row" data-testid="lane-constraint-deleted">
            <span class="lcd-term">
              <del>{{ row.term }}</del>
              <span v-if="row.anchorSource === 'term'" class="lcd-meta" :title="row.anchorHint">裸词近似</span>
            </span>
            <span class="lcd-draft">未保存</span>
            <AppButton variant="ghost" size="sm" :disabled="disabled" @click="emit('restore', row.term)">撤销移除</AppButton>
          </li>
        </ul>

        <form class="lcd-form" @submit.prevent="submit">
          <AppInput
            :model-value="term"
            placeholder="搜索标签"
            :input-attrs="{
              role: 'combobox',
              'aria-label': '搜索标签',
              'aria-autocomplete': 'list',
              'aria-expanded': expanded,
              'aria-controls': expanded ? listId : undefined,
              'aria-activedescendant': activeIndex >= 0 ? optionId(activeIndex) : undefined,
              autocomplete: 'off',
            }"
            :maxlength="100"
            :disabled="disabled"
            data-testid="lane-constraint-term"
            @update:model-value="updateTerm"
            @keydown="onSearchKeydown"
            @focusin="() => { if (!expanded) queueSearch() }"
            @focusout="dismissSearch"
            @compositionstart="composing = true; dismissSearch()"
            @compositionend="onCompositionEnd"
          />
          <!-- 按下不抢输入框焦点：否则下拉先收起、弹窗重排，click 会落空（得点两下） -->
          <AppButton
            variant="secondary"
            size="sm"
            aria-label="切换新标签的模式"
            :aria-pressed="mode === 'required'"
            :disabled="disabled"
            data-testid="lane-constraint-draft-mode"
            @mousedown.prevent
            @click="mode = otherMode(mode)"
          >{{ modeLabel(mode) }}</AppButton>
          <AppButton
            type="submit"
            size="sm"
            :disabled="disabled || !term.trim()"
            data-testid="lane-constraint-submit"
            @mousedown.prevent
          >添加</AppButton>
          <div v-if="expanded" class="lcd-search">
            <p v-if="searchState === 'loading'" class="lcd-meta" role="status">搜索中…</p>
            <p v-else-if="searchState === 'error'" class="lcd-meta" role="status">搜索失败，可直接创建或修改关键词后重试</p>
            <p v-else-if="!results.length" class="lcd-meta" role="status">没有匹配的标签</p>
            <div :id="listId" class="lcd-options scroll-thin" role="listbox" aria-label="标签搜索结果" :aria-busy="searchState === 'loading'">
              <AppButton
                v-for="(option, index) in options"
                :id="optionId(index)"
                :key="option.tag?.id ?? 'new'"
                role="option"
                tabindex="-1"
                type="button"
                size="sm"
                variant="ghost"
                class="lcd-option"
                :aria-selected="index === activeIndex"
                @mousedown.prevent
                @click="choose(index)"
              >
                <template v-if="option.tag">
                  <span>{{ option.label }}</span>
                  <span class="lcd-meta">{{ option.tag.category }} · {{ option.tag.feed_count }} 条</span>
                </template>
                <template v-else>直接创建「{{ option.label }}」</template>
              </AppButton>
            </div>
          </div>
          <span class="sr-only" role="status">{{ selection === 'tag' ? '匹配到标签' : '' }}</span>
        </form>
        <p v-if="duplicate" class="lcd-error" role="alert">该标签已存在</p>
      </template>
    </div>
  </AppDialog>
</template>

<style scoped>
.lcd-note {
  margin: 0 0 12px;
  color: var(--color-text-secondary);
  font-size: 13px;
}

.lcd-list {
  max-height: 42vh;
  margin: 0 0 12px;
  padding: 0;
  overflow: auto;
  list-style: none;
}

.lcd-row,
.lcd-form,
.lcd-error {
  display: flex;
  align-items: center;
  gap: 8px;
}

.lcd-row {
  padding: 6px 0;
  border-bottom: 1px solid var(--color-border-subtle);
}

.lcd-term {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}

.lcd-form {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
}

.lcd-search {
  grid-column: 1 / -1;
  border: 1px solid var(--color-border-subtle);
  border-radius: 8px;
  padding: 4px;
}

.lcd-search p {
  margin: 4px 8px;
}

.lcd-options {
  display: grid;
  max-height: 11rem;
  overflow: auto;
}

.lcd-option {
  justify-content: space-between;
  min-width: 0;
  white-space: normal;
  overflow-wrap: anywhere;
  text-align: start;
}

.lcd-option[aria-selected='true'] {
  background: var(--color-bg-hover);
  color: var(--color-accent-hover);
}

.lcd-meta {
  color: var(--color-text-secondary);
  font-size: 12px;
}

.lcd-new {
  border: 1px solid var(--color-border-subtle);
  border-radius: 4px;
  padding: 0 4px;
  color: var(--color-accent-hover);
  font-size: 12px;
}

.lcd-draft {
  color: var(--color-accent-hover);
  font-size: 12px;
}

.lcd-error {
  color: var(--color-text-secondary);
  font-size: 13px;
}
</style>

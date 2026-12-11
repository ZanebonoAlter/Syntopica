<script setup lang="ts">
/**
 * 新建泳道编排态 · 三栏工作面宿主（rework-workshop-into-radar-and-desk / workshop-lane-compose）。
 *
 * 本组件是**同一挂载点**的重写：旧的「散装事件列表 + 相似补选 + 20 条上限」编排面被
 * 三栏工作面主动替换（契约 §3「旧能力去向」）。旧 `useInlineCompose.adopt` 的相似补选语义
 * 保留在 `useInlineCompose`（线程浏览器仍在用），编排态不复用。
 *
 * 布局（新建模式）：左栏候选泳道（原生复选框组/成员）｜中央 SVG 画布（容器真实像素 1:1、话题带 + 散点悬停）
 * ｜右栏三段（当前事件线索 / 可补充的事件 / tab：已选事件 + 按标题找）。
 *
 * 布局（修正模式，topic-lane-subject-evidence 3.6/3.7）：**两栏** `minmax(0, 1fr) 300px`——
 * 中央画布｜右栏动作区 + 三段列表（待选推荐 / 已选成员 / 已移出）。
 * 挑选弹窗确定即写入首义草稿，右栏保存才落库。
 *
 * 口径来源：`lane-compose-implementation-contract.md`（唯一口径）+ delta spec
 * `specs/workshop-lane-compose/spec.md` + `specs/lane-correction-surface/spec.md`。
 * 窄屏（<768px）只提示宽屏/横屏，不画残缺工作台。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import AppButton from '~/components/ui/AppButton.vue'
import AppDialog from '~/components/ui/AppDialog.vue'
import AppInput from '~/components/ui/AppInput.vue'
import AppPageShell from '~/components/ui/AppPageShell.vue'
import AppSelect from '~/components/ui/AppSelect.vue'
import { Z_INDEX } from '~/components/ui/layout-contract'
import { unclassifiedIds, type LaneThresholdTier } from '~/features/tags/composables/laneComposeLogic'
import LaneComposeCandidates from '~/features/tags/components/compose/LaneComposeCandidates.vue'
import LaneComposeCanvas from '~/features/tags/components/compose/LaneComposeCanvas.vue'
import LaneComposeInspector from '~/features/tags/components/compose/LaneComposeInspector.vue'
import LaneAnchorPickerDialog from '~/features/tags/components/console/LaneAnchorPickerDialog.vue'
import LaneConstraintDialog from '~/features/tags/components/console/LaneConstraintDialog.vue'
import LaneConstraintScope from '~/features/tags/components/console/LaneConstraintScope.vue'
import LaneCorrectionCanvas from '~/features/tags/components/console/LaneCorrectionCanvas.vue'
import LaneMemberPanel from '~/features/tags/components/console/LaneMemberPanel.vue'
import LaneRecommendationList from '~/features/tags/components/console/LaneRecommendationList.vue'
import LaneRemovedPanel from '~/features/tags/components/console/LaneRemovedPanel.vue'
import ObservationRangeControls from '~/features/tags/components/console/ObservationRangeControls.vue'
import { useLaneCompose, type LaneComposeConfirmRequest } from '~/features/tags/composables/useLaneCompose'
import { useLaneCorrection } from '~/features/tags/composables/useLaneCorrection'
import type { LaneSubjectTerms } from '~/api/dailyReports'
import type { ManualTopicResult } from '~/api/persistentTopics'
import { useIsNarrowViewport } from '~/composables/useMediaQuery'

const props = defineProps<{
  boardId: number
  boardLabel: string
  /** 工作面模式：新建（默认，既有行为）/ 修正（既有泳道的就地修正）。 */
  mode?: 'create' | 'correction'
  /** 修正模式的目标泳道（持久话题）id。 */
  topicId?: number
  /** 修正模式的泳道名（标题可就地编辑）。 */
  laneLabel?: string
  laneOptions?: { label: string, value: string }[]
}>()

const emit = defineEmits<{
  close: []
  saved: [topic?: ManualTopicResult]
  /** 修正模式：泳道名就地编辑已保存。 */
  renamed: [label: string]
  switchLane: [topicId: number]
}>()

/** 修正模式（既有泳道）；新建模式行为不变。 */
const isCorrection = computed(() => props.mode === 'correction')

const isNarrowViewport = useIsNarrowViewport()
const isNarrow = computed(() => Boolean(isNarrowViewport.value))

// ── 草稿确认弹窗（切窗口 / 取消本次） ─────────────────────────────────────
const confirmOpen = ref(false)
const confirmRequest = ref<LaneComposeConfirmRequest | null>(null)
let confirmResolver: ((value: boolean) => void) | null = null

function requestConfirm(request: LaneComposeConfirmRequest): Promise<boolean> {
  confirmRequest.value = request
  confirmOpen.value = true
  return new Promise<boolean>((resolve) => { confirmResolver = resolve })
}

function settleConfirm(ok: boolean): void {
  const resolver = confirmResolver
  confirmResolver = null
  confirmOpen.value = false
  resolver?.(ok)
}

function onConfirmDialogUpdate(open: boolean): void {
  if (!open) settleConfirm(false)
}

// ── 命名弹窗（命名在最后） ────────────────────────────────────────────────
const namingOpen = ref(false)
const nameDraft = ref('')

function openNaming(): void {
  if (!compose.memberCount.value) return
  nameDraft.value = compose.laneName.value
  compose.nameError.value = null
  // 上一次保存失败的原因只对上一次尝试有效，重开弹窗时清掉（失败会在弹窗内重显）。
  compose.error.value = null
  namingOpen.value = true
}

function onNameInput(value: string | number): void {
  const text = String(value ?? '')
  nameDraft.value = text
  compose.setLaneName(text)
}

function closeNaming(): void {
  // 关闭命名保留草稿（成员与已写下的名字都不丢）
  namingOpen.value = false
}

function onNamingDialogUpdate(open: boolean): void {
  if (!open) closeNaming()
}

async function confirmCreate(): Promise<void> {
  const ok = await compose.save(nameDraft.value, draftSubjectTerms.value)
  if (ok) {
    namingOpen.value = false
  }
}

// ── 编排态 ────────────────────────────────────────────────────────────────
function handleSaved(topic?: ManualTopicResult): void {
  emit('saved', topic)
  emit('close')
}

/** 新建模式的辅助标签约束草稿（由 LaneConstraintScope 的 draft 模式上报）。 */
const draftConstraints = ref<Array<{ term: string, mode: 'required' | 'preferred' }>>([])
/** 新建泳道的主体词 / 别名草稿，随建话题一次提交。 */
const draftSubjectTerms = ref<LaneSubjectTerms>({ subject_terms: [], subject_aliases: [] })

function onDraftSubjectTerms(subject: LaneSubjectTerms): void {
  draftSubjectTerms.value = subject
}

const compose = useLaneCompose({
  boardId: computed(() => props.boardId),
  requestConfirm,
  onSaved: handleSaved,
  draftConstraints: () => draftConstraints.value,
})

// ── 阈值三档（画布工具条控件；与右栏「可补充的事件」共用同一状态） ────────
const THRESHOLD_TIERS: { key: LaneThresholdTier, label: string }[] = [
  { key: 'tight', label: '仅高相关' },
  { key: 'standard', label: '标准' },
  { key: 'all', label: '全部' },
]

function setThresholdTier(tier: LaneThresholdTier): void {
  compose.thresholdTier.value = tier
}

// ── 检索态（口径 = 未归类；范围与分析都在前端纯派生） ──────────────────────
/**
 * 检索范围 = **未归类**（不属于画布上任何候选链的节点，含未归属话题 +
 * 挂着 candidate 话题但未成链）；候选链成员不进检索结果（它们靠拖行标签整组采纳）。
 */
const unclassified = computed(() => unclassifiedIds(compose.sections.value, compose.candidateChains.value))
const searchQuery = ref('')
const searchActive = computed(() => searchQuery.value.trim().length > 0)
/** 命中集 = 未归类层里按标题 `includes` 命中的节点（画布与右栏同一批）。 */
const searchHits = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  const hits = new Set<string>()
  if (!q) return hits
  for (const section of compose.sections.value) {
    if (!unclassified.value.has(section.id)) continue
    if (section.clusterLabel.toLowerCase().includes(q)) hits.add(section.id)
  }
  return hits
})

/** 整组采纳（拖行标签）：与左栏组勾选同一个写入口（含自动预填名口径）。 */
function onAdoptChain(key: string): void {
  compose.setChainSelected(key, true)
}

// ── 修正模式（既有泳道的就地修正） ─────────────────────────────────────────
/**
 * 修正模式的状态机（`useLaneCorrection`）：成员移除 / 加回 / 加入、首义范围、改名。
 *
 * 与新建模式的草稿**完全隔离**：修正模式不碰 `useLaneCompose` 的任何状态
 * （`selectedIds` / `laneName` / 候选链），两者互不影响（workshop-lane-compose 契约）。
 */
const laneTitle = ref(props.laneLabel ?? '')
const correction = useLaneCorrection({
  boardId: computed(() => props.boardId),
  topicId: computed(() => props.topicId ?? 0),
  laneLabel: laneTitle,
  onRenamed: (label) => emit('renamed', label),
})

watch(() => props.laneLabel, value => correction.syncLaneLabel(value ?? ''))

/** 即使历史节点详情尚未读到，也保留完整的首义集合供弹窗预勾。 */
const anchorIdList = computed(() => correction.anchorSectionIds.value.map(String))
/** 正在提交的节点（按钮 loading）。 */
const pendingIdList = computed(() => [...correction.pendingIds.value])
const visibleRemovedNodes = computed(() => correction.removedNodes.value.filter(node => !node.outsideWindow))
const failedAssignments = computed(() => Object.fromEntries(correction.draftReceipts.value.flatMap((receipt) => {
  const id = receipt.key.split(':')[1]
  return !receipt.ok && receipt.error && receipt.key.startsWith('assignment:') && id && correction.draftNodeIds.value.includes(id)
    ? [[id, receipt.error]] : []
})))
/** 画布空态（只有「无节点可展示」走画布；「无成员」走右栏段内空态）。 */
const canvasEmptyNote = computed(() => (
  correction.emptyKind.value === 'no-nodes' ? '该日期范围内没有可展示的事件。' : null
))

const pickerOpen = ref(false)

function openPicker(): void {
  if (correction.draftSaving.value) return
  correction.anchorDateRange.value = 'window'
  correction.anchorScope.value = 'all'
  void correction.loadAnchorCandidates()
  pickerOpen.value = true
}

const constraintsOpen = ref(false)
const constraintTrigger = ref<HTMLElement | null>(null)

function openConstraints(event: Event): void {
  if (correction.draftSaving.value) return
  constraintTrigger.value = event.currentTarget as HTMLElement
  if (!correction.constraintsError.value) void correction.loadConstraints()
  constraintsOpen.value = true
}

function closeConstraints(): void {
  constraintsOpen.value = false
  void nextTick(() => constraintTrigger.value?.focus({ preventScroll: true }))
}

// ── 泳道名就地编辑 ─────────────────────────────────────────────────────────
const nameEditing = ref(false)
const laneNameDraft = ref('')
const nameWrap = ref<HTMLElement | null>(null)

function startNameEdit(): void {
  if (correction.draftSaving.value) return
  correction.renameError.value = null
  laneNameDraft.value = laneTitle.value
  nameEditing.value = true
  void nextTick(() => {
    const input = nameWrap.value?.querySelector('input')
    input?.focus()
    input?.select()
  })
}

function commitNameEdit(): void {
  if (nameEditing.value && correction.commitRename(laneNameDraft.value)) nameEditing.value = false
}

function cancelNameEdit(): void {
  nameEditing.value = false
  correction.renameError.value = null
}

function onNameKeydown(event: KeyboardEvent): void {
  if (event.isComposing) return
  if (event.key === 'Enter') {
    event.preventDefault()
    commitNameEdit()
  } else if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    cancelNameEdit()
  }
}

function onNameFocusOut(): void {
  if (laneNameDraft.value.trim()) commitNameEdit()
  else cancelNameEdit()
}

// ── 窗口控件（ObservationRangeControls 复用：模态本地，不写 router/query） ────
/** 新建模式：档位切换（7/14/30/365；OQ-2 后 365 可用）。 */
async function onComposeSourceChange(days: number): Promise<void> {
  await compose.setQuickDays(days as 7 | 14 | 30 | 365)
}

/** 修正模式：档位切换。 */
async function onCorrectionSourceChange(days: number): Promise<void> {
  await correction.setWindow(days as 7 | 14 | 30 | 365)
}

type LeaveTarget = 'close' | number

const leaveTarget = ref<LeaveTarget | null>(null)
const continueEditingTarget = ref<HTMLElement | null>(null)
const receiptsPanel = ref<HTMLDetailsElement | null>(null)
const receiptsSummary = ref<HTMLElement | null>(null)
let leaveTrigger: HTMLElement | null = null
const correctionModalOpen = computed(() => pickerOpen.value || constraintsOpen.value || leaveTarget.value !== null)
const saveDisabled = computed(() => correction.draftCount.value === 0 || correction.loading.value)
const receiptsText = computed(() => {
  if (correction.draftSaving.value) return '正在保存 · 逐项回执'
  const receipts = correction.draftReceipts.value
  const failed = receipts.filter(item => !item.ok).length
  return `已保存 ${receipts.length - failed} 项${failed ? `，${failed} 项失败，请重试` : ''}`
})

function finishLeave(target: LeaveTarget): void {
  if (target === 'close') emit('close')
  else emit('switchLane', target)
}

function requestLeave(target: LeaveTarget): void {
  if (correction.draftSaving.value || correctionModalOpen.value) return
  if (nameEditing.value) onNameFocusOut()
  if (!correction.draftCount.value) {
    finishLeave(target)
    return
  }
  leaveTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : null
  leaveTarget.value = target
  void nextTick(async () => {
    await nextTick() // 等 AppDialog 的初始焦点落定，再聚焦非破坏性操作。
    continueEditingTarget.value?.querySelector('button')?.focus({ preventScroll: true })
  })
}

function requestLaneSwitch(value: string | number): void {
  const id = Number(value)
  if (!isCorrection.value || !Number.isSafeInteger(id) || id <= 0 || id === props.topicId) return
  requestLeave(id)
}

defineExpose({ requestLaneSwitch })

function keepEditing(): void {
  leaveTarget.value = null
  const trigger = leaveTrigger
  leaveTrigger = null
  void nextTick(() => trigger?.focus({ preventScroll: true }))
}

function discardAndLeave(): void {
  const target = leaveTarget.value
  if (target === null) return
  correction.discardDraft()
  leaveTarget.value = null
  leaveTrigger = null
  finishLeave(target)
}

async function saveCorrection(target?: LeaveTarget): Promise<void> {
  if (correction.draftSaving.value) return
  if (nameEditing.value) onNameFocusOut()
  if (saveDisabled.value) return
  const saving = correction.saveDraft()
  void nextTick(() => {
    if (receiptsPanel.value) receiptsPanel.value.open = true
    receiptsSummary.value?.focus({ preventScroll: true })
  })
  const result = await saving
  if (target !== undefined && result && !result.failed && !correction.draftCount.value) finishLeave(target)
}

function saveAndLeave(): void {
  const target = leaveTarget.value
  if (target === null || saveDisabled.value) return
  leaveTarget.value = null
  leaveTrigger = null
  void saveCorrection(target)
}

async function onCancel(): Promise<void> {
  if (isCorrection.value) {
    requestLeave('close')
    return
  }
  const ok = await compose.cancel()
  if (ok) emit('close')
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape' || event.defaultPrevented || nameEditing.value) return
  // window 捕获阶段先让弹窗或已打开的下拉处理 Esc，不能同一次键击再离开工作面。
  if (correctionModalOpen.value || confirmOpen.value || namingOpen.value) return
  if (event.target instanceof Element && event.target.closest('[role="listbox"], [role="combobox"][aria-expanded="true"]')) return
  if (!isCorrection.value && searchActive.value) {
    searchQuery.value = ''
    return
  }
  event.preventDefault()
  void onCancel()
}

let previousOverflow: string | null = null

onMounted(async () => {
  if (isNarrow.value) return
  previousOverflow = document.body.style.overflow
  document.body.style.overflow = 'hidden'
  window.addEventListener('keydown', onKeydown, true)
  if (isCorrection.value) {
    await correction.load()
    void correction.reloadCurve() // 365 日本泳道曲线（独立 payload，失败可单独重试）
    return
  }
  await compose.load()
  void compose.loadPoolCurve() // 365 日可选池曲线（轻量：omit_embeddings=1）
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown, true)
  if (previousOverflow !== null) {
    document.body.style.overflow = previousOverflow
    previousOverflow = null
  }
})
</script>

<template>
  <Teleport to="body">
    <!-- 窄屏：只提示宽屏/横屏，不画残缺工作台 -->
    <div v-if="isNarrow" class="bco-narrow" :data-testid="isCorrection ? 'lane-correction-narrow' : 'board-compose-narrow'">
      <h2 class="bco-narrow__title">{{ isCorrection ? '泳道修正需要宽屏或横屏' : '新建泳道需要宽屏或横屏' }}</h2>
      <p class="bco-narrow__text">请在宽屏或横屏上打开。</p>
    </div>

    <div
      v-else
      class="bco"
      :class="{ 'bco--correction': isCorrection }"
      :inert="isCorrection && correctionModalOpen"
      data-testid="board-compose"
      role="dialog"
      aria-modal="true"
      :aria-label="`${isCorrection ? `修正泳道 · ${laneTitle}` : `新建泳道 · ${boardLabel}`}`"
    >
      <header class="bco__top">
        <AppButton variant="ghost" size="sm" class="bco__back" :disabled="isCorrection && correction.draftSaving.value" data-testid="compose-cancel" @click="onCancel">← 返回</AppButton>
        <template v-if="isCorrection">
          <h2 v-if="!nameEditing" class="bco__title">
            <AppButton
              variant="ghost"
              size="sm"
              class="bco__lane-name"
              :disabled="correction.draftSaving.value"
              data-testid="lane-correction-name"
              @click="startNameEdit"
            >{{ laneTitle }}</AppButton>
          </h2>
          <div v-else ref="nameWrap" class="bco__name-edit" @keydown="onNameKeydown" @focusout="onNameFocusOut">
            <AppInput
              input-id="lane-correction-name-input"
              :model-value="laneNameDraft"
              aria-label="泳道名"
              :disabled="correction.draftSaving.value"
              maxlength="120"
              data-testid="lane-correction-name-input"
              @update:model-value="laneNameDraft = String($event ?? '')"
            />
            <p v-if="correction.renameError.value" class="bco__error" role="alert">{{ correction.renameError.value }}</p>
          </div>
          <span v-if="correction.renameDirty.value" class="bco__draft-mark" data-testid="lane-correction-rename-draft">未保存</span>
          <span class="bco__window-label" data-testid="lane-correction-window-label">{{ correction.windowLabel.value }}</span>
          <AppSelect
            v-if="laneOptions?.some(lane => lane.value !== String(topicId))"
            class="bco__lane-switch"
            :items="laneOptions.filter(lane => lane.value !== String(topicId))"
            placeholder="切换泳道"
            aria-label="切换泳道"
            data-testid="lane-correction-switch"
            size="sm"
            :host-z="Z_INDEX.dialog"
            :disabled="correction.draftSaving.value"
            @update:model-value="requestLaneSwitch"
          />
        </template>
        <template v-else>
          <h2 class="bco__title">新建泳道</h2>
          <span class="bco__window-label" data-testid="lane-compose-window-label">{{ compose.windowLabel.value }}</span>
        </template>

        <span v-if="isCorrection" class="bco__timing" data-testid="lane-correction-effect-badges">保存后生效</span>
      </header>

      <details
        v-if="isCorrection && (correction.draftSaving.value || correction.draftReceipts.value.length)"
        ref="receiptsPanel"
        open
        class="bco__receipts"
        data-testid="lane-correction-receipts"
      >
        <summary ref="receiptsSummary"><span aria-live="polite">{{ receiptsText }}</span></summary>
        <ul class="scroll-thin" aria-label="逐项保存结果">
          <li v-for="item in correction.draftReceipts.value" :key="item.key" :class="{ 'bco__receipt-failed': !item.ok }">
            {{ item.label }} · {{ item.ok ? '已保存' : `保存失败：${item.error}` }}
          </li>
        </ul>
      </details>
      <p
        v-if="isCorrection && correction.actionError.value && !correction.draftReceipts.value.some(item => item.error === correction.actionError.value)"
        class="bco__action-error"
        role="alert"
      >{{ correction.actionError.value }}</p>

      <!-- 时间视窗（与矩阵页同一控件；模态内本地 state，不写 URL query） -->
      <div v-if="isCorrection" class="bco__range" :inert="correction.draftSaving.value" data-testid="lane-correction-range">
        <ObservationRangeControls
          :bounds="correction.curveBounds.value"
          :range="correction.windowRange.value"
          :source-days="correction.tierDays.value"
          :series="correction.curveSeries.value"
          :loading="correction.curveLoading.value"
          :notice="correction.windowError.value"
          :tiers="[7, 14, 30, 365]"
          :max-span-days="365"
          :caption="['365 日 · 本泳道逐日线索数（历史参考）', '线索数（非文章数）· 曲线为历史参考，可编排范围见反馈行']"
          @preview="range => correction.previewWindow(range)"
          @commit="range => correction.commitWindow(range)"
          @source-change="onCorrectionSourceChange"
        />
        <p v-if="correction.curveError.value" class="bco__range-error" role="alert" data-testid="lane-correction-curve-error">
          {{ correction.curveError.value }}
          <AppButton variant="secondary" size="sm" data-testid="lane-correction-curve-retry" @click="correction.reloadCurve()">重试历史池</AppButton>
        </p>
        <p v-else-if="correction.curveTargetKnown.value === false" class="bco__range-error" data-testid="lane-correction-curve-unknown">
          本泳道曲线未知（目标泳道未返回；不影响成员与首义）。
        </p>
      </div>
      <div v-else class="bco__range" data-testid="lane-compose-range">
        <ObservationRangeControls
          :bounds="compose.poolBounds.value"
          :range="compose.observationRange.value"
          :source-days="compose.tierDays.value"
          :series="compose.poolCurve.value"
          :loading="compose.poolCurveLoading.value"
          :notice="compose.dateError.value"
          :tiers="[7, 14, 30, 365]"
          :max-span-days="365"
          :caption="['365 日 · 可选线索数（不含 active 泳道）', '线索数（非文章数）· 不含 active 泳道']"
          @preview="range => compose.previewObservation(range)"
          @commit="range => compose.commitObservation(range)"
          @source-change="onComposeSourceChange"
        />
        <p v-if="compose.poolCurveError.value" class="bco__range-error" role="alert" data-testid="lane-compose-curve-error">
          {{ compose.poolCurveError.value }}
          <button type="button" data-testid="lane-compose-curve-retry" @click="compose.loadPoolCurve()">重试历史池</button>
        </p>
      </div>

      <div class="bco__tools">
        <template v-if="isCorrection">
          <AppButton
            variant="secondary"
            size="sm"
            :disabled="!correction.focusId.value"
            data-testid="lane-correction-clear-focus"
            @click="correction.clearFocus()"
          >取消聚焦</AppButton>
        </template>
        <template v-else>
          <button
            type="button"
            class="bco__tool"
            :disabled="!compose.focusId.value"
            data-testid="lane-compose-clear-focus"
            @click="compose.clearFocus()"
          >取消聚焦</button>
          <div class="bco__tiers" role="group" aria-label="散料阈值（只影响散料显隐）">
            <button
              v-for="tier in THRESHOLD_TIERS"
              :key="tier.key"
              type="button"
              class="bco__tier"
              :class="{ 'is-active': compose.thresholdTier.value === tier.key }"
              :aria-pressed="compose.thresholdTier.value === tier.key"
              :data-testid="`lane-compose-tier-${tier.key}`"
              @click="setThresholdTier(tier.key)"
            >{{ tier.label }}</button>
          </div>
          <span class="bco__tool-note" data-testid="lane-compose-tool-note">
            已选 {{ compose.memberCount.value }} 条 · 未归类 {{ unclassified.size }} 条
          </span>
          <span v-if="searchActive" class="bco__tool-note" data-testid="lane-compose-search-state">检索态 · 候选链层降为背景</span>
        </template>
      </div>

      <!-- 修正模式：画布 + 右栏，动作区在三个滚动段之外。 -->
      <AppPageShell v-if="isCorrection" mode="workspace" as="div" :gutter="0" class="bco__shell">
        <div class="bco__workbench bco__workbench--correction">
          <div class="bco__center-correction">
            <LaneCorrectionCanvas
              class="bco__correction-canvas"
              :lane-label="laneTitle"
              :dates="correction.dates.value"
              :member-nodes="correction.memberNodes.value"
              :candidate-nodes="correction.candidateNodes.value"
              :readonly-nodes="correction.readonlyNodes.value"
              :removed-nodes="visibleRemovedNodes"
              :fold-nodes="correction.earlierAnchorNodes.value"
              :anchor-ids="anchorIdList"
              :anchor-dirty="correction.anchorDirty.value"
              :focus-id="correction.focusId.value"
              :loading="correction.loading.value"
              :error="correction.loadError.value"
              :empty-note="canvasEmptyNote"
              :match-threshold="correction.matchThreshold.value"
              :relations="correction.relations.value"
              :pending-ids="pendingIdList"
              :draft-ids="correction.draftNodeIds.value"
              :assignment-errors="failedAssignments"
              :read-only="correction.draftSaving.value"
              @focus="id => correction.setFocus(id)"
              @clear-focus="correction.clearFocus()"
              @add="id => correction.addMember(id)"
              @remove="id => correction.removeMember(id)"
              @restore="id => correction.restoreMember(id)"
              @retry="correction.load()"
            />
          </div>

          <aside class="bco__right-correction" data-testid="lane-correction-right" aria-label="待选推荐、已选成员、已移出（本次）">
            <div class="bco__commands" data-testid="lane-correction-commands">
              <AppButton
                size="sm"
                :disabled="saveDisabled"
                :loading="correction.draftSaving.value"
                data-testid="lane-correction-save"
                @click="saveCorrection()"
              >保存 · {{ correction.draftCount.value }}</AppButton>
              <AppButton
                variant="secondary"
                size="sm"
                :disabled="correction.draftSaving.value"
                data-testid="lane-correction-open-picker"
                aria-haspopup="dialog"
                @click="openPicker"
              >挑选首义</AppButton>
              <AppButton
                v-if="props.topicId"
                variant="secondary"
                size="sm"
                :disabled="correction.draftSaving.value"
                data-testid="lane-correction-open-constraints"
                aria-haspopup="dialog"
                @click="openConstraints"
              >辅助标签与主体词 {{ correction.constraintCount.value ?? '—' }}</AppButton>
            </div>
            <LaneRecommendationList
              :recommendations="correction.candidateNodes.value"
              :pending-ids="pendingIdList"
              :loading="correction.loading.value"
              :error="correction.loadError.value"
              :read-only="correction.draftSaving.value"
              @add="id => correction.addMember(id)"
              @focus="id => correction.setFocus(id)"
              @retry="correction.load()"
            />
            <LaneMemberPanel
              :members="correction.memberNodes.value"
              :early-members="correction.earlyMembers.value"
              :total-count="correction.totalMemberCount.value"
              :anchor-ids="anchorIdList"
              :anchor-dirty="correction.anchorDirty.value"
              :pending-ids="pendingIdList"
              :draft-ids="correction.draftNodeIds.value"
              :loading="correction.loading.value"
              :error="correction.loadError.value"
              :read-only="correction.draftSaving.value"
              @remove="id => correction.removeMember(id)"
              @focus="id => correction.setFocus(id)"
              @retry="correction.load()"
            />
            <LaneRemovedPanel
              :removed="correction.removedNodes.value"
              :pending-ids="pendingIdList"
              :draft-ids="correction.draftNodeIds.value"
              :loading="correction.loading.value"
              :error="correction.loadError.value"
              :read-only="correction.draftSaving.value"
              @restore="id => correction.restoreMember(id)"
              @retry="correction.load()"
            />
          </aside>
        </div>
      </AppPageShell>

      <p v-else-if="compose.loading.value && !compose.sections.value.length" class="bco__state" data-testid="lane-compose-loading">
        加载中…
      </p>
      <div v-else-if="compose.error.value && !compose.sections.value.length" class="bco__state" data-testid="lane-compose-error">
        <p>{{ compose.error.value }}</p>
        <button type="button" data-testid="lane-compose-retry" @click="compose.load()">重试</button>
      </div>

      <AppPageShell v-else mode="workspace" as="div" :gutter="0" class="bco__shell">
        <div class="bco__workbench">
          <!--
            新建模式左栏：候选链 + 辅助标签约束（草稿）。约束与建话题同事务提交
            （后端建话题接口带 constraints 字段），所以这里只维护本地行集、不落库。
          -->
          <div class="bco__left-compose">
            <LaneComposeCandidates
              :chains="compose.candidateChains.value"
              :sections="compose.sections.value"
              :selected-ids="compose.selectedIds.value"
              :loading="compose.loading.value"
              @toggle-chain="(key, checked) => compose.setChainSelected(key, checked)"
              @toggle-member="(id, checked) => compose.toggleMember(id, checked)"
              @cancel-chain="key => compose.cancelChain(key)"
            />
            <LaneConstraintScope
              draft
              :topic-id="null"
              :subject-terms="draftSubjectTerms"
              @update:draft-constraints="rows => { draftConstraints = rows }"
              @update:draftSubjectTerms="onDraftSubjectTerms"
            />
          </div>

          <LaneComposeCanvas
            class="bco__canvas"
            :sections="compose.sections.value"
            :relations="compose.relations.value"
            :chains="compose.candidateChains.value"
            :selected-ids="compose.selectedIds.value"
            :focus-id="compose.focusId.value"
            :match-threshold="compose.matchThreshold.value"
            :show-assigned="compose.showAssigned.value"
            :dates="compose.dates.value"
            :threshold-tier="compose.thresholdTier.value"
            :search-active="searchActive"
            :search-hits="searchHits"
            :undo-id="compose.lastRemoval.value?.id ?? null"
            @focus="id => compose.toggleFocus(id)"
            @clear-focus="compose.clearFocus()"
            @toggle-member="(id, checked) => compose.toggleMember(id, checked)"
            @adopt-chain="onAdoptChain"
            @undo-removal="compose.undoRemoval()"
          />

          <div class="bco__right">
            <LaneComposeInspector
              class="bco__inspector"
              :focus-section="compose.focusSection.value"
              :recommendations="compose.recommendations.value"
              :selected-sections="compose.selectedSections.value"
              :selected-ids="compose.selectedIds.value"
              :sections="compose.sections.value"
              :unclassified-ids="unclassified"
              :query="searchQuery"
              :show-assigned="compose.showAssigned.value"
              @add="id => compose.toggleMember(id, true)"
              @remove="id => compose.toggleMember(id, false)"
              @focus="id => compose.setFocus(id)"
              @update:query="searchQuery = $event"
            />
            <footer class="bco__actions">
              <button type="button" class="bco__cancel" data-testid="compose-cancel-draft" @click="onCancel">取消本次</button>
              <AppButton
                :disabled="!compose.memberCount.value"
                :loading="compose.saving.value"
                data-testid="compose-save"
                @click="openNaming"
              >起名并创建 →</AppButton>
              <span class="bco__actions-note">人工创建 · 初始向量取全部有效已选成员的平均值</span>
            </footer>
          </div>
        </div>
      </AppPageShell>

      <!-- 修正模式：挑选首义，确定即入草稿。 -->
      <LaneAnchorPickerDialog
        v-if="isCorrection"
        :model-value="pickerOpen"
        :candidates="correction.anchorPool.value"
        :board-candidates="correction.anchorCandidates.value"
        :anchor-ids="anchorIdList"
        :dropped-ids="correction.droppedAnchorIds.value.map(String)"
        :date-range="correction.anchorDateRange.value"
        :scope="correction.anchorScope.value"
        :loading="correction.anchorPoolLoading.value"
        :error="correction.anchorPoolError.value"
        :window-count="correction.anchorWindowCount.value"
        :total-count="correction.anchorTotalCount.value"
        :source-label="correction.anchorSourceLabel.value"
        :origin-kind="correction.anchorOriginKind.value"
        :origin-title="correction.anchorOrigin.value?.title ?? null"
        :origin-date="correction.anchorOrigin.value?.periodDate ?? null"
        :centroid="correction.centroidScope.value"
        @update:model-value="pickerOpen = $event"
        @confirm="correction.requestAnchorApply"
        @update:date-range="correction.anchorDateRange.value = $event"
        @update:scope="correction.anchorScope.value = $event"
        @retry="correction.loadAnchorCandidates(true)"
        @retry-origin="correction.reloadAnchor()"
      />

      <LaneConstraintDialog
        v-if="isCorrection"
        :model-value="constraintsOpen"
        :rows="correction.constraintDraft.value"
        :deleted="correction.constraintDeleted.value"
        :dirty-terms="correction.constraintDirtyTerms.value"
        :subject-terms="correction.subjectDraft.value"
        :subject-dirty-keys="correction.subjectDirtyKeys.value"
        :subject-feedback="correction.subjectFeedback.value"
        :subject-error="correction.subjectError.value"
        :loading="correction.constraintsLoading.value"
        :error="correction.constraintsError.value"
        :disabled="correction.draftSaving.value"
        @update:model-value="open => { if (!open) closeConstraints() }"
        @add="correction.addConstraint"
        @remove="correction.removeConstraint"
        @restore="correction.restoreConstraint"
        @mode="correction.setConstraintMode"
        @add-subject="correction.addSubjectTerm"
        @remove-subject="correction.removeSubjectTerm"
        @retry="correction.loadConstraints()"
      />

      <AppDialog
        v-if="isCorrection"
        :model-value="leaveTarget !== null"
        size="sm"
        title="还有未保存的变更"
        semantic-dialog
        :show-close="false"
        @update:model-value="open => { if (!open) keepEditing() }"
      >
        <p class="bco__dialog-text" data-testid="lane-correction-leave">{{ correction.draftCount.value }} 项未保存。{{ leaveTarget === 'close' ? '关闭前要保存吗？' : '切换泳道前要保存吗？' }}</p>
        <template #footer>
          <AppButton size="sm" :disabled="saveDisabled" data-testid="lane-correction-save-leave" @click="saveAndLeave">保存并关闭</AppButton>
          <AppButton variant="secondary" size="sm" data-testid="lane-correction-discard" @click="discardAndLeave">放弃变更</AppButton>
          <span ref="continueEditingTarget">
            <AppButton variant="secondary" size="sm" data-testid="lane-correction-stay" @click="keepEditing">继续编辑</AppButton>
          </span>
        </template>
      </AppDialog>

      <!-- 草稿确认 -->
      <AppDialog
        :model-value="confirmOpen"
        size="sm"
        :title="confirmRequest?.title ?? '确认'"
        @update:model-value="onConfirmDialogUpdate"
      >
        <p class="bco__dialog-text">{{ confirmRequest?.message }}</p>
        <template #footer>
          <button type="button" data-testid="compose-confirm-cancel" @click="settleConfirm(false)">
            {{ confirmRequest?.cancelText ?? '继续编排' }}
          </button>
          <AppButton variant="danger" data-testid="compose-confirm-ok" @click="settleConfirm(true)">
            {{ confirmRequest?.confirmText ?? '确认' }}
          </AppButton>
        </template>
      </AppDialog>

      <!-- 命名（命名在最后） -->
      <AppDialog
        :model-value="namingOpen"
        size="md"
        title="给这条线起个名字"
        @update:model-value="onNamingDialogUpdate"
      >
        <div class="bco__name">
          <label class="bco__name-label" for="lane-compose-name">泳道名称</label>
          <AppInput
            input-id="lane-compose-name"
            :model-value="nameDraft"
            maxlength="120"
            placeholder="为你选中的事件命名"
            data-testid="compose-name-input"
            @update:model-value="onNameInput"
          />
          <p v-if="compose.nameError.value" class="bco__error" role="alert" data-testid="compose-name-error">
            {{ compose.nameError.value }}
          </p>
          <!--
            保存失败（含后端 503「约束锚算不出来」的带因文案）必须在这里可见：
            弹窗是保存动作的唯一现场，此前失败只写进 error ref、界面上什么都不显示。
          -->
          <p v-if="compose.error.value" class="bco__error" role="alert" data-testid="compose-save-error">
            {{ compose.error.value }}
          </p>
          <p class="bco__dialog-text">
            {{ compose.memberCount.value }} 条事件 · 起始向量取全部有效已选成员的平均值，不要求已有算法连线。
          </p>
        </div>
        <template #footer>
          <button type="button" data-testid="compose-name-close" @click="closeNaming">继续编排</button>
          <AppButton :loading="compose.saving.value" data-testid="compose-name-confirm" @click="confirmCreate">确认创建</AppButton>
        </template>
      </AppDialog>
    </div>
  </Teleport>
</template>

<style scoped>
.bco,
.bco-narrow {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: flex;
  flex-direction: column;
  background: var(--color-bg-base);
  color: var(--color-text-primary);
  overflow: hidden;
}

.bco-narrow {
  align-items: center;
  justify-content: center;
  padding: 24px;
  text-align: center;
  gap: 8px;
}

.bco-narrow__title {
  margin: 0;
  font-size: 18px;
}

.bco-narrow__text {
  margin: 0;
  color: var(--color-text-muted);
  font-size: 13px;
}

.bco__top {
  display: flex;
  align-items: center;
  gap: 16px;
  flex-wrap: wrap;
  padding: 12px 20px;
  border-bottom: 1px solid var(--color-border-medium);
  flex: none;
}

.bco__back {
  border: 0;
  background: transparent;
  padding: 4px 0;
  color: var(--color-text-secondary);
  font-size: 13px;
  cursor: pointer;
}

.bco__title {
  margin: 0;
  font-size: 17px;
  font-weight: 600;
}

.bco__window-label {
  color: var(--color-text-secondary);
  font-size: 11px;
}

.bco__error {
  margin: 0;
  color: var(--color-error);
  font-size: 11px;
}

.bco__tools {
  display: flex;
  align-items: center;
  gap: 16px;
  flex-wrap: wrap;
  padding: 8px 20px;
  border-bottom: 1px solid var(--color-border-subtle);
  font-size: 12px;
  color: var(--color-text-secondary);
  flex: none;
}

.bco__tool {
  display: flex;
  align-items: center;
  gap: 6px;
  border: 0;
  background: transparent;
  color: inherit;
  font-size: 12px;
  cursor: pointer;
  padding: 0;
}

.bco__tool:disabled {
  color: var(--color-text-muted);
  cursor: not-allowed;
}

/* 明确入口（历史待启用话题）：与普通工具按钮区分 */
.bco__tool--entry {
  color: var(--color-accent);
  text-decoration: underline;
  text-underline-offset: 3px;
}

/* 阈值三档（画布工具条内联控件；样式沿用既有档位按钮组） */
.bco__tiers {
  display: inline-flex;
  align-items: center;
  gap: 0;
  border: 1px solid var(--color-border-medium);
  border-radius: 4px;
  overflow: hidden;
}

.bco__tier {
  border: 0;
  border-right: 1px solid var(--color-border-medium);
  background: transparent;
  color: var(--color-text-muted);
  font-size: 11.5px;
  padding: 3px 9px;
  cursor: pointer;
}

.bco__tier:last-child {
  border-right: 0;
}

.bco__tier.is-active {
  background: color-mix(in srgb, var(--color-accent) 10%, transparent);
  color: var(--color-accent);
  font-weight: 600;
}

.bco__tool-note {
  margin-left: auto;
  color: var(--color-text-muted);
  font-size: 11px;
}

.bco__state {
  margin: 0;
  padding: 40px 20px;
  text-align: center;
  color: var(--color-text-muted);
  font-size: 13px;
}

.bco__shell {
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

/* 让 page shell 的内层铺满可用高度（工作面要填满视口，不被内容高度塑形） */
.bco__shell :deep(.app-page-shell__inner),
.bco__shell :deep(.app-page-shell__main) {
  height: 100%;
  min-height: 0;
}

.bco__workbench {
  display: grid;
  grid-template-columns: 300px minmax(0, 1fr) 320px;
  height: 100%;
  min-height: 0;
  overflow: hidden;
}

/* 修正模式：画布 / 右栏 300px。 */
.bco__workbench--correction {
  grid-template-columns: minmax(0, 1fr) 300px;
}

.bco__center-correction {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.bco__right-correction {
  display: grid;
  grid-template-rows: auto repeat(3, minmax(0, 1fr));
  min-height: 0;
  min-width: 0;
  overflow: hidden;
  border-left: 1px solid var(--color-border-medium);
  background: var(--color-bg-elevated);
}

/* 时间视窗条（顶部工具条下、工作面上；曲线高度与矩阵页同档） */
.bco__range {
  flex: none;
  padding: 4px 20px 0;
  border-bottom: 1px solid var(--color-border-subtle);
}

.bco__range-error {
  margin: 4px 0 6px;
  font-size: 12px;
  color: var(--color-error);
  display: flex;
  align-items: center;
  gap: 8px;
}

.bco__range-error button {
  border: 1px solid var(--color-border-medium);
  border-radius: 3px;
  background: transparent;
  color: var(--color-text-primary);
  font-size: 11px;
  padding: 1px 8px;
  cursor: pointer;
}

/* 左栏（修正模式）已删（I7）：不再有 .bco__left。 */

/*
  新建模式左栏：候选链（占满剩余高） + 辅助标签约束（内容高，默认折叠）。
  用 grid 两行而非 flex，避免子组件自带滚动容器时高度预算算错。
*/
.bco__left-compose {
  display: grid;
  grid-template-rows: minmax(0, 1fr) auto;
  min-height: 0;
  overflow: hidden;
  border-right: 1px solid var(--color-border-medium);
}

.bco__correction-canvas {
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

/* 泳道名就地编辑：标题处点文字变输入框（零弹窗） */
.bco__lane-name {
  border: 0;
  background: transparent;
  padding: 0;
  font: inherit;
  color: inherit;
  cursor: text;
  border-bottom: 1px dashed transparent;
}

.bco__lane-name:hover {
  border-bottom-color: var(--color-border-medium);
}

.bco__name-edit {
  width: 220px;
}

.bco__lane-switch {
  width: auto;
}

.bco__commands {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  padding: 8px;
  border-bottom: 1px solid var(--color-border-subtle);
}

.bco__commands > * {
  white-space: nowrap;
}

/*
 * 保存是动作区唯一的主按钮，但全局 --ui-primary 用的是 --color-accent（浅色 #d94a4a），
 * 白字对比度 4.18:1，低于 4.5:1（2026-12-05 浏览器复验实测 3.91:1）。这里抬到
 * accent-hover（#c12f2f，5.6:1）。全局 token 未动：改它会影响全站主按钮与强调色。
 */
.bco__commands > [data-testid="lane-correction-save"] {
  --ui-primary: var(--color-accent-hover);
}

.bco__draft-mark,
.bco__receipt-failed {
  color: var(--color-accent-hover);
}

.bco__draft-mark,
.bco__timing {
  font-size: 12px;
}

.bco__timing {
  color: var(--color-text-secondary);
}

.bco__receipts,
.bco__action-error {
  flex: none;
  margin: 0;
  padding: 8px 20px;
  border-bottom: 1px solid var(--color-border-subtle);
  color: var(--color-text-secondary);
  font-size: 12px;
}

.bco__receipts ul {
  max-height: 110px;
  margin: 4px 0 0;
  padding-inline-start: 20px;
  overflow: auto;
}

.bco__receipts summary {
  cursor: pointer;
}

.bco__canvas {
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.bco__right {
  display: flex;
  flex-direction: column;
  min-height: 0;
  min-width: 0;
}

.bco__inspector {
  flex: 1 1 auto;
  min-height: 0;
}

.bco__actions {
  flex: none;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 12px 14px;
  border-top: 1px solid var(--color-border-medium);
}

.bco__cancel {
  border: 0;
  background: transparent;
  padding: 4px 0;
  color: var(--color-text-secondary);
  font-size: 12px;
  cursor: pointer;
  text-align: left;
}

.bco__actions-note {
  text-align: center;
  font-size: 10px;
  color: var(--color-text-muted);
}

.bco__dialog-text {
  margin: 0;
  font-size: 13px;
  line-height: 1.8;
  color: var(--color-text-secondary);
}

.bco__name-label {
  display: block;
  font-size: 12px;
  color: var(--color-text-secondary);
  margin-bottom: 6px;
}

@media (max-width: 1279.98px) {
  .bco__workbench--correction {
    grid-template-columns: minmax(0, 1fr) 280px;
  }

  .bco__workbench {
    grid-template-columns: 240px minmax(0, 1fr) 280px;
  }
}
</style>

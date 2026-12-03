<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { Icon } from '@iconify/vue'
import { useSemanticBoardsApi, type SemanticBoard } from '~/api/semanticBoards'
import { useDailyReportsApi } from '~/api/dailyReports'
import { useDailyReportProgress } from '~/composables/useDailyReportProgress'
import { useConfirm } from '~/composables/useConfirm'
import { useNotify } from '~/composables/useNotify'
import { rebuildWindowFloorKey, toPeriodDateKey } from '~/utils/rebuildWindow'
import { todayKey } from '~/utils/todayKey'

const props = defineProps<{
  visible: boolean
  boards: SemanticBoard[]
  /**
   * 预填日期（控制台矩阵当前选中的那天）。
   * 缺省仍为今天：既有「空态生成」入口不传这个 prop，行为不变。
   */
  initialDate?: string
  /** 预填板块（当前板块）；缺省 `null` = 全部板块。 */
  initialBoardId?: number
}>()

const emit = defineEmits<{
  cancel: []
  /** 生成真实完成（进度 done 首次为 true）；壳层据此刷新元信息与 A 档。 */
  completed: []
}>()

const show = computed({
  get: () => props.visible,
  set: (val: boolean) => { if (!val) handleClose() }
})

const { generateDailyReport, getDailyReportGaps, getBoardDailyReports } = useDailyReportsApi()
const { progress, done, totalSaved, totalBoards, reset } = useDailyReportProgress()
const { confirm } = useConfirm()
const notify = useNotify()

watch(done, (value, previous) => {
  if (value && !previous) emit('completed')
})

// 默认日期用**本地**日（todayKey）——`toISOString()` 是 UTC 截断，在 UTC+8 的
// 00:00–08:00 会得到「昨天」（默认日期落在昨天 = 生成窗口错一天）。
// 控制台传入 initialDate 时以「矩阵里选中的那一天」为准（不再是锁死的今天）。
const selectedDate = ref(toPeriodDateKey(props.initialDate) || todayKey())
const selectedBoardId = ref<number | null>(props.initialBoardId ?? null) // null = all
const generating = ref(false)
const jobId = ref<string | null>(null)

const progressEntries = computed(() => Array.from(progress.value.values()))

/**
 * 重建窗口天数（服务端真值，默认 7，可由 ai_settings 改）。取不到时为 null：
 * 不猜具体天数，把兜底文案换成「早于保留窗口的日期由服务端拒绝」。
 */
const retentionDays = ref<number | null>(null)
/** 日期输入下界：`today - retention_days`；未知时不设 min（交给后端守卫）。 */
const dateMin = computed(() => (retentionDays.value == null ? undefined : rebuildWindowFloorKey(retentionDays.value)))

async function loadRetentionWindow(): Promise<void> {
  const response = await getDailyReportGaps()
  const days = response?.success && response.data ? response.data.retention_days : null
  retentionDays.value = typeof days === 'number' && days > 0 ? days : null
}

/**
 * 目标日期是否已有该板块的日报（决定要不要弹整份覆盖确认）。
 *
 * 只查单个板块：选「全部板块」时逐板判定会变成 N 次请求，因此批量一律按破坏性动作
 * 直接确认（批量覆盖多板日报比单板更危险，反而更不能静默执行）。
 */
async function targetReportExists(): Promise<boolean> {
  const boardId = selectedBoardId.value
  if (boardId == null) return true
  const days = (retentionDays.value ?? 7) + 1
  const response = await getBoardDailyReports(boardId, { days })
  if (!response?.success || !response.data) return false
  const date = toPeriodDateKey(selectedDate.value)
  return (response.data.reports ?? []).some(report => toPeriodDateKey(report.period_date) === date)
}

async function handleGenerate() {
  const boardId = selectedBoardId.value
  const date = toPeriodDateKey(selectedDate.value)
  if (!date) return
  if (await targetReportExists()) {
    const bulk = boardId === null
    const ok = await confirm({
      title: bulk ? `重新生成 ${date} 全部板块的日报？` : `重新生成 ${date} 的日报？`,
      message: bulk
        ? '将重建该日期全部板块的日报；已有日报会被整份覆盖，页边注与人工锚定可能错位，重跑也可能没有可见变化。'
        : '既有章节与线索会被整份覆盖，页边注与人工锚定可能错位；重跑也可能没有可见变化（候选池已变）。',
      confirmText: '重新生成',
      cancelText: '取消',
      danger: true,
    })
    if (!ok) return
  }
  generating.value = true
  reset()
  jobId.value = null
  try {
    const params: { date: string; board_id?: number } = { date }
    if (boardId !== null) {
      params.board_id = boardId
    }
    const res = await generateDailyReport(params)
    if (!res.success) {
      // 超窗 / 409 闸占用：原样透出后端文案（用户需要看到具体原因）。
      notify.error(res.error || '日报生成失败')
      return
    }
    jobId.value = res.data?.job_id ?? null
  } finally {
    generating.value = false
  }
}

function handleClose() {
  generating.value = false
  jobId.value = null
  reset()
  emit('cancel')
}

// 弹层只有一个实例（壳层常驻挂载）：每次打开都按**当时的**选中日/当前板块预填，
// 并重读一次重建窗口（ai_settings 可在会话中被改）。
watch(() => props.visible, (open) => {
  if (!open) return
  selectedDate.value = toPeriodDateKey(props.initialDate) || todayKey()
  selectedBoardId.value = props.initialBoardId ?? null
  void loadRetentionWindow()
}, { immediate: true })
</script>

<template>
  <AppDialog v-model="show" title="生成日报" width="400px">
    <div class="ngd-form">
      <label class="form-field">
        <span class="form-label">日期</span>
        <AppInput v-model="selectedDate" type="date" :min="dateMin" />
        <!--
          窗口下界文案：只陈述结论，不解释机制。天数取不到时说通用口径，
          不编一个具体天数（配置可改，猜错就是错提示）。
        -->
        <span class="form-hint" data-testid="generate-window-hint">
          {{ retentionDays == null
            ? '早于保留窗口的日期由服务端拒绝（标签边已按窗口回收）'
            : `可选范围：最近 ${retentionDays} 天（更早的标签边已按窗口回收）` }}
        </span>
      </label>

      <label class="form-field">
        <span class="form-label">板块</span>
        <select v-model="selectedBoardId" class="native-select">
          <option :value="null">全部板块</option>
          <option v-for="board in boards" :key="board.id" :value="board.id">{{ board.label }}</option>
        </select>
      </label>

      <!-- Progress board -->
      <div v-if="jobId || generating" class="progress-card">
        <div class="progress-title">
          <Icon icon="mdi:progress-clock" width="14" style="color: var(--color-text-muted)" />
          <span>{{ done ? '生成完成' : '生成中...' }}</span>
        </div>
        <div v-if="progressEntries.length" class="progress-list">
          <div
            v-for="entry in progressEntries"
            :key="entry.board_id"
            class="progress-row"
          >
            <span class="progress-board">{{ entry.board_name }}</span>
            <span
              class="progress-status"
              :class="{
                'progress-status--waiting': entry.status === 'waiting',
                'progress-status--generating': entry.status === 'generating',
                'progress-status--completed': entry.status === 'completed',
                'progress-status--failed': entry.status === 'failed',
              }"
            >
              <template v-if="entry.status === 'waiting'">等待中</template>
              <template v-else-if="entry.status === 'generating'">生成中 {{ entry.progress }}</template>
              <template v-else-if="entry.status === 'completed'">完成 ({{ entry.saved }})</template>
              <template v-else-if="entry.status === 'failed'">失败</template>
              <template v-else>{{ entry.status }}</template>
            </span>
          </div>
        </div>
        <div v-if="done" class="progress-done">
          共生成 {{ totalSaved }} 篇日报 / {{ totalBoards }} 个板块
        </div>
      </div>
    </div>

    <template #footer>
      <AppButton variant="ghost" size="sm" @click="handleClose">关闭</AppButton>
      <AppButton
        variant="primary"
        size="sm"
        :disabled="generating || !selectedDate"
        @click="handleGenerate"
      >
        {{ generating ? '触发中...' : '开始生成' }}
      </AppButton>
    </template>
  </AppDialog>
</template>

<style scoped>
.ngd-form {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.form-field {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
}

.form-label {
  font-size: 0.75rem;
  color: var(--color-text-secondary);
}

.form-hint {
  font-size: 0.68rem;
  color: var(--color-text-muted);
}

.native-select {
  padding: 0.45rem 0.65rem;
  border-radius: 8px;
  border: 1px solid var(--color-input-border);
  background: var(--color-input-bg);
  color: var(--color-text-primary);
  font-size: 0.8rem;
  outline: none;
}

.native-select:focus {
  border-color: var(--color-input-focus);
}

.progress-card {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  padding: 0.6rem 0.75rem;
  border-radius: 10px;
  border: 1px solid var(--color-border-subtle);
  background: var(--color-bg-hover);
}

.progress-title {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  font-size: 0.72rem;
  color: var(--color-text-secondary);
}

.progress-list {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.progress-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.25rem 0;
}

.progress-board {
  font-size: 0.7rem;
  color: var(--color-text-secondary);
}

.progress-status {
  font-size: 0.62rem;
  color: var(--color-text-muted);
}

.progress-status--generating {
  color: #facc15;
}

.progress-status--completed {
  color: #4ade80;
}

.progress-status--failed {
  color: #f87171;
}

.progress-done {
  font-size: 0.68rem;
  color: #4ade80;
  padding-top: 0.25rem;
  border-top: 1px solid var(--color-border-subtle);
}
</style>

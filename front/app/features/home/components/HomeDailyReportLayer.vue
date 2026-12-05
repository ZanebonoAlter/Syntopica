<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useDailyReportsApi } from '~/api/dailyReports'
import { useBoardRadarApi } from '~/api/semanticBoards'
import AppButton from '~/components/ui/AppButton.vue'
import ThemeToggle from '~/components/ui/ThemeToggle.vue'
import { Z_INDEX } from '~/components/ui/layout-contract'
import { hasOpenOverlay } from '~/components/ui/overlayStack'
import DailyReportDeskShell from '~/features/tags/components/daily-report/DailyReportDeskShell.vue'

type ReportLocation = { boardId: number; date: string }
const props = defineProps<{ target: Partial<ReportLocation> }>()
const emit = defineEmits<{ close: [] }>()
const current = ref<ReportLocation | null>(null)
const loading = ref(false)
const failed = ref(false)
const layer = useTemplateRef<HTMLElement>('layer')
const { getOverview } = useBoardRadarApi()
const { getBoardDailyReports, getTodayReports } = useDailyReportsApi()
const router = useRouter()

function validDate(date: string | undefined): date is string {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false
  const parsed = new Date(`${date}T00:00:00Z`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date
}

async function resolveTarget({ boardId, date }: Partial<ReportLocation>): Promise<ReportLocation | null> {
  if (boardId && validDate(date)) return { boardId, date }
  if (boardId) {
    const response = await getBoardDailyReports(boardId, { days: 90 })
    if (!response.success) throw new Error(response.error)
    const latest = response.data?.reports[0]?.period_date?.slice(0, 10)
    return latest ? { boardId, date: latest } : null
  }
  if (validDate(date)) {
    const response = await getTodayReports(date)
    if (!response.success) throw new Error(response.error)
    const first = response.data?.reports[0]
    return first ? { boardId: first.semantic_board_id, date } : null
  }
  const response = await getOverview()
  if (!response.success) throw new Error(response.error)
  const rows = response.data.boards
  const latest = rows.reduce((max, row) => row.reportDate > max ? row.reportDate : max, '')
  const first = latest && rows.find(row => row.reportDate === latest)
  return first ? { boardId: Number(first.boardId), date: latest } : null
}

watch(() => props.target, async (target, _, onCleanup) => {
  let active = true
  onCleanup(() => { active = false })
  current.value = null
  loading.value = true
  failed.value = false
  try {
    const result = await resolveTarget(target)
    if (active) current.value = result
  } catch {
    if (active) failed.value = true
  } finally {
    if (active) loading.value = false
  }
}, { immediate: true })

function navigate(target: ReportLocation) {
  current.value = target
}

function openMatrix(topicId?: number) {
  if (!current.value) return
  const path = `/tags/${current.value.boardId}`
  emit('close')
  void router.push({ path, query: topicId === undefined ? {} : { lane: String(topicId) } })
}

function onEscape(event: KeyboardEvent) {
  // The reader handles Escape once mounted, including its own nested overlays.
  if (current.value || event.key !== 'Escape' || event.defaultPrevented || event.repeat || document.fullscreenElement || hasOpenOverlay()) return
  if (event.target instanceof Element && event.target.closest('[role="dialog"], [role="menu"]')) return
  event.preventDefault()
  emit('close')
}

onMounted(() => {
  void nextTick(() => layer.value?.focus({ preventScroll: true }))
  document.addEventListener('keydown', onEscape)
})
onBeforeUnmount(() => document.removeEventListener('keydown', onEscape))
</script>

<template>
  <section
    ref="layer" class="home-daily-report-layer" aria-label="日报阅读" tabindex="-1"
    :style="{ zIndex: Z_INDEX.inplaceFullscreen }"
  >
    <DailyReportDeskShell
      v-if="current" embedded :board-id="current.boardId" :date="current.date"
      @navigate="navigate" @close="openMatrix()" @open-lane="openMatrix" @dismiss="emit('close')"
    >
      <template #actions>
        <ThemeToggle size="sm" />
        <AppButton variant="ghost" size="sm" @click="emit('close')">返回地图</AppButton>
      </template>
    </DailyReportDeskShell>
    <div v-else class="home-daily-report-layer__empty">
      <p role="status">{{ loading ? '正在查找日报…' : failed ? '暂时无法读取日报，请稍后再试。' : '还没有可读的日报。' }}</p>
      <ThemeToggle size="sm" />
      <AppButton variant="ghost" size="sm" @click="emit('close')">返回地图</AppButton>
    </div>
  </section>
</template>

<style scoped>
.home-daily-report-layer {
  position: absolute;
  inset: var(--home-control-height, 0px) 0 auto;
  height: calc(100dvh - var(--home-control-height, 0px));
  overflow: hidden;
  background: var(--color-bg-base);
}

.home-daily-report-layer__empty {
  display: flex;
  flex-wrap: wrap;
  align-content: center;
  align-items: center;
  justify-content: center;
  gap: 0.75rem;
  height: 100%;
  padding: 1rem;
}
</style>

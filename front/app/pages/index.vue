<script setup lang="ts">
import { computed, nextTick, onMounted, ref, useTemplateRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useResizeObserver } from '@vueuse/core'
import { useIsNarrowViewport } from '~/composables/useMediaQuery'
import { useTheme } from '~/composables/useTheme'
import HomeMap from '~/features/home/components/HomeMap.vue'
import HomeReadingLayer from '~/features/home/components/HomeReadingLayer.vue'
import HomeDailyReportLayer from '~/features/home/components/HomeDailyReportLayer.vue'

type ReadingTarget = { feedId?: string; articleId?: string; boardId?: string }
const readingTarget = ref<ReadingTarget | null>(null)
const dailyReportTarget = ref<{ boardId?: number; date?: string } | null>(null)
const overlayActive = computed(() => readingTarget.value !== null || dailyReportTarget.value !== null)
const { theme } = useTheme()
const narrow = useIsNarrowViewport()
const route = useRoute()
const router = useRouter()
const homeMap = useTemplateRef('homeMap')
const mapRoot = computed<HTMLElement | undefined>(() => homeMap.value?.$el)
const control = computed(() => narrow.value ? null : mapRoot.value?.querySelector<HTMLElement>('[data-home-control]'))
const controlHeight = ref(0)
let returnFocus: HTMLElement | null = null

function measureControl() {
  const bar = control.value
  controlHeight.value = bar ? bar.offsetTop + bar.offsetHeight : 0
}
watch(control, measureControl, { flush: 'post' })
useResizeObserver(control, measureControl)

function rememberTrigger() {
  const active = document.activeElement
  returnFocus = active instanceof HTMLElement && mapRoot.value?.contains(active) ? active : null
}

function restoreTrigger(desktopFallback: string) {
  const trigger = returnFocus
  returnFocus = null
  void nextTick(() => {
    if (overlayActive.value) return
    const fallback = narrow.value ? '.home-narrow button' : desktopFallback
    const focusTarget = trigger?.isConnected ? trigger : mapRoot.value?.querySelector<HTMLElement>(fallback)
    focusTarget?.focus({ preventScroll: true })
  })
}

function openReading(target: ReadingTarget) {
  if (!readingTarget.value) rememberTrigger()
  dailyReportTarget.value = null
  readingTarget.value = target
}

function closeReading() {
  readingTarget.value = null
  restoreTrigger('[data-home-target="articles"]')
}

function openDailyReport(target: { boardId?: string; date?: string }) {
  if (!dailyReportTarget.value) rememberTrigger()
  readingTarget.value = null
  // The existing report desk and its API take numeric board IDs.
  const boardId = Number(target.boardId)
  dailyReportTarget.value = {
    boardId: Number.isSafeInteger(boardId) && boardId > 0 ? boardId : undefined,
    date: target.date,
  }
}

function navigateDailyReport({ boardId, date }: { boardId: string; date: string }) {
  void router.push(`/tags/${boardId}/${date}`)
}

function closeDailyReport() {
  dailyReportTarget.value = null
  restoreTrigger('[data-home-station="10"]')
}

function openArticleLink(articleId: unknown) {
  if (typeof articleId === 'string' && /^\d+$/.test(articleId) && Number(articleId) > 0) {
    openReading({ articleId })
  }
}

onMounted(() => {
  openArticleLink(route.query.article)
  if (narrow.value && !readingTarget.value) openReading({})
})
watch(() => route.query.article, openArticleLink)
watch(narrow, (mobile) => {
  if (mobile && !overlayActive.value) openReading({})
})
</script>

<template>
  <AppPageShell
    mode="workspace" :gutter="0" as="div" class="home-page"
    :style="{ '--home-control-height': `${controlHeight}px` }"
  >
    <HomeMap
      ref="homeMap" :overlay-active="overlayActive"
      :control-theme="theme" @open-reading="openReading" @open-daily-report="openDailyReport"
      @navigate-daily-report="navigateDailyReport"
    >
      <template #reading-layer>
        <HomeReadingLayer v-if="readingTarget" :target="readingTarget" @close="closeReading" />
      </template>
      <template #daily-report-layer>
        <HomeDailyReportLayer v-if="dailyReportTarget" :target="dailyReportTarget" @close="closeDailyReport" />
      </template>
    </HomeMap>
  </AppPageShell>
</template>

<style scoped>
.home-page {
  height: 100dvh;
  overflow: hidden;
}
</style>

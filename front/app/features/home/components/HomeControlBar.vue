<script lang="ts">
import type { InjectionKey } from 'vue'

export const HOME_READING_CLOSE: InjectionKey<(close: () => void) => () => void> = Symbol('home-reading-close')
</script>

<script setup lang="ts">
import { computed, useId } from 'vue'
import { Icon } from '@iconify/vue'
import AppGlassSurface from '~/components/ui/AppGlassSurface.vue'
import AppRangeInput from '~/components/ui/AppRangeInput.vue'
import AppSkeleton from '~/components/ui/AppSkeleton.vue'
import { Z_INDEX } from '~/components/ui/layout-contract'
import NotificationBell from '~/components/ui/NotificationBell.vue'
import ThemeToggle from '~/components/ui/ThemeToggle.vue'
import { useTheme } from '~/composables/useTheme'
import type { HomeMapSnapshot } from '~/api'
import { hasReportStatusInputs, type GlobalStatus, type GlobalStatusAction, type HomeMapDerivation, type HomeStationId } from '../composables/deriveHomeMap'
import { formatClock } from '../scene/clock'
import type { ClockMode } from '../scene/clock'

const props = defineProps<{
  status: GlobalStatus | null
  derivation?: Pick<HomeMapDerivation, 'stuckCount' | 'attentionStageCount' | 'stuckStations' | 'stageAlerts'>
  snapshot?: (HomeMapSnapshot & { reportStatusLoading?: boolean }) | null
  loading: boolean
  hour: number
  playing: boolean
  clockMode: ClockMode
  sceneReady: boolean
  analysisPaused: boolean
  analysisLoading: boolean
  theme?: 'editorial' | 'dark'
  readingOpen?: boolean
}>()

const emit = defineEmits<{
  'status-action': [action: GlobalStatusAction]
  'focus-station': [id: HomeStationId]
  'set-hour': [hour: number]
  'toggle-play': []
  'toggle-demo': []
  'go-now': []
  'toggle-analysis': []
  'open-reading': []
  'close-reading': []
  'tour-request': []
}>()

const STATUS_LABEL: Record<GlobalStatusAction, string> = {
  add_feed: '去添加订阅源',
  resume_analysis: '恢复分析',
  create_board: '去建版块',
  generate_report: '生成日报',
  view_report: '看日报',
}

const statusMessageId = useId()
const statusMessage = computed(() => props.status?.kind === 'analysis_paused' ? '分析已暂停' : props.status?.message)
const stuckCount = computed(() => props.derivation?.stuckCount ?? 0)
const attentionCount = computed(() => props.derivation?.attentionStageCount ?? 0)
const reportStatusReady = computed(() => !!props.snapshot && hasReportStatusInputs(props.snapshot))
const statusReadFailed = computed(() => props.snapshot === null
  || (!!props.snapshot && !reportStatusReady.value && !props.snapshot.reportStatusLoading))
const stageReadFailed = computed(() => !reportStatusReady.value
  || props.snapshot?.pollFailed === true
  || props.derivation?.stageAlerts.length !== 4
  || props.derivation.stageAlerts.some(stage => stage.level === 'unknown'))
/** 首拍 poll 还没回来也不算失败：继续显示骨架，避免闪一下「读取失败」。 */
const awaitingFirstPoll = computed(() => !!props.snapshot && !props.snapshot.pollReconciled && props.snapshot.pollFailed !== true)
let lastFocusedStation: HomeStationId | undefined

function focusNextStuckStation() {
  const stations = props.derivation?.stuckStations ?? []
  const currentIndex = lastFocusedStation === undefined ? -1 : stations.indexOf(lastFocusedStation)
  const next = stations[currentIndex + 1] ?? stations[0]
  if (next === undefined) return
  lastFocusedStation = next
  emit('focus-station', next)
}

const clock = computed(() => formatClock(props.hour, props.clockMode))
const playLabel = computed(() => {
  if (props.clockMode === 'frozen') return '定格中：点「现在」回到实时'
  return props.playing ? '暂停昼夜循环' : '播放昼夜循环'
})
const { isDark } = useTheme()
const themeLabel = computed(() => isDark.value ? '切换为浅色模式' : '切换为深色模式')
const analysisLabel = computed(() => props.analysisPaused ? '恢复分析' : '暂停分析')
</script>

<template>
  <AppGlassSurface as="header" class="home-control-bar" :data-control-theme="theme">
    <div class="home-identity" data-home-target="identity">
      <strong>Syntopica</strong><span> · 脉络地图</span>
    </div>

    <AppSkeleton v-if="loading || awaitingFirstPoll" class="home-status" width="80px" height="24px" label="正在读取今日态势" />
    <span v-else-if="statusReadFailed" class="home-status home-status--error">读取失败</span>
    <div v-else-if="status" class="home-status home-status--attention home-status--global" data-testid="home-global-status" :data-full-message="statusMessage">
      <span :id="statusMessageId" class="home-status-message" :title="statusMessage">{{ statusMessage }}</span>
      <AppButton
        class="home-status-action"
        variant="ghost"
        size="sm"
        :aria-describedby="statusMessageId"
        :loading="status.action === 'resume_analysis' && analysisLoading"
        @click="emit('status-action', status.action)"
      >
        {{ STATUS_LABEL[status.action] }}
      </AppButton>
    </div>
    <AppButton v-else-if="stuckCount" class="home-status home-status--error" variant="ghost" size="sm" @click="focusNextStuckStation">
      {{ stuckCount }} 处卡住
    </AppButton>
    <span v-else-if="stageReadFailed" class="home-status home-status--error">读取失败</span>
    <span v-else-if="attentionCount" class="home-status home-status--attention">{{ attentionCount }} 处留意</span>
    <span v-else class="home-status home-status--normal">全线正常</span>

    <div class="home-timeline" data-home-target="timeline">
      <AppTooltip :content="playLabel" placement="bottom">
        <AppButton
          class="home-icon size-8" variant="ghost" size="sm"
          :aria-label="playLabel" :disabled="!sceneReady || clockMode === 'frozen'" @click="emit('toggle-play')"
        >
          <Icon :icon="playing ? 'mdi:pause' : 'mdi:play'" width="18" aria-hidden="true" />
        </AppButton>
      </AppTooltip>
      <AppButton
        :variant="clockMode === 'demo' ? 'secondary' : 'ghost'" size="sm"
        :aria-pressed="clockMode === 'demo'" :disabled="!sceneReady" @click="emit('toggle-demo')"
      >
        演示加速
      </AppButton>
      <AppButton variant="ghost" size="sm" :disabled="clockMode !== 'frozen'" @click="emit('go-now')">
        现在
      </AppButton>
      <AppRangeInput
        class="home-time-range"
        :model-value="hour" :min="0" :max="24" :step="0.01"
        v-bind="{ ariaLabel: '地图时间', ariaValueText: clock }" @update:model-value="emit('set-hour', $event)"
      />
      <span class="home-clock">{{ clock }}</span>
    </div>

    <div class="home-actions">
      <AppTooltip content="新手指引" placement="bottom">
        <AppButton
          class="home-icon size-8" variant="ghost" size="sm" aria-label="新手指引"
          data-home-target="tour" @click="emit('tour-request')"
        >
          <Icon icon="mdi:information-outline" width="18" aria-hidden="true" />
        </AppButton>
      </AppTooltip>
      <AppTooltip content="设置" placement="bottom">
        <AppButton
          class="home-icon size-8" variant="ghost" size="sm" aria-label="设置"
          data-home-target="settings" @click="navigateTo('/settings')"
        >
          <Icon icon="mdi:cog" width="18" aria-hidden="true" />
        </AppButton>
      </AppTooltip>
      <NotificationBell badge="dot" data-home-target="notifications" />
      <AppTooltip :content="analysisLabel" placement="bottom">
        <AppButton
          class="home-icon size-8" variant="ghost" size="sm" :aria-label="analysisLabel"
          :loading="analysisLoading" data-home-target="analysis"
          @click="emit('toggle-analysis')"
        >
          <Icon :icon="analysisPaused ? 'mdi:play' : 'mdi:pause'" width="18" aria-hidden="true" />
        </AppButton>
      </AppTooltip>
      <AppTooltip content="文章" placement="bottom">
        <AppButton
          class="home-icon size-8" variant="ghost" size="sm" aria-label="文章"
          data-home-target="articles" @click="emit('open-reading')"
        >
          <Icon icon="mdi:book-open-outline" width="18" aria-hidden="true" />
        </AppButton>
      </AppTooltip>
      <AppTooltip content="叙事工坊" placement="bottom">
        <AppButton class="home-icon size-8" variant="ghost" size="sm" aria-label="叙事工坊" to="/tags" no-prefetch>
          <Icon icon="mdi:monitor-dashboard" width="18" aria-hidden="true" />
        </AppButton>
      </AppTooltip>
      <AppTooltip :content="themeLabel" tone="surface" placement="bottom">
        <ThemeToggle class="home-icon size-8" size="sm" :title="null" />
      </AppTooltip>
    </div>
  </AppGlassSurface>
</template>

<style scoped>
.home-control-bar {
  --bar-solid: var(--color-bg-elevated);
  --bar-surface: var(--color-bg-elevated);
  --bar-ink: var(--color-text-primary);
  --bar-sky: color-mix(in srgb, var(--color-info) 30%, var(--bar-surface));
  --bar-focus: var(--color-input-focus);
  --ui-text: var(--bar-ink);
  --ui-text-highlighted: var(--bar-ink);
  --ui-bg-elevated: color-mix(in srgb, var(--bar-ink) 10%, var(--bar-surface));
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: clamp(6px, 1vw, 10px);
  padding: 6px 10px 6px 14px;
  color: var(--bar-ink);
  border-radius: 16px;
  max-width: 980px;
  margin-inline: auto;
  font-family: var(--font-sans);
  font-size: 13px;
}

.home-identity { flex: none; white-space: nowrap; }
.home-status,
.home-timeline,
.home-actions { display: flex; align-items: center; gap: 4px; }
.home-status {
  flex: none;
  white-space: nowrap;
  padding: 4px 8px;
  border-radius: 8px;
  color: var(--color-text-primary);
}
.home-status--attention {
  color: var(--color-warning-text);
  background: var(--color-warning-subtle);
  box-shadow: inset 2px 0 var(--color-warning);
}
.home-status--error {
  color: var(--color-error-text);
  background: var(--color-error-subtle);
  box-shadow: inset 2px 0 var(--color-error);
}
.home-status--normal {
  color: color-mix(in srgb, var(--color-success) 65%, var(--bar-ink));
  background: var(--color-success-subtle);
}
.home-status--global { position: relative; flex: 0 1 auto; min-width: 0; }
.home-status-message { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.home-status-action { flex: none; color: inherit; }
.home-status--global:has(.home-status-action:focus-visible)::after {
  position: absolute;
  z-index: v-bind('Z_INDEX.popover');
  inset-block-start: calc(100% + 4px);
  inset-inline-start: 0;
  inline-size: max-content;
  max-inline-size: min(28ch, 50vw);
  padding: 4px 8px;
  border-radius: 8px;
  color: var(--color-tooltip-text);
  background: var(--color-tooltip-bg);
  white-space: normal;
  overflow-wrap: anywhere;
  pointer-events: none;
  content: attr(data-full-message) / '';
}
.home-timeline { flex: 1 0 auto; white-space: nowrap; }
.home-time-range {
  flex: 1 0 56px;
  width: 56px;
  min-height: 32px;
  margin: 0;
  appearance: none;
  background: linear-gradient(90deg, var(--color-tooltip-bg) 19%, var(--color-warning) 25%, var(--bar-sky) 38%, var(--color-info) 50%, var(--bar-sky) 62%, var(--color-warning) 75%, var(--color-tooltip-bg) 88%) center / 100% 6px no-repeat;
  cursor: pointer;
}
.home-time-range::-webkit-slider-thumb {
  appearance: none;
  width: 14px;
  height: 14px;
  border: 2px solid var(--bar-solid);
  border-radius: 50%;
  background: var(--bar-ink);
}
.home-time-range::-moz-range-thumb {
  box-sizing: border-box;
  width: 14px;
  height: 14px;
  border: 2px solid var(--bar-solid);
  border-radius: 50%;
  background: var(--bar-ink);
}
.home-clock { min-width: 5ch; text-align: center; font-family: ui-monospace, monospace; font-variant-numeric: tabular-nums; }
.home-actions { flex: none; flex-wrap: wrap; max-width: 100%; margin-inline-start: auto; }
.home-icon,
.home-actions :deep(.header-btn) { color: var(--bar-ink); }
.home-icon:active { background: var(--ui-bg-elevated); }
.home-control-bar :deep(:focus-visible) { outline: 2px solid var(--bar-focus); outline-offset: 2px; }
.home-status :deep(:focus-visible) { outline-color: var(--color-text-primary); }

@media (max-width: 900px) {
  .home-control-bar { gap: 6px; padding-inline: 8px; }
  .home-identity > span { display: none; }
  .home-actions, .home-timeline { gap: 2px; }
  .home-time-range { flex-basis: 44px; width: 44px; }
}
</style>

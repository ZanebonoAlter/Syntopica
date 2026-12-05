<script setup lang="ts">
import { computed } from 'vue'
import { Icon } from '@iconify/vue'
import AppRangeInput from '~/components/ui/AppRangeInput.vue'
import NotificationBell from '~/components/ui/NotificationBell.vue'
import type { GlobalStatus, GlobalStatusAction } from '../composables/deriveHomeMap'
import { formatClock } from '../scene/clock'

const props = withDefaults(defineProps<{
  status: GlobalStatus | null
  hour: number
  playing: boolean
  sceneReady: boolean
  analysisPaused: boolean
  analysisLoading: boolean
  theme?: 'map' | 'editorial' | 'dark'
}>(), { theme: 'map' })

const emit = defineEmits<{
  'status-action': [action: GlobalStatusAction]
  'set-hour': [hour: number]
  'toggle-play': []
  'toggle-analysis': []
  'open-reading': []
  'tour-request': []
}>()

const STATUS_LABEL: Record<GlobalStatusAction, string> = {
  add_feed: '添加订阅源',
  resume_analysis: '恢复分析',
  create_board: '去建版块',
  generate_report: '生成日报',
  view_report: '看日报',
}

const clock = computed(() => formatClock(props.hour))
const playLabel = computed(() => props.playing ? '暂停昼夜循环' : '播放昼夜循环')
const analysisLabel = computed(() => props.analysisPaused ? '恢复分析' : '暂停分析')
const isNight = computed(() => props.hour < 6 || props.hour >= 19)
const twilightMix = computed(() => {
  const distance = Math.min(Math.abs(props.hour - 6), Math.abs(props.hour - 19))
  return `${Math.round(Math.max(0, 1 - distance / 3) * 100)}%`
})
</script>

<template>
  <header
    class="home-control-bar" :data-control-theme="theme" :data-night="isNight || undefined"
    :style="{ '--home-twilight': twilightMix }"
  >
    <div class="home-identity" data-home-target="identity">
      <strong>Syntopica</strong><span> · 脉络地图</span>
    </div>

    <div v-if="status" class="home-status" data-testid="home-global-status">
      <span class="home-status-message">{{ status.message }}</span>
      <AppButton
        class="home-status-action"
        variant="ghost"
        size="sm"
        :loading="status.action === 'resume_analysis' && analysisLoading"
        @click="emit('status-action', status.action)"
      >
        {{ STATUS_LABEL[status.action] }}
      </AppButton>
    </div>

    <div class="home-timeline" data-home-target="timeline">
      <AppTooltip :content="playLabel" placement="bottom">
        <AppButton
          class="home-icon size-8" variant="ghost" size="sm"
          :aria-label="playLabel" :disabled="!sceneReady" @click="emit('toggle-play')"
        >
          <Icon :icon="playing ? 'mdi:pause' : 'mdi:play'" width="18" aria-hidden="true" />
        </AppButton>
      </AppTooltip>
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
    </div>
  </header>
</template>

<style scoped>
.home-control-bar {
  --bar-solid: #f6f1e7;
  --bar-twilight: #f2dcbd;
  --bar-surface: color-mix(in srgb, var(--bar-twilight) var(--home-twilight), var(--bar-solid));
  --bar-ink: #1c2128;
  --bar-line: color-mix(in srgb, currentColor 20%, transparent);
  --bar-focus: #285764;
  --ui-text: var(--bar-ink);
  --ui-text-highlighted: var(--bar-ink);
  --ui-bg-elevated: color-mix(in srgb, var(--bar-ink) 10%, var(--bar-surface));
  color-scheme: light;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 14px;
  padding: 6px 10px 6px 14px;
  color: var(--bar-ink);
  background: var(--bar-surface);
  border: 1px solid var(--bar-line);
  border-radius: 16px;
  box-shadow: 0 8px 22px #10182224;
  font-size: 13px;
}

.home-control-bar[data-control-theme='map'][data-night],
.home-control-bar[data-control-theme='dark'] {
  --bar-solid: #192535;
  --bar-twilight: #29354a;
  --bar-ink: #faf5e9;
  --bar-focus: #acd8e0;
  color-scheme: dark;
}
.home-control-bar:not([data-control-theme='map']) { --bar-surface: var(--color-bg-base); }

.home-identity { flex: none; white-space: nowrap; }
.home-status,
.home-timeline,
.home-actions { display: flex; align-items: center; gap: 4px; }
.home-status {
  min-width: 0;
  padding-inline: 8px 3px;
  border-radius: 8px;
  color: #58390e;
  background: #f1d9a6;
}
.home-status-message { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.home-status-action { flex: none; color: inherit; }
.home-timeline { flex: 1 1 168px; }
.home-time-range {
  flex: 1;
  min-width: 56px;
  min-height: 32px;
  margin: 0;
  appearance: none;
  background: linear-gradient(90deg, #14213a 19%, #df9569 25%, #c5dce8 38%, #87b6d9 50%, #c5dce8 62%, #e7a66e 75%, #14213a 88%) center / 100% 6px no-repeat;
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
.home-actions { flex: none; }
.home-icon,
.home-actions :deep(.header-btn) { color: var(--bar-ink); }
.home-icon:active { background: var(--ui-bg-elevated); }
.home-control-bar :deep(:focus-visible) { outline: 2px solid var(--bar-focus); outline-offset: 2px; }
.home-status :deep(:focus-visible) { outline-color: #58390e; }
</style>

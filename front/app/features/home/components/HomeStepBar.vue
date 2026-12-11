<script setup lang="ts">
import { computed } from 'vue'
import { Icon } from '@iconify/vue'
import AppTooltip from '~/components/common/AppTooltip.vue'
import type { DailyTodayState } from '../composables/deriveHomeMap'

const props = defineProps<{
  state: DailyTodayState
  schedule: { now: string; due: string; fallback: string } | null
  latest: { date: string; boards: number } | null
  current: string | null
  description: string
  coverage: string | null
  aiMissing: boolean
}>()

function minutes(hhmm: string) {
  const [h = 0, m = 0] = hhmm.split(':').map(Number)
  return h * 60 + m
}

const duePosition = 52
const fallbackPosition = 84
const stuck = computed(() => props.state === 'failed' || props.state === 'overdue')
// 已出报 = 信落筒：信件不再作为「现在」游标，邮筒换小旗竖起（ui-review M-1，契约 State Matrix「信落筒、旗起」）
const delivered = computed(() => props.state === 'out')
const heartbeat = computed(() => ['not-due', 'waiting-queue', 'generating'].includes(props.state))
const nowPosition = computed(() => {
  if (!props.schedule) return 0
  const due = minutes(props.schedule.due)
  const fallback = minutes(props.schedule.fallback)
  const now = minutes(props.schedule.now)
  if (now < due) return 8 + 44 * now / Math.max(due, 1)
  if (now > fallback) return 90
  return duePosition + (fallbackPosition - duePosition) * (now - due) / Math.max(fallback - due, 1)
})
const fill = computed(() => props.state === 'out' ? duePosition : Math.min(100, Math.max(0, nowPosition.value)))
const label = computed(() => {
  const latest = props.latest ? `上期 ${props.latest.date} · ${props.latest.boards} 板` : ''
  return [latest, props.current ?? props.description].filter(Boolean).join('；')
})
</script>

<template>
  <div
    class="report-track" data-testid="dock-report-track" role="img" :aria-label="label"
    :data-state="state" :data-ai-missing="aiMissing || undefined"
  >
    <div v-if="schedule" class="report-route">
      <div class="report-route__line" aria-hidden="true">
        <span class="report-route__fill" :style="{ width: `${fill}%` }" />
      </div>
      <AppTooltip :content="[`出报 · ${schedule.due}`, description, coverage].filter(Boolean).join('\n')" :delay="400" multiline>
        <span class="report-node report-node--due" :data-kind="state === 'out' ? 'done' : stuck ? 'error' : 'pending'" :style="{ insetInlineStart: `${duePosition}%` }">
          <span class="report-node__time">{{ schedule.due }}</span>
          <span class="report-node__caption">投递口</span>
        </span>
      </AppTooltip>
      <AppTooltip :content="[`兜底 · ${schedule.fallback}`, stuck && description].filter(Boolean).join('\n')" :delay="400" multiline>
        <span class="report-node report-node--fallback" :data-kind="stuck ? 'error' : 'pending'" :style="{ insetInlineStart: `${fallbackPosition}%` }">
          <span class="report-node__time">{{ schedule.fallback }}</span>
          <span class="report-node__caption">末班</span>
        </span>
      </AppTooltip>
      <AppTooltip v-if="!delivered" :content="`现在 · ${schedule.now}`" :delay="400">
        <span class="report-letter" :class="{ 'is-heartbeat': heartbeat }" :style="{ insetInlineStart: `${nowPosition}%` }">
          <Icon icon="mdi:email-outline" class="report-letter__icon" aria-hidden="true" />
          <span v-if="stuck" class="return-stamp">退回</span>
        </span>
      </AppTooltip>
      <div class="report-mailbox" :data-delivered="delivered || undefined" aria-hidden="true">
        <Icon :icon="delivered ? 'mdi:mailbox-up' : 'mdi:mailbox'" class="report-mailbox__icon" />
      </div>
    </div>

    <div v-if="latest || current" class="track-facts">
      <div v-if="latest" class="paper-stack">
        <span class="paper-stack__sheets" aria-hidden="true"><i /><i /><i /></span>
        <span>上期 · <strong>{{ latest.boards }}</strong> 板</span>
      </div>
      <span v-if="current" class="track-current">{{ current }}</span>
      <time v-if="latest" class="date-stamp" :datetime="latest.date">{{ latest.date }}</time>
    </div>
  </div>
</template>

<style scoped>
.report-track {
  position: relative;
  height: var(--dock-visual-height, 128px);
  min-width: 0;
  color: var(--color-text-secondary);
  font-variant-numeric: tabular-nums;
}

.report-track[data-ai-missing] { opacity: .4; }

.report-route { position: absolute; top: 44px; right: 56px; left: 0; height: 2px; }
.report-route__line { position: absolute; inset: 0; height: 2px; border-radius: 999px; background: var(--color-text-muted); }
.report-route__fill {
  position: absolute;
  top: 0;
  left: 0;
  display: block;
  height: 3px;
  border-radius: 999px;
  background: var(--color-text-primary);
}

.report-node {
  position: absolute;
  top: -4px;
  box-sizing: border-box;
  width: 10px;
  height: 10px;
  border: 3px solid var(--color-bg-base);
  border-radius: 50%;
  background: var(--color-bg-base);
  box-shadow: 0 0 0 1px var(--color-text-muted), var(--shadow-subtle);
  transform: translateX(-50%);
}
.report-node[data-kind='done'] { background: var(--color-text-primary); box-shadow: 0 0 0 1px var(--color-text-primary), var(--shadow-subtle); }
.report-node[data-kind='error'] { background: var(--color-error); box-shadow: 0 0 0 1px var(--color-error), var(--shadow-subtle); }
.report-node__time,
.report-node__caption {
  position: absolute;
  left: 50%;
  font-size: 12px;
  white-space: nowrap;
  transform: translateX(-50%);
}
.report-node__time {
  top: 16px;
  color: var(--color-text-secondary);
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-variant-numeric: tabular-nums;
}
.report-node__caption { top: 30px; color: var(--color-text-muted); }
.report-node[data-kind='error'] .report-node__time,
.report-node[data-kind='error'] .report-node__caption { color: var(--color-error-text); }

.report-letter {
  position: absolute;
  top: -12px;
  z-index: 3;
  display: grid;
  place-items: center;
  width: 32px;
  height: 24px;
  border-radius: 5px;
  background: var(--color-bg-elevated);
  box-shadow: var(--shadow-subtle);
  color: var(--color-text-primary);
  translate: -50% 0;
}
.report-letter::before {
  position: absolute;
  top: 50%;
  right: 100%;
  width: 18px;
  height: 2px;
  background: linear-gradient(to left, color-mix(in srgb, var(--color-text-primary) 28%, transparent), transparent);
  content: '';
}
.report-letter__icon { width: 20px;
  height: 20px;
}
.report-letter.is-heartbeat { animation: letter-heartbeat calc(var(--duration-skeleton) + var(--duration-slow) + var(--duration-fast)) ease-in-out infinite; transform-origin: center; }
.return-stamp {
  position: absolute;
  top: -12px;
  right: -24px;
  padding: 3px 7px;
  border: 1.5px solid var(--color-error);
  border-radius: 4px;
  color: var(--color-error-text);
  font-size: 12px;
  font-weight: 650;
  letter-spacing: .08em;
  transform: rotate(-8deg);
}

.report-mailbox { position: absolute; top: -44px; right: -56px; width: 36px; height: 44px; color: var(--color-text-primary); }
.report-mailbox__icon { width: 36px;
  height: 36px;
}

.track-facts { position: absolute; right: 4px;
  bottom: 0;
  left: 10px;
  height: 100%;
  pointer-events: none;
}
.track-current { position: absolute;
  top: 74px;
  left: 0;
  color: var(--color-text-secondary);
  font-size: 12px;
  line-height: 16px;
  white-space: nowrap;
}
.paper-stack { position: absolute;
  bottom: 2px;
  left: 0;
  display: flex;
  align-items: flex-end;
  gap: 6px;
  color: var(--color-text-secondary);
  font-size: 12px;
  white-space: nowrap;
}
.paper-stack__sheets { position: relative;
  width: 28px;
  height: 22px;
}
.paper-stack__sheets i {
  position: absolute;
  bottom: 0;
  left: 0;
  width: 14px;
  height: 18px;
  border: 1px solid var(--color-border-medium);
  border-radius: 3px;
  background: var(--color-bg-elevated);
  box-shadow: var(--shadow-subtle);
  transform: rotate(-7deg);
}
.paper-stack__sheets i:nth-child(2) { transform: translate(5px, -2px) rotate(3deg); }
.paper-stack__sheets i:nth-child(3) { transform: translate(10px, -4px) rotate(9deg); }
.paper-stack strong { color: var(--color-text-primary); font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 14px; font-weight: 600; }
.date-stamp { position: absolute;
  right: 0;
  bottom: 0;
  color: var(--color-text-secondary);
  font-family: var(--font-serif);
  font-size: 12px;
  font-style: italic;
  letter-spacing: .02em;
  transform: rotate(-2deg);
}

@keyframes letter-heartbeat {
  0%, 100% { transform: scale(1); }
  8% { transform: scale(1.07); }
  16% { transform: scale(1); }
  26% { transform: scale(1.04); }
  34% { transform: scale(1); }
}

@media (prefers-reduced-motion: reduce) {
  .report-letter.is-heartbeat { animation: none; }
}
</style>

<script setup lang="ts">
import { computed } from 'vue'
import { Icon } from '@iconify/vue'
import type { HomeQueueCounts } from '~/api'
import AppTooltip from '~/components/common/AppTooltip.vue'
import AppButton from '~/components/ui/AppButton.vue'
import AppProgress from '~/components/ui/AppProgress.vue'

const props = defineProps<{
  kind: 'tag' | 'embedding'
  state: 'ready' | 'unreachable' | 'paused' | 'unconfigured' | 'missing' | 'waiting'
  model?: string
  route?: string
  queue: HomeQueueCounts | null
  retrying: boolean
}>()
const emit = defineEmits<{ 'retry-queue': []; retry: []; configure: [] }>()
const title = computed(() => props.kind === 'tag' ? '打标引擎' : '向量引擎')
const modelName = computed(() => props.model?.split(/[/\\]/).at(-1)?.replace(/\.gguf$/i, ''))
const queued = computed(() => props.queue?.pending)
const completed = computed(() => props.queue?.completedToday)
const compactPill = computed(() => (props.queue?.failed ?? 0) >= 100)
const visualState = computed(() => {
  if (props.state !== 'ready') return props.state
  return queued.value != null && queued.value > 0 ? 'running' : 'idle'
})
const stateLabel = {
  running: '在跑', idle: '空闲', unreachable: '连不上', paused: '已暂停',
  unconfigured: '没配', missing: '没拿到', waiting: '等文章进来',
} as const
const showBody = computed(() => props.state !== 'unconfigured' && props.state !== 'missing')
const hasFlow = computed(() => ['running', 'paused', 'unreachable'].includes(visualState.value) && (queued.value ?? 0) > 0)
// 空闲（排队 0）不出进度线：completed ÷ (completed + 0) 恒为满条，会成为卡里最亮的元素（ui-review L-1；原型同位无此线）
const showProgress = computed(() => showBody.value && Boolean(props.queue)
  && visualState.value !== 'unreachable' && visualState.value !== 'waiting' && visualState.value !== 'idle')
const progressTotal = computed(() => (completed.value ?? 0) + (queued.value ?? 0))
const canFill = computed(() => showProgress.value && completed.value != null && queued.value != null && progressTotal.value > 0)
const pieces = Array.from({ length: 16 }, (_, index) => index)

const detail = computed(() => {
  const detailUnit = props.kind === 'tag' ? '篇' : '个标签'
  const failed = props.queue?.failed
  return [title.value, stateLabel[visualState.value], props.model, props.route,
    queued.value != null && `排队 ${queued.value} ${detailUnit}`,
    completed.value != null && `今日完成 ${completed.value} ${detailUnit}`,
    failed != null && `失败 ${failed} ${detailUnit}`].filter(Boolean).join('\n')
})
</script>

<template>
  <div class="home-engine-card" :data-state="visualState" role="group" :aria-label="title">
    <header class="engine-head">
      <div class="engine-avatar" aria-hidden="true">
        <Icon :icon="kind === 'tag' ? 'mdi:tag-outline' : 'mdi:vector-square'" class="engine-avatar-icon" />
      </div>
      <div class="engine-identity">
        <h3 class="engine-name">{{ title }}</h3>
        <div class="engine-model font-mono">{{ modelName ?? (state === 'unreachable' ? '不可达' : state === 'unconfigured' ? '未配置' : '模型未取到') }}</div>
      </div>
      <!-- 失败重试片在格头右端（卡片右上角）：流内成员，天然与头像 / 身份块同一行中线；窄卡或三位数只留「N ⟳」 -->
      <AppButton
        v-if="showBody && queue && queue.failed > 0" size="sm" variant="ghost" class="engine-retry"
        :class="{ 'is-compact': compactPill }"
        :loading="retrying" :disabled="retrying" :aria-label="`重试${title}的 ${queue.failed} 个失败任务`"
        @click="emit('retry-queue')"
      >
        <span role="img" aria-hidden="true" class="engine-failed"><span class="engine-retry__word">失败</span> {{ queue.failed }}</span>
        <Icon v-if="!retrying" icon="mdi:refresh" class="size-3" aria-hidden="true" />
      </AppButton>
    </header>

    <AppTooltip v-if="showBody" :content="detail" :delay="400" multiline>
      <div class="engine-body" role="img" :aria-label="detail">
        <div class="engine-counts">
          <span v-if="queued != null" class="engine-queued">排队 <strong>{{ queued }}</strong></span>
          <span v-if="completed != null" class="engine-completed">今日 <strong>{{ completed }}</strong></span>
        </div>
        <div class="engine-line" :data-state="visualState">
          <div v-if="hasFlow" class="engine-flow" :class="{ 'is-flowing': visualState === 'running' }" aria-hidden="true">
            <span v-for="group in 2" :key="group" class="engine-flow__group">
              <template v-for="piece in pieces" :key="piece">
                <span v-if="kind === 'tag'" class="engine-mat engine-mat--tag" />
                <span v-else-if="piece % 4 === 3" class="engine-mat engine-mat--cluster">
                  <i /><i /><i />
                </span>
                <span v-else class="engine-mat engine-mat--vector" />
              </template>
            </span>
          </div>
          <span v-if="visualState === 'idle'" class="engine-hint"><i class="engine-hint__dot" />空闲</span>
          <span v-else-if="visualState === 'waiting'" class="engine-hint">等文章进来</span>
          <span v-else-if="visualState === 'paused'" class="engine-hint engine-hint--pill is-warning"><i class="engine-hint__dot" />已暂停</span>
          <span v-else-if="visualState === 'unreachable'" class="engine-hint engine-hint--pill is-error"><i class="engine-hint__dot" />连不上</span>
        </div>
        <AppProgress
          v-if="showProgress" :value="canFill ? completed ?? 0 : 0" :max="canFill ? progressTotal : 1"
          :secondary="0" status="neutral" :label="`${title}进度`" size="xs"
        />
      </div>
    </AppTooltip>

    <div v-else class="engine-empty">
      <div class="engine-line engine-line--empty" :data-state="visualState">
        <span v-if="visualState === 'unconfigured'">还没配</span>
        <span v-else>没拿到</span>
      </div>
      <AppButton v-if="visualState === 'unconfigured'" size="sm" variant="ghost" class="engine-empty-action" @click="emit('configure')">去配 AI</AppButton>
      <AppButton v-else size="sm" variant="ghost" class="engine-empty-action" @click="emit('retry')">重试</AppButton>
    </div>
  </div>
</template>

<style scoped>
.home-engine-card {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
  height: var(--dock-visual-height, 128px);
  padding: 16px;
  overflow: hidden;
  border-radius: 12px;
  background: var(--color-bg-elevated);
  box-shadow: var(--shadow-subtle);
  container: engine / inline-size;
  transition: transform var(--duration-fast) ease, box-shadow var(--duration-fast) ease;
}

.home-engine-card:hover { box-shadow: var(--shadow-medium); transform: translateY(-1px); }

.engine-head {
  position: relative;
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  /* 6px：1920（卡内容宽 180px）三列共存时身份列要留够「打标引擎」59.41px，见 HomeForegroundDock.test.ts 数值守卫 */
  gap: 6px;
  min-width: 0;
  height: 40px;
}
/* 有重试片时格头多一列（头像 / 身份 / 药丸），药丸由流布局对齐到行中线 */
.engine-head:has(.engine-retry) { grid-template-columns: auto minmax(0, 1fr) auto; }
.engine-avatar {
  position: relative;
  display: grid;
  flex: none;
  place-items: center;
  width: 40px;
  height: 40px;
  border-radius: 50%;
  background: var(--color-bg-sunken);
  color: var(--color-text-primary);
}
.engine-avatar-icon { width: 22px; height: 22px; }
.engine-avatar::after {
  position: absolute;
  right: 0;
  bottom: 1px;
  width: 8px;
  height: 8px;
  border: 2px solid var(--color-bg-elevated);
  border-radius: 50%;
  background: var(--color-text-primary);
  content: '';
}
.home-engine-card[data-state='running'] .engine-avatar::after { animation: engine-breathe calc(var(--duration-skeleton) + var(--duration-slow)) ease-in-out infinite; }
.home-engine-card[data-state='paused'] .engine-avatar::after { background: var(--color-warning); }
.home-engine-card[data-state='unreachable'] .engine-avatar::after { background: var(--color-error); }
.home-engine-card[data-state='unconfigured'] .engine-avatar::after,
.home-engine-card[data-state='missing'] .engine-avatar::after { background: var(--color-text-muted); }

.engine-identity { min-width: 0; }
.engine-name {
  margin: 0;
  overflow: hidden;
  color: var(--color-text-primary);
  font-size: 15px;
  font-weight: 650;
  line-height: 20px;
  letter-spacing: -0.01em;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.engine-model {
  overflow: hidden;
  color: var(--color-text-secondary);
  font-size: 12px;
  line-height: 16px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 重试片：格头右端（卡片右上角）流内成员，24px 高；底 / 阴影 / 描边走 token */
.engine-retry {
  gap: 3px;
  height: 24px;
  min-height: 24px;
  /* 4px 是下限（再窄文字就贴边了）：1920 卡内容宽 180px 时身份列 ≈66.6px，够放「打标引擎」59.41px */
  padding: 0 4px;
  border-radius: 999px;
  background: var(--color-bg-elevated);
  box-shadow: var(--shadow-subtle), 0 0 0 1px var(--color-border-subtle);
  color: var(--color-text-secondary);
  font-size: 12px;
}
.engine-retry:hover { background: var(--color-bg-elevated); color: var(--color-text-primary); }
/* 窄卡（内容宽 <173px：1440 两卡 120px）只留「N ⟳」并让出头像——卡名必须完整，1920（180px）与更宽显示「失败 N ⟳」 */
@container engine (max-width: 172px) {
  .engine-retry__word { display: none; }
  .engine-head:has(> .engine-retry) .engine-avatar { display: none; }
  .engine-head:has(.engine-retry) { grid-template-columns: minmax(0, 1fr) auto; }
}
/* 三位数即使宽卡也收紧药丸，把空间先留给卡名；aria-label 仍保留全称与完整失败数 */
.engine-retry.is-compact .engine-retry__word { display: none; }
.engine-failed { color: var(--color-error-text); font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-weight: 600; font-variant-numeric: tabular-nums; }

.engine-body { display: flex; flex: 1; flex-direction: column; gap: 3px; min-width: 0; }
.engine-counts {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 6px;
  min-height: 18px;
  color: var(--color-text-secondary);
  font-size: 12px;
  line-height: 18px;
  white-space: nowrap;
  /* 装饰层不吃指针：浮层由 .engine-body 自身承接 */
  pointer-events: none;
}
.engine-counts strong {
  color: var(--color-text-primary);
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 14px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.engine-queued strong { font-size: 14px; }
.engine-completed strong { color: var(--color-text-secondary); font-size: 12px; }

.engine-line {
  position: relative;
  height: 24px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--color-bg-sunken);
  box-shadow: inset 0 1px 2px color-mix(in srgb, var(--color-bg-overlay) 12%, transparent);
  mask-image: linear-gradient(to right, var(--color-text-primary) 70%, transparent);
  /* 装饰层不吃指针（R-36 回归：曾因它压住重试片而点不动） */
  pointer-events: none;
}

/* 装饰层不吃指针：浮层由 .engine-body 自身承接（hover 浮层挂在它身上） */
.engine-flow { display: flex; width: max-content; height: 100%; pointer-events: none; }
.engine-flow.is-flowing {
  animation: engine-flow calc(var(--duration-skeleton) + var(--duration-slow) / 2) linear infinite;
}
.engine-flow__group { display: flex; flex: none; align-items: center; gap: 8px; height: 100%; padding-inline-end: 8px; }
.engine-mat { flex: none; background: color-mix(in srgb, var(--color-text-primary) 22%, var(--color-bg-base)); }
.engine-mat--tag { width: 12px; height: 8px; border-radius: 3px; }
.engine-mat--vector { width: 5px; height: 5px; border-radius: 50%; }
.engine-mat--cluster { display: inline-flex; align-items: center; gap: 2px; }
.engine-mat--cluster i { width: 5px; height: 5px; border-radius: 50%; background: color-mix(in srgb, var(--color-text-primary) 22%, var(--color-bg-base)); }
.engine-line[data-state='unreachable'] .engine-flow { opacity: .35; }

.engine-hint {
  position: absolute;
  top: 50%;
  left: 50%;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 1px 4px;
  color: var(--color-text-secondary);
  font-size: 12px;
  font-weight: 500;
  line-height: 16px;
  white-space: nowrap;
  transform: translate(-50%, -50%);
  /* 装饰层不吃指针：浮层由 .engine-body 自身承接 */
  pointer-events: none;
}
.engine-hint__dot { width: 7px; height: 7px; border-radius: 50%; background: var(--color-text-muted); }
.engine-hint--pill { padding: 2px 8px; border-radius: 999px; background: var(--color-bg-elevated); box-shadow: var(--shadow-subtle); }
.engine-hint--pill.is-error { color: var(--color-error-text); }
.engine-hint--pill.is-error .engine-hint__dot { background: var(--color-error); }
.engine-hint--pill.is-warning { color: var(--color-warning-text); }
.engine-hint--pill.is-warning .engine-hint__dot { background: var(--color-warning); }

.engine-body :deep(.app-progress__track) {
  --progress-accent: var(--color-text-primary);
  height: 3px;
  background: var(--color-bg-sunken);
}
.engine-body :deep(.app-progress__completed) { border-radius: inherit; }

.engine-empty { display: flex; flex: 1; flex-direction: column; justify-content: center; gap: 6px; }
.engine-line--empty {
  display: grid;
  place-items: center;
  border: 1px dashed var(--color-border-medium);
  background: transparent;
  box-shadow: none;
  color: var(--color-text-secondary);
  font-size: 12px;
  mask-image: none;
}
.engine-empty-action { align-self: flex-end; min-height: 20px; padding: 0 4px; font-size: 12px; }

@keyframes engine-breathe {
  0%, 100% { opacity: .58; transform: scale(.86); }
  50% { opacity: 1; transform: scale(1.08); }
}

@keyframes engine-flow {
  from { transform: translateX(0); }
  to { transform: translateX(-50%); }
}

@media (prefers-reduced-motion: reduce) {
  .home-engine-card,
  .engine-flow.is-flowing,
  .home-engine-card[data-state='running'] .engine-avatar::after { animation: none; transition: none; }
}
</style>

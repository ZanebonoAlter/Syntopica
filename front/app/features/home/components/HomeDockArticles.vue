<script setup lang="ts">
import { computed, ref } from 'vue'
import { useResizeObserver } from '@vueuse/core'
import { Icon } from '@iconify/vue'
import type { HomeFeedItem, HomeMapSnapshot } from '~/api'
import AppTooltip from '~/components/common/AppTooltip.vue'
import FeedIcon from '~/components/feed/FeedIcon.vue'
import AppButton from '~/components/ui/AppButton.vue'
import { FEED_ERROR_ATTENTION_RATIO, SETTINGS_PATH_FEEDS } from '../composables/deriveHomeMap'
import { timeLabel } from './homeStationSummary'

const props = withDefaults(defineProps<{ snapshot: HomeMapSnapshot; failed?: boolean }>(), { failed: false })
const emit = defineEmits<{ navigate: [path: string]; 'open-reading': [{ feedId: string }] }>()
const grid = ref<HTMLElement | null>(null)
const width = ref(216)
useResizeObserver(grid, ([entry]) => {
  if (entry?.contentRect.width) width.value = entry.contentRect.width
})

// 后端对取不到 favicon 的源写 `icon: "mdi:rss"` + `icon_source: "fallback"`：那不是真图标，要排到末尾并变淡。
const hasIcon = (feed: HomeFeedItem) => Boolean(feed.icon) && feed.iconSource !== 'fallback' && !feed.icon?.startsWith('mdi:')
const feeds = computed(() => (props.snapshot.feeds?.items ?? [])
  .toSorted((a, b) => Number(hasIcon(b)) - Number(hasIcon(a))))
const normalFeeds = computed(() => feeds.value.filter(feed => feed.refreshStatus !== 'error'))
const errorFeeds = computed(() => feeds.value.filter(feed => feed.refreshStatus === 'error'))
const columns = computed(() => Math.max(1, Math.floor((width.value + 6) / 38)))
const capacity = computed(() => columns.value * (errorFeeds.value.length ? 2 : 3))
const visible = computed(() => normalFeeds.value.slice(0, capacity.value))
const overflow = computed(() => normalFeeds.value.length - visible.value.length)
const ingest = computed(() => new Map(props.snapshot.ingestStats?.feeds.map(row => [row.feedId, row.count])))
const states = { idle: '待刷新', refreshing: '刷新中', success: '已刷新', error: '刷新报错' } as const

// 状态行按阶段态着色：过半琥珀（关注）、全错墨红（卡住）、不足半数次级墨（脚注不亮灯）。
const errorTone = computed(() => {
  const { errors, total } = props.snapshot.feeds ?? { errors: 0, total: 0 }
  return total > 0 && errors >= total ? 'halted' : total > 0 && errors >= total * FEED_ERROR_ATTENTION_RATIO ? 'attention' : 'note'
})

function detail(feed: HomeFeedItem) {
  const count = ingest.value.get(feed.id)
  const last = timeLabel(feed.lastRefreshAt)
  return [feed.title, feed.refreshStatus && states[feed.refreshStatus], last && `最近刷新 ${last}`,
    feed.refreshStatus === 'error' && feed.refreshError && `最近一跑报错：${feed.refreshError}`,
    count != null && `近 24 小时入库 ${count} 篇`]
    .filter(Boolean).join('\n')
}
</script>

<template>
  <div v-if="snapshot.feeds?.total" class="dock-sources">
    <div
      class="dock-source-visual" role="group"
      :aria-label="`${snapshot.feeds.total} 个源，${snapshot.feeds.errors} 个报错`"
    >
      <div ref="grid" class="dock-source-grid" :class="{ 'is-compact': errorFeeds.length }">
        <AppTooltip v-for="feed in visible" :key="feed.id" :content="detail(feed)" :delay="400" multiline>
          <AppButton
            size="sm" variant="ghost" icon-only
            class="dock-source-tile" :class="{ 'tile--fallback': !hasIcon(feed) }"
            :data-feed="feed.id" :data-status="feed.refreshStatus" :aria-label="feed.title"
            :disabled="failed"
            @click="emit('open-reading', { feedId: feed.id })"
          >
            <FeedIcon :icon="feed.icon" :feed-id="feed.id" :size="28" />
          </AppButton>
        </AppTooltip>
        <span v-if="overflow" class="dock-source-overflow">+{{ overflow }}</span>
      </div>
      <div v-if="errorFeeds.length" class="dock-pending-tray" :aria-label="`待修 ${errorFeeds.length} 个源`">
        <span class="dock-pending-tray__tiles">
          <AppTooltip
            v-for="feed in errorFeeds" :key="feed.id"
            :content="detail(feed)" :delay="400" multiline
          >
            <span
              class="dock-source-tile dock-source-tile--pending" data-status="error"
              :aria-label="feed.title" data-testid="pending-tile-tooltip"
            >
              <FeedIcon :icon="feed.icon" :feed-id="feed.id" :size="28" />
            </span>
          </AppTooltip>
        </span>
        <AppTooltip :content="`${errorFeeds.length} 个源待修 · 悬停图标看单个报错`" :delay="400" multiline>
          <span class="dock-pending-tray__label">待修 {{ errorFeeds.length }}</span>
        </AppTooltip>
      </div>
    </div>
    <AppButton
      v-if="snapshot.feeds.errors" size="sm" variant="ghost" class="dock-source-errors" :data-tone="errorTone"
      @click="emit('navigate', SETTINGS_PATH_FEEDS)"
    >
      <span role="img" :aria-label="`${snapshot.feeds.errors} 个源报错`">{{ snapshot.feeds.errors }} 个源报错</span>
      <Icon icon="mdi:arrow-right" class="size-3.5" aria-hidden="true" />
    </AppButton>
  </div>
</template>

<style scoped>
.dock-sources {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 4px;
  min-height: 0;
}

.dock-source-visual { display: flex; flex-direction: column; gap: 4px; min-height: 0; }

.dock-source-grid {
  position: relative;
  display: grid;
  grid-template-columns: repeat(auto-fill, 32px);
  grid-template-rows: repeat(3, 32px);
  grid-auto-rows: 32px;
  gap: 6px;
  align-content: start;
}

.dock-source-grid.is-compact { grid-template-rows: repeat(2, 32px); }

.dock-source-tile,
.dock-source-overflow {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border: 0;
  border-radius: 8px;
  color: var(--color-text-primary);
}

.dock-source-tile {
  position: relative;
  padding: 0;
  background: color-mix(in srgb, var(--color-text-primary) 4%, var(--glass-card));
  transition: transform var(--duration-fast) ease, box-shadow var(--duration-fast) ease;
}

.dock-source-tile :deep(img),
.dock-source-tile :deep(svg) {
  width: 28px;
  height: 28px;
  object-fit: contain;
  filter: saturate(.85);
}

.dock-source-tile:not(:disabled):hover {
  background: color-mix(in srgb, var(--color-text-primary) 8%, var(--glass-card));
  box-shadow: var(--shadow-subtle);
  transform: translateY(-1px);
}

.dock-source-tile:not(:disabled):hover :deep(img),
.dock-source-tile:not(:disabled):hover :deep(svg) { filter: saturate(1); }

/* 读取失败期间旧快照保留但不可点：点下去只会再撞一次失败的首屏端点（D7）。 */
.dock-source-tile:disabled {
  cursor: default;
  opacity: .5;
  transform: none;
  box-shadow: none;
}

.tile--fallback :deep(svg) { opacity: .4; }

.dock-source-tile[data-status='refreshing']::after {
  position: absolute;
  inset: 0;
  border-radius: inherit;
  background: linear-gradient(90deg, transparent, color-mix(in srgb, var(--color-panel-skeleton) 70%, transparent), transparent);
  content: '';
  opacity: 1;
  animation: dock-source-sweep calc(var(--duration-skeleton) * .8) ease-out forwards;
}

.dock-source-overflow {
  position: absolute;
  right: -2px;
  bottom: -2px;
  border-radius: 8px;
  background: var(--glass-card);
  box-shadow: var(--shadow-subtle);
  color: var(--color-text-secondary);
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.dock-pending-tray {
  position: relative;
  display: flex;
  align-items: center;
  gap: 4px;
  box-sizing: border-box;
  height: 32px;
  padding: 2px 6px;
  overflow: hidden;
  border-radius: 8px;
  background: var(--color-panel-sunken);
  box-shadow: inset 0 1px 2px color-mix(in srgb, var(--color-bg-overlay) 10%, transparent);
}

.dock-pending-tray__tiles {
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  gap: 4px;
  min-width: 0;
  overflow: hidden;
}

.dock-source-tile--pending {
  flex: none;
  width: 28px;
  height: 28px;
  background: transparent;
}

.dock-source-tile--pending :deep(img),
.dock-source-tile--pending :deep(svg) { width: 20px;
  height: 20px;
  filter: saturate(.4);
}

.dock-source-tile--pending::after {
  position: absolute;
  top: 1px;
  right: 1px;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--color-error);
  content: '';
}

.dock-pending-tray__label {
  flex: none;
  margin-inline-start: auto;
  color: var(--color-text-secondary);
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.dock-source-errors {
  align-self: flex-start;
  min-height: 16px;
  padding: 0;
  color: var(--color-text-secondary);
  font-size: 12px;
  line-height: 16px;
  white-space: nowrap;
}

.dock-source-errors[data-tone='attention'] { color: var(--color-warning-text); }
.dock-source-errors[data-tone='halted'] { color: var(--color-error-text); }

@keyframes dock-source-sweep {
  0% { opacity: 0; transform: translateX(-120%); }
  35% { opacity: .7; }
  100% { opacity: 0; transform: translateX(120%); }
}

@media (prefers-reduced-motion: reduce) {
  .dock-source-tile[data-status='refreshing']::after { animation: none; display: none; }
  .dock-source-tile { transition: none; }
}
</style>

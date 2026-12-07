<script setup lang="ts">
import { computed } from 'vue'
import type { HomeMapSnapshot } from '~/api'
import AppButton from '~/components/ui/AppButton.vue'
import AppSkeleton from '~/components/ui/AppSkeleton.vue'
import type { StageNote, StationAlert } from '../composables/deriveHomeMap'
import { formatClock } from '../scene/clock'
import HomeDotMatrix from './HomeDotMatrix.vue'
import { count } from './homeStationSummary'

const props = defineProps<{
  snapshot: HomeMapSnapshot
  loading: boolean
  empty: boolean
  alert?: StationAlert
  notes: StageNote[]
}>()
const emit = defineEmits<{ 'open-reading': []; 'manage-feeds': []; navigate: [path: string] }>()

const clockZone = /(Z|([+-])(\d{2}):?(\d{2}))$/
const refreshTime = computed(() => {
  const { now, autoRefreshScheduler } = props.snapshot
  const startedAt = autoRefreshScheduler?.lastRunStartedAt
  if (!now || !startedAt || !clockZone.test(startedAt)) return null
  const zone = now.match(clockZone)
  const start = Date.parse(startedAt)
  if (!zone || !Number.isFinite(start) || !Number.isFinite(Date.parse(now))) return null

  // 运行记录可能用 UTC；按 poll 的服务器偏移投回当地时刻，不使用浏览器时区。
  const [, offset, sign, h, m] = zone
  const offsetMinutes = offset === 'Z' ? 0 : (sign === '-' ? -1 : 1) * (Number(h) * 60 + Number(m))
  const local = new Date(start + offsetMinutes * 60_000)
  return formatClock(local.getUTCHours() + local.getUTCMinutes() / 60, 'live')
})
const normalSources = computed(() => {
  const feeds = props.snapshot.feeds
  return feeds ? feeds.total - feeds.errors : null
})
const halt = computed(() => props.alert?.level === 'halted' ? props.alert : undefined)
</script>

<template>
  <p class="dock-verdict">{{ loading ? '' : empty ? '还没有订阅源' : alert?.message }}</p>
  <div class="dock-visual dock-visual-split">
    <AppSkeleton v-if="loading" variant="rect" height="100%" aria-hidden="true" />
    <template v-else-if="!empty">
      <div v-if="snapshot.ingestStats">
        <div class="dock-big-number">{{ count(snapshot.ingestStats.total) }}</div>
        <div class="dock-visual-label">篇 · 近 24 小时入库</div>
      </div>
      <HomeDotMatrix
        v-if="snapshot.feeds && normalSources !== null" :total="snapshot.feeds.total"
        :filled="normalSources" :alert="snapshot.feeds.errors" variant="sources"
        :label="`${count(normalSources)} 个源正常，${count(snapshot.feeds.errors)} 个源报错`"
        :caption="`${count(normalSources)} / ${count(snapshot.feeds.total)} 源正常`"
      />
    </template>
  </div>
  <div class="dock-meta">
    <template v-if="!loading && !empty">
      <span v-if="refreshTime" class="meta-secondary meta-refresh"><span class="meta-refresh-prefix">自动</span>刷新 {{ refreshTime }}</span>
      <AppButton
        v-for="note in notes" :key="note.kind" class="meta-link" size="sm" variant="ghost"
        @click="note.actionPath && emit('navigate', note.actionPath)"
      >
        {{ note.message }}{{ note.kind === 'feed_errors_minor' ? ' →' : '' }}
      </AppButton>
    </template>
  </div>
  <div class="dock-stage-action">
    <template v-if="!loading">
      <AppButton v-if="empty" class="dock-secondary" size="sm" variant="ghost" @click="emit('manage-feeds')">
        去添加订阅源
      </AppButton>
      <AppButton v-else-if="halt" class="dock-secondary" size="sm" variant="ghost" @click="emit('navigate', halt.actionPath)">
        {{ halt.action === 'view_schedulers' ? '看调度器' : '看信源' }}
      </AppButton>
      <AppButton v-else class="dock-secondary" size="sm" variant="ghost" @click="emit('open-reading')">
        读文章<span v-if="snapshot.articles" class="dock-action-sub">· 未读 {{ count(snapshot.articles.unread) }}</span>
      </AppButton>
    </template>
  </div>
</template>

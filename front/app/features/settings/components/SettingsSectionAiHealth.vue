<script setup lang="ts">
import { Icon } from '@iconify/vue'
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useAIAdminApi } from '~/api'
import type { AICallLogSuccessMode } from '~/api/aiAdmin'
import type { AIHealthSnapshot } from '~/types'
import AppSectionHeader from '~/components/ui/AppSectionHeader.vue'
import AppButton from '~/components/ui/AppButton.vue'
import AppSelect from '~/components/ui/AppSelect.vue'
import AppSkeleton from '~/components/ui/AppSkeleton.vue'
import DegradationPanel from './DegradationPanel.vue'
import { useHealthReprobe } from '~/composables/useHealthReprobe'
import { useNotify } from '~/composables/useNotify'

const router = useRouter()
const notify = useNotify()

const loading = ref(false)
const error = ref<string | null>(null)
const snapshot = ref<AIHealthSnapshot | null>(null)
const { reprobing, reprobeHealth } = useHealthReprobe()

const capabilityLabels: Record<string, string> = {
  summary: '文章总结',
  topic_tagging: '主题提取',
  digest_polish: '日报润色',
  embedding: '向量嵌入',
  feed_discovery: '订阅源发现',
}

function capabilityLabel(capability: string): string {
  return capabilityLabels[capability] || capability
}

function formatTime(iso: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString()
}

async function loadHealth() {
  loading.value = true
  error.value = null
  try {
    const res = await useAIAdminApi().getHealth()
    if (!res.success || !res.data) throw new Error(res.error || '加载 AI 健康状态失败')
    snapshot.value = res.data
  } catch (err) {
    error.value = err instanceof Error ? err.message : '加载 AI 健康状态失败'
  } finally {
    loading.value = false
  }
}

async function handleReprobe() {
  error.value = null
  const snap = await reprobeHealth()
  if (snap) {
    snapshot.value = snap
  }
}

/** 调用日志记录模式（ai-logging「成功调用记录模式开关」）：改选即保存，失败回滚到改选前的值 */
const LOG_MODE_OPTIONS: { label: string, value: AICallLogSuccessMode }[] = [
  { label: '仅失败与降级', value: 'off' },
  { label: '抽样记录成功（1/10）', value: 'sampled' },
  { label: '全部记录', value: 'all' },
]

const LOG_MODE_LABELS: Record<AICallLogSuccessMode, string> = {
  off: '仅失败与降级',
  sampled: '抽样记录成功',
  all: '全部记录',
}

const logMode = ref<AICallLogSuccessMode | null>(null)
const logModeLoading = ref(true)
const logModeSaving = ref(false)
const logModeLoadError = ref<string | null>(null)

function normalizeLogMode(raw: unknown): AICallLogSuccessMode | null {
  return raw === 'off' || raw === 'sampled' || raw === 'all' ? raw : null
}

async function loadLogMode() {
  logModeLoading.value = true
  logModeLoadError.value = null
  try {
    const res = await useAIAdminApi().getSettings()
    if (!res.success || !res.data) throw new Error(res.error || '读取调用日志记录模式失败')
    // 旧后端不带该字段时按后端默认值 off 处理，不报读取失败
    logMode.value = normalizeLogMode(res.data.ai_call_log_success_mode) ?? 'off'
  } catch (err) {
    logMode.value = null
    logModeLoadError.value = err instanceof Error ? err.message : '读取调用日志记录模式失败'
  } finally {
    logModeLoading.value = false
  }
}

function rollbackLogMode(prev: AICallLogSuccessMode, detail: string) {
  logMode.value = prev
  notify.error(detail || `保存失败，已恢复为 ${LOG_MODE_LABELS[prev]}`)
}

async function pickLogMode(next: string) {
  const prev = logMode.value
  const nextMode = normalizeLogMode(next)
  if (!prev || !nextMode || nextMode === prev || logModeSaving.value) return
  logMode.value = nextMode
  logModeSaving.value = true
  try {
    const res = await useAIAdminApi().saveSettings({ ai_call_log_success_mode: nextMode })
    if (!res.success) {
      rollbackLogMode(prev, res.error || '')
    }
  } catch (err) {
    rollbackLogMode(prev, err instanceof Error ? err.message : '')
  } finally {
    logModeSaving.value = false
  }
}

onMounted(() => {
  void loadHealth()
  void loadLogMode()
})

/** 降级事件「定位」：跳能力路由 section；路由页把 focus_capability 当选中能力处理 */
function locateCapability(capability: string) {
  void router.push({ query: { section: 'capability-routes', focus_capability: capability } })
}
</script>

<template>
  <div class="space-y-4">
    <div class="health-card">
    <div class="health-card__header">
      <AppSectionHeader title="AI 健康状态" description="后端启动时探测各能力路由主模型的可达性" icon-name="mdi:heart-pulse" />
      <div class="flex items-center gap-2.5">
        <AppButton variant="ghost" size="sm" :loading="reprobing" @click="handleReprobe">重新检测</AppButton>
        <span v-if="snapshot" class="health-badge" :class="snapshot.healthy ? 'health-badge--ok' : 'health-badge--down'">
          <Icon :icon="snapshot.healthy ? 'mdi:check-circle' : 'mdi:alert-circle'" width="13" height="13" />
          {{ snapshot.healthy ? '健康' : '未就绪' }}
        </span>
      </div>
    </div>

    <div class="health-card__body">
      <div v-if="loading && !snapshot" class="py-8 flex justify-center">
        <Icon icon="mdi:loading" width="28" height="28" class="animate-spin" style="color: var(--color-text-muted)" />
      </div>

      <template v-else-if="snapshot">
        <p class="health-checked-at">
          上次检测：{{ snapshot.checked_at ? formatTime(snapshot.checked_at) : '检测中…（后端启动后首次检测完成前，分析任务不会运行）' }}
        </p>

        <div v-if="snapshot.routes.length === 0" class="health-empty">
          暂无路由健康数据（没有启用且绑定了模型的路由）
        </div>

        <table v-else class="health-table">
          <thead>
            <tr>
              <th>路由</th>
              <th>能力</th>
              <th>主模型</th>
              <th>供应商</th>
              <th>类型</th>
              <th>可达</th>
              <th>后端拉起</th>
              <th>上次检测</th>
              <th>错误</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="route in snapshot.routes" :key="route.route_name">
              <td class="health-table__name">{{ route.route_name }}</td>
              <td>{{ capabilityLabel(route.capability) }}</td>
              <td class="health-table__name">{{ route.primary_model }}</td>
              <td>{{ route.vendor }}</td>
              <td>{{ route.model_kind }}</td>
              <td>
                <span class="health-dot" :class="route.reachable ? 'health-dot--ok' : 'health-dot--down'">
                  {{ route.reachable ? '通' : '断' }}
                </span>
              </td>
              <td>
                <span v-if="route.launched_by_backend" class="health-launched">已拉起</span>
                <span v-else style="color: var(--color-text-muted)">—</span>
              </td>
              <td>{{ formatTime(route.last_checked) }}</td>
              <td class="health-table__error" :title="route.error">{{ route.error || '—' }}</td>
            </tr>
          </tbody>
        </table>

        <p class="health-note">健康快照由启动探测刷新；未就绪时后端每 60 秒自动重试，也可点「重新检测」立即重探。</p>
      </template>

      <div v-if="error" class="rounded-lg px-4 py-2.5 text-xs flex items-center gap-2" style="background: var(--color-error-bg, rgba(196, 47, 60, 0.1)); border: 1px solid var(--color-error-border, rgba(196, 47, 60, 0.25)); color: var(--color-error)">
        <Icon icon="mdi:alert-circle" width="14" height="14" /> {{ error }}
        <AppButton variant="ghost" size="sm" class="ml-auto" @click="loadHealth">重试</AppButton>
      </div>
    </div>
  </div>

  <!-- 降级观测块（ai-route-observability）：只读，位于健康快照下方 -->
  <DegradationPanel @locate="locateCapability" />

  <!-- 调用日志记录（ai-logging 成功调用记录模式开关）：改选即保存，位于降级观测块下方 -->
  <div class="log-mode-card">
    <AppSectionHeader
      title="调用日志记录"
      description="只影响日志明细（失败与降级始终记录），不影响统计数字。"
      icon-name="mdi:text-box"
    />
    <div class="log-mode-row">
      <div class="log-mode-field" :class="{ 'log-mode-field--loading': logModeLoading }">
        <div class="log-mode-field__control">
          <AppSelect
            :model-value="logMode"
            :items="LOG_MODE_OPTIONS"
            :disabled="logModeLoading || logModeSaving || !logMode"
            aria-label="调用日志记录模式"
            data-testid="ai-call-log-mode"
            @update:model-value="pickLogMode"
          />
        </div>
        <!-- 首载占位：与下拉同形，未返回前不闪默认值 -->
        <AppSkeleton
          v-if="logModeLoading"
          class="log-mode-field__skeleton"
          variant="text"
          :height="34"
          data-testid="ai-call-log-mode-skeleton"
        />
      </div>
      <div v-if="logModeLoadError" class="log-mode-load-error" role="alert">
        <span>{{ logModeLoadError }}</span>
        <AppButton variant="ghost" size="sm" @click="loadLogMode">重试</AppButton>
      </div>
    </div>
  </div>
  </div>
</template>

<style scoped>
.log-mode-card {
  border-radius: 12px;
  border: 1px solid var(--color-border-subtle);
  background: var(--color-bg-elevated);
  padding: 14px 20px 16px;
}

.log-mode-card :deep(.app-section-header) {
  margin-bottom: 10px;
}

.log-mode-row {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.log-mode-field {
  position: relative;
  width: 220px;
  max-width: 100%;
  flex: none;
}

/* 首载时下拉留在 DOM 里但禁用 + 视觉隐藏，由同形骨架屏占位 */
.log-mode-field--loading .log-mode-field__control {
  visibility: hidden;
}

.log-mode-field__skeleton {
  position: absolute;
  inset: 0;
}

.log-mode-load-error {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: var(--color-error);
}

.health-card {
  border-radius: 12px;
  border: 1px solid var(--color-border-subtle);
  background: var(--color-bg-elevated);
  overflow: hidden;
}

.health-card__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 20px;
  border-bottom: 1px solid var(--color-border-subtle);
}

.health-card__header :deep(.app-section-header) {
  margin-bottom: 0;
}

.health-card__body {
  padding: 20px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.health-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  font-weight: 500;
  padding: 3px 10px;
  border-radius: 9999px;
  flex-shrink: 0;
}

.health-badge--ok {
  background: rgba(61, 138, 74, 0.12);
  color: var(--color-success);
}

.health-badge--down {
  background: var(--color-error-bg, rgba(196, 47, 60, 0.1));
  color: var(--color-error);
}

.health-checked-at {
  font-size: 12px;
  color: var(--color-text-muted);
  margin: 0;
}

.health-empty {
  text-align: center;
  padding: 24px 0;
  font-size: 12px;
  color: var(--color-text-muted);
}

.health-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
}

.health-table th {
  text-align: left;
  font-weight: 500;
  color: var(--color-text-muted);
  padding: 6px 8px;
  border-bottom: 1px solid var(--color-border-subtle);
  white-space: nowrap;
}

.health-table td {
  padding: 8px;
  border-bottom: 1px solid var(--color-border-subtle);
  color: var(--color-text-secondary);
}

.health-table tr:last-child td {
  border-bottom: none;
}

.health-table__name {
  font-weight: 500;
  color: var(--color-text-primary);
}

.health-table__error {
  max-width: 220px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--color-text-muted);
}

.health-dot {
  display: inline-block;
  padding: 2px 8px;
  border-radius: 9999px;
  font-size: 11px;
  font-weight: 500;
}

.health-dot--ok {
  background: rgba(61, 138, 74, 0.12);
  color: var(--color-success);
}

.health-dot--down {
  background: var(--color-error-bg, rgba(196, 47, 60, 0.1));
  color: var(--color-error);
}

.health-launched {
  display: inline-block;
  padding: 2px 8px;
  border-radius: 9999px;
  font-size: 11px;
  font-weight: 500;
  background: var(--color-accent-subtle);
  color: var(--color-accent);
}

.health-note {
  font-size: 11px;
  color: var(--color-text-muted);
  margin: 0;
}
</style>

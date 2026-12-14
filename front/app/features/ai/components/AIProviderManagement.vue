<script setup lang="ts">
/**
 * 「AI 模型」section（ai-provider-model-overhaul 4.2 交付 4：供应商与模型管理）。
 * AppSectionHeader + VendorCard 列表 + 两段式 VendorDialog；数据源为
 * useAIVendors / useAIModels / useAIRoutes 三件套（父层单实例，卡片经 props 下发）。
 * 文件名与 section key（ai-providers）保持不变——ui-design「导航零变化」。
 */
import { Icon } from '@iconify/vue'
import { computed, onMounted, ref } from 'vue'
import { useAIAdminApi } from '~/api'
import AppToggle from '~/components/ui/AppToggle.vue'
import EmbeddingDimension from './EmbeddingDimension.vue'
import AppButton from '~/components/ui/AppButton.vue'
import AppSectionHeader from '~/components/ui/AppSectionHeader.vue'
import { useNotify } from '~/composables/useNotify'
import { useAIModels } from '../composables/useAIModels'
import { useAIRoutes } from '../composables/useAIRoutes'
import { useAIVendors } from '../composables/useAIVendors'
import type { AIModel, AIModelUpdateRequest, AIVendor, AIVendorUpsertRequest, VendorModelsRefreshResult } from '~/types'
import VendorCard from './VendorCard.vue'
import VendorDialog from './VendorDialog.vue'

const notify = useNotify()

const vendorsCtx = useAIVendors()
const modelsCtx = useAIModels()
const routesCtx = useAIRoutes()

const vendors = vendorsCtx.vendors
const vendorsLoading = vendorsCtx.loading
const vendorsError = vendorsCtx.error
const models = modelsCtx.models
const modelsLoading = modelsCtx.loading
const modelsError = modelsCtx.error

const loading = computed(() => vendorsLoading.value || modelsLoading.value)
const listError = computed(() => vendorsError.value || modelsError.value)

/** vendor_id → 模型行 */
const modelsByVendor = computed(() => {
  const map = new Map<number, AIModel[]>()
  for (const m of models.value) {
    const list = map.get(m.vendor_id)
    if (list) list.push(m)
    else map.set(m.vendor_id, [m])
  }
  return map
})

function modelsOf(vendorId: number): AIModel[] {
  return modelsByVendor.value.get(vendorId) ?? []
}

/** vendor_id → 真实绑定条数（跨能力 route_models 全量统计；删除确认文案口径，区别于去重能力数） */
function bindingsCountOf(vendorId: number): number {
  let count = 0
  for (const r of routesCtx.routes.value) {
    for (const b of r.route_models) {
      if (b.vendor.id === vendorId) count += 1
    }
  }
  return count
}

// ---- 展开态 ----
const expandedIds = ref<number[]>([])

function toggleExpand(id: number) {
  expandedIds.value = expandedIds.value.includes(id)
    ? expandedIds.value.filter(x => x !== id)
    : [...expandedIds.value, id]
}

// ---- 刷新模型列表（loading 锁 + diff toast；失败保留旧清单） ----
const refreshingId = ref<number | null>(null)
const refreshDiffs = ref<Record<number, VendorModelsRefreshResult>>({})

async function onRefresh(vendor: AIVendor) {
  if (refreshingId.value !== null) return
  refreshingId.value = vendor.id
  try {
    const diff = await vendorsCtx.refreshModels(vendor.id)
    if (!diff) {
      // 刷新失败：库内清单保持刷新前状态（旧清单不动），仅 toast 错误
      notify.error(vendorsCtx.error.value || '刷新模型列表失败')
      return
    }
    await modelsCtx.fetchModels()
    refreshDiffs.value = { ...refreshDiffs.value, [vendor.id]: diff }
    notify.success(`刷新完成：新增 ${diff.added.length} 个 · stale ${diff.stale.length} 个`)
  } finally {
    refreshingId.value = null
  }
}

// ---- 新增/编辑弹窗 ----
const dialogOpen = ref(false)
const dialogVendor = ref<AIVendor | null>(null)
const dialogVendorId = ref<number | null>(null)
const saveStatus = ref<'idle' | 'saving' | 'saved' | 'error'>('idle')
const saveError = ref('')
const saveNote = ref('')

function resetSaveFeedback() {
  if (saveStatus.value === 'saving') return
  saveStatus.value = 'idle'
  saveError.value = ''
  saveNote.value = ''
}

function openCreate() {
  dialogVendor.value = null
  dialogVendorId.value = null
  resetSaveFeedback()
  dialogOpen.value = true
}

function openEdit(vendor: AIVendor) {
  dialogVendor.value = vendor
  dialogVendorId.value = vendor.id
  resetSaveFeedback()
  dialogOpen.value = true
}

function showSaveError(fallback: string) {
  saveError.value = vendorsError.value || fallback
  vendorsError.value = null
  saveStatus.value = 'error'
}

async function onSave(payload: AIVendorUpsertRequest) {
  if (saveStatus.value === 'saving') return
  resetSaveFeedback()
  saveStatus.value = 'saving'
  const vendorId = dialogVendorId.value
  const fallback = vendorId === null ? '新增供应商失败' : '更新供应商失败'
  if (vendorId === null) {
    const result = await vendorsCtx.createVendor(payload)
    if (!result) {
      showSaveError(fallback)
      return
    }
    dialogVendorId.value = result.id
    dialogVendor.value = vendors.value.find(vendor => vendor.id === result.id) ?? null
    expandedIds.value = [...expandedIds.value, result.id]
    saveNote.value = result.models_refreshed
      ? `拉取到 ${result.added ?? 0} 个模型`
      : `清单拉取失败：${result.refresh_error ?? '未知错误'}`
  } else if (!await vendorsCtx.updateVendor(vendorId, payload)) {
    showSaveError(fallback)
    return
  }
  saveStatus.value = 'saved'
  void modelsCtx.fetchModels()
}

// ---- 删除（级联确认在 VendorCard 内；这里执行删除 + 路由链重载） ----
async function onDelete(vendor: AIVendor) {
  const result = await vendorsCtx.removeVendor(vendor.id)
  if (!result) {
    notify.error(vendorsCtx.error.value || '删除供应商失败')
    return
  }
  notify.success(`已删除 ${result.deleted_models} 个模型、解除 ${result.detached_bindings} 条绑定`)
  expandedIds.value = expandedIds.value.filter(id => id !== vendor.id)
  const diffs = { ...refreshDiffs.value }
  delete diffs[vendor.id]
  refreshDiffs.value = diffs
  // 模型缓存与能力路由链同步（后端已级联解绑）
  await Promise.all([modelsCtx.fetchModels(), routesCtx.fetchRoutes()])
}

// ---- 清单行配置 ----
async function onUpdateModel(model: AIModel, patch: AIModelUpdateRequest) {
  const ok = await modelsCtx.updateModel(model.id, patch)
  if (!ok) notify.error(modelsCtx.error.value || '更新模型失败')
}

function reload() {
  vendorsCtx.fetchVendors()
  modelsCtx.fetchModels()
  // 删除级联确认的 M 计数（bindingsCountOf）读 routes 绑定数据：挂载/重载时
  // 一并拉取（e2e ⑥ 发现缺此拉取导致确认弹窗恒显示 0）。
  routesCtx.fetchRoutes()
}

const autoStart = ref<boolean | null>(null)
const autoStartError = ref<string | null>(null)
const saving = ref(false)

async function loadAutoStart() {
  autoStartError.value = null
  try {
    const res = await useAIAdminApi().getHealth()
    if (!res.success || !res.data) throw new Error(res.error || '读取自动拉起设置失败')
    autoStart.value = res.data.auto_start_models
  } catch (err) {
    autoStartError.value = err instanceof Error ? err.message : '读取自动拉起设置失败'
  }
}

async function toggleAutoStart(value: boolean) {
  if (saving.value || autoStart.value === null) return
  saving.value = true
  autoStartError.value = null
  const previous = autoStart.value
  autoStart.value = value
  try {
    const res = await useAIAdminApi().setAutoStartModels(value)
    if (!res.success || !res.data) throw new Error(res.error || '保存失败')
    autoStart.value = res.data.enabled
  } catch (err) {
    autoStart.value = previous
    autoStartError.value = err instanceof Error ? err.message : '保存失败'
  } finally {
    saving.value = false
  }
}

onMounted(() => {
  void loadAutoStart()
  reload()
})
</script>

<template>
  <div class="space-y-4">
    <div class="flex items-start justify-between gap-3 flex-wrap">
      <AppSectionHeader
        title="AI 模型"
        description="管理 AI 供应商接入与模型清单；卡片上的「承载 N 能力」提示该供应商被多少能力路由依赖"
        icon-name="mdi:brain" />
      <AppButton variant="primary" size="sm" class="shrink-0" @click="openCreate">
        <Icon icon="mdi:plus" width="14" height="14" /> 新增供应商
      </AppButton>
    </div>

    <div class="rounded-xl border border-[var(--color-border-subtle)] p-4">
      <div class="mb-4 flex items-center justify-between gap-3 border-b border-[var(--color-border-subtle)] pb-4">
        <div>
          <p class="text-sm font-medium">自动拉起本地模型</p>
          <p class="mt-1 text-xs text-[var(--color-text-secondary)]">
            后端启动时，若本地模型服务无法连通，会在后台执行已配置的启动命令。请确保命令可信。
          </p>
          <p v-if="autoStartError" role="alert" class="text-xs text-[var(--color-error)]">{{ autoStartError }}</p>
        </div>
        <AppButton v-if="autoStartError && autoStart === null" variant="ghost" size="sm" @click="loadAutoStart">重试</AppButton>
        <AppToggle
          v-else
          aria-label="自动拉起本地模型"
          class="shrink-0"
          :model-value="autoStart ?? false"
          :disabled="autoStart === null || saving"
          @update:model-value="toggleAutoStart"
        />
      </div>
      <EmbeddingDimension />
    </div>

    <!-- loading：卡片骨架行 -->
    <div v-if="loading && vendors.length === 0" class="py-12 flex justify-center">
      <Icon icon="mdi:loading" width="32" height="32" class="animate-spin text-[var(--color-text-secondary)]" />
    </div>

    <!-- error：列表加载失败内联条 + 重试 -->
    <div v-else-if="listError && vendors.length === 0" class="error-bar">
      <Icon icon="mdi:alert-circle" width="14" height="14" class="shrink-0" />
      <span class="min-w-0 flex-1">{{ listError }}</span>
      <AppButton variant="secondary" size="sm" class="retry-btn" @click="reload">重试</AppButton>
    </div>

    <!-- empty：还没有供应商（FB-6：入口唯一在 section 头部右上角，这里只引导） -->
    <div v-else-if="vendors.length === 0" class="empty-state">
      <Icon icon="mdi:brain" width="28" height="28" />
      <p>还没有供应商</p>
      <p class="empty-hint">点击右上角「新增供应商」，启用模型后即可在「能力路由」中绑定</p>
    </div>

    <!-- 供应商卡片列表 -->
    <template v-else>
      <VendorCard
        v-for="v in vendors"
        :key="v.id"
        :vendor="v"
        :models="modelsOf(v.id)"
        :bindings-count="bindingsCountOf(v.id)"
        :expanded="expandedIds.includes(v.id)"
        :refreshing="refreshingId === v.id"
        :refresh-diff="refreshDiffs[v.id] ?? null"
        @toggle="toggleExpand(v.id)"
        @refresh="onRefresh(v)"
        @edit="openEdit(v)"
        @delete="onDelete(v)"
        @update-model="onUpdateModel"
      />
    </template>

    <VendorDialog v-model="dialogOpen" :vendor="dialogVendor" :saved-vendor="dialogVendorId !== null"
      :save-status="saveStatus" :save-error="saveError" :save-note="saveNote"
      @save="onSave" @edit="resetSaveFeedback" />
  </div>
</template>

<style scoped>
.error-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  border-radius: 8px;
  padding: 10px 14px;
  font-size: 13px;
  background: var(--color-error-subtle);
  border: 1px solid var(--color-error);
  color: var(--color-error);
}

.retry-btn {
  font-size: 12px;
  padding: 3px 12px;
  border-radius: 6px;
  border: 1px solid var(--color-error);
  background: transparent;
  color: var(--color-error);
  cursor: pointer;
}
.retry-btn:hover {
  background: var(--color-error-subtle);
}

.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 40px 16px;
  border: 1px dashed var(--color-border-medium);
  border-radius: 12px;
  color: var(--color-text-secondary);
  font-size: 14px;
}
.empty-state p {
  margin: 0;
}
.empty-hint {
  font-size: 12.5px;
  color: var(--color-text-muted);
}
</style>

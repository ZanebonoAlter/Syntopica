<script setup lang="ts">
/**
 * 「AI 模型」section（rework-ai-model-manager-and-nav-badges 3.1/3.3/3.4）：
 * 页头 + 工具条 + 嵌套全高 split 主从分栏——左供应商/模型树、右模型详情（AIModelDetail）。
 * 选中模型由 URL `model=<id>` 承载，非法/缺省回退排序首模型；窄屏列表 ↔ 详情互斥切换。
 */
import { Icon } from '@iconify/vue'
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAIAdminApi } from '~/api'
import AppButton from '~/components/ui/AppButton.vue'
import AppPageShell from '~/components/ui/AppPageShell.vue'
import AppPopover from '~/components/ui/AppPopover.vue'
import AppSectionHeader from '~/components/ui/AppSectionHeader.vue'
import AppSkeleton from '~/components/ui/AppSkeleton.vue'
import AppToggle from '~/components/ui/AppToggle.vue'
import { useConfirm } from '~/composables/useConfirm'
import { useNotify } from '~/composables/useNotify'
import { useAIModels } from '../composables/useAIModels'
import { useAIRoutes } from '../composables/useAIRoutes'
import { useAIVendors } from '../composables/useAIVendors'
import { findVendorPreset } from '../presets'
import AIModelDetail from './AIModelDetail.vue'
import EmbeddingDimension from './EmbeddingDimension.vue'
import VendorDialog from './VendorDialog.vue'
import VendorLogo from './VendorLogo.vue'
import type { AIModel, AIVendor, AIVendorUpsertRequest } from '~/types'

interface VendorMenuItem {
  label: string
  disabled?: boolean
}

const emit = defineEmits<{
  changed: []
}>()

const notify = useNotify()
const { confirm } = useConfirm()
const route = useRoute()
const router = useRouter()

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
const initialLoading = computed(() => loading.value && vendors.value.length === 0)
const showEmptyPage = computed(() => !initialLoading.value && !listError.value && vendors.value.length === 0)

/** vendor_id → 模型行 */
const modelsByVendor = computed(() => {
  const map = new Map<number, AIModel[]>()
  for (const model of models.value) {
    const list = map.get(model.vendor_id)
    if (list) list.push(model)
    else map.set(model.vendor_id, [model])
  }
  return map
})

function modelsOf(vendorId: number): AIModel[] {
  return [...(modelsByVendor.value.get(vendorId) ?? [])].sort((a, b) => a.name.localeCompare(b.name))
}

/** 模型树排序：供应商顺序 → 模型名（非法/缺省 model 参数回退首模型） */
const orderedModels = computed<AIModel[]>(() => {
  const result: AIModel[] = []
  const seen = new Set<number>()
  for (const vendor of vendors.value) {
    for (const model of modelsOf(vendor.id)) {
      result.push(model)
      seen.add(model.id)
    }
  }
  const orphans = models.value.filter(model => !seen.has(model.id))
    .sort((a, b) => a.name.localeCompare(b.name))
  return [...result, ...orphans]
})

const queryModelId = computed<number | null>(() => {
  const raw = route.query.model
  const value = Array.isArray(raw) ? raw[0] : raw
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return null
  const id = Number(value)
  return Number.isFinite(id) ? id : null
})

const selectedModel = computed<AIModel | null>(() => {
  if (queryModelId.value !== null) {
    const found = models.value.find(model => model.id === queryModelId.value)
    if (found) return found
  }
  return orderedModels.value[0] ?? null
})

const mobileView = ref<'list' | 'detail'>(queryModelId.value !== null ? 'detail' : 'list')

// URL 自动改写为目标 id 时不触发窄屏切到详情（默认仍是列表，用户点选才进详情）
const rewrittenModelId = ref<number | null>(null)

watch(queryModelId, (id) => {
  if (id !== null && id !== rewrittenModelId.value) mobileView.value = 'detail'
})

// 非法/缺省 model 回退首模型时把地址栏改写为实际选中 id（仅 AI 模型页；跳其它 section 不回写）
watch([selectedModel, queryModelId], ([model, id]) => {
  if (!model) return
  const section = typeof route.query.section === 'string' ? route.query.section : 'ai-providers'
  if (section !== 'ai-providers' && section !== 'ai-models') return
  if (id === model.id) {
    if (rewrittenModelId.value === id) rewrittenModelId.value = null
    return
  }
  rewrittenModelId.value = model.id
  void router.replace({ query: { ...route.query, section, model: String(model.id) } })
}, { immediate: true })

function vendorOf(model: AIModel): AIVendor | null {
  return vendors.value.find(vendor => vendor.id === model.vendor_id) ?? null
}

function presetLogo(vendor: AIVendor): string | null {
  return findVendorPreset(vendor.preset_id)?.logo ?? null
}

function rowLabel(model: AIModel): string {
  return model.display_name || model.name
}

function enabledCountOf(vendorId: number): number {
  return modelsOf(vendorId).filter(model => model.enabled).length
}

const enabledTotal = computed(() => models.value.filter(model => model.enabled).length)

function selectModel(model: AIModel) {
  mobileView.value = 'detail'
  if (String(queryModelId.value ?? '') === String(model.id)) return
  const section = typeof route.query.section === 'string' ? route.query.section : 'ai-providers'
  void router.replace({ query: { ...route.query, section, model: String(model.id) } })
}

/** vendor_id → 真实绑定条数（跨能力 route_models 全量统计；删除确认文案口径） */
function bindingsCountOf(vendorId: number): number {
  let count = 0
  for (const route of routesCtx.routes.value) {
    for (const binding of route.route_models) {
      if (binding.vendor.id === vendorId) count += 1
    }
  }
  return count
}

// ---- 供应商菜单 ----
const openMenuVendorId = ref<number | null>(null)

function setMenuOpen(vendorId: number, open: boolean) {
  if (open) openMenuVendorId.value = vendorId
  else if (openMenuVendorId.value === vendorId) openMenuVendorId.value = null
}

function vendorMenuItems(vendor: AIVendor): VendorMenuItem[] {
  const refreshing = refreshingId.value !== null
  return [
    { label: '刷新模型列表', disabled: refreshing },
    { label: '测试连接', disabled: refreshing || testingVendorId.value !== null },
    { label: '编辑', disabled: refreshing },
    { label: '删除', disabled: refreshing },
  ]
}

function onVendorMenuSelect(vendor: AIVendor, item: { label?: string }) {
  setMenuOpen(vendor.id, false)
  if (item.label === '刷新模型列表') void onRefresh(vendor)
  else if (item.label === '测试连接') void onTestVendor(vendor)
  else if (item.label === '编辑') openEdit(vendor)
  else if (item.label === '删除') void askDeleteVendor(vendor)
}

// ---- 刷新模型列表（loading 锁 + diff toast；失败保留旧清单） ----
const refreshingId = ref<number | null>(null)

async function onRefresh(vendor: AIVendor) {
  if (refreshingId.value !== null) return
  refreshingId.value = vendor.id
  try {
    const diff = await vendorsCtx.refreshModels(vendor.id)
    if (!diff) {
      notify.error(vendorsCtx.error.value || '刷新模型列表失败')
      return
    }
    await modelsCtx.fetchModels()
    notify.success(`刷新完成：新增 ${diff.added.length} 个 · stale ${diff.stale.length} 个`)
    emit('changed')
  } finally {
    refreshingId.value = null
  }
}

// ---- 测试连接（菜单触发，结果 toast） ----
const testingVendorId = ref<number | null>(null)

async function onTestVendor(vendor: AIVendor) {
  if (testingVendorId.value !== null) return
  testingVendorId.value = vendor.id
  try {
    const message = await vendorsCtx.testConnection(vendor.id)
    if (message === null) {
      notify.error(vendorsCtx.error.value || '连接测试失败')
      return
    }
    notify.success(message)
  } finally {
    testingVendorId.value = null
  }
}

// ---- 删除（级联确认列明 N 模型 / M 绑定；确认后执行删除） ----
async function askDeleteVendor(vendor: AIVendor) {
  const modelCount = modelsOf(vendor.id).length || (vendor.models_count ?? 0)
  const bindingCount = bindingsCountOf(vendor.id)
  const confirmed = await confirm({
    title: `删除供应商「${vendor.name}」？`,
    message: `将一并删除 ${modelCount} 个模型、解除 ${bindingCount} 条能力路由绑定。该操作不可恢复。`,
    confirmText: '删除',
    danger: true,
  })
  if (confirmed) await onDelete(vendor)
}

async function onDelete(vendor: AIVendor) {
  const result = await vendorsCtx.removeVendor(vendor.id)
  if (!result) {
    notify.error(vendorsCtx.error.value || '删除供应商失败')
    return
  }
  notify.success(`已删除 ${result.deleted_models} 个模型、解除 ${result.detached_bindings} 条绑定`)
  await Promise.all([modelsCtx.fetchModels(), routesCtx.fetchRoutes()])
  emit('changed')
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
  saveError.value = vendorsCtx.error.value || fallback
  vendorsCtx.error.value = null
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
    saveNote.value = result.models_refreshed
      ? `拉取到 ${result.added ?? 0} 个模型`
      : `清单拉取失败：${result.refresh_error ?? '未知错误'}`
  } else if (!await vendorsCtx.updateVendor(vendorId, payload)) {
    showSaveError(fallback)
    return
  }
  saveStatus.value = 'saved'
  await modelsCtx.fetchModels()
  emit('changed')
}

async function onModelSaved() {
  await modelsCtx.fetchModels()
  emit('changed')
}

// ---- 自动拉起本地模型（既有能力保留） ----
const autoStart = ref<boolean | null>(null)
const autoStartError = ref<string | null>(null)
const autoStartSaving = ref(false)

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
  if (autoStartSaving.value || autoStart.value === null) return
  autoStartSaving.value = true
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
    autoStartSaving.value = false
  }
}

function reload() {
  vendorsCtx.fetchVendors()
  modelsCtx.fetchModels()
  routesCtx.fetchRoutes()
}

onMounted(() => {
  void loadAutoStart()
  reload()
})
</script>

<template>
  <div class="ai-page">
    <div class="ai-page__head">
      <AppSectionHeader
        title="AI 模型"
        description="管理 AI 供应商接入与模型清单，选中模型后可编辑规格并测试连通性"
        icon-name="mdi:brain" />
      <AppButton variant="primary" size="sm" class="shrink-0" @click="openCreate">
        <Icon icon="mdi:plus" width="14" height="14" /> 新增供应商
      </AppButton>
    </div>

    <div class="ai-toolbar rounded-xl border border-[var(--color-border-subtle)] p-4">
      <div class="mb-4 flex items-center justify-between gap-3 border-b border-[var(--color-border-subtle)] pb-4">
        <div class="min-w-0">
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
          :disabled="autoStart === null || autoStartSaving"
          @update:model-value="toggleAutoStart"
        />
      </div>
      <EmbeddingDimension />
    </div>

    <!-- 空供应商：页面级既有空态 -->
    <div v-if="showEmptyPage" class="empty-state">
      <Icon icon="mdi:brain" width="28" height="28" />
      <p>还没有供应商</p>
      <p class="empty-hint">点击右上角「新增供应商」，启用模型后即可在「能力路由」中绑定</p>
    </div>

    <!-- 主从分栏：左供应商/模型树，右模型详情 -->
    <AppPageShell
      v-else
      as="section" mode="split" full-height :gutter="0"
      aside-side="left" aside-min="240px"
      class="models-split" :data-view="mobileView"
    >
      <template #aside>
        <div class="tree" aria-label="供应商与模型">
          <div v-if="initialLoading" class="tree-skeleton" aria-label="正在加载模型树">
            <AppSkeleton v-for="i in 6" :key="i" variant="rect" :height="28" />
          </div>

          <div v-else-if="listError && vendors.length === 0" class="error-bar" role="alert">
            <Icon icon="mdi:alert-circle" width="14" height="14" class="shrink-0" />
            <span class="min-w-0 flex-1">{{ listError }}</span>
            <AppButton variant="secondary" size="sm" @click="reload">重试</AppButton>
          </div>

          <template v-else>
            <p class="tree-summary">已启用 {{ enabledTotal }} / {{ models.length }}</p>
            <p v-if="models.length === 0" class="hint-box">还没有模型</p>

            <section v-for="vendor in vendors" :key="vendor.id" class="vendor-group">
              <div class="vendor-group__head">
                <span class="vendor-group__logo">
                  <VendorLogo :symbol-id="presetLogo(vendor)" :name="vendor.name" :size="16" />
                </span>
                <span class="vendor-group__name" :title="vendor.name">{{ vendor.name }}</span>
                <span class="vendor-group__count">{{ enabledCountOf(vendor.id) }}/{{ modelsOf(vendor.id).length }}</span>
                <AppPopover
                  :open="openMenuVendorId === vendor.id"
                  @update:open="setMenuOpen(vendor.id, $event)"
                >
                  <AppButton
                    variant="ghost" size="sm" icon-only class="vendor-more size-7"
                    :aria-label="`${vendor.name} 更多操作`" :data-testid="`vendor-menu-${vendor.id}`"
                  >
                    <Icon icon="mdi:dots-horizontal" width="16" height="16" />
                  </AppButton>
                  <template #content>
                    <div class="vendor-menu" role="menu" :aria-label="`${vendor.name} 操作`">
                      <AppButton
                        v-for="item in vendorMenuItems(vendor)" :key="item.label"
                        variant="ghost" size="sm" class="vendor-menu__item" role="menuitem"
                        :disabled="item.disabled"
                        @click="onVendorMenuSelect(vendor, item)"
                      >{{ item.label }}</AppButton>
                    </div>
                  </template>
                </AppPopover>
              </div>

              <p v-if="modelsOf(vendor.id).length === 0" class="hint-box">还没有模型</p>

              <AppButton
                v-for="model in modelsOf(vendor.id)"
                :key="model.id"
                variant="ghost" size="sm" class="model-row"
                :class="{ 'model-row--active': selectedModel?.id === model.id }"
                :data-model-id="model.id"
                :aria-current="selectedModel?.id === model.id ? 'true' : undefined"
                @click="selectModel(model)"
              >
                <span class="model-row__name" :title="model.name">{{ rowLabel(model) }}</span>
                <span v-if="model.status === 'stale'" class="tag tag--warn">stale</span>
                <span v-if="!model.enabled" class="tag tag--off">未启用</span>
              </AppButton>
            </section>
          </template>
        </div>
      </template>

      <div class="detail-pane">
        <div v-if="initialLoading" class="detail-skeleton">
          <AppSkeleton variant="text" :lines="8" label="正在加载模型详情" />
        </div>
        <div v-else-if="listError && vendors.length === 0" class="detail-state" role="alert">
          <p>{{ listError }}</p>
          <AppButton variant="secondary" size="sm" @click="reload">重试</AppButton>
        </div>
        <div v-else-if="!selectedModel" class="empty-state empty-state--inline">
          <Icon icon="mdi:brain" width="24" height="24" />
          <p>选择左侧模型查看详情</p>
          <p class="empty-hint">还没有可选模型，刷新供应商模型列表后可在此编辑</p>
        </div>
        <AIModelDetail
          v-else
          :key="selectedModel.id"
          :model="selectedModel"
          :vendor="vendorOf(selectedModel)"
          :routes="routesCtx.routes.value"
          @saved="onModelSaved"
          @back="mobileView = 'list'"
        />
      </div>
    </AppPageShell>

    <VendorDialog
      v-model="dialogOpen" :vendor="dialogVendor" :saved-vendor="dialogVendorId !== null"
      :save-status="saveStatus" :save-error="saveError" :save-note="saveNote"
      @save="onSave" @edit="resetSaveFeedback"
    />
  </div>
</template>

<style scoped>
.ai-page {
  container-type: inline-size;
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  min-width: 0;
  color: var(--color-text-primary);
}

.ai-page__head {
  flex-shrink: 0;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.ai-toolbar {
  flex-shrink: 0;
  margin: 12px 0;
}

.models-split {
  flex: 1 1 0;
  min-height: 0;
  min-width: 0;
  --aside-max: 320px;
  --shell-gap: 0px;
}

.models-split :deep(.app-page-shell__aside) {
  width: clamp(240px, 26cqw, 320px);
  padding: 16px 14px 16px 0;
  border-right: 1px solid var(--color-border-subtle);
}

.models-split :deep(.app-page-shell__main) {
  padding: 16px 0 24px clamp(20px, 3cqw, 40px);
}

.tree {
  min-width: 0;
}

.tree-skeleton {
  display: grid;
  gap: 10px;
  padding: 4px 0;
}

.tree-summary {
  margin: 0 0 10px;
  padding: 0 4px;
  font-size: 12px;
  color: var(--color-text-secondary);
}

.vendor-group {
  margin-bottom: 8px;
  min-width: 0;
}

.vendor-group__head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 4px;
  min-width: 0;
}

.vendor-group__logo {
  width: 20px;
  height: 20px;
  border-radius: 6px;
  background: var(--color-accent-subtle);
  color: var(--color-accent);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  font-weight: 600;
  flex-shrink: 0;
  overflow: hidden;
}

.vendor-group__name {
  flex: 1;
  min-width: 0;
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.vendor-group__count {
  font-size: 11px;
  color: var(--color-text-secondary);
  font-variant-numeric: tabular-nums;
  flex-shrink: 0;
}

.vendor-more {
  flex-shrink: 0;
}

.vendor-menu {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 160px;
}

.vendor-menu__item {
  justify-content: flex-start;
  width: 100%;
  font-size: 12.5px;
}

.model-row {
  display: flex;
  align-items: center;
  justify-content: flex-start;
  gap: 6px;
  width: 100%;
  padding: 6px 8px 6px 20px;
  font-size: 13px;
  font-weight: 400;
  text-align: left;
  border-radius: 8px;
}

.model-row:hover {
  background: var(--color-bg-hover);
}

.model-row--active,
.model-row--active:hover {
  background: var(--color-accent-subtle);
  color: var(--color-accent);
  font-weight: 600;
}

.model-row__name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tag {
  display: inline-block;
  font-size: 10px;
  line-height: 1.5;
  padding: 0 5px;
  border-radius: 4px;
  border: 1px solid var(--color-border-medium);
  color: var(--color-text-secondary);
  flex-shrink: 0;
}

.tag--warn {
  border-color: var(--color-warning);
  color: var(--color-warning);
}

.tag--off {
  opacity: 0.75;
}

.hint-box {
  margin: 2px 4px 6px 20px;
  padding: 8px 10px;
  border: 1px dashed var(--color-border-subtle);
  border-radius: 8px;
  font-size: 12px;
  color: var(--color-text-muted);
}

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

.detail-pane {
  min-width: 0;
}

.detail-skeleton {
  padding: 4px 0;
}

.detail-state {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
  padding: 24px 0;
  font-size: 13px;
  color: var(--color-error);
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

.empty-state--inline {
  margin-top: 24px;
}

.empty-state p {
  margin: 0;
}

.empty-hint {
  font-size: 12.5px;
  color: var(--color-text-muted);
}

@media (max-width: 767.98px) {
  .models-split[data-view="list"] :deep(.app-page-shell__main),
  .models-split[data-view="detail"] :deep(.app-page-shell__aside) {
    display: none;
  }

  .models-split :deep(.app-page-shell__aside) {
    width: 100%;
    min-width: 0;
    max-width: none;
    padding: 12px 0;
    border-right: none;
  }

  .models-split :deep(.app-page-shell__main) {
    padding: 12px 0;
  }
}
</style>

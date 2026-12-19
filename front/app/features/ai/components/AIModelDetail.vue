<script setup lang="ts">
/**
 * 模型详情（rework-ai-model-manager-and-nav-badges 3.2）。
 * 右侧主栏表单 + 宽容器（详情内容宽 ≥1080px）右侧只读信息卡；
 * 整表单由「保存」统一提交 PUT /api/ai/models/:id，失败保留草稿可重试。
 */
import { Icon } from '@iconify/vue'
import { computed, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useAIAdminApi } from '~/api'
import AppButton from '~/components/ui/AppButton.vue'
import AppInput from '~/components/ui/AppInput.vue'
import AppSaveStatus from '~/components/ui/AppSaveStatus.vue'
import AppSectionHeader from '~/components/ui/AppSectionHeader.vue'
import AppSelect from '~/components/ui/AppSelect.vue'
import AppToggle from '~/components/ui/AppToggle.vue'
import { routeLabels } from '../composables/useAIRoutes'
import type {
  AIModel,
  AIModelUpdateRequest,
  AIRoute,
  AIVendor,
  ModelKind,
  ModelMetadataSource,
  ThinkingLevel,
} from '~/types'

interface Props {
  model: AIModel
  vendor?: AIVendor | null
  routes?: AIRoute[]
}

const props = withDefaults(defineProps<Props>(), {
  vendor: null,
  routes: () => [],
})

const emit = defineEmits<{
  saved: []
  back: []
}>()

const router = useRouter()

const ALL_LEVELS: ThinkingLevel[] = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']
const LEVEL_LABELS: Record<ThinkingLevel, string> = {
  off: '关',
  minimal: '最低',
  low: '低',
  medium: '中',
  high: '高',
  xhigh: '超高',
  max: '最大',
}

interface Draft {
  displayName: string
  enabled: boolean
  modelKind: ModelKind
  supportsVision: boolean
  thinkingLevel: ThinkingLevel | null
  supportsXhighMax: boolean
  contextWindow: number | ''
  maxOutputTokens: number | ''
  metadataSource: ModelMetadataSource
}

function toDraft(model: AIModel): Draft {
  return {
    displayName: model.display_name ?? '',
    enabled: model.enabled,
    modelKind: model.model_kind,
    supportsVision: model.supports_vision ?? false,
    thinkingLevel: model.thinking_level ?? null,
    supportsXhighMax: model.supports_xhigh_max,
    contextWindow: model.context_window ?? '',
    maxOutputTokens: model.max_output_tokens ?? '',
    metadataSource: model.metadata_source ?? 'manual',
  }
}

function draftKey(draft: Draft): string {
  return JSON.stringify(draft)
}

const form = reactive<Draft>(toDraft(props.model))
const baselineKey = ref(draftKey(toDraft(props.model)))
const dirty = computed(() => draftKey(form) !== baselineKey.value)
const isLlm = computed(() => form.modelKind !== 'embedding')

const saveStatus = ref<'idle' | 'saving' | 'saved' | 'error'>('idle')
const saveError = ref('')
const saving = computed(() => saveStatus.value === 'saving')

const fillBusy = ref(false)
const fillResult = ref<{ kind: 'ok' | 'warn' | ''; text: string }>({ kind: '', text: '' })

const testState = ref<'idle' | 'testing' | 'ok' | 'fail'>('idle')
const testLatency = ref<number | null>(null)
const testMessage = ref('')
const testing = computed(() => testState.value === 'testing')

const kindItems = [
  { value: 'llm', label: 'LLM' },
  { value: 'embedding', label: 'Embedding' },
]

const thinkingItems = computed(() => {
  const levels = form.supportsXhighMax
    ? ALL_LEVELS
    : ALL_LEVELS.filter(level => level !== 'xhigh' && level !== 'max')
  return [
    { value: 'inherit', label: '继承全局（默认 medium）' },
    ...levels.map(level => ({ value: level, label: `${LEVEL_LABELS[level]}（${level}）` })),
  ]
})

const displayTitle = computed(() => form.displayName.trim() || props.model.name)

const vendorSummary = computed(() => {
  const vendor = props.vendor
  const summary = props.model.vendor
  const timeout = vendor && vendor.timeout_seconds > 0 ? vendor.timeout_seconds : 600
  return {
    name: vendor?.name ?? summary?.name ?? '—',
    baseUrl: vendor?.base_url ?? summary?.base_url ?? '—',
    providerType: vendor?.provider_type ?? summary?.provider_type ?? '—',
    timeout,
  }
})

const lastSeenLabel = computed(() => props.model.last_seen_at || '—')

const metadataSourceLabel = computed(() => form.metadataSource === 'models_dev' ? 'models.dev' : '手工填写')

const overviewContext = computed(() => (typeof form.contextWindow === 'number' ? String(form.contextWindow) : '未设置'))
const overviewMaxOutput = computed(() => (typeof form.maxOutputTokens === 'number' ? String(form.maxOutputTokens) : '未设置'))

const capabilityKeys = computed(() => {
  const keys: string[] = []
  for (const route of props.routes ?? []) {
    const bound = (route.route_models ?? []).some(binding =>
      binding.model_id === props.model.id || binding.model?.id === props.model.id)
    if (bound && !keys.includes(route.capability)) keys.push(route.capability)
  }
  return keys
})

function resetFromModel(model: AIModel) {
  Object.assign(form, toDraft(model))
  baselineKey.value = draftKey(toDraft(model))
  saveStatus.value = 'idle'
  saveError.value = ''
  fillResult.value = { kind: '', text: '' }
  testState.value = 'idle'
  testLatency.value = null
  testMessage.value = ''
}

watch(() => props.model.id, (id) => {
  if (id === props.model.id) resetFromModel(props.model)
})

function touch() {
  if (saveStatus.value === 'saving') return
  saveStatus.value = 'idle'
  saveError.value = ''
}

function markManualMetadata() {
  form.metadataSource = 'manual'
  fillResult.value = { kind: '', text: '' }
}

function toNumberOrEmpty(value: string | number): number | '' {
  if (value === '') return ''
  const num = Number(value)
  return Number.isFinite(num) ? num : ''
}

function onDisplayName(value: string | number) {
  form.displayName = String(value)
  touch()
}

function onKindChange(value: string) {
  const kind = value as ModelKind
  form.modelKind = kind
  if (kind === 'embedding') {
    form.thinkingLevel = null
    form.supportsXhighMax = false
  }
  touch()
}

function onEnabledChange(value: boolean) {
  form.enabled = value
  touch()
}

function onVisionChange(value: boolean) {
  form.supportsVision = value
  markManualMetadata()
  touch()
}

function onThinkingChange(value: string) {
  const level = value === 'inherit' ? null : value as ThinkingLevel
  form.thinkingLevel = level
  if ((level === 'xhigh' || level === 'max') && !form.supportsXhighMax) form.supportsXhighMax = true
  touch()
}

function onXhighChange(value: boolean) {
  form.supportsXhighMax = value
  if (!value && (form.thinkingLevel === 'xhigh' || form.thinkingLevel === 'max')) {
    form.thinkingLevel = 'high'
  }
  touch()
}

function onContextWindow(value: string | number) {
  form.contextWindow = toNumberOrEmpty(value)
  markManualMetadata()
  touch()
}

function onMaxOutputTokens(value: string | number) {
  form.maxOutputTokens = toNumberOrEmpty(value)
  markManualMetadata()
  touch()
}

async function onFillModelInfo() {
  if (fillBusy.value) return
  fillBusy.value = true
  fillResult.value = { kind: '', text: '' }
  try {
    const res = await useAIAdminApi().lookupModelMetadata(props.model.name, props.vendor?.name)
    if (!res.success) {
      fillResult.value = { kind: 'warn', text: 'models.dev 暂时不可用' }
      return
    }
    if (!res.found || !res.data) {
      const text = res.reason === 'not_found' ? '未找到匹配' : 'models.dev 暂时不可用'
      fillResult.value = { kind: 'warn', text }
      return
    }
    const data = res.data
    if (data.context_window != null) form.contextWindow = data.context_window
    if (data.max_output_tokens != null) form.maxOutputTokens = data.max_output_tokens
    if (data.supports_vision !== null && data.supports_vision !== undefined) {
      form.supportsVision = data.supports_vision
    }
    form.metadataSource = 'models_dev'
    fillResult.value = { kind: 'ok', text: '已从 models.dev 填入' }
    touch()
  } catch {
    fillResult.value = { kind: 'warn', text: 'models.dev 暂时不可用' }
  } finally {
    fillBusy.value = false
  }
}

function buildPayload(): AIModelUpdateRequest {
  const numeric = (value: number | '') => (typeof value === 'number' && Number.isFinite(value) ? value : 0)
  return {
    display_name: form.displayName.trim(),
    enabled: form.enabled,
    model_kind: form.modelKind,
    supports_vision: form.supportsVision,
    metadata_source: form.metadataSource,
    context_window: numeric(form.contextWindow),
    max_output_tokens: numeric(form.maxOutputTokens),
    thinking_level: isLlm.value ? (form.thinkingLevel ?? '') : '',
    supports_xhigh_max: isLlm.value ? form.supportsXhighMax : false,
  }
}

async function onSave() {
  if (saving.value) return
  saveStatus.value = 'saving'
  saveError.value = ''
  try {
    const res = await useAIAdminApi().updateModel(props.model.id, buildPayload())
    if (!res.success) {
      saveStatus.value = 'error'
      saveError.value = res.error || res.message || '保存失败'
      return
    }
    form.displayName = form.displayName.trim()
    if (form.contextWindow === 0) form.contextWindow = ''
    if (form.maxOutputTokens === 0) form.maxOutputTokens = ''
    baselineKey.value = draftKey(form)
    saveStatus.value = 'saved'
    emit('saved')
  } catch (err) {
    saveStatus.value = 'error'
    saveError.value = err instanceof Error ? err.message : '保存失败'
  }
}

async function onTest() {
  if (testing.value) return
  testState.value = 'testing'
  testLatency.value = null
  testMessage.value = ''
  try {
    const res = await useAIAdminApi().testModel(props.model.id)
    if (res.success) {
      testState.value = 'ok'
      testLatency.value = res.data?.latency_ms ?? null
    } else {
      testState.value = 'fail'
      testMessage.value = res.message || res.error || '未知错误'
    }
  } catch (err) {
    testState.value = 'fail'
    testMessage.value = err instanceof Error ? err.message : '未知错误'
  }
}

function goCapability(key: string) {
  // 只带能力路由页需要的参数：AI 模型页的 model 选中态不跨页携带（回来时按既有规则回退首模型）。
  void router.push({ path: '/settings', query: { section: 'capability-routes', capability: key } })
}
</script>

<template>
  <section class="detail" aria-label="模型详情">
    <AppButton variant="ghost" size="sm" class="back" data-testid="back-to-model-list" @click="emit('back')">
      <Icon icon="mdi:arrow-left" width="14" height="14" /> 返回模型列表
    </AppButton>

    <header class="detail-head">
      <div class="detail-head__title-row">
        <h2 class="detail-title">{{ displayTitle }}</h2>
        <span v-if="model.status === 'stale'" class="tag tag--warn">stale</span>
        <span v-if="dirty && saveStatus === 'idle'" class="dirty-hint" role="status">未保存</span>
      </div>
      <div class="detail-actions">
        <AppButton
          variant="secondary" size="sm" :loading="testing" :disabled="testing"
          data-testid="test-model" @click="onTest"
        >{{ testing ? '测试中…' : '测试' }}</AppButton>
        <span v-if="testState === 'ok'" class="test-result test-result--ok" role="status">
          通过 · 耗时 {{ testLatency ?? '—' }} ms
        </span>
        <span v-else-if="testState === 'fail'" class="test-result test-result--fail" role="status">
          测试失败：{{ testMessage }}
        </span>
        <AppSaveStatus :status="saveStatus" :error="saveError" @retry="onSave" />
        <AppButton
          variant="primary" size="sm" :loading="saving" :disabled="saving"
          data-testid="save-model" @click="onSave"
        >保存</AppButton>
      </div>
    </header>
    <p class="detail-sub">{{ vendorSummary.name }}</p>

    <div class="detail__layout">
      <div class="detail__main">
        <AppSectionHeader title="基础" />
        <div class="field-grid">
          <div class="field">
            <label for="model-id">模型 ID</label>
            <AppInput
              :model-value="model.name" type="text" input-id="model-id"
              :input-attrs="{ readonly: true }"
            />
          </div>
          <div class="field">
            <label for="model-display-name">显示名称</label>
            <AppInput
              :model-value="form.displayName" type="text" input-id="model-display-name"
              placeholder="可选" @update:model-value="onDisplayName"
            />
          </div>
          <div class="field">
            <label>模型类型</label>
            <AppSelect
              :model-value="form.modelKind" aria-label="模型类型" :items="kindItems"
              data-testid="model-kind" @update:model-value="onKindChange"
            />
          </div>
        </div>
        <div class="toggle-row">
          <AppToggle :model-value="form.enabled" label="启用" @update:model-value="onEnabledChange" />
        </div>

        <AppSectionHeader title="能力" />
        <div class="toggle-row">
          <AppToggle :model-value="form.supportsVision" label="图片输入" @update:model-value="onVisionChange" />
        </div>

        <template v-if="isLlm">
          <AppSectionHeader title="思考" />
          <div class="field-grid">
            <div class="field">
              <label>默认思考档</label>
              <AppSelect
                :model-value="form.thinkingLevel ?? 'inherit'" aria-label="默认思考档"
                :items="thinkingItems" data-testid="model-thinking-level"
                @update:model-value="onThinkingChange"
              />
            </div>
          </div>
          <div class="toggle-row">
            <AppToggle
              :model-value="form.supportsXhighMax" label="支持 xhigh / max"
              @update:model-value="onXhighChange"
            />
          </div>
        </template>

        <div class="section-head">
          <AppSectionHeader title="模型规格" />
          <div class="section-head__action">
            <span
              v-if="fillResult.text" class="fill-result" :class="`fill-result--${fillResult.kind}`"
              role="status"
            >{{ fillResult.text }}</span>
            <AppButton
              variant="secondary" size="sm" :loading="fillBusy" :disabled="fillBusy"
              data-testid="fill-model-info" @click="onFillModelInfo"
            >填入模型信息</AppButton>
          </div>
        </div>
        <div class="field-grid">
          <div class="field">
            <label for="model-context-window">上下文窗口（tokens）</label>
            <AppInput
              :model-value="form.contextWindow" type="number" min="0" step="1"
              input-id="model-context-window" placeholder="未设置"
              @update:model-value="onContextWindow"
            />
          </div>
          <div class="field">
            <label for="model-max-output-tokens">最大输出 tokens</label>
            <AppInput
              :model-value="form.maxOutputTokens" type="number" min="0" step="1"
              input-id="model-max-output-tokens" placeholder="未设置"
              @update:model-value="onMaxOutputTokens"
            />
          </div>
        </div>
      </div>

      <aside class="detail__side" aria-label="模型信息">
        <section class="side-card">
          <h4>模型概览</h4>
          <dl class="side-stats">
            <dt>类型</dt><dd>{{ isLlm ? 'LLM' : 'Embedding' }}</dd>
            <dt>上下文</dt><dd>{{ overviewContext }}</dd>
            <dt>输出上限</dt><dd>{{ overviewMaxOutput }}</dd>
            <dt>图片输入</dt><dd>{{ form.supportsVision ? '支持' : '不支持' }}</dd>
            <dt>启用</dt><dd>{{ form.enabled ? '启用' : '未启用' }}</dd>
            <dt>数据来源</dt><dd data-testid="metadata-source">{{ metadataSourceLabel }}</dd>
          </dl>
        </section>

        <section class="side-card">
          <h4>使用此模型的能力路由</h4>
          <div v-if="capabilityKeys.length" class="cap-list">
            <AppButton
              v-for="key in capabilityKeys" :key="key" variant="secondary" size="sm"
              class="cap-link" :data-capability="key"
              @click="goCapability(key)"
            >{{ routeLabels[key] || key }}</AppButton>
          </div>
          <p v-else class="side-empty">未被任何能力路由使用</p>
        </section>

        <section class="side-card">
          <h4>供应商与端点</h4>
          <dl class="kv">
            <dt>供应商</dt><dd>{{ vendorSummary.name }}</dd>
            <dt>Base URL</dt><dd class="break">{{ vendorSummary.baseUrl }}</dd>
            <dt>供应商类型</dt><dd>{{ vendorSummary.providerType }}</dd>
            <dt>超时</dt>
            <dd data-testid="vendor-timeout">
              {{ vendorSummary.timeout }} 秒
              <span class="muted small">（供应商级，在供应商编辑弹窗「高级」里改）</span>
            </dd>
            <dt>最近可见</dt><dd>{{ lastSeenLabel }}</dd>
            <dt>状态</dt><dd>{{ model.status === 'stale' ? 'stale · 上游清单已消失' : '正常' }}</dd>
          </dl>
        </section>
      </aside>
    </div>
  </section>
</template>

<style scoped>
.detail {
  container-type: inline-size;
  min-width: 0;
  color: var(--color-text-primary);
  overflow-wrap: anywhere;
}

.back {
  display: none;
  margin-bottom: 8px;
}

.detail-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 10px;
}

.detail-head__title-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.detail-title {
  margin: 0;
  font-size: 17px;
  font-weight: 600;
  min-width: 0;
}

.detail-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-left: auto;
  min-width: 0;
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

.dirty-hint {
  font-size: 12px;
  color: var(--color-warning);
}

.detail-sub {
  margin: 4px 0 12px;
  font-size: 12px;
  color: var(--color-text-secondary);
}

.test-result {
  font-size: 12px;
  white-space: nowrap;
}

.test-result--ok {
  color: var(--color-success);
}

.test-result--fail {
  color: var(--color-error);
}

.detail__layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 18px;
  align-items: start;
  min-width: 0;
}

@container (min-width: 1080px) {
  .detail__layout {
    grid-template-columns: minmax(0, 1fr) minmax(280px, 340px);
    gap: 28px;
  }
}

.detail__main,
.detail__side {
  min-width: 0;
}

.detail__main :deep(.app-section-header) {
  margin: 18px 0 8px;
}

.detail__main :deep(.app-section-header:first-child) {
  margin-top: 0;
}

.section-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  margin: 18px 0 8px;
}

.section-head :deep(.app-section-header) {
  margin: 0;
  flex: 1;
  min-width: 0;
}

.section-head__action {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
  min-width: 0;
}

.fill-result {
  font-size: 12px;
  min-width: 0;
  overflow-wrap: anywhere;
}

.fill-result--ok {
  color: var(--color-success);
}

.fill-result--warn {
  color: var(--color-warning);
}

.field-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(220px, 100%), 1fr));
  gap: 10px 16px;
  min-width: 0;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.field label {
  font-size: 12px;
  color: var(--color-text-secondary);
}

.toggle-row {
  display: flex;
  flex-wrap: wrap;
  gap: 10px 22px;
  align-items: center;
  padding: 10px 0 2px;
}

.detail__side {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.side-card {
  border: 1px solid var(--color-border-subtle);
  border-radius: 10px;
  padding: 12px 14px;
  min-width: 0;
}

.side-card h4 {
  margin: 0 0 8px;
  font-size: 12px;
  font-weight: 600;
  color: var(--color-text-secondary);
}

.side-stats {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px 12px;
  margin: 0;
  font-size: 12px;
}

.side-stats dt {
  color: var(--color-text-secondary);
}

.side-stats dd {
  margin: 0;
}

.kv {
  display: grid;
  grid-template-columns: 110px minmax(0, 1fr);
  gap: 4px 12px;
  font-size: 12px;
  margin: 0;
}

.kv dt {
  color: var(--color-text-secondary);
}

.kv dd {
  margin: 0;
  min-width: 0;
}

.break {
  overflow-wrap: anywhere;
}

.muted {
  color: var(--color-text-muted);
}

.small {
  font-size: 11px;
}

.cap-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.cap-link {
  border-radius: 999px;
}

.side-empty {
  margin: 0;
  font-size: 12px;
  color: var(--color-text-secondary);
}

@media (max-width: 767.98px) {
  .back {
    display: inline-flex;
  }

  .detail-actions {
    margin-left: 0;
    width: 100%;
  }

  .kv {
    grid-template-columns: 88px minmax(0, 1fr);
  }
}
</style>

<script setup lang="ts">
import { Icon } from '@iconify/vue'
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppButton from '~/components/ui/AppButton.vue'
import AppDialog from '~/components/ui/AppDialog.vue'
import AppPageShell from '~/components/ui/AppPageShell.vue'
import AppSaveStatus from '~/components/ui/AppSaveStatus.vue'
import AppSkeleton from '~/components/ui/AppSkeleton.vue'
import { useNotify } from '~/composables/useNotify'
import { useAIModels } from '../composables/useAIModels'
import { capabilityOrder, routeLabels, routeTiers, useAIRoutes } from '../composables/useAIRoutes'
import { useRouteHealth } from '../composables/useRouteHealth'
import CapabilityDetail from './CapabilityDetail.vue'
import CapabilityListItem from './CapabilityListItem.vue'
import type { Binding } from './CapabilitySwimlane.vue'

const emit = defineEmits<{
  changed: []
}>()

const notify = useNotify()
const routes = useAIRoutes()
const models = useAIModels()
const health = useRouteHealth()
const route = useRoute()
const router = useRouter()
const first = routeTiers[0].capabilities[0]
const selected = ref<string>(first)
const tier = computed(() => routeTiers.find(group => group.capabilities.some(key => key === selected.value)) ?? routeTiers[0])
const showDetail = ref(false)
const loading = ref(true)
const loadError = ref<string | null>(null)
const saveStatus = ref<'idle' | 'saving' | 'saved' | 'error'>('idle')
const saveError = ref('')
const saving = computed(() => saveStatus.value === 'saving')
const confirming = ref(false)

watch(() => [route.query.capability, route.query.focus_capability] as const, ([cap, focus]) => {
  const key = cap ?? focus
  const valid = typeof key === 'string' && capabilityOrder.includes(key)
  selected.value = valid ? key : first
  showDetail.value = valid
  if (focus != null) replaceSelection(selected.value)
}, { immediate: true })

function replaceSelection(key: string) {
  const { focus_capability: _omit, ...query } = route.query
  void router.replace({ query: { ...query, capability: key } })
}

function switchView(key?: string) {
  const update = () => {
    showDetail.value = !!key
    if (key) {
      selected.value = key
      replaceSelection(key)
    }
    return nextTick()
  }
  if (typeof document.startViewTransition === 'function') document.startViewTransition(update)
  else void update()
}

type Draft = Record<string, Binding[]>
const draft = ref<Draft>({})
let saved: Draft = {}
let failedEmbedding: Binding[] | null = null

async function loadRoutes() {
  loading.value = true
  const rows = await routes.fetchRoutes()
  loadError.value = routes.error.value
  if (!loadError.value) {
    saved = Object.fromEntries(rows.map(row => [
      row.capability, [...row.route_models].sort((a, b) => a.priority - b.priority),
    ]))
    // 编辑只替换整条链和变动项，不原地修改快照中的绑定。
    draft.value = { ...saved }
  }
  loading.value = false
}

onMounted(() => {
  void loadRoutes()
  void models.fetchModels()
  void health.fetchHealth()
})

const chain = computed({
  get: () => draft.value[selected.value] ?? [],
  set: (bindings: Binding[]) => {
    if (saving.value || confirming.value) return
    draft.value[selected.value] = bindings
    failedEmbedding = null
    saveStatus.value = 'idle'
  },
})
const fanout = computed(() => {
  const counts: Record<number, number> = {}
  for (const [cap, bindings] of Object.entries(draft.value)) {
    if (cap === selected.value) continue
    for (const { model_id } of bindings) counts[model_id] = (counts[model_id] ?? 0) + 1
  }
  return counts
})

function dirty(cap: string) {
  const before = saved[cap] ?? []
  const after = draft.value[cap] ?? []
  return before.length !== after.length || after.some((item, i) =>
    before[i]?.model_id !== item.model_id || before[i]?.thinking_level !== item.thinking_level,
  )
}

function modelNames(bindings: Binding[] = []) {
  return bindings.map(({ model }) => model.name.split(/[\\/]/).at(-1) || model.name).join(' → ') || '未绑定'
}

function requestSave() {
  if (saving.value || confirming.value) return
  if (failedEmbedding) {
    draft.value.embedding = failedEmbedding
    failedEmbedding = null
  }
  if (draft.value.embedding?.length && dirty('embedding')) confirming.value = true
  else void saveRoutes()
}

function cancelSwap() {
  if (saving.value) return
  confirming.value = false
  draft.value.embedding = saved.embedding ?? []
  saveStatus.value = 'idle'
}

async function saveRoutes() {
  if (saving.value) return
  saveStatus.value = 'saving'
  saveError.value = ''
  for (const cap of capabilityOrder.filter(dirty)) {
    const bindings = draft.value[cap] ?? []
    const ok = await routes.saveRoute(cap, {
      bindings: bindings.map(({ model_id, thinking_level }) => ({ model_id, thinking_level })),
    })
    if (!ok) {
      if (cap === 'embedding' && confirming.value) {
        failedEmbedding = bindings
        draft.value.embedding = saved.embedding ?? []
      }
      confirming.value = false
      saveError.value = routes.error.value || `保存${routeLabels[cap]}路由失败`
      saveStatus.value = 'error'
      notify.error(saveError.value)
      return
    }
    // PUT 只保证单条能力原子。后续能力失败时，重试不能重放已经成功的换绑。
    saved[cap] = bindings
  }
  confirming.value = false
  saveStatus.value = 'saved'
  notify.success('能力路由绑定已保存')
  emit('changed')
}
</script>

<template>
  <div class="routes">
    <header class="toolbar">
      <h1>能力路由</h1>
      <span v-if="saveStatus === 'idle' && capabilityOrder.some(dirty)" role="status" class="text-sm">未保存</span>
      <AppSaveStatus
        v-else :status="saveStatus" :error="saveError" :class="{ 'toolbar-error': saveStatus === 'error' }" @retry="requestSave"
      />
      <AppButton
        variant="primary" size="sm"
        :loading="saving" :disabled="loading || !!loadError || confirming"
        @click="requestSave"
      >保存路由</AppButton>
    </header>

    <AppPageShell
      as="section" mode="split" full-height :gutter="0"
      aside-side="left" aside-min="240px"
      class="routes-split" :data-view="showDetail ? 'detail' : 'list'"
    >
      <template #aside>
        <div v-if="loading" class="skeleton">
          <AppSkeleton v-for="key in capabilityOrder" :key="key" variant="rect" height="36px" />
        </div>
        <div v-else-if="loadError" role="alert">
          {{ loadError }}
          <AppButton variant="secondary" @click="loadRoutes">重试</AppButton>
        </div>
        <nav v-else aria-label="能力列表">
          <section v-for="group in routeTiers" :key="group.key" class="cap-group">
            <h2>{{ group.label }}</h2>
            <p>{{ group.hint }}</p>
            <CapabilityListItem
              v-for="key in group.capabilities" :key="key"
              :capability="key" :tier="group.key" :count="draft[key]?.length ?? 0"
              :selected="key === selected" @click="switchView(key)"
            />
          </section>
        </nav>
      </template>

      <AppButton class="back" variant="ghost" size="sm" @click="switchView()">
        <Icon icon="mdi:arrow-left" />返回能力列表
      </AppButton>
      <AppSkeleton v-if="loading || models.loading.value" :lines="5" label="正在加载能力详情" />
      <div v-else-if="loadError || models.error.value" role="alert">
        {{ loadError || models.error.value }}
        <AppButton variant="secondary" @click="loadError ? loadRoutes() : models.fetchModels()">重试</AppButton>
      </div>
      <CapabilityDetail
        v-else :key="selected" v-model="chain"
        :capability="selected" :tier="tier"
        :models="models.usableModels.value" :health="health" :fanout="fanout"
        :disabled="saving || confirming"
      />
    </AppPageShell>

    <AppDialog
      :model-value="confirming" title="更换向量模型" size="md"
      :close-on-escape="!saving" :close-on-overlay="!saving" :show-close="!saving"
      @update:model-value="!$event && cancelSwap()"
    >
      <p class="mb-3 [overflow-wrap:anywhere]">
        原模型 <strong>{{ modelNames(saved.embedding) }}</strong> → 新模型 <strong>{{ modelNames(draft.embedding) }}</strong>
      </p>
      <ul class="swap-effects">
        <li>维度可能变化。新模型的输出维度在首次调用前无法预知。</li>
        <li>已有向量需全量重算。维度不一致时，新向量写入会被拒绝。</li>
        <li>向量索引需按新维度重建，否则语义检索会退化为精确扫描。</li>
      </ul>
      <p class="mt-3 text-sm text-[var(--color-text-secondary)]">取消则保持当前绑定，不保存本次改动</p>
      <template #footer>
        <AppButton variant="secondary" :disabled="saving" @click="cancelSwap">取消</AppButton>
        <AppButton variant="primary" :loading="saving" @click="saveRoutes">确认换绑</AppButton>
      </template>
    </AppDialog>
  </div>
</template>

<style scoped>
.routes {
  container: routes / inline-size;
  display: flex;
  flex-direction: column;
  height: 100%;
  min-width: 0;
  min-height: 0;
  color: var(--color-text-primary);
  overflow-wrap: anywhere;
}
.toolbar { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; padding-bottom: 16px; }
.toolbar h1 { font-size: 18px; font-weight: 600; margin-right: auto; }
/* 错误文案 + 重试独占第二行、左对齐：右上角通知条（top-[68px] right-4）会盖住首行右半，5 秒内点不到重试 */
.toolbar-error { flex-basis: 100%; order: 1; }
.routes-split {
  --aside-max: 320px;
  --shell-gap: 0px;
  flex: 1;
  min-height: 0;
  border-top: 1px solid var(--color-border-subtle);
}
.routes-split :deep(.app-page-shell__aside) {
  width: clamp(240px, 26cqw, 320px);
  padding: 18px 14px 16px 0;
  border-right: 1px solid var(--color-border-subtle);
}
.routes-split :deep(.app-page-shell__main) { padding: 20px 0 24px clamp(20px, 3cqw, 40px); }
.skeleton { display: grid; gap: 12px; }
.cap-group + .cap-group { margin-top: 18px; }
.cap-group h2 { font-size: 13px; font-weight: 600; padding-inline: 12px; }
.cap-group p { margin: 2px 12px 6px; font-size: 12px; color: var(--color-text-secondary); }
.back { display: none; }
.swap-effects { display: grid; gap: 10px; padding-inline-start: 20px; list-style: disc; line-height: 1.65; }
@container routes (width < 720px) {
  .routes-split[data-view="list"] :deep(.app-page-shell__main),
  .routes-split[data-view="detail"] :deep(.app-page-shell__aside) { display: none; }
  .routes-split :deep(.app-page-shell__aside) {
    width: 100%;
    min-width: 0;
    max-width: none;
    padding-right: 0;
    border: none;
  }
  .routes-split :deep(.app-page-shell__main) { padding: 12px 0; }
  .back { display: inline-flex; margin-bottom: 16px; }
}
</style>

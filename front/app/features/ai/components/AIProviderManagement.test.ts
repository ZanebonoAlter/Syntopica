import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { computed, ref } from 'vue'
import type { AIModel, AIVendor } from '~/types'
import AppToggle from '~/components/ui/AppToggle.vue'
import EmbeddingDimension from './EmbeddingDimension.vue'

const admin = vi.hoisted(() => ({
  getHealth: vi.fn(),
  setAutoStartModels: vi.fn(),
  getEmbeddingDimension: vi.fn(),
}))
vi.mock('~/api', () => ({ useAIAdminApi: () => admin }))

const composableMocks = vi.hoisted(() => ({
  useAIVendors: vi.fn(),
  useAIModels: vi.fn(),
  useAIRoutes: vi.fn(),
}))

// 父层与卡片/弹窗共享同一组 composable 模块 mock（leaf 实例动作也落在这里）
vi.mock('../composables/useAIVendors', () => ({ useAIVendors: composableMocks.useAIVendors }))
vi.mock('../composables/useAIModels', () => ({ useAIModels: composableMocks.useAIModels }))
vi.mock('../composables/useAIRoutes', () => ({ useAIRoutes: composableMocks.useAIRoutes }))

import AIProviderManagement from './AIProviderManagement.vue'
import VendorCard from './VendorCard.vue'
import VendorDialog from './VendorDialog.vue'
import { useNotify } from '~/composables/useNotify'

const stubs = { Icon: true }

function makeVendor(partial: Partial<AIVendor> & { id: number; name: string }): AIVendor {
  return {
    provider_type: 'openai_compatible',
    base_url: 'http://10.11.12.111:8080/v1',
    timeout_seconds: 300,
    thinking_dialect: 'qwen-chat-template',
    structured_output: 'json_schema',
    start_command_configured: false,
    api_key_configured: false,
    enabled: true,
    models_count: 1,
    capabilities_count: 0,
    ...partial,
  }
}

function makeModel(partial: Partial<AIModel> & { id: number; vendor_id: number; name: string }): AIModel {
  return {
    model_kind: 'llm',
    thinking_level: null,
    supports_xhigh_max: false,
    enabled: false,
    status: 'ok',
    last_seen_at: null,
    ...partial,
  }
}

let ctx: ReturnType<typeof buildMocks>

function buildMocks(overrides: {
  vendors?: AIVendor[]
  models?: AIModel[]
  vendorsError?: string | null
  loading?: boolean
} = {}) {
  const vendorsCtx = {
    vendors: ref<AIVendor[]>(overrides.vendors ?? []),
    loading: ref(overrides.loading ?? false),
    error: ref<string | null>(overrides.vendorsError ?? null),
    fetchVendors: vi.fn().mockResolvedValue([]),
    createVendor: vi.fn(),
    updateVendor: vi.fn(),
    removeVendor: vi.fn(),
    refreshModels: vi.fn(),
    testConnection: vi.fn(),
    testInline: vi.fn(),
  }
  const modelsCtx = {
    models: ref<AIModel[]>(overrides.models ?? []),
    loading: ref(false),
    error: ref<string | null>(null),
    fetchModels: vi.fn().mockResolvedValue([]),
    updateModel: vi.fn().mockResolvedValue(true),
    usableModels: computed(() => [] as AIModel[]),
    usableModelsForCapability: vi.fn(() => [] as AIModel[]),
    byVendor: computed(() => []),
  }
  const routesCtx = {
    routes: ref([]),
    loading: ref(false),
    saving: ref(false),
    error: ref<string | null>(null),
    fetchRoutes: vi.fn().mockResolvedValue([]),
    routeByCapability: computed(() => ({})),
    saveRoute: vi.fn(),
  }
  composableMocks.useAIVendors.mockReturnValue(vendorsCtx)
  composableMocks.useAIModels.mockReturnValue(modelsCtx)
  composableMocks.useAIRoutes.mockReturnValue(routesCtx)
  return { vendorsCtx, modelsCtx, routesCtx }
}

/** 装配一组可控 composable 实例并写入模块级 ctx（断言须用 ctx 内的同一批 spy/ref） */
function installMocks(overrides: Parameters<typeof buildMocks>[0] = {}): void {
  ctx = buildMocks(overrides)
}

function mountSection() {
  return mount(AIProviderManagement, { global: { stubs } })
}

function lastToast() {
  const { toasts } = useNotify()
  return toasts.value.at(-1)
}

describe('AIProviderManagement section 容器', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    admin.getHealth.mockResolvedValue({ success: true, data: { auto_start_models: false } })
    admin.setAutoStartModels.mockResolvedValue({ success: true, data: { enabled: true } })
    admin.getEmbeddingDimension.mockResolvedValue({
      success: true, data: { empty: false, dimension: 1024, model: 'bge-m3', rows: 51234 },
    })
    installMocks()
  })

  it('AI 模型页读取自动拉起设置，切换后调用 PUT', async () => {
    admin.getHealth.mockResolvedValueOnce({ success: true, data: { auto_start_models: true } })
    admin.setAutoStartModels.mockResolvedValueOnce({ success: true, data: { enabled: false } })
    const wrapper = mountSection()
    await flushPromises()
    const toggle = wrapper.getComponent(AppToggle)
    expect(wrapper.text()).toContain('自动拉起本地模型')
    expect(toggle.props('modelValue')).toBe(true)
    await toggle.get('[role="switch"]').trigger('click')
    await flushPromises()
    expect(admin.setAutoStartModels).toHaveBeenCalledWith(false)
    expect(toggle.props('modelValue')).toBe(false)
  })

  it('自动拉起保存失败时回滚并提示', async () => {
    admin.setAutoStartModels.mockResolvedValueOnce({ success: false, error: '保存失败' })
    const wrapper = mountSection()
    await flushPromises()
    const toggle = wrapper.getComponent(AppToggle)
    await toggle.get('[role="switch"]').trigger('click')
    await flushPromises()
    expect(admin.setAutoStartModels).toHaveBeenCalledWith(true)
    expect(toggle.props('modelValue')).toBe(false)
    expect(wrapper.text()).toContain('保存失败')
  })

  it('维度加载显示骨架，成功后只读展示维度、来源模型和存量行数', async () => {
    const block = mountSection().getComponent(EmbeddingDimension)
    expect(block.text()).toContain('正在读取当前向量维度')
    expect(block.findComponent({ name: 'AppSkeleton' }).exists()).toBe(true)
    await flushPromises()
    expect(block.text()).toContain('1024')
    expect(block.text()).toContain('bge-m3')
    expect(block.text()).toContain('51,234 行')
    expect(block.text()).toContain('维度由向量模型的实际输出决定，此处只读，不可配置')
    expect(block.find('input, select, textarea, button, [role="slider"], [role="combobox"], [contenteditable="true"]').exists()).toBe(false)
  })

  it('存量为空时显示尚未产生向量，不显示错误或重试', async () => {
    admin.getEmbeddingDimension.mockResolvedValueOnce({
      success: true, data: { empty: true, dimension: null, model: null, rows: 0 },
    })
    const block = mountSection().getComponent(EmbeddingDimension)
    await flushPromises()
    expect(block.text()).toContain('尚未产生向量')
    expect(block.text()).not.toContain('不可用')
    expect(block.find('button').exists()).toBe(false)
  })

  it('维度查询失败仍可切换自动拉起，就地重试只重查维度', async () => {
    admin.getEmbeddingDimension.mockResolvedValueOnce({ success: false, error: '读取失败' })
    const wrapper = mountSection()
    await flushPromises()
    const block = wrapper.getComponent(EmbeddingDimension)
    expect(block.text()).toContain('暂不可用')
    expect(block.get('button').text()).toContain('重试')
    await wrapper.get('[role="switch"]').trigger('click')
    await flushPromises()
    expect(admin.setAutoStartModels).toHaveBeenCalledWith(true)
    await block.get('button').trigger('click')
    await flushPromises()
    expect(block.text()).toContain('1024')
    expect(admin.getEmbeddingDimension).toHaveBeenCalledTimes(2)
    expect(ctx.vendorsCtx.fetchVendors).toHaveBeenCalledTimes(1)
  })

  it('loading：清单加载中显示骨架转圈，不出卡片', () => {
    installMocks({ loading: true })
    const wrapper = mountSection()
    expect(wrapper.find('.animate-spin').exists()).toBe(true)
    expect(wrapper.findAllComponents(VendorCard)).toHaveLength(0)
  })

  it('empty：无供应商时显示「还没有供应商」+ 新增引导', () => {
    const wrapper = mountSection()
    expect(wrapper.text()).toContain('还没有供应商')
    expect(wrapper.text()).toContain('新增供应商')
    expect(wrapper.findAllComponents(VendorCard)).toHaveLength(0)
  })

  it('error：列表加载失败内联条 + 重试重拉 vendors 与 models', async () => {
    installMocks({ vendorsError: 'boom' })
    const wrapper = mountSection()

    expect(wrapper.find('.error-bar').text()).toContain('boom')
    await wrapper.find('.retry-btn').trigger('click')
    expect(ctx.vendorsCtx.fetchVendors).toHaveBeenCalledTimes(2) // mounted 1 次 + 重试
    expect(ctx.modelsCtx.fetchModels).toHaveBeenCalledTimes(2)
  })

  it('渲染每 vendor 一张卡片，models 按 vendor_id 过滤下发', () => {
    installMocks({
      vendors: [makeVendor({ id: 1, name: 'a' }), makeVendor({ id: 2, name: 'b' })],
      models: [
        makeModel({ id: 11, vendor_id: 1, name: 'm1' }),
        makeModel({ id: 12, vendor_id: 2, name: 'm2' }),
        makeModel({ id: 13, vendor_id: 2, name: 'm3' }),
      ],
    })
    const wrapper = mountSection()

    const cards = wrapper.findAllComponents(VendorCard)
    expect(cards).toHaveLength(2)
    expect(cards[0]!.props('models')).toHaveLength(1)
    expect(cards[1]!.props('models')).toHaveLength(2)
  })

  it('刷新成功：diff toast + models 重拉 + diff 下发卡片', async () => {
    installMocks({ vendors: [makeVendor({ id: 1, name: 'a' })], models: [makeModel({ id: 11, vendor_id: 1, name: 'old' })] })
    ctx.vendorsCtx.refreshModels.mockResolvedValue({ added: ['x'], stale: ['y'], visible_count: 2 })
    const wrapper = mountSection()

    wrapper.findAllComponents(VendorCard)[0]!.vm.$emit('refresh')
    await flushPromises()

    expect(ctx.vendorsCtx.refreshModels).toHaveBeenCalledWith(1)
    expect(ctx.modelsCtx.fetchModels).toHaveBeenCalled()
    expect(lastToast()?.type).toBe('success')
    expect(lastToast()?.message).toContain('新增 1 个 · stale 1 个')
    expect(wrapper.findAllComponents(VendorCard)[0]!.props('refreshDiff')).toEqual({ added: ['x'], stale: ['y'], visible_count: 2 })
  })

  it('刷新失败（U3）：error toast、models 不重拉（旧清单保留）、不下发 diff', async () => {
    installMocks({
      vendors: [makeVendor({ id: 1, name: 'a' })],
      models: [makeModel({ id: 11, vendor_id: 1, name: 'old' })],
    })
    ctx.vendorsCtx.refreshModels.mockResolvedValue(null)
    ctx.vendorsCtx.error.value = 'upstream timeout'
    const wrapper = mountSection()

    wrapper.findAllComponents(VendorCard)[0]!.vm.$emit('refresh')
    await flushPromises()

    expect(lastToast()?.type).toBe('error')
    expect(lastToast()?.message).toContain('upstream timeout')
    // 除 mounted 预拉外不额外重拉 models（旧清单缓存保留）
    expect(ctx.modelsCtx.fetchModels).toHaveBeenCalledTimes(1)
    expect(wrapper.findAllComponents(VendorCard)[0]!.props('refreshDiff')).toBeNull()
    // 旧清单缓存原样
    expect(ctx.modelsCtx.models.value.map(m => m.name)).toEqual(['old'])
  })

  it('清单行配置透传 updateModel；失败 toast', async () => {
    installMocks({
      vendors: [makeVendor({ id: 1, name: 'a' })],
      models: [makeModel({ id: 11, vendor_id: 1, name: 'm1' })],
    })
    const wrapper = mountSection()
    const model = makeModel({ id: 11, vendor_id: 1, name: 'm1' })

    wrapper.findAllComponents(VendorCard)[0]!.vm.$emit('update-model', model, { enabled: true })
    await flushPromises()
    expect(ctx.modelsCtx.updateModel).toHaveBeenCalledWith(11, { enabled: true })

    ctx.modelsCtx.updateModel.mockResolvedValue(false)
    ctx.modelsCtx.error.value = '更新模型失败'
    wrapper.findAllComponents(VendorCard)[0]!.vm.$emit('update-model', model, { enabled: true })
    await flushPromises()
    expect(lastToast()?.type).toBe('error')
  })

  it('删除成功：级联计数 toast + 路由链与模型缓存重载', async () => {
    installMocks({ vendors: [makeVendor({ id: 1, name: 'a' })], models: [makeModel({ id: 11, vendor_id: 1, name: 'm1' })] })
    ctx.vendorsCtx.removeVendor.mockResolvedValue({ deleted_models: 3, detached_bindings: 5 })
    const wrapper = mountSection()

    wrapper.findAllComponents(VendorCard)[0]!.vm.$emit('delete')
    await flushPromises()

    expect(ctx.vendorsCtx.removeVendor).toHaveBeenCalledWith(1)
    expect(lastToast()?.type).toBe('success')
    expect(lastToast()?.message).toContain('3 个模型')
    expect(lastToast()?.message).toContain('5 条绑定')
    expect(ctx.modelsCtx.fetchModels).toHaveBeenCalled()
    expect(ctx.routesCtx.fetchRoutes).toHaveBeenCalled()
  })

  it('保存（新增）：createVendor 成功保持已保存，继续编辑时更新同一供应商', async () => {
    installMocks({ vendors: [] })
    ctx.vendorsCtx.createVendor.mockResolvedValue({ id: 9, models_refreshed: true, added: 4 })
    const wrapper = mountSection()

    const dialog = wrapper.findComponent(VendorDialog)
    await wrapper.findAll('button').find(b => b.text().includes('新增供应商'))!.trigger('click')
    expect(dialog.props('vendor')).toBeNull()
    dialog.vm.$emit('save', { name: 'DeepSeek', base_url: 'https://api.deepseek.com/v1' })
    await flushPromises()

    expect(ctx.vendorsCtx.createVendor).toHaveBeenCalledTimes(1)
    expect(dialog.props('modelValue')).toBe(true)
    expect(dialog.props('saveStatus')).toBe('saved')
    expect(dialog.props('saveNote')).toBe('拉取到 4 个模型')
    expect(lastToast()).toBeUndefined()
    expect(ctx.modelsCtx.fetchModels).toHaveBeenCalled()

    dialog.vm.$emit('edit')
    await flushPromises()
    expect(dialog.props('saveStatus')).toBe('idle')
    ctx.vendorsCtx.updateVendor.mockResolvedValue(true)
    dialog.vm.$emit('save', { name: 'DeepSeek v2' })
    await flushPromises()
    expect(ctx.vendorsCtx.updateVendor).toHaveBeenCalledWith(9, { name: 'DeepSeek v2' })
    expect(ctx.vendorsCtx.createVendor).toHaveBeenCalledTimes(1)
  })

  it('保存（新增）：清单拉取失败不回滚，已保存状态旁显示原因', async () => {
    installMocks({ vendors: [] })
    ctx.vendorsCtx.createVendor.mockResolvedValue({ id: 9, models_refreshed: false, refresh_error: 'dns failure' })
    const wrapper = mountSection()

    wrapper.findComponent(VendorDialog).vm.$emit('save', { name: 'X', base_url: 'http://localhost:8080/v1' })
    await flushPromises()

    expect(wrapper.findComponent(VendorDialog).props('saveStatus')).toBe('saved')
    expect(wrapper.findComponent(VendorDialog).props('saveNote')).toContain('清单拉取失败：dns failure')
    expect(lastToast()).toBeUndefined()
  })

  it('保存（新增）失败：行内失败且弹窗不关', async () => {
    installMocks({ vendors: [] })
    ctx.vendorsCtx.createVendor.mockResolvedValue(null)
    ctx.vendorsCtx.error.value = 'vendor name conflict'
    const wrapper = mountSection()

    // 先打开弹窗再触发保存失败
    await wrapper.findAll('button').filter(b => b.text().includes('新增供应商'))[0]!.trigger('click')
    const dialog = wrapper.findComponent(VendorDialog)
    expect(dialog.props('modelValue')).toBe(true)

    dialog.vm.$emit('save', { name: 'X', base_url: 'http://localhost:8080/v1' })
    await flushPromises()

    expect(lastToast()).toBeUndefined()
    expect(dialog.props('saveStatus')).toBe('error')
    expect(dialog.props('saveError')).toBe('vendor name conflict')
    expect(dialog.props('modelValue')).toBe(true)
  })

  it('保存（编辑）：卡片 edit 事件预填弹窗，保存走 updateVendor', async () => {
    installMocks({ vendors: [makeVendor({ id: 1, name: 'a' })] })
    ctx.vendorsCtx.updateVendor.mockResolvedValue(true)
    const wrapper = mountSection()

    wrapper.findAllComponents(VendorCard)[0]!.vm.$emit('edit')
    await flushPromises()
    const dialog = wrapper.findComponent(VendorDialog)
    expect(dialog.props('vendor') as AIVendor).toEqual(expect.objectContaining({ id: 1 }))

    dialog.vm.$emit('save', { name: 'a2', base_url: 'http://10.11.12.111:8080/v1' })
    await flushPromises()

    expect(ctx.vendorsCtx.updateVendor).toHaveBeenCalledWith(1, { name: 'a2', base_url: 'http://10.11.12.111:8080/v1' })
    expect(dialog.props('saveStatus')).toBe('saved')
  })

  it('新增入口唯一在头部（FB-6）；空态只引导不重复按钮；点击打开弹窗（modelValue=true、vendor=null）', async () => {
    installMocks({ vendors: [] })
    const wrapper = mountSection()

    const addBtns = wrapper.findAll('button').filter(b => b.text().includes('新增供应商'))
    // FB-6：header 唯一入口；空态文案引导，不再放第二个按钮
    expect(addBtns).toHaveLength(1)
    expect(wrapper.find('.empty-hint').text()).toContain('右上角')
    await addBtns[0]!.trigger('click')
    expect(wrapper.findComponent(VendorDialog).props('modelValue')).toBe(true)
  })
})

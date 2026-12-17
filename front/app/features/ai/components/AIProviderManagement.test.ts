import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { computed, ref } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import type { AIModel, AIRoute, AIVendor } from '~/types'
import AppToggle from '~/components/ui/AppToggle.vue'
import AppSkeleton from '~/components/ui/AppSkeleton.vue'
import EmbeddingDimension from './EmbeddingDimension.vue'
import AIModelDetail from './AIModelDetail.vue'
import VendorDialog from './VendorDialog.vue'
import { useConfirm } from '~/composables/useConfirm'
import { useNotify } from '~/composables/useNotify'

const admin = vi.hoisted(() => ({
  getHealth: vi.fn(),
  setAutoStartModels: vi.fn(),
  getEmbeddingDimension: vi.fn(),
  updateModel: vi.fn(),
  testModel: vi.fn(),
  lookupModelMetadata: vi.fn(),
}))
vi.mock('~/api', () => ({ useAIAdminApi: () => admin }))
vi.mock('@iconify/vue', () => ({
  Icon: { name: 'Icon', inheritAttrs: true, template: '<span class="icon-stub" aria-hidden="true" />' },
}))

const composableMocks = vi.hoisted(() => ({
  useAIVendors: vi.fn(),
  useAIModels: vi.fn(),
  useAIRoutes: vi.fn(),
}))

vi.mock('../composables/useAIVendors', () => ({ useAIVendors: composableMocks.useAIVendors }))
vi.mock('../composables/useAIModels', () => ({ useAIModels: composableMocks.useAIModels }))
vi.mock('../composables/useAIRoutes', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../composables/useAIRoutes')>()
  return { ...actual, useAIRoutes: composableMocks.useAIRoutes }
})

import AIProviderManagement from './AIProviderManagement.vue'

const stubs = { Icon: true }

function makeVendor(partial: Partial<AIVendor> & { id: number; name: string }): AIVendor {
  return {
    provider_type: 'openai_compatible',
    base_url: 'https://api.deepseek.com/v1',
    timeout_seconds: 300,
    thinking_dialect: 'deepseek',
    structured_output: 'json_object',
    start_command_configured: false,
    api_key_configured: false,
    enabled: true,
    ...partial,
  }
}

function makeModel(partial: Partial<AIModel> & { id: number; vendor_id: number; name: string }): AIModel {
  return {
    model_kind: 'llm',
    thinking_level: null,
    supports_xhigh_max: false,
    enabled: true,
    status: 'ok',
    last_seen_at: '2026-12-14T10:00:00Z',
    display_name: null,
    context_window: 32768,
    max_output_tokens: 8192,
    supports_vision: false,
    metadata_source: 'manual',
    vendor: { id: partial.vendor_id, name: '示例供应商', provider_type: 'openai_compatible', base_url: 'https://api.example.com/v1' },
    usable: true,
    ...partial,
  }
}

function makeRoute(capability: string, bindings: Array<{ model: AIModel, vendor: AIVendor }>): AIRoute {
  return {
    id: 1,
    name: 'default',
    capability,
    enabled: true,
    description: '',
    max_concurrency: 0,
    route_models: bindings.map(({ model, vendor }, index) => ({
      id: index + 1,
      route_id: 1,
      model_id: model.id,
      priority: index,
      thinking_level: null,
      enabled: true,
      model: {
        id: model.id,
        name: model.name,
        model_kind: model.model_kind,
        thinking_level: model.thinking_level,
        supports_xhigh_max: model.supports_xhigh_max,
        enabled: model.enabled,
        status: model.status,
      },
      vendor: { id: vendor.id, name: vendor.name },
    })),
  }
}

interface MockOptions {
  vendors?: AIVendor[]
  models?: AIModel[]
  routes?: AIRoute[]
  vendorsError?: string | null
  modelsError?: string | null
  loading?: boolean
}

let ctx: ReturnType<typeof buildMocks>

function buildMocks(overrides: MockOptions = {}) {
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
    error: ref<string | null>(overrides.modelsError ?? null),
    fetchModels: vi.fn().mockResolvedValue([]),
    updateModel: vi.fn().mockResolvedValue(true),
    usableModels: computed(() => [] as AIModel[]),
    usableModelsForCapability: vi.fn(() => [] as AIModel[]),
    byVendor: computed(() => []),
  }
  const routesCtx = {
    routes: ref<AIRoute[]>(overrides.routes ?? []),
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

function installMocks(overrides: MockOptions = {}): void {
  ctx = buildMocks(overrides)
}

async function makeRouter(query: Record<string, string> = { section: 'ai-providers' }) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/settings', component: { template: '<div />' } }],
  })
  await router.push({ path: '/settings', query })
  return router
}

async function mountSection(options: { query?: Record<string, string>, router?: Awaited<ReturnType<typeof makeRouter>> } = {}) {
  const router = options.router ?? await makeRouter(options.query)
  const wrapper = mount(AIProviderManagement, {
    global: { plugins: [router], stubs },
  })
  await flushPromises()
  return { wrapper, router }
}

function lastToast() {
  const { toasts } = useNotify()
  return toasts.value.at(-1)
}

function menuItem(wrapper: Awaited<ReturnType<typeof mountSection>>['wrapper'], label: string) {
  return wrapper.findAll('[role="menuitem"]').find(item => item.text().trim() === label)
}

async function openVendorMenu(wrapper: Awaited<ReturnType<typeof mountSection>>['wrapper'], vendorId: number) {
  await wrapper.get(`[data-testid="vendor-menu-${vendorId}"]`).trigger('click')
  await flushPromises()
}

describe('AIProviderManagement 主从分栏', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    admin.getHealth.mockResolvedValue({ success: true, data: { auto_start_models: false } })
    admin.setAutoStartModels.mockResolvedValue({ success: true, data: { enabled: true } })
    admin.getEmbeddingDimension.mockResolvedValue({
      success: true, data: { empty: false, dimension: 1024, model: 'bge-m3', rows: 51234 },
    })
    admin.updateModel.mockResolvedValue({ success: true, data: { id: 11 } })
    admin.testModel.mockResolvedValue({ success: true, message: '连接成功', data: { latency_ms: 123, model_kind: 'llm' } })
    admin.lookupModelMetadata.mockResolvedValue({ success: true, found: false, reason: 'not_found', message: '未找到' })
    installMocks()
  })

  it('两栏渲染：左供应商/模型树（计数、显示名优先、状态标、选中态）+ 右详情；无旧卡片', async () => {
    const vendorA = makeVendor({ id: 1, name: 'DeepSeek' })
    const vendorB = makeVendor({ id: 2, name: 'Local' })
    installMocks({
      vendors: [vendorA, vendorB],
      models: [
        makeModel({ id: 11, vendor_id: 1, name: 'deepseek-chat', display_name: '主模型' }),
        makeModel({ id: 12, vendor_id: 1, name: 'deepseek-r1', enabled: false, status: 'stale' }),
        makeModel({ id: 13, vendor_id: 2, name: 'bge-m3', model_kind: 'embedding' }),
      ],
    })
    const { wrapper } = await mountSection()

    expect(wrapper.find('[data-shell-mode="split"]').exists()).toBe(true)
    const tree = wrapper.get('.tree')
    expect(tree.text()).toContain('已启用 2 / 3')
    expect(tree.text()).toContain('DeepSeek')
    expect(tree.text()).toContain('1/2')
    expect(tree.text()).toContain('主模型')
    expect(tree.text()).toContain('stale')
    expect(tree.text()).toContain('未启用')
    const selectedRow = tree.get('[data-model-id="11"]')
    expect(selectedRow.classes()).toContain('model-row--active')
    expect(tree.find('[data-model-id="12"] .tag--warn').exists()).toBe(true)

    const detail = wrapper.getComponent(AIModelDetail)
    expect(detail.props('model').id).toBe(11)
    expect(wrapper.get('.detail-title').text()).toBe('主模型')
    expect(wrapper.find('.vendor-card').exists()).toBe(false)
  })

  it('点选模型更新 URL 并保留 section；刷新后仍选中同一模型', async () => {
    const vendorA = makeVendor({ id: 1, name: 'DeepSeek' })
    installMocks({
      vendors: [vendorA],
      models: [
        makeModel({ id: 11, vendor_id: 1, name: 'deepseek-chat' }),
        makeModel({ id: 12, vendor_id: 1, name: 'deepseek-r1' }),
      ],
    })
    const { wrapper, router } = await mountSection()
    await wrapper.get('[data-model-id="12"]').trigger('click')
    await flushPromises()

    expect(router.currentRoute.value.query).toMatchObject({ section: 'ai-providers', model: '12' })
    expect(wrapper.getComponent(AIModelDetail).props('model').id).toBe(12)
    expect(wrapper.get('[data-model-id="12"]').classes()).toContain('model-row--active')

    // 模拟刷新页面：带同一 query 重新挂载
    installMocks({
      vendors: [vendorA],
      models: [
        makeModel({ id: 11, vendor_id: 1, name: 'deepseek-chat' }),
        makeModel({ id: 12, vendor_id: 1, name: 'deepseek-r1' }),
      ],
    })
    const refreshed = await mountSection({ query: { section: 'ai-providers', model: '12' } })
    expect(refreshed.wrapper.getComponent(AIModelDetail).props('model').id).toBe(12)
  })

  it('非法 / 缺省 model 回退按供应商顺序 → 模型名排序后的首模型', async () => {
    const vendorB = makeVendor({ id: 2, name: 'B 供应商' })
    const vendorA = makeVendor({ id: 1, name: 'A 供应商' })
    installMocks({
      vendors: [vendorB, vendorA],
      models: [
        makeModel({ id: 21, vendor_id: 2, name: 'z-model' }),
        makeModel({ id: 22, vendor_id: 2, name: 'a-model' }),
        makeModel({ id: 11, vendor_id: 1, name: 'first-name' }),
      ],
    })
    const invalid = await mountSection({ query: { section: 'ai-providers', model: '999' } })
    expect(invalid.wrapper.getComponent(AIModelDetail).props('model').id).toBe(22)
    expect(invalid.wrapper.get('[data-model-id="22"]').classes()).toContain('model-row--active')
    expect(invalid.router.currentRoute.value.query.model).toBe('22')

    installMocks({
      vendors: [vendorB, vendorA],
      models: [
        makeModel({ id: 21, vendor_id: 2, name: 'z-model' }),
        makeModel({ id: 22, vendor_id: 2, name: 'a-model' }),
        makeModel({ id: 11, vendor_id: 1, name: 'first-name' }),
      ],
    })
    const missing = await mountSection({ query: { section: 'ai-providers' } })
    expect(missing.wrapper.getComponent(AIModelDetail).props('model').id).toBe(22)
  })

  it('窄屏列表 ↔ 详情互斥切换：返回模型列表 emit 回列表视图', async () => {
    installMocks({
      vendors: [makeVendor({ id: 1, name: 'DeepSeek' })],
      models: [makeModel({ id: 11, vendor_id: 1, name: 'deepseek-chat' })],
    })
    const { wrapper } = await mountSection()
    const split = wrapper.get('.models-split')
    expect(split.attributes('data-view')).toBe('list')
    await wrapper.get('[data-model-id="11"]').trigger('click')
    await flushPromises()
    expect(split.attributes('data-view')).toBe('detail')
    await wrapper.get('[data-testid="back-to-model-list"]').trigger('click')
    expect(split.attributes('data-view')).toBe('list')
  })

  it('模型保存成功：PUT 整表单、刷新缓存并 emit changed；失败保留草稿可重试', async () => {
    installMocks({
      vendors: [makeVendor({ id: 1, name: 'DeepSeek' })],
      models: [makeModel({ id: 11, vendor_id: 1, name: 'deepseek-chat' })],
    })
    const { wrapper } = await mountSection()
    await wrapper.get('#model-display-name').setValue('主模型')
    await wrapper.get('#model-context-window').setValue('65536')
    await wrapper.get('#model-max-output-tokens').setValue('16384')
    await wrapper.get('[data-testid="save-model"]').trigger('click')
    await flushPromises()

    expect(admin.updateModel).toHaveBeenCalledWith(11, expect.objectContaining({
      display_name: '主模型',
      context_window: 65536,
      max_output_tokens: 16384,
      enabled: true,
      model_kind: 'llm',
      metadata_source: 'manual',
    }))
    expect(ctx.modelsCtx.fetchModels).toHaveBeenCalled()
    expect(wrapper.emitted('changed')).toHaveLength(1)
    expect(wrapper.text()).toContain('已保存')

    admin.updateModel.mockResolvedValueOnce({ success: false, error: '最大输出不能大于上下文窗口' })
    await wrapper.get('#model-context-window').setValue('4096')
    await wrapper.get('#model-max-output-tokens').setValue('8192')
    await wrapper.get('[data-testid="save-model"]').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('最大输出不能大于上下文窗口')
    expect((wrapper.get('#model-context-window').element as HTMLInputElement).value).toBe('4096')
    expect(wrapper.emitted('changed')).toHaveLength(1)

    admin.updateModel.mockResolvedValueOnce({ success: true, data: { id: 11 } })
    await wrapper.get('[aria-label="重试保存"]').trigger('click')
    await flushPromises()
    expect(admin.updateModel).toHaveBeenCalledTimes(3)
    expect(wrapper.emitted('changed')).toHaveLength(2)
  })

  it('模型测试内联结果（不弹窗不 toast）', async () => {
    installMocks({
      vendors: [makeVendor({ id: 1, name: 'DeepSeek' })],
      models: [makeModel({ id: 11, vendor_id: 1, name: 'deepseek-chat' })],
    })
    const { wrapper } = await mountSection()
    await wrapper.get('[data-testid="test-model"]').trigger('click')
    await flushPromises()
    expect(admin.testModel).toHaveBeenCalledWith(11)
    expect(wrapper.text()).toContain('通过 · 耗时 123 ms')
    expect(lastToast()).toBeUndefined()
  })

  it('填入模型信息：命中写入草稿并标 models.dev；未匹配 / 不可用内联提示且不改字段', async () => {
    const vendor = makeVendor({ id: 1, name: 'DeepSeek' })
    installMocks({
      vendors: [vendor],
      models: [makeModel({ id: 11, vendor_id: 1, name: 'deepseek-chat' })],
    })
    const { wrapper } = await mountSection()

    admin.lookupModelMetadata.mockResolvedValueOnce({
      success: true,
      found: true,
      data: {
        source: 'models.dev',
        provider_id: 'deepseek',
        provider_name: 'DeepSeek',
        model_id: 'deepseek-chat',
        model_name: 'DeepSeek Chat',
        context_window: 131072,
        max_output_tokens: 8192,
        supports_vision: true,
      },
    })
    await wrapper.get('[data-testid="fill-model-info"]').trigger('click')
    await flushPromises()
    expect(admin.lookupModelMetadata).toHaveBeenLastCalledWith('deepseek-chat', 'DeepSeek')
    expect((wrapper.get('#model-context-window').element as HTMLInputElement).value).toBe('131072')
    expect((wrapper.get('#model-max-output-tokens').element as HTMLInputElement).value).toBe('8192')
    expect(wrapper.get('[data-testid="metadata-source"]').text()).toBe('models.dev')
    expect(wrapper.text()).toContain('已从 models.dev 填入')
    expect(admin.updateModel).not.toHaveBeenCalled()

    admin.lookupModelMetadata.mockResolvedValueOnce({ success: true, found: false, reason: 'not_found', message: '未找到' })
    await wrapper.get('[data-testid="fill-model-info"]').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('未找到匹配')
    expect((wrapper.get('#model-context-window').element as HTMLInputElement).value).toBe('131072')
    expect(wrapper.get('[data-testid="metadata-source"]').text()).toBe('models.dev')

    admin.lookupModelMetadata.mockResolvedValueOnce({ success: false, error: 'upstream' })
    await wrapper.get('[data-testid="fill-model-info"]').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('models.dev 暂时不可用')
    expect((wrapper.get('#model-context-window').element as HTMLInputElement).value).toBe('131072')
  })

  it('信息卡展示供应商超时（只读，缺省 600 秒）与数据来源', async () => {
    installMocks({
      vendors: [makeVendor({ id: 1, name: 'DeepSeek', timeout_seconds: 240 })],
      models: [makeModel({ id: 11, vendor_id: 1, name: 'deepseek-chat', metadata_source: 'models_dev' })],
    })
    const { wrapper } = await mountSection()
    expect(wrapper.get('[data-testid="metadata-source"]').text()).toBe('models.dev')
    expect(wrapper.get('[data-testid="vendor-timeout"]').text()).toContain('240 秒')
    expect(wrapper.get('[data-testid="vendor-timeout"]').text()).toContain('供应商级')

    installMocks({
      vendors: [makeVendor({ id: 1, name: 'DeepSeek', timeout_seconds: 0 })],
      models: [makeModel({ id: 11, vendor_id: 1, name: 'deepseek-chat' })],
    })
    const fallback = await mountSection()
    expect(fallback.wrapper.get('[data-testid="vendor-timeout"]').text()).toContain('600 秒')
  })

  it('能力路由信息卡列出绑定能力并可跳转；未绑定显示空态', async () => {
    const vendor = makeVendor({ id: 1, name: 'DeepSeek' })
    const model = makeModel({ id: 11, vendor_id: 1, name: 'deepseek-chat' })
    const embedding = makeModel({ id: 12, vendor_id: 1, name: 'bge-m3', model_kind: 'embedding' })
    installMocks({
      vendors: [vendor],
      models: [model, embedding],
      routes: [
        makeRoute('embedding', [{ model: embedding, vendor }]),
        makeRoute('topic_tagging', [{ model, vendor }]),
      ],
    })
    const { wrapper, router } = await mountSection({ query: { section: 'ai-providers', model: '11' } })
    const links = wrapper.findAll('.cap-link')
    expect(links.map(link => link.text())).toEqual(['主题提取'])
    await links[0]!.trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/settings')
    expect(router.currentRoute.value.query).toEqual({ section: 'capability-routes', capability: 'topic_tagging' })

    installMocks({ vendors: [vendor], models: [model], routes: [] })
    const empty = await mountSection()
    expect(empty.wrapper.text()).toContain('未被任何能力路由使用')
  })

  it('供应商 popover 菜单：刷新模型列表成功 toast + 重拉模型 + changed；失败保留旧清单', async () => {
    const vendor = makeVendor({ id: 1, name: 'DeepSeek' })
    installMocks({
      vendors: [vendor],
      models: [makeModel({ id: 11, vendor_id: 1, name: 'deepseek-chat' })],
    })
    const { wrapper } = await mountSection()
    ctx.vendorsCtx.refreshModels.mockResolvedValueOnce({ added: ['x'], stale: ['y'], visible_count: 2 })

    await openVendorMenu(wrapper, 1)
    expect(wrapper.findAll('[role="menuitem"]').map(item => item.text().trim()))
      .toEqual(['刷新模型列表', '测试连接', '编辑', '删除'])
    await menuItem(wrapper, '刷新模型列表')!.trigger('click')
    await flushPromises()
    expect(ctx.vendorsCtx.refreshModels).toHaveBeenCalledWith(1)
    expect(ctx.modelsCtx.fetchModels).toHaveBeenCalledTimes(2)
    expect(lastToast()?.type).toBe('success')
    expect(lastToast()?.message).toContain('新增 1 个 · stale 1 个')
    expect(wrapper.emitted('changed')).toHaveLength(1)

    ctx.vendorsCtx.refreshModels.mockResolvedValueOnce(null)
    ctx.vendorsCtx.error.value = 'upstream timeout'
    const before = ctx.modelsCtx.fetchModels.mock.calls.length
    await openVendorMenu(wrapper, 1)
    await menuItem(wrapper, '刷新模型列表')!.trigger('click')
    await flushPromises()
    expect(lastToast()?.type).toBe('error')
    expect(lastToast()?.message).toContain('upstream timeout')
    expect(ctx.modelsCtx.fetchModels.mock.calls.length).toBe(before)
    expect(wrapper.emitted('changed')).toHaveLength(1)
  })

  it('供应商菜单测试连接：调用 testConnection 并 toast', async () => {
    installMocks({
      vendors: [makeVendor({ id: 1, name: 'DeepSeek' })],
      models: [makeModel({ id: 11, vendor_id: 1, name: 'deepseek-chat' })],
    })
    ctx.vendorsCtx.testConnection.mockResolvedValue('连接成功，共 2 个可用模型')
    const { wrapper } = await mountSection()
    await openVendorMenu(wrapper, 1)
    await menuItem(wrapper, '测试连接')!.trigger('click')
    await flushPromises()
    expect(ctx.vendorsCtx.testConnection).toHaveBeenCalledWith(1)
    expect(lastToast()?.type).toBe('success')
    expect(lastToast()?.message).toContain('共 2 个可用模型')
  })

  it('供应商菜单编辑：打开 VendorDialog，保存走 updateVendor 并 emit changed', async () => {
    const vendor = makeVendor({ id: 1, name: 'DeepSeek' })
    installMocks({ vendors: [vendor], models: [makeModel({ id: 11, vendor_id: 1, name: 'deepseek-chat' })] })
    ctx.vendorsCtx.updateVendor.mockResolvedValue(true)
    const { wrapper } = await mountSection()
    await openVendorMenu(wrapper, 1)
    await menuItem(wrapper, '编辑')!.trigger('click')

    const dialog = wrapper.findComponent(VendorDialog)
    expect(dialog.props('modelValue')).toBe(true)
    expect(dialog.props('vendor')).toEqual(expect.objectContaining({ id: 1 }))

    dialog.vm.$emit('save', { name: 'DeepSeek v2', base_url: 'https://api.deepseek.com/v1' })
    await flushPromises()
    expect(ctx.vendorsCtx.updateVendor).toHaveBeenCalledWith(1, { name: 'DeepSeek v2', base_url: 'https://api.deepseek.com/v1' })
    expect(dialog.props('saveStatus')).toBe('saved')
    expect(wrapper.emitted('changed')).toHaveLength(1)
  })

  it('供应商删除：走既有确认框（列明模型数与绑定数），确认后删除并同步缓存', async () => {
    const vendor = makeVendor({ id: 1, name: 'DeepSeek' })
    const modelA = makeModel({ id: 11, vendor_id: 1, name: 'deepseek-chat' })
    const modelB = makeModel({ id: 12, vendor_id: 1, name: 'deepseek-r1' })
    installMocks({
      vendors: [vendor],
      models: [modelA, modelB],
      routes: [makeRoute('summary', [{ model: modelA, vendor }, { model: modelB, vendor }])],
    })
    ctx.vendorsCtx.removeVendor.mockResolvedValue({ deleted_models: 2, detached_bindings: 2 })
    const { wrapper } = await mountSection()
    await openVendorMenu(wrapper, 1)
    await menuItem(wrapper, '删除')!.trigger('click')
    await flushPromises()

    const { state, settle } = useConfirm()
    expect(state.value?.open).toBe(true)
    expect(state.value?.title).toContain('DeepSeek')
    expect(state.value?.message).toContain('2 个模型')
    expect(state.value?.message).toContain('2 条能力路由绑定')
    expect(state.value?.danger).toBe(true)

    settle(state.value!.id, true)
    await flushPromises()
    expect(ctx.vendorsCtx.removeVendor).toHaveBeenCalledWith(1)
    expect(ctx.modelsCtx.fetchModels).toHaveBeenCalled()
    expect(ctx.routesCtx.fetchRoutes).toHaveBeenCalled()
    expect(lastToast()?.type).toBe('success')
    expect(lastToast()?.message).toContain('2 个模型')
    expect(wrapper.emitted('changed')).toHaveLength(1)
  })

  it('新增供应商：头部唯一入口打开弹窗；保存成功备注清单拉取结果；失败保留弹窗错误', async () => {
    installMocks({ vendors: [] })
    ctx.vendorsCtx.createVendor.mockResolvedValueOnce({ id: 9, models_refreshed: true, added: 4 })
    const { wrapper } = await mountSection()
    const addButtons = wrapper.findAll('button').filter(b => b.text().includes('新增供应商'))
    expect(addButtons).toHaveLength(1)
    await addButtons[0]!.trigger('click')
    const dialog = wrapper.findComponent(VendorDialog)
    expect(dialog.props('modelValue')).toBe(true)
    expect(dialog.props('vendor')).toBeNull()

    dialog.vm.$emit('save', { name: 'DeepSeek', base_url: 'https://api.deepseek.com/v1' })
    await flushPromises()
    expect(dialog.props('saveStatus')).toBe('saved')
    expect(dialog.props('saveNote')).toBe('拉取到 4 个模型')
    expect(ctx.modelsCtx.fetchModels).toHaveBeenCalled()
    expect(wrapper.emitted('changed')).toHaveLength(1)

    dialog.vm.$emit('edit')
    await flushPromises()
    expect(dialog.props('saveStatus')).toBe('idle')
    ctx.vendorsCtx.updateVendor.mockResolvedValue(true)
    dialog.vm.$emit('save', { name: 'DeepSeek v2' })
    await flushPromises()
    expect(ctx.vendorsCtx.updateVendor).toHaveBeenCalledWith(9, { name: 'DeepSeek v2' })

    installMocks({ vendors: [] })
    ctx.vendorsCtx.createVendor.mockResolvedValueOnce(null)
    ctx.vendorsCtx.error.value = 'vendor name conflict'
    const failed = await mountSection()
    await failed.wrapper.findAll('button').find(b => b.text().includes('新增供应商'))!.trigger('click')
    const failedDialog = failed.wrapper.findComponent(VendorDialog)
    failedDialog.vm.$emit('save', { name: 'X', base_url: 'http://localhost:8080/v1' })
    await flushPromises()
    expect(failedDialog.props('saveStatus')).toBe('error')
    expect(failedDialog.props('saveError')).toBe('vendor name conflict')
    expect(failedDialog.props('modelValue')).toBe(true)
    expect(lastToast()).toBeUndefined()
  })

  it('状态矩阵：加载骨架、列表失败错误条 + 重试、0 模型提示、空供应商页面空态', async () => {
    installMocks({ loading: true })
    const loading = await mountSection()
    expect(loading.wrapper.find('.tree-skeleton').exists()).toBe(true)
    expect(loading.wrapper.findAllComponents(AppSkeleton).length).toBeGreaterThanOrEqual(6)
    expect(loading.wrapper.find('.detail-skeleton').exists()).toBe(true)

    installMocks({ vendorsError: 'boom' })
    const failed = await mountSection()
    expect(failed.wrapper.get('.error-bar').text()).toContain('boom')
    await failed.wrapper.get('.error-bar button').trigger('click')
    expect(ctx.vendorsCtx.fetchVendors).toHaveBeenCalledTimes(2)
    expect(ctx.modelsCtx.fetchModels).toHaveBeenCalledTimes(2)

    installMocks({ vendors: [makeVendor({ id: 1, name: 'EmptyVendor' })], models: [] })
    const noModels = await mountSection()
    expect(noModels.wrapper.get('.tree').text()).toContain('还没有模型')
    expect(noModels.wrapper.get('.empty-state--inline').text()).toContain('选择左侧模型查看详情')

    installMocks({ vendors: [] })
    const empty = await mountSection()
    expect(empty.wrapper.text()).toContain('还没有供应商')
    expect(empty.wrapper.find('.models-split').exists()).toBe(false)
  })

  it('保留工具条：自动拉起本地模型开关、向量维度只读块', async () => {
    admin.getHealth.mockResolvedValueOnce({ success: true, data: { auto_start_models: true } })
    admin.setAutoStartModels.mockResolvedValueOnce({ success: true, data: { enabled: false } })
    const { wrapper } = await mountSection()
    const toggle = wrapper.findAllComponents(AppToggle).find(c => c.attributes('aria-label') === '自动拉起本地模型')!
    expect(wrapper.text()).toContain('自动拉起本地模型')
    expect(toggle.props('modelValue')).toBe(true)
    await toggle.get('[role="switch"]').trigger('click')
    await flushPromises()
    expect(admin.setAutoStartModels).toHaveBeenCalledWith(false)
    expect(toggle.props('modelValue')).toBe(false)

    const block = wrapper.getComponent(EmbeddingDimension)
    expect(block.text()).toContain('1024')
    expect(block.text()).toContain('bge-m3')
  })
})

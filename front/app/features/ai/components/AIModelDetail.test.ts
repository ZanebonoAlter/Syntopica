import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import type { AIModel, AIRoute, AIVendor } from '~/types'
import AppToggle from '~/components/ui/AppToggle.vue'

const apiMocks = vi.hoisted(() => ({
  updateModel: vi.fn(),
  testModel: vi.fn(),
  lookupModelMetadata: vi.fn(),
}))
vi.mock('~/api', () => ({
  useAIAdminApi: () => apiMocks,
}))

const routerPush = vi.hoisted(() => vi.fn())
vi.mock('vue-router', () => ({
  useRouter: () => ({ push: routerPush }),
}))
vi.mock('@iconify/vue', () => ({
  Icon: { name: 'Icon', inheritAttrs: true, template: '<span class="icon-stub" aria-hidden="true" />' },
}))

import AIModelDetail from './AIModelDetail.vue'

function makeVendor(partial: Partial<AIVendor> & { id: number; name: string }): AIVendor {
  return {
    provider_type: 'openai_compatible',
    base_url: 'https://api.example.com/v1',
    timeout_seconds: 120,
    thinking_dialect: 'qwen-chat-template',
    structured_output: 'json_schema',
    start_command_configured: false,
    api_key_configured: false,
    enabled: true,
    ...partial,
  }
}

function makeModel(partial: Partial<AIModel> & { id: number; name: string }): AIModel {
  return {
    vendor_id: 1,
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
    vendor: { id: 1, name: '示例供应商', provider_type: 'openai_compatible', base_url: 'https://api.example.com/v1' },
    usable: true,
    ...partial,
  }
}

function makeRoute(capability: string, modelId: number): AIRoute {
  return {
    id: 1,
    name: 'default',
    capability,
    enabled: true,
    description: '',
    max_concurrency: 0,
    route_models: [{
      id: 1,
      route_id: 1,
      model_id: modelId,
      priority: 0,
      thinking_level: null,
      enabled: true,
      model: {
        id: modelId,
        name: 'm1',
        model_kind: 'llm',
        thinking_level: null,
        supports_xhigh_max: false,
        enabled: true,
        status: 'ok',
      },
      vendor: { id: 1, name: 'v' },
    }],
  }
}

function mountDetail(overrides: {
  model?: Partial<AIModel> & { id: number; name: string }
  vendor?: AIVendor | null
  routes?: AIRoute[]
} = {}) {
  const model = makeModel(overrides.model ?? { id: 11, name: 'qwen3-32b' })
  const vendor = overrides.vendor === undefined ? makeVendor({ id: 1, name: '示例供应商' }) : overrides.vendor
  return mount(AIModelDetail, {
    props: { model, vendor, routes: overrides.routes ?? [] },
    global: { stubs: { Icon: true } },
  })
}

function toggle(wrapper: ReturnType<typeof mountDetail>, label: string) {
  return wrapper.findAllComponents(AppToggle).find(c => c.props('label') === label)!
}

describe('AIModelDetail', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('渲染必备字段与信息卡；不出现价格字段', () => {
    const wrapper = mountDetail({
      model: { id: 11, name: 'qwen3-32b', display_name: '主模型', supports_vision: true },
    })
    const modelId = wrapper.get('#model-id').element as HTMLInputElement
    expect(modelId.value).toBe('qwen3-32b')
    expect(modelId.readOnly).toBe(true)
    expect((wrapper.get('#model-display-name').element as HTMLInputElement).value).toBe('主模型')
    expect(wrapper.find('[data-testid="model-kind"]').exists()).toBe(true)
    expect(toggle(wrapper, '启用').props('modelValue')).toBe(true)
    expect(toggle(wrapper, '图片输入').props('modelValue')).toBe(true)
    expect(wrapper.find('[data-testid="model-thinking-level"]').exists()).toBe(true)
    expect(toggle(wrapper, '支持 xhigh / max').exists()).toBe(true)
    expect((wrapper.get('#model-context-window').element as HTMLInputElement).value).toBe('32768')
    expect((wrapper.get('#model-max-output-tokens').element as HTMLInputElement).value).toBe('8192')
    expect(wrapper.get('[data-testid="metadata-source"]').text()).toBe('手工填写')
    expect(wrapper.get('[data-testid="vendor-timeout"]').text()).toContain('120 秒')
    expect(wrapper.get('[data-testid="vendor-timeout"]').text()).toContain('供应商级')
    expect(wrapper.text()).toContain('未被任何能力路由使用')
    expect(wrapper.text()).not.toContain('价格')
    expect(wrapper.text()).not.toContain('缓存读')
    expect(wrapper.text()).not.toContain('最近调用')
  })

  it('embedding 模型不渲染思考区', () => {
    const wrapper = mountDetail({ model: { id: 12, name: 'bge-m3', model_kind: 'embedding' } })
    expect(wrapper.text()).not.toContain('默认思考档')
    expect(wrapper.text()).not.toContain('支持 xhigh / max')
    expect(toggle(wrapper, '图片输入').exists()).toBe(true)
  })

  it('供应商缺省时超时按 600 秒展示', () => {
    const wrapper = mountDetail({ vendor: null })
    expect(wrapper.get('[data-testid="vendor-timeout"]').text()).toContain('600 秒')
  })

  it('填入模型信息命中：写入草稿、来源 models.dev、不自动保存；手改元数据字段重置 manual', async () => {
    const wrapper = mountDetail({ model: { id: 11, name: 'qwen3-32b', context_window: null, max_output_tokens: null } })

    let resolveLookup!: (value: unknown) => void
    apiMocks.lookupModelMetadata.mockImplementationOnce(() => new Promise(r => { resolveLookup = r }))
    await wrapper.get('[data-testid="fill-model-info"]').trigger('click')
    expect(apiMocks.lookupModelMetadata).toHaveBeenLastCalledWith('qwen3-32b', '示例供应商')
    expect(wrapper.get('[data-testid="fill-model-info"]').attributes('disabled')).toBeDefined()

    resolveLookup({
      success: true,
      found: true,
      data: {
        source: 'models.dev',
        provider_id: 'example',
        provider_name: 'Example',
        model_id: 'qwen3-32b',
        model_name: 'Qwen3 32B',
        context_window: 65536,
        max_output_tokens: 16384,
        supports_vision: true,
      },
    })
    await flushPromises()

    expect((wrapper.get('#model-context-window').element as HTMLInputElement).value).toBe('65536')
    expect((wrapper.get('#model-max-output-tokens').element as HTMLInputElement).value).toBe('16384')
    expect(toggle(wrapper, '图片输入').props('modelValue')).toBe(true)
    expect(wrapper.get('[data-testid="metadata-source"]').text()).toBe('models.dev')
    expect(wrapper.text()).toContain('已从 models.dev 填入')
    expect(wrapper.text()).toContain('未保存')
    expect(apiMocks.updateModel).not.toHaveBeenCalled()

    await wrapper.get('#model-context-window').setValue('8000')
    await flushPromises()
    expect(wrapper.get('[data-testid="metadata-source"]').text()).toBe('手工填写')
    expect(wrapper.text()).not.toContain('已从 models.dev 填入')
  })

  it('填入模型信息命中但目录 supports_vision 为 null：不覆盖草稿开关，其余字段仍填入并标 models.dev', async () => {
    apiMocks.lookupModelMetadata.mockResolvedValueOnce({
      success: true,
      found: true,
      data: {
        source: 'models.dev',
        provider_id: 'example',
        provider_name: 'Example',
        model_id: 'qwen3-32b',
        model_name: 'Qwen3 32B',
        context_window: 65536,
        max_output_tokens: 16384,
        supports_vision: null,
      },
    })
    const wrapper = mountDetail({
      model: { id: 11, name: 'qwen3-32b', supports_vision: true, metadata_source: 'manual' },
    })
    await wrapper.get('[data-testid="fill-model-info"]').trigger('click')
    await flushPromises()

    expect(toggle(wrapper, '图片输入').props('modelValue')).toBe(true)
    expect((wrapper.get('#model-context-window').element as HTMLInputElement).value).toBe('65536')
    expect((wrapper.get('#model-max-output-tokens').element as HTMLInputElement).value).toBe('16384')
    expect(wrapper.get('[data-testid="metadata-source"]').text()).toBe('models.dev')
    expect(wrapper.text()).toContain('未保存')
  })

  it('填入模型信息未匹配 / 上游不可用：内联提示且不修改表单与来源', async () => {
    apiMocks.lookupModelMetadata.mockResolvedValueOnce({
      success: true,
      found: false,
      reason: 'not_found',
      message: '未找到',
    })
    const wrapper = mountDetail({ model: { id: 11, name: 'local-model', context_window: 4096, metadata_source: 'manual' } })
    await wrapper.get('[data-testid="fill-model-info"]').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('未找到匹配')
    expect((wrapper.get('#model-context-window').element as HTMLInputElement).value).toBe('4096')
    expect(wrapper.get('[data-testid="metadata-source"]').text()).toBe('手工填写')

    apiMocks.lookupModelMetadata.mockResolvedValueOnce({
      success: false,
      error: 'upstream timeout',
    })
    await wrapper.get('[data-testid="fill-model-info"]').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('models.dev 暂时不可用')
  })

  it('保存提交整表单；成功显示已保存并 emit saved', async () => {
    let resolveSave!: (value: unknown) => void
    apiMocks.updateModel.mockImplementationOnce(() => new Promise(r => { resolveSave = r }))
    const wrapper = mountDetail({
      model: {
        id: 11,
        name: 'qwen3-32b',
        display_name: '旧名',
        context_window: 4096,
        max_output_tokens: 1024,
        thinking_level: 'medium',
        metadata_source: 'manual',
      },
    })

    await wrapper.get('#model-display-name').setValue(' 主模型 ')
    await wrapper.get('#model-context-window').setValue('32768')
    await wrapper.get('#model-max-output-tokens').setValue('8192')
    await toggle(wrapper, '图片输入').get('[role="switch"]').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('未保存')

    await wrapper.get('[data-testid="save-model"]').trigger('click')
    expect(wrapper.get('[data-testid="save-model"]').attributes('disabled')).toBeDefined()
    resolveSave({ success: true, data: { id: 11 } })
    await flushPromises()

    expect(apiMocks.updateModel).toHaveBeenCalledWith(11, {
      display_name: '主模型',
      enabled: true,
      model_kind: 'llm',
      supports_vision: true,
      metadata_source: 'manual',
      context_window: 32768,
      max_output_tokens: 8192,
      thinking_level: 'medium',
      supports_xhigh_max: false,
    })
    expect(wrapper.text()).toContain('已保存')
    expect(wrapper.text()).not.toContain('未保存')
    expect(wrapper.emitted('saved')).toHaveLength(1)
  })

  it('保存失败显示错误与重试，保留草稿；重试成功后恢复', async () => {
    apiMocks.updateModel.mockResolvedValueOnce({ success: false, error: '最大输出不能大于上下文窗口' })
    const wrapper = mountDetail()
    await wrapper.get('#model-context-window').setValue('4096')
    await wrapper.get('#model-max-output-tokens').setValue('8192')
    await wrapper.get('[data-testid="save-model"]').trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('保存失败')
    expect(wrapper.text()).toContain('最大输出不能大于上下文窗口')
    expect((wrapper.get('#model-context-window').element as HTMLInputElement).value).toBe('4096')
    expect((wrapper.get('#model-max-output-tokens').element as HTMLInputElement).value).toBe('8192')

    apiMocks.updateModel.mockResolvedValueOnce({ success: true, data: { id: 11 } })
    await wrapper.get('[aria-label="重试保存"]').trigger('click')
    await flushPromises()
    expect(apiMocks.updateModel).toHaveBeenCalledTimes(2)
    expect(wrapper.emitted('saved')).toHaveLength(1)
  })

  it('测试按钮独立 loading，成功/失败结果内联在按钮旁', async () => {
    let resolveTest!: (value: unknown) => void
    apiMocks.testModel.mockImplementationOnce(() => new Promise(r => { resolveTest = r }))
    const wrapper = mountDetail()

    await wrapper.get('[data-testid="test-model"]').trigger('click')
    expect(wrapper.get('[data-testid="test-model"]').text()).toContain('测试中')
    expect(wrapper.get('[data-testid="test-model"]').attributes('disabled')).toBeDefined()
    resolveTest({ success: true, data: { latency_ms: 234, model_kind: 'llm' }, message: '连接成功' })
    await flushPromises()
    expect(wrapper.text()).toContain('通过 · 耗时 234 ms')
    expect(apiMocks.updateModel).not.toHaveBeenCalled()

    apiMocks.testModel.mockResolvedValueOnce({ success: false, message: 'connection refused' })
    await wrapper.get('[data-testid="test-model"]').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('测试失败：connection refused')
  })

  it('能力路由列表显示中文名并可跳转；空列表显示空态', async () => {
    const wrapper = mountDetail({
      model: { id: 11, name: 'qwen3-32b' },
      routes: [makeRoute('embedding', 11), makeRoute('topic_tagging', 11), makeRoute('summary', 99)],
    })
    const links = wrapper.findAll('.cap-link')
    expect(links.map(link => link.text())).toEqual(['向量嵌入', '主题提取'])
    await links[0]!.trigger('click')
    expect(routerPush).toHaveBeenCalledWith({
      path: '/settings',
      query: { section: 'capability-routes', capability: 'embedding' },
    })
  })

  it('返回模型列表按钮 emit back', async () => {
    const wrapper = mountDetail()
    await wrapper.get('[data-testid="back-to-model-list"]').trigger('click')
    expect(wrapper.emitted('back')).toHaveLength(1)
  })
})

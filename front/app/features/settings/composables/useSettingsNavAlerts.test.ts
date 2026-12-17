import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AIModel, AIRoute } from '~/types'

const apiMocks = vi.hoisted(() => ({
  listModels: vi.fn(),
  listRoutes: vi.fn(),
}))

vi.mock('~/api', () => ({
  useAIAdminApi: () => apiMocks,
}))

import { useSettingsNavAlerts } from './useSettingsNavAlerts'

function makeModel(partial: Partial<AIModel> & { id: number }): AIModel {
  return {
    vendor_id: 1,
    name: `model-${partial.id}`,
    model_kind: 'llm',
    thinking_level: null,
    supports_xhigh_max: false,
    enabled: true,
    status: 'ok',
    last_seen_at: null,
    display_name: null,
    context_window: null,
    max_output_tokens: null,
    supports_vision: false,
    metadata_source: 'manual',
    usable: true,
    ...partial,
  }
}

function makeRoute(capability: string, bindings = 1): AIRoute {
  return {
    id: 1,
    name: 'default',
    capability,
    enabled: true,
    description: '',
    max_concurrency: 0,
    route_models: Array.from({ length: bindings }, (_, index) => ({
      id: index + 1,
      route_id: 1,
      model_id: index + 1,
      priority: index,
      thinking_level: null,
      enabled: true,
      model: {
        id: index + 1,
        name: `m-${index}`,
        model_kind: capability === 'embedding' ? 'embedding' : 'llm',
        thinking_level: null,
        supports_xhigh_max: false,
        enabled: true,
        status: 'ok',
      },
      vendor: { id: 1, name: 'v' },
    })),
  }
}

function fullRoutes(): AIRoute[] {
  return [makeRoute('embedding'), makeRoute('topic_tagging'), makeRoute('digest_polish'), makeRoute('summary')]
}

describe('useSettingsNavAlerts', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    apiMocks.listModels.mockResolvedValue({ success: true, data: [makeModel({ id: 1, usable: true })] })
    apiMocks.listRoutes.mockResolvedValue({ success: true, data: fullRoutes() })
  })

  it('无可用模型（空列表 / 全部 usable=false）时 AI 模型亮红点', async () => {
    apiMocks.listModels.mockResolvedValueOnce({ success: true, data: [] })
    const ctx = useSettingsNavAlerts()
    await ctx.refresh()
    expect(ctx.alerts.value['ai-providers']).toBe(true)
    expect(ctx.alerts.value['capability-routes']).toBe(false)

    apiMocks.listModels.mockResolvedValueOnce({
      success: true,
      data: [makeModel({ id: 1, usable: false }), makeModel({ id: 2, usable: false })],
    })
    await ctx.refresh()
    expect(ctx.alerts.value['ai-providers']).toBe(true)
  })

  it('存在 usable=true 模型时 AI 模型不亮红点', async () => {
    const ctx = useSettingsNavAlerts()
    await ctx.refresh()
    expect(ctx.alerts.value['ai-providers']).toBe(false)
  })

  it('必填能力（embedding / topic_tagging）绑定为空时能力路由亮红点', async () => {
    apiMocks.listRoutes.mockResolvedValueOnce({
      success: true,
      data: [makeRoute('embedding', 0), makeRoute('topic_tagging'), makeRoute('digest_polish')],
    })
    const ctx = useSettingsNavAlerts()
    await ctx.refresh()
    expect(ctx.alerts.value['capability-routes']).toBe(true)

    apiMocks.listRoutes.mockResolvedValueOnce({
      success: true,
      data: [makeRoute('embedding'), makeRoute('digest_polish')],
    })
    await ctx.refresh()
    expect(ctx.alerts.value['capability-routes']).toBe(true)
  })

  it('关键能力（digest_polish）未配置时亮红点', async () => {
    apiMocks.listRoutes.mockResolvedValueOnce({
      success: true,
      data: [makeRoute('embedding'), makeRoute('topic_tagging')],
    })
    const ctx = useSettingsNavAlerts()
    await ctx.refresh()
    expect(ctx.alerts.value['capability-routes']).toBe(true)
  })

  it('仅可选能力未配置时不亮红点', async () => {
    apiMocks.listRoutes.mockResolvedValueOnce({
      success: true,
      data: [makeRoute('embedding'), makeRoute('topic_tagging'), makeRoute('digest_polish')],
    })
    const ctx = useSettingsNavAlerts()
    await ctx.refresh()
    expect(ctx.alerts.value['capability-routes']).toBe(false)
  })

  it('任一接口失败时 fail-open（两项均不亮）', async () => {
    apiMocks.listModels.mockResolvedValueOnce({ success: false, error: 'boom' })
    const ctx = useSettingsNavAlerts()
    await ctx.refresh()
    expect(ctx.alerts.value).toEqual({ 'ai-providers': false, 'capability-routes': false })
    expect(ctx.error.value).toBeTruthy()

    apiMocks.listRoutes.mockRejectedValueOnce(new Error('network'))
    await ctx.refresh()
    expect(ctx.alerts.value).toEqual({ 'ai-providers': false, 'capability-routes': false })
  })

  it('加载中两项均不亮；请求成功返回后按静态规则展示', async () => {
    apiMocks.listModels.mockResolvedValueOnce({ success: true, data: [] })
    let resolveRoutes!: (value: unknown) => void
    apiMocks.listRoutes.mockImplementationOnce(() => new Promise(r => { resolveRoutes = r }))
    const ctx = useSettingsNavAlerts()

    const pending = ctx.refresh()
    expect(ctx.loading.value).toBe(true)
    expect(ctx.alerts.value).toEqual({ 'ai-providers': false, 'capability-routes': false })

    resolveRoutes({ success: true, data: fullRoutes() })
    await pending
    expect(ctx.loading.value).toBe(false)
    expect(ctx.alerts.value['ai-providers']).toBe(true)
  })
})

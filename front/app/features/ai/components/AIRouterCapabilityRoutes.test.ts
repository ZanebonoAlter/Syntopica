import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import type { AIModel, AIRoute, AIRouteModelBinding, ThinkingLevel } from '~/types'
import AppDialog from '~/components/ui/AppDialog.vue'
import { capabilityOrder, routeDescriptions, routeLabels } from '../composables/useAIRoutes'
import AIRouterCapabilityRoutes from './AIRouterCapabilityRoutes.vue'
import CapabilityDetail from './CapabilityDetail.vue'

const api = vi.hoisted(() => ({
  listRoutes: vi.fn(),
  listModels: vi.fn(),
  getDegradations: vi.fn(),
  saveRoute: vi.fn(),
}))
vi.mock('@iconify/vue', () => ({ Icon: { template: '<i />' } }))
vi.mock('~/api', () => ({ useAIAdminApi: () => api }))
vi.mock('~/api/aiAdmin', () => ({ useAIAdminApi: () => api }))
vi.mock('~/composables/useNotify', () => ({ useNotify: () => ({ success: vi.fn(), error: vi.fn() }) }))

type VendorSummary = NonNullable<AIModel['vendor']>
type ModelWithVendor = AIModel & { vendor: VendorSummary }

const VENDOR_L: VendorSummary = { id: 1, name: 'llamacpp-qwen', provider_type: 'openai_compatible', base_url: 'http://10.11.12.111:8080/v1' }
const VENDOR_D: VendorSummary = { id: 2, name: 'DeepSeek', provider_type: 'openai_compatible', base_url: 'https://api.deepseek.com' }

function makeModel(partial: Partial<AIModel> & { id: number, name: string, vendor: VendorSummary }): ModelWithVendor {
  return {
    vendor_id: partial.vendor.id,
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

const MODELS: ModelWithVendor[] = [
  makeModel({ id: 1, name: 'qwythos', vendor: VENDOR_L, thinking_level: 'medium' }),
  makeModel({ id: 2, name: 'deepseek-flash', vendor: VENDOR_D, thinking_level: 'high', supports_xhigh_max: true }),
  makeModel({ id: 3, name: 'qwen3-embedding', vendor: VENDOR_L, model_kind: 'embedding' }),
  makeModel({ id: 5, name: 'vector-next', vendor: VENDOR_D, model_kind: 'embedding' }),
  makeModel({ id: 6, name: 'm-stale', vendor: VENDOR_D, status: 'stale', usable: false }),
  makeModel({ id: 4, name: 'm-disabled', vendor: VENDOR_D, enabled: false, usable: false }),
]

function makeBinding(model: ModelWithVendor, priority: number, thinking_level: ThinkingLevel | null): AIRouteModelBinding {
  return {
    id: priority + 1,
    route_id: 10,
    model_id: model.id,
    priority,
    thinking_level,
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
    vendor: { id: model.vendor.id, name: model.vendor.name },
  }
}

function makeRoute(capability: string, bindings: AIRouteModelBinding[]): AIRoute {
  return { id: 10 + bindings.length, name: 'default', capability, enabled: true, description: '', max_concurrency: 0, route_models: bindings }
}

function buildRoutesFixture(): AIRoute[] {
  return [
    makeRoute('summary', [makeBinding(MODELS[0]!, 0, null), makeBinding(MODELS[1]!, 1, 'low')]),
    makeRoute('topic_tagging', [makeBinding(MODELS[0]!, 0, null)]),
    makeRoute('embedding', [makeBinding(MODELS[2]!, 0, null)]),
  ]
}

enableAutoUnmount(afterEach)
beforeEach(() => {
  vi.resetAllMocks()
  api.listRoutes.mockResolvedValue({ success: true, data: buildRoutesFixture() })
  api.listModels.mockResolvedValue({ success: true, data: MODELS })
  api.getDegradations.mockResolvedValue({ success: true, data: { events: [] } })
  api.saveRoute.mockResolvedValue({ success: true })
})

async function open(query: Record<string, string> = {}) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/settings', component: AIRouterCapabilityRoutes }],
  })
  await router.push({ path: '/settings', query: { section: 'capability-routes', ...query } })
  const page = mount(AIRouterCapabilityRoutes, {
    global: { plugins: [router], stubs: { teleport: true } },
  })
  await flushPromises()
  const select = async (cap: string) => {
    await page.get(`[data-capability="${cap}"]`).trigger('click')
    await flushPromises()
  }
  const pick = async (id: number) => {
    await page.get('[aria-label="添加模型"][popovertarget]').trigger('click')
    await page.get(`[data-model="${id}"]`).trigger('click')
  }
  const click = async (label: string) => {
    const button = page.findAll('button').find(b => b.text() === label)
    if (!button) throw new Error(`没有找到「${label}」`)
    await button.trigger('click')
    await flushPromises()
  }
  const names = () => page.findAll('.chain .model').map(n => n.text())
  const swap = async () => {
    await select('embedding')
    await page.get('[aria-label="移除"]').trigger('click')
    await pick(5)
    await click('保存路由')
  }
  return { page, router, select, pick, click, names, swap }
}

describe('分档与业务说明', () => {
  it('主从分栏渲染；页面无常驻模型池条', async () => {
    const { page } = await open()
    expect(page.get('[data-shell-mode="split"] aside').findAll('[data-capability]')).toHaveLength(9)
    expect(page.findAllComponents(CapabilityDetail)).toHaveLength(1)
    expect(page.get('.cap-detail h2').text()).toBe('向量嵌入')
    expect(page.findAll('.chain')).toHaveLength(1)
    expect(page.find('.model-pool-strip').exists()).toBe(false)
    expect(page.find('.cap-detail [popover] [data-model]').exists()).toBe(true)
    expect(page.find('aside [data-model]').exists()).toBe(false)
  })

  it('三档分组呈现；必填与关键档文案区分', async () => {
    const { page } = await open()
    const groups = page.findAll('.cap-group')
    expect(groups.map(g => g.get('h2').text())).toEqual(['必填', '关键', '可选'])
    expect(groups.map(g => g.findAll('[data-capability]').map(item => item.attributes('data-capability')))).toEqual([
      ['embedding', 'topic_tagging'], ['digest_polish'],
      ['summary', 'open_notebook', 'feed_discovery', 'data_enrichment_news', 'data_enrichment_analysis', 'ai_detection'],
    ])
    expect(groups[0]!.text()).toContain('分析流水线整体停摆')
    expect(groups[1]!.text()).toContain('日报生成不出来，其余不受影响')
    expect(groups[1]!.text()).not.toContain('全局暂停')
    expect(groups[2]!.text()).toContain('不阻断保存')
  })

  it('列表项显示配置状态；已配置时不渲染后果', async () => {
    const { page, select } = await open()
    for (const cap of capabilityOrder) {
      const item = page.get(`[data-capability="${cap}"]`)
      const count = buildRoutesFixture().find(row => row.capability === cap)?.route_models.length
      expect(item.text()).toContain(routeLabels[cap])
      expect(item.get('.state').text()).toBe(count ? `已配 ${count}` : '未配置')
      expect(item.find('.empty').exists()).toBe(!count)
      if (count) {
        await select(cap)
        expect(page.find('.consequence').exists()).toBe(false)
      }
    }
  })

  it('九条能力均有供血说明；供血文案与后端实际调用方一致', async () => {
    const { page, select } = await open()
    const callers: Record<string, string[]> = {
      summary: ['阅读流', '自动总结'], embedding: ['向量嵌入', '语义检索'],
      open_notebook: ['页边注问答', '搜索词生成'], feed_discovery: ['订阅源发现', '精排'],
      data_enrichment_analysis: ['解读', '分析', '评审'], ai_detection: ['文章级', '疑似度判定'],
      topic_tagging: ['标签提取', '版块体检评分', '文章翻译', '原文 / 译文切换'],
      digest_polish: ['日报生成', '聚类', '要闻', '叙事', '关键节点 AI 推荐', '近 14 天'],
      data_enrichment_news: ['话题生命线', '周期归档', '月', '年'],
    }
    for (const cap of capabilityOrder) {
      await select(cap)
      const description = page.get('.cap-detail .description p').text()
      expect(description).toBe(routeDescriptions[cap])
      for (const term of callers[cap]!) expect(description).toContain(term)
      if (cap === 'ai_detection' || cap === 'data_enrichment_news') expect(description).not.toMatch(/日报|标签/)
    }
  })

  it('未收录能力不渲染空说明行', async () => {
    const { page } = await open()
    const detail = page.getComponent(CapabilityDetail)
    const unknown = mount(CapabilityDetail, { props: { ...detail.props(), capability: 'future' }, global: { stubs: { Icon: true } } })
    expect(unknown.find('.description').exists()).toBe(false)
  })

  it('未配置时渲染后果；必填与可选的呈现权重可区分', async () => {
    api.listRoutes.mockResolvedValue({ success: true, data: [] })
    const { page, select } = await open()
    const effects: Record<string, string> = {
      embedding: '关键词', topic_tagging: '文章翻译', digest_polish: '整份日报生成失败，不触发全局暂停',
      summary: '阻塞统计', open_notebook: '整轮问答', feed_discovery: '配置检查',
      data_enrichment_news: '「月」「年」', data_enrichment_analysis: '手动发起', ai_detection: '未判定',
    }
    for (const cap of capabilityOrder) {
      await select(cap)
      const block = page.get('.consequence')
      expect(block.text()).toContain(effects[cap])
      const core = cap === 'embedding' || cap === 'topic_tagging'
      if (core) expect(block.text()).toContain('打标、嵌入、翻译和 AI 判定')
      expect(block.attributes('data-tone')).toBe(core || cap === 'digest_polish' ? 'warning' : 'neutral')
    }
  })
})

describe('绑定链编辑', () => {
  it('点选添加模型；不可选模型标明原因', async () => {
    const { page, pick, names } = await open({ capability: 'topic_tagging' })
    expect(page.findAll('.vendor h4').map(el => el.text())).toEqual([VENDOR_L.name, VENDOR_D.name])
    for (const [id, reason] of [[1, '已在链中'], [3, '不收该类型']] as const) {
      const option = page.get(`[data-model="${id}"]`)
      expect(option.attributes('disabled')).toBeDefined()
      expect(option.text()).toContain(reason)
    }
    expect(page.find('[data-model="4"], [data-model="6"]').exists()).toBe(false)
    await pick(2)
    expect(names()).toEqual(['qwythos', 'deepseek-flash'])
  })

  it('点选调整顺序与移除；保存保留绑定级思考档', async () => {
    const { page, click, names } = await open({ capability: 'summary' })
    const toolbar = page.get('.toolbar')
    expect(toolbar.text()).not.toContain('未保存')
    expect(page.get('.controls').text()).toContain('思考档')
    expect(page.get('.controls').text()).toContain('思考：')
    await page.get('[aria-label="下移"]').trigger('click')
    expect(toolbar.text()).toContain('未保存')
    expect(names()).toEqual(['deepseek-flash', 'qwythos'])
    await page.findAll('[aria-label="上移"]')[1]!.trigger('click')
    expect(names()).toEqual(['qwythos', 'deepseek-flash'])
    await page.get('[aria-label="移除"]').trigger('click')
    expect(names()).toEqual(['deepseek-flash'])
    await page.get('[data-level="high"]').trigger('click')
    await click('保存路由')
    expect(toolbar.text()).not.toContain('未保存')
    expect(toolbar.text()).toContain('已保存')
    expect(api.saveRoute).toHaveBeenCalledExactlyOnceWith('summary', { bindings: [{ model_id: 2, thinking_level: 'high' }] })
  })

  it('拖拽候选到链尾、链内调序', async () => {
    const { page, names } = await open({ capability: 'topic_tagging' })
    const candidate = page.get('[data-model="2"]')
    await candidate.trigger('dragstart')
    await page.get('.chain').trigger('drop')
    await candidate.trigger('dragend')
    expect(names()).toEqual(['qwythos', 'deepseek-flash'])
    const items = page.findAll('ol li')
    await items[1]!.trigger('dragstart')
    await items[0]!.trigger('dragover')
    await items[0]!.trigger('drop')
    expect(names()).toEqual(['deepseek-flash', 'qwythos'])
  })

  it('路由加载失败时禁用保存，重试后恢复；模型加载失败不影响列表切换', async () => {
    api.listRoutes.mockRejectedValueOnce(new Error('路由读取失败'))
    api.listModels.mockRejectedValueOnce(new Error('模型读取失败'))
    const { page, select } = await open()
    expect(page.get('.toolbar button').attributes('disabled')).toBeDefined()
    expect(page.get('aside [role="alert"]').text()).toContain('路由读取失败')
    await page.get('aside [role="alert"] button').trigger('click')
    await flushPromises()
    await select('summary')
    expect(page.get('[role="alert"]').text()).toContain('模型读取失败')
    await page.get('[role="alert"] button').trigger('click')
    await flushPromises()
    expect(page.get('.cap-detail h2').text()).toBe('文章总结')
    expect(api.saveRoute).not.toHaveBeenCalled()
  })

  it('未配置不阻断保存', async () => {
    api.listRoutes.mockResolvedValue({ success: true, data: [] })
    const { pick, click, page } = await open({ capability: 'summary' })
    await pick(1)
    expect(page.find('.consequence').exists()).toBe(false)
    await click('保存路由')
    expect(api.saveRoute).toHaveBeenCalledExactlyOnceWith('summary', { bindings: [{ model_id: 1, thinking_level: null }] })
    expect(page.get('[data-status]').attributes('data-status')).toBe('saved')
  })
})

describe('URL 与主从切换', () => {
  it('选中态可还原', async () => {
    const { page, router, select, click } = await open()
    expect(page.get('.routes-split').attributes('data-view')).toBe('list')
    await select('summary')
    expect(page.get('.routes-split').attributes('data-view')).toBe('detail')
    expect(router.currentRoute.value.query).toEqual({ section: 'capability-routes', capability: 'summary' })
    const refreshed = await open({ capability: String(router.currentRoute.value.query.capability) })
    expect(refreshed.page.get('.cap-detail h2').text()).toBe('文章总结')
    await click('返回能力列表')
    expect(page.get('.routes-split').attributes('data-view')).toBe('list')
  })

  it('非法值回退首项', async () => {
    const { page } = await open({ capability: 'bad' })
    expect(page.get('[aria-current="true"]').attributes('data-capability')).toBe('embedding')
    expect(page.get('.cap-detail h2').text()).toBe('向量嵌入')
  })

  it('定位深链改为选中', async () => {
    const { page, router } = await open({ focus_capability: 'ai_detection' })
    expect(page.get('.cap-detail h2').text()).toBe('AI 生成检测')
    expect(router.currentRoute.value.query).toEqual({ section: 'capability-routes', capability: 'ai_detection' })
    await router.replace({ query: { focus_capability: 'summary' } })
    await flushPromises()
    expect(page.get('.cap-detail h2').text()).toBe('文章总结')
  })
})

describe('向量换绑与保存边界', () => {
  it('更换向量模型弹出确认', async () => {
    const { page, click, swap } = await open()
    expect(page.find('.chain [data-level]').exists()).toBe(false)
    await swap()
    expect(api.saveRoute).not.toHaveBeenCalled()
    expect(page.getComponent(AppDialog).props('size')).toBe('md')
    expect(page.text()).toContain('原模型 qwen3-embedding → 新模型 vector-next')
    expect(page.text()).toContain('取消则保持当前绑定，不保存本次改动')
    const effects = page.get('.swap-effects')
    expect(effects.findAll('li')).toHaveLength(3)
    for (const term of ['维度可能变化', '首次调用前无法预知', '全量重算', '写入会被拒绝', '重建', '精确扫描']) {
      expect(effects.text()).toContain(term)
    }
    expect(effects.text()).not.toMatch(/\d/)
    await click('确认换绑')
    expect(api.saveRoute).toHaveBeenCalledExactlyOnceWith('embedding', { bindings: [{ model_id: 5, thinking_level: null }] })
    await click('保存路由')
    expect(page.find('.swap-effects').exists()).toBe(false)
    expect(api.saveRoute).toHaveBeenCalledTimes(1)
  })

  it('取消确认不写入，回退向量草稿但保留其他修改', async () => {
    const { page, pick, swap, click, names } = await open({ capability: 'topic_tagging' })
    await pick(2)
    await swap()
    await click('取消')
    expect(page.get('.toolbar').text()).toContain('未保存')
    expect(names()).toEqual(['qwen3-embedding'])
    expect(page.get('[data-capability="topic_tagging"]').text()).toContain('已配 2')
    expect(api.saveRoute).not.toHaveBeenCalled()
  })

  it('清空向量绑定不弹确认，即使所有能力都为空', async () => {
    api.listRoutes.mockResolvedValue({ success: true, data: [makeRoute('embedding', [makeBinding(MODELS[2]!, 0, null)])] })
    const { page, click } = await open()
    await page.get('[aria-label="移除"]').trigger('click')
    await click('保存路由')
    expect(page.find('.swap-effects').exists()).toBe(false)
    expect(api.saveRoute).toHaveBeenCalledExactlyOnceWith('embedding', { bindings: [] })
    expect(page.get('.consequence').attributes('data-tone')).toBe('warning')
  })

  it('向量链仅重排也确认；保存失败回退并支持重试', async () => {
    api.listRoutes.mockResolvedValue({ success: true, data: [makeRoute('embedding', [
      makeBinding(MODELS[2]!, 0, null), makeBinding(MODELS[3]!, 1, null),
    ])] })
    api.saveRoute.mockResolvedValueOnce({ success: false, error: '模型不可用' })
    const { page, click, names } = await open()
    await page.get('[aria-label="下移"]').trigger('click')
    await click('保存路由')
    await click('确认换绑')
    expect(page.get('[data-status="error"]').text()).toContain('模型不可用')
    expect(names()).toEqual(['qwen3-embedding', 'vector-next'])
    await page.get('[aria-label="重试保存"]').trigger('click')
    await click('确认换绑')
    expect(names()).toEqual(['vector-next', 'qwen3-embedding'])
    expect(api.saveRoute).toHaveBeenCalledTimes(2)
  })

  it('后续能力写入失败时不重复提交已成功的向量换绑', async () => {
    api.saveRoute.mockResolvedValueOnce({ success: true }).mockResolvedValueOnce({ success: false, error: '失败' })
    const { page, pick, swap, click } = await open({ capability: 'topic_tagging' })
    await pick(2)
    await swap()
    await click('确认换绑')
    await page.get('[aria-label="重试保存"]').trigger('click')
    await flushPromises()
    expect(api.saveRoute.mock.calls.map(call => call[0])).toEqual(['embedding', 'topic_tagging', 'topic_tagging'])
  })

  it('保存成功 emit changed；失败不 emit', async () => {
    const { page, pick, click } = await open({ capability: 'topic_tagging' })
    await pick(2)
    await click('保存路由')
    expect(page.emitted('changed')).toHaveLength(1)

    api.saveRoute.mockResolvedValueOnce({ success: false, error: '写入失败' })
    await page.get('[aria-label="移除"]').trigger('click')
    await click('保存路由')
    expect(page.emitted('changed')).toHaveLength(1)
  })
})

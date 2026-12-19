import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { reactive } from 'vue'

const apiMocks = vi.hoisted(() => ({
  listModels: vi.fn(),
  listRoutes: vi.fn(),
}))
vi.mock('~/api', () => ({
  useAIAdminApi: () => apiMocks,
}))

import SettingsWorkspace from './SettingsWorkspace.vue'

/**
 * SettingsWorkspace 旧键深链重定向（settings-workspace spec：旧 section 键深链重定向 / 非法 tab 值回退）。
 * 9 旧键（6 数据源类 + 3 运行状态类）命中即 router.replace 到复合新键携带 tab=<旧键>。
 */

// 头栏图标本地子集不经插件注册时 Icon 会真实出网拉图标（ETIMEDOUT 噪声，单次 ~130s）
vi.mock('@iconify/vue', () => ({
  Icon: { name: 'Icon', inheritAttrs: true, template: '<span class="icon-stub" aria-hidden="true" />' },
}))

const routeQuery = reactive<Record<string, string>>({})
const replaceMock = vi.fn((to: { query?: Record<string, unknown> }) => {
  for (const k of Object.keys(routeQuery)) delete routeQuery[k]
  if (to.query) {
    for (const [k, v] of Object.entries(to.query)) {
      if (v !== undefined) routeQuery[k] = String(v)
    }
  }
})

vi.mock('vue-router', () => ({
  useRoute: () => ({ query: routeQuery }),
  useRouter: () => ({ replace: replaceMock }),
}))

vi.mock('~/composables/useTheme', () => ({
  useTheme: () => ({ toggleTheme: vi.fn(), isDark: { value: false } }),
}))
vi.mock('~/composables/useOnboarding', () => ({
  useOnboarding: () => ({ startSettingsTour: vi.fn() }),
}))

// 全部 section 实体 stub（本测试只关心导航/重定向，不渲染面板内容）
vi.mock('./SettingsSectionScheduleSettings.vue', () => ({ default: { template: '<div data-testid="schedule" />' } }))
vi.mock('./SettingsSectionFeeds.vue', () => ({ default: { name: 'FeedsStub', template: '<div data-testid="sec-feeds" />' } }))
vi.mock('./SettingsSectionPreferences.vue', () => ({ default: { name: 'PreferencesStub', template: '<div />' } }))
vi.mock('./SettingsSectionMarginNotes.vue', () => ({ default: { name: 'MarginNotesStub', template: '<div />' } }))
vi.mock('~/features/ai/components/AIProviderManagement.vue', () => ({ default: { name: 'AiProvidersStub', emits: ['changed'], template: '<div />' } }))
vi.mock('./SettingsSectionCapabilityRoutes.vue', () => ({ default: { name: 'CapabilityRoutesStub', emits: ['changed'], template: '<div />' } }))
vi.mock('./SettingsSectionDatasourcesNetwork.vue', () => ({ default: { name: 'DatasourcesNetworkStub', template: '<div data-testid="sec-datasources-network" />' } }))
vi.mock('./SettingsSectionRuntimeStatus.vue', () => ({ default: { name: 'RuntimeStatusStub', template: '<div data-testid="sec-runtime-status" />' } }))

function mountWorkspace() {
  return mount(SettingsWorkspace, {
    global: { stubs: { teleport: true } },
  })
}

const LEGACY_CASES: [string, string, string][] = [
  ['firecrawl', 'datasources-network', 'firecrawl'],
  ['bocha', 'datasources-network', 'bocha'],
  // SearXNG 面板已下线（switch-margin-note-search-to-deepseek）：旧键落到 tab=web-search
  ['searxng', 'datasources-network', 'web-search'],
  ['rsshub', 'datasources-network', 'rsshub'],
  ['datasources', 'runtime-status', 'datasource-status'],
  ['proxy', 'datasources-network', 'proxy'],
  ['ai-health', 'runtime-status', 'ai-health'],
  ['queues', 'runtime-status', 'queues'],
  ['schedulers', 'runtime-status', 'schedulers'],
]

function usableModel() {
  return {
    id: 1,
    vendor_id: 1,
    name: 'm1',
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
  }
}

function configuredRoute(capability: string) {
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
      model_id: 1,
      priority: 0,
      thinking_level: null,
      enabled: true,
      model: { id: 1, name: 'm1', model_kind: 'llm', thinking_level: null, supports_xhigh_max: false, enabled: true, status: 'ok' },
      vendor: { id: 1, name: 'v' },
    }],
  }
}

function configuredRoutes() {
  return ['embedding', 'topic_tagging', 'digest_polish'].map(configuredRoute)
}

enableAutoUnmount(afterEach)

beforeEach(() => {
  replaceMock.mockClear()
  apiMocks.listModels.mockReset()
  apiMocks.listRoutes.mockReset()
  apiMocks.listModels.mockResolvedValue({ success: true, data: [usableModel()] })
  apiMocks.listRoutes.mockResolvedValue({ success: true, data: configuredRoutes() })
  for (const k of Object.keys(routeQuery)) delete routeQuery[k]
})

describe('SettingsWorkspace — 旧键深链重定向', () => {
  it('全高 split 承载三区，定时与自动化可深链直达', () => {
    routeQuery.section = 'schedule-settings'
    const wrapper = mountWorkspace()
    expect(wrapper.get('.settings-header__desc').text()).toBe('设置日报与版块升级建议的自动生成时刻')
    expect(wrapper.get('[data-shell-mode="split"]').classes()).toContain('is-full-height')
    expect(wrapper.findAll('aside .settings-sidebar__item')).toHaveLength(8)
    expect(wrapper.find('main [data-testid="schedule"]').exists()).toBe(true)
  })

  it.each(['ai-providers', 'ai-models'])('AI 模型深链 %s 保持可用', (section) => {
    routeQuery.section = section
    expect(mountWorkspace().get('h1').text()).toBe('AI 模型')
  })

  it('切换 section 清除 tab 但保留 capability', async () => {
    Object.assign(routeQuery, { section: 'runtime-status', tab: 'queues', capability: 'summary' })
    const wrapper = mountWorkspace()
    await wrapper.get('[data-onboarding="settings-nav-capability-routes"]').trigger('click')
    expect(routeQuery).toEqual({ section: 'capability-routes', capability: 'summary' })
  })

  it('研究数据源旧 tab 跳到诊断区并保留 capability', () => {
    Object.assign(routeQuery, { section: 'datasources-network', tab: 'datasources', capability: 'summary' })
    mountWorkspace()
    expect(routeQuery).toEqual({ section: 'runtime-status', tab: 'datasource-status', capability: 'summary' })
  })

  for (const [legacyKey, newSection, tab] of LEGACY_CASES) {
    it(`?section=${legacyKey} → ${newSection}&tab=${tab}`, () => {
      routeQuery.section = legacyKey
      mountWorkspace()
      expect(replaceMock).toHaveBeenCalledWith({ query: { section: newSection, tab } })
    })
  }

  it('保留键（feeds 等 5 键）不触发重定向', () => {
    for (const key of ['feeds', 'preferences', 'margin-notes', 'ai-providers', 'capability-routes']) {
      for (const k of Object.keys(routeQuery)) delete routeQuery[k]
      replaceMock.mockClear()
      routeQuery.section = key
      mountWorkspace()
      expect(replaceMock, `保留键 ${key} 不应重定向`).not.toHaveBeenCalled()
    }
  })

  it('新复合键本身不重定向（幂等：重定向落点稳定）', () => {
    routeQuery.section = 'datasources-network'
    routeQuery.tab = 'proxy'
    mountWorkspace()
    expect(replaceMock).not.toHaveBeenCalled()
  })

  it('未知键（含大小写不匹配 PROXY）不重定向，回退默认 section', () => {
    routeQuery.section = 'PROXY'
    const wrapper = mountWorkspace()
    expect(replaceMock).not.toHaveBeenCalled()
    // 回退默认：内容区渲染 feeds
    expect(wrapper.find('[data-testid="sec-feeds"]').exists()).toBe(true)
  })

  it('重定向保留其余 query 参数（如 ?section=proxy&foo=bar）', () => {
    routeQuery.section = 'proxy'
    routeQuery.foo = 'bar'
    mountWorkspace()
    expect(replaceMock).toHaveBeenCalledWith({ query: { section: 'datasources-network', tab: 'proxy', foo: 'bar' } })
  })

  it('旧子 tab 深链 ?section=datasources-network&tab=searxng → tab=web-search', () => {
    routeQuery.section = 'datasources-network'
    routeQuery.tab = 'searxng'
    mountWorkspace()
    expect(replaceMock).toHaveBeenCalledWith({ query: { section: 'datasources-network', tab: 'web-search' } })
  })

  it('非数据源分区的 searxng tab 不触发重定向（子 tab 只属于复合分区）', () => {
    routeQuery.section = 'runtime-status'
    routeQuery.tab = 'searxng'
    mountWorkspace()
    expect(replaceMock).not.toHaveBeenCalled()
  })

  it('无 section 参数时默认 feeds，不重定向', () => {
    const wrapper = mountWorkspace()
    expect(replaceMock).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="sec-feeds"]').exists()).toBe(true)
  })
})

describe('SettingsWorkspace — 侧栏未配置红点', () => {
  it('仅 AI 模型与能力路由两项注入告警并亮红点；子组件 changed 后即时消失', async () => {
    routeQuery.section = 'ai-providers'
    apiMocks.listModels.mockResolvedValue({ success: true, data: [] })
    apiMocks.listRoutes.mockResolvedValue({ success: true, data: [] })
    const wrapper = mountWorkspace()
    await flushPromises()

    const dots = wrapper.findAll('.settings-sidebar .settings-sidebar__dot')
    expect(dots).toHaveLength(2)
    expect(wrapper.find('[data-onboarding="settings-nav-ai-providers"] .settings-sidebar__dot').exists()).toBe(true)
    expect(wrapper.find('[data-onboarding="settings-nav-capability-routes"] .settings-sidebar__dot').exists()).toBe(true)
    expect(wrapper.find('[data-onboarding="settings-nav-feeds"] .settings-sidebar__dot').exists()).toBe(false)

    apiMocks.listModels.mockResolvedValue({ success: true, data: [usableModel()] })
    apiMocks.listRoutes.mockResolvedValue({ success: true, data: configuredRoutes() })
    wrapper.findComponent({ name: 'AiProvidersStub' }).vm.$emit('changed')
    await flushPromises()
    expect(wrapper.findAll('.settings-sidebar .settings-sidebar__dot')).toHaveLength(0)
  })

  it('能力路由子组件 changed 透传后刷新（补齐全路由 → 红点消失）', async () => {
    routeQuery.section = 'capability-routes'
    apiMocks.listRoutes.mockResolvedValue({ success: true, data: [] })
    const wrapper = mountWorkspace()
    await flushPromises()
    expect(wrapper.findAll('.settings-sidebar .settings-sidebar__dot')).toHaveLength(1)

    apiMocks.listRoutes.mockResolvedValue({ success: true, data: configuredRoutes() })
    wrapper.findComponent({ name: 'CapabilityRoutesStub' }).vm.$emit('changed')
    await flushPromises()
    expect(wrapper.findAll('.settings-sidebar .settings-sidebar__dot')).toHaveLength(0)
  })

  it('加载失败 fail-open 不误报；切换 activeSection 会重新拉取', async () => {
    routeQuery.section = 'feeds'
    apiMocks.listModels.mockRejectedValueOnce(new Error('network'))
    const wrapper = mountWorkspace()
    await flushPromises()
    expect(wrapper.findAll('.settings-sidebar .settings-sidebar__dot')).toHaveLength(0)
    expect(apiMocks.listModels).toHaveBeenCalledTimes(1)

    await wrapper.get('[data-onboarding="settings-nav-ai-providers"]').trigger('click')
    await flushPromises()
    expect(apiMocks.listModels).toHaveBeenCalledTimes(2)
  })
})

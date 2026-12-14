import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { reactive } from 'vue'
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
vi.mock('~/features/ai/components/AIProviderManagement.vue', () => ({ default: { name: 'AiProvidersStub', template: '<div />' } }))
vi.mock('./SettingsSectionCapabilityRoutes.vue', () => ({ default: { name: 'CapabilityRoutesStub', template: '<div />' } }))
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

beforeEach(() => {
  replaceMock.mockClear()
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

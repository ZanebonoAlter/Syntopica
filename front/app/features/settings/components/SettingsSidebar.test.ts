import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import SettingsSidebar from './SettingsSidebar.vue'
import type { SectionMeta } from './SettingsWorkspace.vue'

vi.mock('@iconify/vue', () => ({
  Icon: { name: 'Icon', inheritAttrs: true, template: '<span class="icon-stub" aria-hidden="true" />' },
}))

const sections: SectionMeta[] = [
  { key: 'feeds', zone: 'content', label: '订阅源', description: '', icon: 'mdi:rss', component: { name: 'FeedsStub' } },
  { key: 'preferences', zone: 'content', label: '兴趣画像', description: '', icon: 'mdi:account-heart-outline', component: { name: 'PreferencesStub' } },
  { key: 'margin-notes', zone: 'content', label: '页边注', description: '', icon: 'mdi:notebook-outline', component: { name: 'MarginNotesStub' } },
  { key: 'ai-providers', zone: 'config', label: 'AI 模型', description: '', icon: 'mdi:brain', component: { name: 'AiProvidersStub' } },
  { key: 'capability-routes', zone: 'config', label: '能力路由', description: '', icon: 'mdi:routes', component: { name: 'CapabilityRoutesStub' } },
  { key: 'datasources-network', zone: 'config', label: '数据源与网络', description: '', icon: 'mdi:lan-connect', component: { name: 'DatasourcesNetworkStub' } },
  { key: 'schedule-settings', zone: 'config', label: '定时与自动化', description: '', icon: 'mdi:clock-outline', component: {} },
  { key: 'runtime-status', zone: 'diagnostics', label: '运行状态', description: '', icon: 'mdi:monitor-dashboard', component: { name: 'RuntimeStatusStub' } },
]

const GROUP_TITLES = ['内容', '配置', '诊断']

function mountSidebar(mobileOpen = false, customSections: SectionMeta[] = sections) {
  return mount(SettingsSidebar, {
    props: { sections: customSections, activeSection: 'feeds', mobileOpen },
    global: { stubs: { teleport: true } },
  })
}

describe('SettingsSidebar（分组导航渲染）', () => {
  it('渲染 3 个分组标题与全部 8 个导航项', () => {
    const wrapper = mountSidebar()

    const titles = wrapper.findAll('.settings-sidebar__group-title')
    expect(titles).toHaveLength(3)
    for (const title of GROUP_TITLES) {
      expect(titles.map(t => t.text())).toContain(title)
    }

    const items = wrapper.findAll('.settings-sidebar__item')
    expect(items).toHaveLength(8)
    // 每个导航项带 data-onboarding 锚（onboarding tour 依赖）
    expect(wrapper.find('[data-onboarding="settings-nav"]').exists()).toBe(true)
    expect(wrapper.find('[data-onboarding="settings-nav-runtime-status"]').exists()).toBe(true)
  })

  it('分组标题不可点击（纯展示元素，非 button）', () => {
    const wrapper = mountSidebar()
    const title = wrapper.find('.settings-sidebar__group-title')
    expect(title.element.tagName).toBe('P')
    expect(title.attributes('aria-hidden')).toBe('true')
    // 点击组标题不触发 select
    const emitted = () => wrapper.emitted('select')
    title.trigger('click')
    expect(emitted()).toBeUndefined()
  })

  it('点导航项发出 select 事件并带 section 键', async () => {
    const wrapper = mountSidebar()
    await wrapper.find('[data-onboarding="settings-nav-datasources-network"]').trigger('click')
    expect(wrapper.emitted('select')).toEqual([['datasources-network']])
  })

  it('active 态只落在当前 section', () => {
    const wrapper = mountSidebar()
    const activeItems = wrapper.findAll('.settings-sidebar__item--active')
    expect(activeItems).toHaveLength(1)
    expect(activeItems[0]!.text()).toContain('订阅源')
  })

  it('抽屉模式分组结构同构（mobileOpen 时抽屉内同样 3 组 8 项）', () => {
    const wrapper = mountSidebar(true)
    const drawer = wrapper.find('.settings-sidebar-drawer')
    expect(drawer.exists()).toBe(true)
    expect(drawer.findAll('.settings-sidebar__group-title')).toHaveLength(3)
    expect(drawer.findAll('.settings-sidebar__item')).toHaveLength(8)
    // 桌面侧栏与抽屉并存时桌面侧栏仍渲染（媒体查询控制显示）
    expect(wrapper.findAll('.settings-sidebar .settings-sidebar__item')).toHaveLength(8)
  })

  it('仅 AI 模型与能力路由可亮红点：6px --color-error 圆点 + title/无障碍「未配置」', () => {
    const withAlerts = sections.map(section => ({
      ...section,
      alert: section.key === 'ai-providers' || section.key === 'capability-routes',
    }))
    const wrapper = mountSidebar(false, withAlerts)
    const dots = wrapper.findAll('.settings-sidebar .settings-sidebar__dot')
    expect(dots).toHaveLength(2)
    for (const dot of dots) {
      expect(dot.attributes('title')).toBe('未配置')
      expect(dot.attributes('aria-hidden')).toBe('true')
    }
    const aiItem = wrapper.get('[data-onboarding="settings-nav-ai-providers"]')
    const routesItem = wrapper.get('[data-onboarding="settings-nav-capability-routes"]')
    expect(aiItem.find('.settings-sidebar__dot').exists()).toBe(true)
    expect(routesItem.find('.settings-sidebar__dot').exists()).toBe(true)
    expect(aiItem.text()).toContain('未配置')
    expect(routesItem.text()).toContain('未配置')

    // 移动抽屉同构
    const drawerWrapper = mountSidebar(true, withAlerts)
    expect(drawerWrapper.find('.settings-sidebar-drawer').findAll('.settings-sidebar__dot')).toHaveLength(2)
  })

  it('其它导航项即使带 alert 也不渲染红点', () => {
    const withAlerts = sections.map(section => ({
      ...section,
      alert: section.key === 'feeds' || section.key === 'datasources-network',
    }))
    const wrapper = mountSidebar(false, withAlerts)
    expect(wrapper.findAll('.settings-sidebar__dot')).toHaveLength(0)
  })
})

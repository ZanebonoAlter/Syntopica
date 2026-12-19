import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick, reactive } from 'vue'
import SettingsSectionRuntimeStatus from './SettingsSectionRuntimeStatus.vue'
import health from './SettingsSectionAiHealth.vue?raw'
import queues from './SettingsSectionQueues.vue?raw'
import tags from './TagQueuePanel.vue?raw'
import embeddings from '~/features/ai/components/EmbeddingQueuePanel.vue?raw'
import schedulers from './SettingsSectionSchedulers.vue?raw'
import sources from './SettingsSectionDatasourceStatus.vue?raw'

/**
 * 复合 section「运行状态」（settings-workspace spec：复合 section 进入默认子 tab /
 * 子 tab 切换与 URL 承载 / 非法 tab 值回退）。子面板全部 stub 隔离。
 */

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

vi.mock('./SettingsSectionAiHealth.vue', () => ({
  default: { name: 'AiHealthStub', template: '<div data-testid="panel-ai-health" />' },
}))
vi.mock('./SettingsSectionQueues.vue', () => ({
  default: { name: 'QueuesStub', template: '<div data-testid="panel-queues" />' },
}))
vi.mock('./SettingsSectionSchedulers.vue', () => ({
  default: { name: 'SchedulersStub', template: '<div data-testid="panel-schedulers" />' },
}))

vi.mock('./SettingsSectionDatasourceStatus.vue', () => ({
  default: { template: '<div data-testid="panel-datasource-status" />' },
}))

beforeEach(() => {
  replaceMock.mockClear()
  for (const k of Object.keys(routeQuery)) delete routeQuery[k]
  routeQuery.section = 'runtime-status'
})

describe('SettingsSectionRuntimeStatus（复合 section 子 tab）', () => {
  it('诊断面板无可编辑配置控件，AI 健康不再提供自动拉起开关', () => {
    for (const panel of [health, queues, tags, embeddings, schedulers, sources]) {
      expect(panel).not.toMatch(/<(?:input|textarea|select|AppInput|AppSelect|AppToggle)\b|role="switch"/)
    }
    expect(health).not.toContain('自动拉起本地模型')
  })

  it('渲染 4 个子 tab，默认落 AI 健康', () => {
    const wrapper = mount(SettingsSectionRuntimeStatus)
    const tabs = wrapper.findAll('[role="tab"]')
    expect(tabs.map(t => t.text())).toEqual(['AI 健康', '队列', '调度器状态', '数据源连通状态'])
    expect(tabs[0]!.attributes('aria-selected')).toBe('true')
    expect(wrapper.find('[data-testid="panel-ai-health"]').exists()).toBe(true)
  })

  it('切到调度器状态：router.replace 携带 tab=schedulers，面板切换', async () => {
    const wrapper = mount(SettingsSectionRuntimeStatus)
    const tab = wrapper.findAll('[role="tab"]').find(t => t.text() === '调度器状态')!
    await tab.trigger('mousedown')

    expect(replaceMock).toHaveBeenCalledWith({ query: { section: 'runtime-status', tab: 'schedulers' } })
    await nextTick()
    expect(wrapper.find('[data-testid="panel-schedulers"]').exists()).toBe(true)
  })

  it('数据源连通状态可直达', () => {
    routeQuery.tab = 'datasource-status'
    expect(mount(SettingsSectionRuntimeStatus).find('[data-testid="panel-datasource-status"]').exists()).toBe(true)
  })

  it('旧键 3 枚（ai-health/queues/schedulers）作为 tab 值全部合法', () => {
    for (const legacyKey of ['ai-health', 'queues', 'schedulers']) {
      for (const k of Object.keys(routeQuery)) delete routeQuery[k]
      routeQuery.section = 'runtime-status'
      routeQuery.tab = legacyKey
      const wrapper = mount(SettingsSectionRuntimeStatus)
      const selected = wrapper.findAll('[role="tab"]').find(t => t.attributes('aria-selected') === 'true')
      expect(selected, `旧键 ${legacyKey} 应命中子 tab`).toBeDefined()
      wrapper.unmount()
    }
  })

  it('非法 tab 值回默认（AI 健康）并清参数', async () => {
    routeQuery.tab = 'bogus'
    const wrapper = mount(SettingsSectionRuntimeStatus)
    await nextTick()

    expect(replaceMock).toHaveBeenCalledWith({ query: { section: 'runtime-status', tab: undefined } })
    expect(wrapper.find('[data-testid="panel-ai-health"]').exists()).toBe(true)
  })

  it('datasources-network 的 tab 值（如 proxy）对本 section 非法：回默认', async () => {
    routeQuery.tab = 'proxy'
    const wrapper = mount(SettingsSectionRuntimeStatus)
    await nextTick()

    expect(replaceMock).toHaveBeenCalled()
    expect(wrapper.find('[data-testid="panel-ai-health"]').exists()).toBe(true)
  })
})

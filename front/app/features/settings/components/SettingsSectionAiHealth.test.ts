import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'

const healthMock = vi.hoisted(() => ({
  getHealth: vi.fn(),
  getDegradations: vi.fn(),
  getSettings: vi.fn(),
  saveSettings: vi.fn(),
}))

vi.mock('~/api', () => ({
  useAIAdminApi: () => healthMock,
}))

const notifyMock = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  warn: vi.fn(),
}))

vi.mock('~/composables/useNotify', () => ({
  useNotify: () => notifyMock,
}))

const routerPush = vi.hoisted(() => vi.fn())
vi.mock('vue-router', () => ({
  useRouter: () => ({ push: routerPush }),
  useRoute: () => ({ query: {} }),
}))

import SettingsSectionAiHealth from './SettingsSectionAiHealth.vue'

const snapshotFixture = {
  healthy: false,
  checked_at: '2026-08-02T10:00:00Z',
  auto_start_models: false,
  routes: [
    {
      route_name: 'default', capability: 'summary', primary_model: 'p-llm', vendor: 'v-llm',
      model_kind: 'llm', reachable: true, launched_by_backend: false,
      last_checked: '2026-08-02T10:00:00Z', error: '',
    },
    {
      route_name: 'default', capability: 'embedding', primary_model: 'p-emb', vendor: 'v-emb',
      model_kind: 'embedding', reachable: false, launched_by_backend: true,
      last_checked: '2026-08-02T10:00:00Z', error: 'connection refused',
    },
  ],
}

function mountPanel() {
  return mount(SettingsSectionAiHealth, {
    global: { stubs: { Icon: true } },
  })
}

describe('SettingsSectionAiHealth', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    healthMock.getHealth.mockResolvedValue({ success: true, data: snapshotFixture })
    healthMock.getDegradations.mockResolvedValue({
      success: true,
      data: { window: '24h', stats: { calls: 3, degradations: 1, failures: 0 }, events: [] },
    })
    healthMock.getSettings.mockResolvedValue({
      success: true,
      data: { ai_call_log_success_mode: 'off' },
    })
    healthMock.saveSettings.mockResolvedValue({ success: true })
  })

  it('展示整体健康徽标与各路由通断/拉起明细', async () => {
    const wrapper = mountPanel()
    await flushPromises()

    expect(wrapper.text()).toContain('未就绪')
    expect(wrapper.text()).toContain('p-llm')
    expect(wrapper.text()).toContain('p-emb')
    expect(wrapper.text()).toContain('通')
    expect(wrapper.text()).toContain('断')
    expect(wrapper.text()).toContain('已拉起')
    expect(wrapper.text()).toContain('connection refused')
  })

  it('checked_at 为 null 时显示检测中', async () => {
    healthMock.getHealth.mockResolvedValue({
      success: true,
      data: { ...snapshotFixture, checked_at: null },
    })
    const wrapper = mountPanel()
    await flushPromises()
    expect(wrapper.text()).toContain('检测中')
  })

  it('AI 健康仅展示诊断信息，不含自动拉起开关或其他配置控件', async () => {
    const wrapper = mountPanel()
    await flushPromises()

    // 配置控件只允许出现在观测块下方的「调用日志记录」小节，健康快照卡保持纯只读诊断
    const healthCard = wrapper.get('.health-card')
    expect(healthCard.text()).not.toContain('自动拉起本地模型')
    expect(healthCard.find('input, select, textarea, [role="switch"], [role="combobox"], [contenteditable="true"]').exists()).toBe(false)
  })

  it('主模型+供应商两列对齐 DTO（primary_model+vendor），无「主 provider」残留文案', async () => {
    const wrapper = mountPanel()
    await flushPromises()

    const headers = wrapper.findAll('th').map(th => th.text())
    expect(headers).toContain('主模型')
    expect(headers).toContain('供应商')
    expect(headers).not.toContain('主 provider')
    expect(wrapper.text()).toContain('p-llm')
    expect(wrapper.text()).toContain('v-llm')
  })

  it('降级观测块挂在健康快照下方；事件「定位」跳能力路由 section 并携带 focus_capability', async () => {
    healthMock.getDegradations.mockResolvedValue({
      success: true,
      data: {
        window: '24h',
        stats: { calls: 3, degradations: 1, failures: 0 },
        events: [{
          occurred_at: '2026-09-28T02:14:33Z',
          capability: 'topic_tagging',
          from: 0,
          to: 1,
          model: 'qwythos',
          type: 'fallback',
          code: 'timeout',
        }],
      },
    })
    const wrapper = mountPanel()
    await flushPromises()

    expect(wrapper.text()).toContain('降级观测')
    expect(wrapper.text()).not.toContain('窗口内无记录') // 事件非空，不显空态

    const locate = wrapper.get('.evt-row button')
    expect(locate.text()).toContain('定位')
    await locate.trigger('click')
    expect(routerPush).toHaveBeenCalledWith({ query: { section: 'capability-routes', focus_capability: 'topic_tagging' } })
  })

  // ---- 调用日志记录（ai-logging「成功调用记录模式开关」，tasks 4.2）----

  function logModeSelect(wrapper: ReturnType<typeof mountPanel>): HTMLSelectElement {
    return wrapper.get('[data-testid="ai-call-log-mode"]').element as HTMLSelectElement
  }

  it('调用日志记录小节：设置接口返回 sampled 时下拉选中「抽样记录成功（1/10）」', async () => {
    healthMock.getSettings.mockResolvedValue({
      success: true,
      data: { ai_call_log_success_mode: 'sampled' },
    })
    const wrapper = mountPanel()
    await flushPromises()

    expect(wrapper.text()).toContain('调用日志记录')
    const select = logModeSelect(wrapper)
    expect(select.value).toBe('sampled')
    expect(select.options[select.selectedIndex]?.text).toBe('抽样记录成功（1/10）')
    expect(select.disabled).toBe(false)
    expect(select.options.length).toBe(3)
  })

  it('调用日志记录：改选为「全部记录」即调用 saveSettings 写入 all，成功不做任何提示', async () => {
    const wrapper = mountPanel()
    await flushPromises()

    await wrapper.get('[data-testid="ai-call-log-mode"]').setValue('all')
    await flushPromises()

    expect(healthMock.saveSettings).toHaveBeenCalledExactlyOnceWith({ ai_call_log_success_mode: 'all' })
    expect(logModeSelect(wrapper).value).toBe('all')
    expect(wrapper.text()).not.toContain('已切换为')
    expect(notifyMock.success).not.toHaveBeenCalled()
    expect(notifyMock.error).not.toHaveBeenCalled()
    expect(notifyMock.warn).not.toHaveBeenCalled()
  })

  it('调用日志记录：保存失败时下拉回滚到改选前的值并 useNotify().error 后端文案', async () => {
    healthMock.getSettings.mockResolvedValue({
      success: true,
      data: { ai_call_log_success_mode: 'sampled' },
    })
    healthMock.saveSettings.mockRejectedValue(new Error('network down'))
    const wrapper = mountPanel()
    await flushPromises()

    await wrapper.get('[data-testid="ai-call-log-mode"]').setValue('all')
    await flushPromises()

    expect(logModeSelect(wrapper).value).toBe('sampled')
    expect(notifyMock.error).toHaveBeenCalledExactlyOnceWith('network down')
    expect(wrapper.text()).not.toContain('保存失败，已恢复为')
    expect(wrapper.text()).not.toContain('已切换为')
  })

  it('调用日志记录：保存失败且后端无错误文案时回滚并提示兜底文案', async () => {
    healthMock.getSettings.mockResolvedValue({
      success: true,
      data: { ai_call_log_success_mode: 'sampled' },
    })
    healthMock.saveSettings.mockResolvedValue({ success: false })
    const wrapper = mountPanel()
    await flushPromises()

    await wrapper.get('[data-testid="ai-call-log-mode"]').setValue('all')
    await flushPromises()

    expect(logModeSelect(wrapper).value).toBe('sampled')
    expect(notifyMock.error).toHaveBeenCalledExactlyOnceWith('保存失败，已恢复为 抽样记录成功')
    expect(wrapper.text()).not.toContain('保存失败，已恢复为')
  })
})

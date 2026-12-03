import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import type { PreferenceProfileItem } from '~/types/discovery'
import SettingsSectionPreferences from './SettingsSectionPreferences.vue'

const mocks = vi.hoisted(() => ({
  getProfile: vi.fn(),
  recompute: vi.fn(),
  notifySuccess: vi.fn(),
  notifyWarn: vi.fn(),
  notifyError: vi.fn(),
}))

vi.mock('@iconify/vue', () => ({
  Icon: { name: 'Icon', template: '<span />' },
}))

vi.mock('~/api/preferenceProfile', () => ({
  usePreferenceProfileApi: () => ({
    getProfile: mocks.getProfile,
    recompute: mocks.recompute,
  }),
}))

vi.mock('~/composables/useNotify', () => ({
  useNotify: () => ({
    success: mocks.notifySuccess,
    warn: mocks.notifyWarn,
    error: mocks.notifyError,
  }),
}))

function profileItem(overrides: Partial<PreferenceProfileItem> = {}): PreferenceProfileItem {
  return {
    boardId: 'board-1',
    boardLabel: '测试版块',
    source: 'behavior',
    tagWeights: { '利率': 0.9, '流动性': 0.6 },
    lastComputedAt: '2026-12-02T08:00:00Z',
    ...overrides,
  }
}

function mountSection() {
  return mount(SettingsSectionPreferences, {
    global: {
      stubs: {
        NuxtLink: { template: '<a><slot /></a>' },
        AppButton: { template: '<button type="button"><slot /></button>' },
      },
    },
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.getProfile.mockResolvedValue({ success: true, data: [] })
  mocks.recompute.mockResolvedValue({
    success: true,
    data: { BoardsComputed: 1, TagsUsed: 2, ArticleCount: 3 },
  })
})

describe('SettingsSectionPreferences', () => {
  it('loads the profile and renders board, source, and weighted tags', async () => {
    mocks.getProfile.mockResolvedValue({
      success: true,
      data: [
        profileItem(),
        profileItem({
          source: 'seed',
          tagWeights: { '货币政策': 0.8 },
          lastComputedAt: null,
        }),
      ],
    })
    const wrapper = mountSection()
    await flushPromises()

    expect(mocks.getProfile).toHaveBeenCalledOnce()
    expect(wrapper.text()).toContain('测试版块')
    expect(wrapper.text()).toContain('阅读行为')
    expect(wrapper.text()).toContain('问答种子')
    expect(wrapper.text()).toContain('利率')
    expect(wrapper.text()).toContain('流动性')
    expect(wrapper.text()).toContain('货币政策')
    expect(wrapper.text()).toContain('最后计算：未知')
  })

  it('shows the empty-state guidance when no profile exists', async () => {
    const wrapper = mountSection()
    await flushPromises()

    expect(wrapper.text()).toContain('还没有兴趣画像')
    expect(wrapper.text()).toContain('去发现页')
  })

  it('recomputes on request, reports success, and reloads the profile', async () => {
    const wrapper = mountSection()
    await flushPromises()

    await wrapper.findAll('button, [role="button"]').find(button => button.text() === '重新计算')!.trigger('click')
    await flushPromises()

    expect(mocks.recompute).toHaveBeenCalledExactlyOnceWith()
    expect(mocks.notifySuccess).toHaveBeenCalledWith('重算完成：1 个版块、2 个标签')
    expect(mocks.getProfile).toHaveBeenCalledTimes(2)
  })

  it('reports recompute failure without reloading stale profile data', async () => {
    mocks.recompute.mockResolvedValue({ success: false, error: '重算服务不可用' })
    const wrapper = mountSection()
    await flushPromises()

    await wrapper.findAll('button, [role="button"]').find(button => button.text() === '重新计算')!.trigger('click')
    await flushPromises()

    expect(mocks.notifyError).toHaveBeenCalledWith('重算服务不可用')
    expect(mocks.notifySuccess).not.toHaveBeenCalled()
    expect(mocks.getProfile).toHaveBeenCalledOnce()
  })
})

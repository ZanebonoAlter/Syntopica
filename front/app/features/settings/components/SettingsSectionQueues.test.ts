import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import SettingsSectionQueues from './SettingsSectionQueues.vue'

const routeState = vi.hoisted(() => ({
  query: {} as Record<string, string>,
}))

vi.stubGlobal('useRoute', () => routeState)

vi.mock('~/features/ai/components/EmbeddingQueuePanel.vue', () => ({
  default: { name: 'EmbeddingQueuePanel', template: '<div>向量队列面板</div>' },
}))

vi.mock('~/features/settings/components/TagQueuePanel.vue', () => ({
  default: { name: 'TagQueuePanel', template: '<div>标签队列面板</div>' },
}))

function mountSection() {
  return mount(SettingsSectionQueues, { attachTo: document.body })
}

function queueAction(wrapper: ReturnType<typeof mountSection>, label: string) {
  return wrapper.findAll('button, [role="tab"], [role="radio"]')
    .find(action => action.text() === label)!
}

beforeEach(() => {
  routeState.query = {}
})

describe('SettingsSectionQueues', () => {
  it('defaults to the embedding queue and exposes both queue choices', () => {
    const wrapper = mountSection()

    expect(wrapper.findComponent({ name: 'EmbeddingQueuePanel' }).exists()).toBe(true)
    expect(wrapper.findComponent({ name: 'TagQueuePanel' }).exists()).toBe(false)
    expect(wrapper.text()).toContain('Embedding 队列')
    expect(wrapper.text()).toContain('标签队列')
  })

  it('honors the tag queue deep-link query on first render', () => {
    routeState.query = { queue: 'tag' }
    const wrapper = mountSection()

    expect(wrapper.findComponent({ name: 'TagQueuePanel' }).exists()).toBe(true)
    expect(wrapper.findComponent({ name: 'EmbeddingQueuePanel' }).exists()).toBe(false)
  })

  it('switches between queue panels in both directions', async () => {
    const wrapper = mountSection()

    await queueAction(wrapper, '标签队列').trigger('click')
    expect(wrapper.findComponent({ name: 'TagQueuePanel' }).exists()).toBe(true)
    expect(wrapper.findComponent({ name: 'EmbeddingQueuePanel' }).exists()).toBe(false)

    await queueAction(wrapper, 'Embedding 队列').trigger('click')
    expect(wrapper.findComponent({ name: 'EmbeddingQueuePanel' }).exists()).toBe(true)
    expect(wrapper.findComponent({ name: 'TagQueuePanel' }).exists()).toBe(false)
  })

  it('moves between queue choices with ArrowRight and activates the focused choice', async () => {
    const wrapper = mountSection()
    const options = wrapper.findAll('[role="radiogroup"][aria-label="队列切换"] [role="radio"]')
    ;(options[0]!.element as HTMLElement).focus()
    await wrapper.vm.$nextTick()
    await options[0]!.trigger('keydown', { key: 'ArrowRight' })
    expect(document.activeElement).toBe(options[1]!.element)
    await options[1]!.trigger('click')
    expect(wrapper.findComponent({ name: 'TagQueuePanel' }).exists()).toBe(true)
    wrapper.unmount()
  })

  it('falls back to the embedding queue for an unknown query value', () => {
    routeState.query = { queue: 'unknown' }
    const wrapper = mountSection()

    expect(wrapper.findComponent({ name: 'EmbeddingQueuePanel' }).exists()).toBe(true)
    expect(wrapper.findComponent({ name: 'TagQueuePanel' }).exists()).toBe(false)
  })
})

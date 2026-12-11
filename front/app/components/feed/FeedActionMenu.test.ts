import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick, type SetupContext, type VNode } from 'vue'

function isVNode(value: unknown): value is VNode {
  return !!value && typeof value === 'object' && 'type' in value
}

vi.mock('@iconify/vue', () => ({
  Icon: { template: '<span aria-hidden="true" />' },
}))

vi.mock('~/components/ui/AppDropdownMenu.vue', async () => {
  const { cloneVNode, Fragment, h } = await import('vue')
  interface MenuItem { label: string }
  interface MenuProps { open?: boolean; items: MenuItem[] }
  return {
    default: {
      props: ['open', 'items'],
      emits: ['update:open', 'select'],
      setup(props: MenuProps, { slots, emit }: SetupContext) {
        return () => {
          const node = slots.default?.()[0]
          const trigger = node?.type === Fragment
            ? (Array.isArray(node.children) ? node.children[0] : undefined)
            : node
          const content = props.open
            ? h('div', props.items.map(item => h('button', {
              key: item.label,
              role: 'menuitem',
              onClick: (event: MouseEvent) => {
                event.stopPropagation()
                emit('select', item)
                emit('update:open', false)
              },
            }, item.label)))
            : null
          return [
            isVNode(trigger) ? cloneVNode(trigger, { onClick: () => emit('update:open', !props.open) }) : null,
            content,
          ]
        }
      },
    },
  }
})

import FeedActionMenu from './FeedActionMenu.vue'

function mountMenu() {
  const onMarkAsRead = vi.fn()
  const onEdit = vi.fn()
  const wrapper = mount(FeedActionMenu, {
    attachTo: document.body,
    props: { feedId: 'feed-7', feedTitle: '测试订阅源' },
    attrs: { onMarkAsRead, onEdit },
  })
  return { wrapper, onMarkAsRead, onEdit }
}

function menuButton(label: string): HTMLButtonElement {
  const el = [...document.body.querySelectorAll<HTMLButtonElement>('button')]
    .find((button) => button.textContent?.trim() === label)
  expect(el, `menu item ${label}`).toBeTruthy()
  return el!
}

async function clickTrigger(wrapper: ReturnType<typeof mountMenu>['wrapper']): Promise<void> {
  wrapper.find('button').trigger('click')
  await nextTick()
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('FeedActionMenu API', () => {
  it('触发按钮可用，菜单初始关闭且始终可触发', async () => {
    const { wrapper } = mountMenu()
    const trigger = wrapper.find('button')
    expect(trigger.exists()).toBe(true)
    expect(trigger.attributes('disabled')).toBeUndefined()
    expect(document.body.textContent).not.toContain('标记为全部已读')
    expect(document.body.textContent).not.toContain('编辑订阅源')
  })

  it('打开后显示全部菜单项，再次点击触发按钮关闭', async () => {
    const { wrapper } = mountMenu()
    await clickTrigger(wrapper)
    expect(menuButton('标记为全部已读')).toBeTruthy()
    expect(menuButton('编辑订阅源')).toBeTruthy()
    await clickTrigger(wrapper)
    expect(document.body.textContent).not.toContain('标记为全部已读')
    expect(document.body.textContent).not.toContain('编辑订阅源')
  })

  it('点击标记已读携带 feedId，并关闭菜单', async () => {
    const { wrapper, onMarkAsRead, onEdit } = mountMenu()
    await clickTrigger(wrapper)
    menuButton('标记为全部已读').click()
    await nextTick()
    expect(onMarkAsRead).toHaveBeenCalledWith('feed-7')
    expect(onEdit).not.toHaveBeenCalled()
    expect(document.body.textContent).not.toContain('标记为全部已读')
  })

  it('点击编辑携带 feedId，并关闭菜单', async () => {
    const { wrapper, onMarkAsRead, onEdit } = mountMenu()
    await clickTrigger(wrapper)
    menuButton('编辑订阅源').click()
    await nextTick()
    expect(onEdit).toHaveBeenCalledWith('feed-7')
    expect(onMarkAsRead).not.toHaveBeenCalled()
    expect(document.body.textContent).not.toContain('编辑订阅源')
  })
})

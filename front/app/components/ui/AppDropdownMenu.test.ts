import { defineComponent, h, nextTick, ref } from 'vue'
import { DropdownMenu } from 'reka-ui/namespaced'
import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import AppDropdownMenu from './AppDropdownMenu.vue'
import { nestedOverlayZ, Z_INDEX } from './layout-contract'

interface Item { label: string }

// Nuxt UI 外壳用桩替换，菜单交互、Esc、外部点击与焦点恢复由真实 reka 执行。
const UDropdownMenuStub = defineComponent({
  props: {
    open: Boolean,
    disabled: Boolean,
    content: Object,
    ui: Object,
    items: Array as () => Item[],
  },
  emits: ['update:open'],
  setup(props, { slots, emit }) {
    return () => h(DropdownMenu.Root, {
      open: props.open,
      'onUpdate:open': (value: boolean) => emit('update:open', value),
    }, {
      default: () => [
        h(DropdownMenu.Trigger, { asChild: true, disabled: props.disabled }, { default: slots.default }),
        h(DropdownMenu.Portal, {}, {
          default: () => h(DropdownMenu.Content, { ...props.content, 'data-testid': 'menu-content' }, {
            default: () => [
              ...(props.items ?? []).map((item, index) => h(DropdownMenu.Item, {
                key: item.label,
                asChild: true,
              }, {
                default: () => slots.item?.({ item, index }) ?? h('button', item.label),
              })),
              slots.content?.(),
            ],
          }),
        }),
      ],
    })
  },
})

let wrapper: ReturnType<typeof mount> | undefined

function mountMenu(hostZ?: number) {
  const Host = defineComponent({
    setup() {
      const open = ref(false)
      return () => h(AppDropdownMenu, {
        open: open.value,
        hostZ,
        items: [{ label: '编辑' }],
        'onUpdate:open': (value: boolean) => { open.value = value },
      }, {
        default: () => h('button', { 'aria-label': '更多操作', 'data-testid': 'trigger' }, '更多'),
        item: ({ item }: { item: Item }) => h('button', item.label),
      })
    },
  })
  wrapper = mount(Host, {
    attachTo: document.body,
    global: { components: { UDropdownMenu: UDropdownMenuStub } },
  })
  return wrapper
}

async function openMenu() {
  await wrapper!.get('[data-testid="trigger"]').trigger('click')
  await nextTick()
  await new Promise(resolve => setTimeout(resolve, 0))
  await nextTick()
}

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  document.body.innerHTML = ''
})

describe('AppDropdownMenu', () => {
  it('打开后渲染 item 槽菜单', async () => {
    mountMenu()
    await openMenu()
    expect(document.body.querySelector('[role="menu"]')?.textContent).toContain('编辑')
  })

  it('Esc 关闭并恢复触发控件焦点', async () => {
    mountMenu()
    await openMenu()
    const trigger = wrapper!.get('[data-testid="trigger"]').element as HTMLElement
    trigger.focus()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await nextTick()
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(document.body.querySelector('[role="menu"]')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it('点外部关闭', async () => {
    mountMenu()
    await openMenu()
    document.body.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'mouse', bubbles: true }))
    await nextTick()
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(document.body.querySelector('[role="menu"]')).toBeNull()
  })

  it.each([
    [undefined, Z_INDEX.popover],
    [Z_INDEX.dialog, nestedOverlayZ(Z_INDEX.dialog)],
    [Z_INDEX.readingDialog, nestedOverlayZ(Z_INDEX.readingDialog)],
  ])('hostZ=%s 将内容及 reka wrapper 层级绑为 %s', async (hostZ, expected) => {
    mountMenu(hostZ)
    await openMenu()
    const content = document.body.querySelector('[data-testid="menu-content"]') as HTMLElement
    const popper = content.closest('[data-reka-popper-content-wrapper]') as HTMLElement
    expect(content.style.zIndex).toBe(String(expected))
    expect(popper.style.zIndex).toBe(String(expected))
    expect(expected).toBeLessThanOrEqual(Z_INDEX.toast)
  })

  it('aria-label / data-testid 合并到触发器', () => {
    const wrapper = mount(AppDropdownMenu, {
      attrs: { 'aria-label': '操作', 'data-testid': 'menu-trigger' },
      slots: { default: '<button>更多</button>', content: '<p>内容</p>' },
      global: { components: { UDropdownMenu: UDropdownMenuStub } },
    })
    expect(wrapper.find('button').attributes('aria-label')).toBe('操作')
    expect(wrapper.find('button').attributes('data-testid')).toBe('menu-trigger')
  })

  it('disabled 同时禁用 UDropdownMenu 与触发控件', () => {
    const wrapper = mount(AppDropdownMenu, {
      props: { disabled: true },
      slots: { default: '<button>更多</button>', content: '<p>内容</p>' },
      global: { components: { UDropdownMenu: UDropdownMenuStub } },
    })
    expect(wrapper.findComponent(UDropdownMenuStub).props('disabled')).toBe(true)
    expect(wrapper.find('button').attributes('disabled')).toBeDefined()
  })
})

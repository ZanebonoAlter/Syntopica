import { describe, expect, it } from 'vitest'
import { defineComponent } from 'vue'
import { mount } from '@vue/test-utils'
import AppSelect from './AppSelect.vue'
import { nestedOverlayZ, Z_INDEX } from './layout-contract'

const USelect = defineComponent({
  props: ['modelValue', 'items', 'valueKey', 'placeholder', 'disabled', 'size', 'content', 'ariaLabel', 'dataTestid'],
  emits: ['update:modelValue'],
  template: '<div />',
})

function mountSelect(props: Record<string, unknown> = {}) {
  return mount(AppSelect, {
    props: { modelValue: 'b', items: ['a', 'b'], ...props },
    global: { components: { USelect } },
  })
}

describe('AppSelect', () => {
  it('归一化字符串 items，并透传值、占位、尺寸、禁用与可访问属性', () => {
    const wrapper = mountSelect({
      items: ['a', 'b'],
      placeholder: '请选择',
      size: 'sm',
      disabled: true,
      ariaLabel: '分类',
      dataTestid: 'category-select',
    })
    const select = wrapper.findComponent(USelect)
    expect(select.props('items')).toEqual([{ label: 'a', value: 'a' }, { label: 'b', value: 'b' }])
    expect(select.props('valueKey')).toBe('value')
    expect(select.props('modelValue')).toBe('b')
    expect(select.props('placeholder')).toBe('请选择')
    expect(select.props('size')).toBe('sm')
    expect(select.props('disabled')).toBe(true)
    expect(select.props('ariaLabel')).toBe('分类')
    expect(select.props('dataTestid')).toBe('category-select')
  })

  it('对象 items 原样透传，选择时发出 update:modelValue 与 change', async () => {
    const items = [{ label: '甲', value: 'a' }, { label: '乙', value: 'b' }]
    const wrapper = mountSelect({ items })
    const select = wrapper.findComponent(USelect)
    expect(select.props('items')).toEqual(items)
    select.vm.$emit('update:modelValue', 'a')
    expect(wrapper.emitted('update:modelValue')).toEqual([['a']])
    expect(wrapper.emitted('change')).toEqual([['a']])
  })

  it('页内浮层取 popover 档，宿主内浮层取嵌套档并绑定到 content.style', () => {
    expect(mountSelect().findComponent(USelect).props('content').style.zIndex).toBe(Z_INDEX.popover)
    const hostZ = Z_INDEX.readingDialog
    const style = mountSelect({ hostZ }).findComponent(USelect).props('content').style
    expect(style.zIndex).toBe(nestedOverlayZ(hostZ))
    expect(style.zIndex).toBeGreaterThan(hostZ)
  })
})

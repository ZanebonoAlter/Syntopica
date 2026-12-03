import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent } from 'vue'
import AppPagination from './AppPagination.vue'

const UButton = defineComponent({
  props: ['disabled'],
  template: '<button :disabled="disabled"><slot /></button>',
})

describe('AppPagination', () => {
  it('显示页数、总数，并在首末页禁用对应按钮', () => {
    const wrapper = mount(AppPagination, {
      props: { page: 1, total: 30, perPage: 10 },
      global: { components: { UButton } },
    })
    expect(wrapper.get('[data-testid="pagination-info"]').text()).toBe('第 1 / 3 页 · 共 30 条')
    expect(wrapper.get('[data-testid="pagination-prev"]').attributes('disabled')).toBeDefined()
    expect(wrapper.get('[data-testid="pagination-next"]').attributes('disabled')).toBeUndefined()
    expect(wrapper.get('[data-testid="pagination-next"]').attributes('aria-label')).toBe('下一页')
  })

  it('上一页 / 下一页同时发出 update:page 与 change', async () => {
    const wrapper = mount(AppPagination, {
      props: { page: 2, total: 30, perPage: 10 },
      global: { components: { UButton } },
    })
    await wrapper.get('[data-testid="pagination-next"]').trigger('click')
    await wrapper.get('[data-testid="pagination-prev"]').trigger('click')
    expect(wrapper.emitted('update:page')).toEqual([[3], [1]])
    expect(wrapper.emitted('change')).toEqual([[3], [1]])
  })

  it('空列表保留一页且两向禁用，越界页码仅做展示钳制', async () => {
    const empty = mount(AppPagination, {
      props: { page: 4, total: 0, perPage: 10 },
      global: { components: { UButton } },
    })
    expect(empty.get('[data-testid="pagination-info"]').text()).toBe('第 1 / 1 页 · 共 0 条')
    expect(empty.get('[data-testid="pagination-prev"]').attributes('disabled')).toBeDefined()
    expect(empty.get('[data-testid="pagination-next"]').attributes('disabled')).toBeDefined()
    await empty.get('[data-testid="pagination-next"]').trigger('click')
    expect(empty.emitted('update:page')).toBeUndefined()
  })
})

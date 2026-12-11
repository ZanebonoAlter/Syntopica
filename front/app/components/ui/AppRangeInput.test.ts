import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import AppRangeInput from './AppRangeInput.vue'

it('滑杆保留原生范围和可访问值，输入时发出数值', async () => {
  const wrapper = mount(AppRangeInput, {
    props: { modelValue: 16.8, min: 0, max: 24, step: 0.01, ariaLabel: '地图时间', ariaValueText: '16:48' },
  })
  const input = wrapper.get<HTMLInputElement>('input[type="range"]')
  expect(input.attributes('aria-label')).toBe('地图时间')
  expect(input.attributes('aria-valuetext')).toBe('16:48')
  expect(input.element.max).toBe('24')
  await input.setValue('21.5')
  expect(wrapper.emitted('update:modelValue')).toEqual([[21.5]])
  wrapper.unmount()
})

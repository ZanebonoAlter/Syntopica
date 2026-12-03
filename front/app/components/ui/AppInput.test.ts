import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import AppInput from './AppInput.vue'

function mountInput(props: Record<string, unknown> = {}, attrs: Record<string, unknown> = {}) {
  return mount(AppInput, { props, attrs })
}

describe('AppInput', () => {
  it('保留全部输入 props 与 inputId 关联', () => {
    const wrapper = mountInput({
      modelValue: '0.5',
      type: 'number',
      placeholder: '阈值',
      step: '0.01',
      min: '0',
      max: '1',
      maxlength: 4,
      inputId: 'threshold',
    })
    const input = wrapper.get('input')
    expect(input.attributes()).toMatchObject({
      id: 'threshold',
      type: 'number',
      value: '0.5',
      placeholder: '阈值',
      step: '0.01',
      min: '0',
      max: '1',
      maxlength: '4',
    })
  })

  it('文本输入发出字符串，数字输入发出 number / 空字符串', async () => {
    const wrapper = mountInput({ type: 'text' })
    await wrapper.get('input').setValue('abc')
    expect(wrapper.emitted('update:modelValue')).toEqual([['abc']])
    await wrapper.setProps({ type: 'number' })
    await wrapper.get('input').setValue('2.5')
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([2.5])
    await wrapper.get('input').setValue('')
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([''])
  })

  it('保留 disabled、error 文案与 class / data 透传', () => {
    const wrapper = mountInput({ disabled: true, error: '不能为空' }, {
      class: 'caller-class',
      'data-testid': 'field',
    })
    expect(wrapper.get('input').attributes('disabled')).toBeDefined()
    expect(wrapper.get('.app-input-error').text()).toBe('不能为空')
    expect(wrapper.get('.app-input').classes()).toContain('is-error')
    expect(wrapper.classes()).toContain('caller-class')
    expect(wrapper.attributes('data-testid')).toBe('field')
  })

  it('焦点样式只使用 focus-visible', () => {
    const source = readFileSync(resolve(process.cwd(), 'app/components/ui/AppInput.vue'), 'utf8')
    expect(source).toContain('.app-input:focus-visible')
    expect(source).not.toContain('.app-input:focus {')
  })
})

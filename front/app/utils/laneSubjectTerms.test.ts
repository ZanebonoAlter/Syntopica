import { describe, expect, it } from 'vitest'
import { codePointLength, laneSubjectTermError } from './laneSubjectTerms'

describe('codePointLength', () => {
  it('按码点计数，与后端 []rune 同口径（UTF-16 length 会把 emoji 算成 2）', () => {
    expect('🚀'.length).toBe(2)
    expect(codePointLength('🚀')).toBe(1)
    expect(codePointLength('深度求索dsh')).toBe(7)
  })
})

describe('laneSubjectTermError', () => {
  it('通过的返回 null，四种拒绝各给固定文案', () => {
    expect(laneSubjectTermError('DeepSeek', [])).toBeNull()
    expect(laneSubjectTermError('🚀'.repeat(100), [])).toBeNull()

    expect(laneSubjectTermError('', [])).toBe('请输入主体词或别名')
    expect(laneSubjectTermError('🚀'.repeat(101), [])).toBe('主体词或别名不能超过 100 字')
    expect(laneSubjectTermError('新词', Array.from({ length: 30 }, (_, i) => `词${i}`))).toBe('主体词或别名最多 30 个')
    expect(laneSubjectTermError('deepseek', ['DeepSeek'])).toBe('该词已存在')
  })
})

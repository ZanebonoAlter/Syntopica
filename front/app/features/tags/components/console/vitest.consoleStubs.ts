import { vi } from 'vitest'

// 公式展开与真实排版由 ArchiveMatchPopover.test.ts 覆盖，宿主只需传递公式。
vi.mock('~/components/KaTeXRender.vue', () => ({
  default: { name: 'KaTeXRender', props: ['latex', 'display'], template: '<div />' },
}))

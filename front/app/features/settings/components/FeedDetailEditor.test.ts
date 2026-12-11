/**
 * FeedDetailEditor — unify-feed-summary-toggles FE-1..FE-5。
 *
 * 词汇表统一渲染（四 toggle 名称/说明、无「内容补全」旧名）、切换 toggle 走
 * update-feed 单字段 PATCH 事件、总结重试上限 select、RSS 地址编辑保存。
 */
import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import FeedDetailEditor from './FeedDetailEditor.vue'
import AppToggle from '~/components/ui/AppToggle.vue'
import type { RssFeed } from '~/types'

vi.mock('@iconify/vue', () => ({
  Icon: { name: 'Icon', template: '<span />' },
}))
vi.mock('~/components/feed/FeedIcon.vue', () => ({
  default: { name: 'FeedIcon', template: '<i />' },
}))
vi.mock('./FeedSourceQualityBlock.vue', () => ({
  default: { name: 'FeedSourceQualityBlock', template: '<div />' },
}))

function createFeed(overrides: Partial<RssFeed> = {}): RssFeed {
  return {
    id: '7',
    title: 'Test Feed',
    description: '',
    url: 'https://example.com/feed.xml',
    category: '',
    articleCount: 3,
    unreadCount: 0,
    articleSummaryEnabled: true,
    completionOnRefresh: false,
    maxCompletionRetries: 3,
    firecrawlEnabled: true,
    taggingEnabled: true,
    autoTranslate: false,
    ...overrides,
  } as RssFeed
}

function mountEditor(feedOverrides: Partial<RssFeed> = {}) {
  return mount(FeedDetailEditor, {
    props: {
      feed: createFeed(feedOverrides),
      categories: [],
      refreshOptions: [{ label: '关闭', value: 0 }],
      maxArticlesOptions: [{ label: '100 篇', value: 100 }],
      loading: false,
    },
    global: {
      components: { AppToggle },
    },
  })
}

describe('FeedDetailEditor 词汇表与字段（unify-feed-summary-toggles）', () => {
  it('FE-1: 渲染词汇表四 toggle 名称与说明文案，无旧名「内容补全」', () => {
    const wrapper = mountEditor()
    const text = wrapper.text()

    expect(text).toContain('AI 总结')
    expect(text).toContain('为文章生成 AI 整理稿；开启后文章页可手动生成')
    expect(text).toContain('刷新后自动总结')
    expect(text).toContain('新文章自动排队总结；关闭后仅手动生成')
    expect(text).toContain('全文抓取')
    expect(text).toContain('用 Firecrawl 抓取完整正文供阅读，与总结独立')
    expect(text).toContain('AI 打标签')
    expect(text).toContain('自动为文章生成主题标签')

    // 旧名不得再出现
    expect(text).not.toContain('内容补全')
    expect(text).not.toContain('刷新时自动补全')
    // 四条处理管线开关 + AI 生成检测 + 自动翻译（add-feed-auto-translate）
    expect(text).toContain('AI 生成检测')
    expect(text).toContain('自动翻译')
    expect(text).toContain('正文就绪后自动翻译成中文，预览里可切回原文；只影响开启后的新文章')
    expect(wrapper.findAll('.feed-detail__toggle-row')).toHaveLength(6)
  })

  it('FE-2: 切换「AI 总结」toggle → update-feed(article_summary_enabled)', async () => {
    const wrapper = mountEditor()
    const toggles = wrapper.findAllComponents(AppToggle)
    // toggle 顺序与模板一致：AI 总结 → 刷新后自动总结 → 全文抓取 → AI 打标签
    await toggles[0]!.find('.app-toggle__track').trigger('click')

    expect(wrapper.emitted('update-feed')).toBeTruthy()
    expect(wrapper.emitted('update-feed')![0]).toEqual(['7', 'article_summary_enabled', false])
  })

  it('FE-3: 切换「刷新后自动总结」toggle → update-feed(completion_on_refresh)', async () => {
    const wrapper = mountEditor({ completionOnRefresh: false })
    const toggles = wrapper.findAllComponents(AppToggle)
    await toggles[1]!.find('.app-toggle__track').trigger('click')

    expect(wrapper.emitted('update-feed')![0]).toEqual(['7', 'completion_on_refresh', true])
  })

  it('FE-4: 总结重试上限 select 变更 → update-feed(max_completion_retries)', async () => {
    const wrapper = mountEditor({ maxCompletionRetries: 3 })
    const selects = wrapper.findAll('select')
    // 表单 select 顺序：分类 → 自动刷新 → 最大文章数 → 总结重试上限
    const retrySelect = selects[3]!
    await retrySelect.setValue('5')

    expect(wrapper.emitted('update-feed')![0]).toEqual(['7', 'max_completion_retries', 5])
  })

  it('FE-5: RSS 地址编辑后保存 → update-feed(url)；未修改时保存按钮禁用', async () => {
    const wrapper = mountEditor()
    const input = wrapper.find('input[type="url"]')
    expect((input.element as HTMLInputElement).value).toBe('https://example.com/feed.xml')

    // 未修改：保存按钮禁用
    const saveBtn = wrapper.findAll('button').find(b => b.text() === '保存')!
    expect(saveBtn.attributes('disabled')).toBeDefined()

    await input.setValue('https://example.com/renamed.xml')
    await saveBtn.trigger('click')

    expect(wrapper.emitted('update-feed')![0]).toEqual(['7', 'url', 'https://example.com/renamed.xml'])
  })

  it('即时保存失败信号回滚分类与 RSS 草稿', async () => {
    const wrapper = mountEditor()
    await wrapper.get('input[type="url"]').setValue('https://example.com/draft.xml')
    await wrapper.setProps({ saveError: '更新失败' })

    expect((wrapper.get('input[type="url"]').element as HTMLInputElement).value)
      .toBe('https://example.com/feed.xml')
  })

  it('FE-6: 「AI 生成检测」默认关闭、切换即时保存，且与「AI 打标签」互不联动', async () => {
    const wrapper = mountEditor({ taggingEnabled: true })
    const rows = wrapper.findAll('.feed-detail__toggle-row')
    const taggingRow = rows.find(row => row.text().includes('AI 打标签'))!
    const detectionRow = rows.find(row => row.text().includes('AI 生成检测'))!

    // 默认关闭（feed 未带 aiDetectionEnabled 也归一为关，不假装已开启）
    expect(detectionRow.find('.app-toggle__track').attributes('data-state')).not.toBe('checked')

    // 就地切换即时保存：单字段 PATCH，不弹确认、不需额外保存按钮
    await detectionRow.find('.app-toggle__track').trigger('click')
    expect(wrapper.emitted('update-feed')![0]).toEqual(['7', 'ai_detection_enabled', true])
    expect(wrapper.emitted('update-feed')).toHaveLength(1)

    // 互不联动：只发检测一个字段，「AI 打标签」保持原态
    expect(taggingRow.find('.app-toggle__track').attributes('data-state')).toBe('checked')
    expect(wrapper.emitted('update-feed')!.some(args => args[1] === 'tagging_enabled')).toBe(false)
  })

  it('FE-7: 「自动翻译」默认关闭、受控即时保存，保存失败不自行翻转', async () => {
    const wrapper = mountEditor({ autoTranslate: false })
    const row = wrapper.get('[data-testid="feed-toggle-auto-translate"]')
    const track = row.get('.app-toggle__track')

    expect(track.attributes('data-state')).not.toBe('checked')
    await track.trigger('click')
    expect(wrapper.emitted('update-feed')![0]).toEqual(['7', 'auto_translate', true])

    // 组件不乐观写：父级保存成功并回传新 prop 前保持原态
    expect(track.attributes('data-state')).not.toBe('checked')
    await wrapper.setProps({ saveError: '保存失败' })
    expect(track.attributes('data-state')).not.toBe('checked')

    await wrapper.setProps({ feed: createFeed({ autoTranslate: true }) })
    expect(row.get('.app-toggle__track').attributes('data-state')).toBe('checked')
  })
})

describe('FeedDetailEditor 删除入口（align-feed-delete-button）', () => {
  it('删除按钮走标准危险图标控件，并保留可访问名称', () => {
    const wrapper = mountEditor()
    const delBtn = wrapper.get('button[aria-label="删除订阅源"]')

    // 危险实心 + 小尺寸标签透传（AppButton → UButton）
    expect(delBtn.attributes('data-color')).toBe('error')
    expect(delBtn.attributes('data-variant')).toBe('solid')
    expect(delBtn.attributes('data-size')).toBe('sm')
    // 图标模式 + 固定方形：AppButton 在 iconOnly 下清掉库内边距，图标不被压缩
    expect(delBtn.classes().join(' ')).toContain('size-[34px]')
    // 旧自绘样式类不得回归
    expect(delBtn.classes()).not.toContain('feed-detail__delete-btn')
  })

  it('刷新中（loading）删除按钮不可用', async () => {
    const wrapper = mountEditor()
    expect(wrapper.get('button[aria-label="删除订阅源"]').attributes('disabled')).toBeUndefined()

    await wrapper.setProps({ loading: true })
    expect(wrapper.get('button[aria-label="删除订阅源"]').attributes('disabled')).toBeDefined()
  })

  it('点击删除只发 delete-feed 事件，不自行删数据', async () => {
    const wrapper = mountEditor()
    await wrapper.get('button[aria-label="删除订阅源"]').trigger('click')

    // 独占：只发 delete-feed（`click` 是 trigger 自带的原生事件），不顺带触发保存/刷新事件
    const customEvents = Object.keys(wrapper.emitted()).filter(name => name !== 'click')
    expect(customEvents).toEqual(['delete-feed'])
    expect(wrapper.emitted('delete-feed')![0]).toEqual(['7'])
  })
})

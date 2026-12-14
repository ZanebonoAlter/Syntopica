import { computed, ref } from 'vue'
import { useAIAdminApi } from '~/api'
import type { AIRoute, RouteSaveRequest } from '~/types'

// routeLabels/capabilityOrder 同时是「能力路由」UI 的渲染白名单与文案表。
// data_enrichment_news/analysis 历史性遗漏于白名单导致设置页看不到这两条 route、
// 也无法为「数据分析」单独配强模型；open_notebook（页边注问答）同理——均已补上。
export const routeLabels: Record<string, string> = {
  summary: '文章总结',
  topic_tagging: '主题提取',
  digest_polish: '日报润色',
  embedding: '向量嵌入',
  open_notebook: '页边注问答',
  feed_discovery: '订阅源发现',
  data_enrichment_news: '新闻总结',
  data_enrichment_analysis: '数据分析',
  ai_detection: 'AI 生成检测',
}

// 必填档只对应 aihealth.coreHealthCapabilities；日报聚类失败不影响全局暂停门。
export const routeTiers = [
  { key: 'required', label: '必填', hint: '缺任意一条，分析流水线整体停摆', capabilities: ['embedding', 'topic_tagging'] },
  { key: 'critical', label: '关键', hint: '缺了日报生成不出来，其余不受影响', capabilities: ['digest_polish'] },
  {
    key: 'optional', label: '可选', hint: '未配置不阻断保存',
    capabilities: ['summary', 'open_notebook', 'feed_discovery', 'data_enrichment_news', 'data_enrichment_analysis', 'ai_detection'],
  },
] as const

export type RouteTier = typeof routeTiers[number]
export const capabilityOrder: string[] = routeTiers.flatMap(tier => [...tier.capabilities])

const paused = '触发全局暂停：打标、嵌入、翻译和 AI 判定停止领取新任务，分析类定时任务跳过。'
export const routeConsequences: Record<string, string[]> = {
  embedding: [paused, '语义搜索退回纯关键词搜索，标签向量生成失败后会延迟重试。'],
  topic_tagging: [paused, '文章无法提取标签。文章翻译与打标签共用这条路由，也无法生成译文。'],
  digest_polish: ['聚类失败会导致整份日报生成失败，不触发全局暂停。', '单独生成线程失败时改用标签锚定，要闻生成失败时返回空列表。'],
  summary: ['依次尝试备用配置，最后尝试任一已启用的模型。都不可用时，文章不生成总结，计入配置阻塞统计。'],
  open_notebook: ['页边注整轮问答会报错。若只是联网搜索失败，仍可继续问答。'],
  feed_discovery: ['订阅源发现无法通过配置检查，不发起模型调用，首页提示「发现引擎没配」。'],
  data_enrichment_news: ['周期归档摘要生成失败，泳道趋势的「月」「年」档没有新数据。'],
  data_enrichment_analysis: ['手动发起数据解读、分析或评审时会直接报错。'],
  ai_detection: ['文章保持「未判定」，不影响打标签或其他能力。'],
}

// routeDescriptions：能力详情的「供血对象」说明（与 routeLabels 同源维护，
// 缺省不渲染说明行）。口径必须与后端真实调用方一致，勿凭名字猜：
// - digest_polish 供血日报生成 + 泳道动态/泳道趋势「近 14 天」档
//   （topicgraph daily_report.* / lane_snapshot LLM 调用），含日报关键节点
//   AI 推荐（daily_report.key_event_recommend）；
// - topic_tagging 供血标签提取与语义操作，含版块体检 LLM 评分
//   （tagmanagement.board_health_checkup，版块评分徽章/评语来源）与文章翻译
//   （reader.article_translate，阅读页原文 / 译文切换的译文来源）；
// - data_enrichment_news 供血话题生命线周期归档摘要
//   （data_enrichment.summarize_context，月/年定时任务生成）=
//   泳道趋势「月」「年」档数据源，与日报无关。
// - ai_detection 只供血文章级 AI 生成疑似度判定（判断正文是否疑似 AI 撰写），
//   与标签打标、日报生成都不共用绑定（design D5）。
export const routeDescriptions: Record<string, string> = {
  summary: '阅读流文章自动总结',
  topic_tagging: '标签提取与语义操作（含版块体检评分）与文章翻译（阅读页原文 / 译文切换）',
  digest_polish: '日报生成（聚类/要闻/叙事/关键节点 AI 推荐）与泳道趋势「近 14 天」档',
  embedding: '文章向量嵌入（语义检索）',
  open_notebook: '日报页边注问答（含搜索词生成）',
  feed_discovery: '订阅源发现推荐精排',
  data_enrichment_news: '话题生命线周期归档摘要（泳道趋势「月」「年」档）',
  data_enrichment_analysis: '数据增强三角色编排（解读/分析/评审）',
  ai_detection: '文章级 AI 生成疑似度判定（判断文章正文是否疑似 AI 撰写）',
}

/**
 * 能力路由列表与保存（ai-provider-model-overhaul D8）。
 * saveRoute 带 saving 锁防重复提交；保存体为全删全建绑定列表
 * （[{model_id, thinking_level?}]，类型约束由后端 UpsertRouteModels 校验并透传错误文案）。
 */
export function useAIRoutes() {
  const routes = ref<AIRoute[]>([])
  const loading = ref(false)
  const saving = ref(false)
  const error = ref<string | null>(null)

  /** 按 capability 索引（每能力一条绑定链） */
  const routeByCapability = computed<Record<string, AIRoute>>(() => {
    const index: Record<string, AIRoute> = {}
    for (const route of routes.value) index[route.capability] = route
    return index
  })

  /** apiClient 对网络失败透传原始 TypeError 文案（如「Failed to fetch」），映射成中文；后端返回的文案原样保留 */
  function errorMessage(err: unknown, fallback: string): string {
    const message = err instanceof Error ? err.message : ''
    if (!message || /^Failed to fetch$|NetworkError|Load failed/i.test(message)) return fallback
    return message
  }

  async function fetchRoutes(): Promise<AIRoute[]> {
    loading.value = true
    error.value = null
    try {
      const res = await useAIAdminApi().listRoutes()
      if (!res.success) throw new Error(res.error || '加载能力路由失败')
      routes.value = res.data || []
      return routes.value
    } catch (err) {
      error.value = errorMessage(err, '加载能力路由失败，请检查网络后重试')
      return []
    } finally {
      loading.value = false
    }
  }

  /** 保存单条能力的绑定链；成功后刷新缓存（顺位/绑定以后端真值为准） */
  async function saveRoute(capability: string, data: RouteSaveRequest): Promise<boolean> {
    if (saving.value) return false
    saving.value = true
    error.value = null
    try {
      const res = await useAIAdminApi().saveRoute(capability, data)
      if (!res.success) throw new Error(res.error || `保存 ${routeLabels[capability] || capability} 路由失败`)
      await fetchRoutes()
      return true
    } catch (err) {
      error.value = errorMessage(err, '保存路由失败，请检查网络后重试')
      return false
    } finally {
      saving.value = false
    }
  }

  return {
    routes,
    loading,
    saving,
    error,
    fetchRoutes,
    routeByCapability,
    saveRoute,
  }
}

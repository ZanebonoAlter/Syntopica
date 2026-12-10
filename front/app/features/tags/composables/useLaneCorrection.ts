/**
 * 泳道修正工作面 · 状态机（lane-manual-correction-loop 5.1–5.10）。
 *
 * 契约来源：delta spec `specs/lane-correction-surface/spec.md`（工作面主契约）+
 * `specs/workshop-lane-compose/spec.md`（修正模式与新建模式草稿隔离）+
 * ui-design「Layout Contract / Interaction Contract / State Matrix / 展示字段溯源」。
 *
 * 口径与红线（本文件是唯一口径，组件层只渲染）：
 * - **查看与选入分离**（5.5）：点画布节点只改 `focusId`（选中态），成员数不变；
 *   成员集合只由明确的加入 / 移出 / 加回操作改变。
 * - **移除 = 直接解除归属**：`PATCH /daily-reports/sections/:id/assignment` body `{topic_id: null}`
 *   ——不弹去处选择器；内容仍在，仍可再参与候选（D4）。
 * - **加回 / 加入 = 归回本泳道**：body `{topic_id: 本泳道}`；只对「当前无归属」的节点有效。
 * - **首义 = 人工选定的同版块节点**，与段落归属独立：选择池是**同版块全部段落**
 *   （本泳道成员 + 其它泳道段落 + 无归属段落，均须有可用向量）；移出成员不改首义选择集，
 *   选外部段落只改首义定义、不改该段落的归属。
 *   **写入口单一**：所有落库都经 `submitChange`（assignment / anchor / rename / constraint），且只在
 *   `saveDraft()` 里被调用——工作面内的每次操作只改草稿（I12），组件层不感知。
 * - **草稿 = 工作副本 vs 基线的差**（I12）：归属 / 首义 / 泳道名 / 辅助标签各自持一份「最近一次已知的服务端
 *   基线」（`baselineAssignment` / `baselineAnchor` / `baselineLabel` / `constraintBaseline`），草稿项由
 *   工作副本与基线 diff 派生——同一节点反复加入 / 移出只留最终意图，回到基线即不再是草稿项。
 *   保存按项逐条提交、逐项回执：成功项推进自己的基线，失败项留在草稿里等重试（I12「部分失败」）。
 *   取数（切窗口 / 重载）后把未保存的归属草稿叠回清单，否则草稿会在界面上「消失」而计数仍在。
 * - **接近度 = 1 − 余弦距离**（两把尺子，来源不同、必须可区分）：
 *   成员取 `daily_report_sections.topic_match_distance` 换算（**归属快照**，日报
 *   生成时冻结）；候选取对「本泳道成员向量均值」的实时距离换算（**实时估算**，与
 *   编排画布同源：`laneComposeLogic.centroidRecommendations`）。展示层按
 *   `proximityKind` 给不同标签（fix-lane-metric-provenance）。
 * - **自动首义无节点集**：没有人工改写记录时不存在节点列表，界面不得虚构（A-12 / 溯源表）。
 * - **数据全量、展示分层**：后端按话题返回**全部成员**，窗口内的在 `sections`，
 *   窗口外的在 `early_members`；右栏成员段分层展示。
 */
import { computed, ref, shallowRef, type Ref } from 'vue'
import { useDailyReportsApi } from '~/api/dailyReports'
import type { LaneSubjectTerms, LaneTermFeedback, SectionTimelineNode, TopicAnchorCentroid, TopicAnchorOrigin, TopicAnchorState, TopicAnchorWriteResult, TopicLaneConstraint } from '~/api/dailyReports'
import { SECTION_TIMELINE_ALL_DAYS } from '~/api/otherTopicObservation'
import { usePersistentTopicsApi } from '~/api/persistentTopics'
import type { ComposeCandidate, ComposeEarlyMember, ComposeRelation } from '~/api/persistentTopics'
import { useLaneDynamicsWindowApi } from '~/api/laneDynamicsWindow'
import { useNotify } from '~/composables/useNotify'
import { laneSubjectTermError } from '~/utils/laneSubjectTerms'
import {
  centroidRecommendations,
  laneSeriesFromDynamics,
  validateWorkbenchRange,
  type WorkbenchTrendPoint,
} from './laneComposeLogic'
import type { DateBounds, ObservationRange } from '../components/console/observationRange'
import type { LaneConstraintRow, LaneConstraintSelection } from './useLaneConstraint'

/** 工作面节点（画布与右栏共用的最小形态；字段全部有来源，不留占位）。 */
export interface LaneCorrectionNode {
  /** section id（字符串，与编排候选同口径）。 */
  id: string
  /** 报告期日期（YYYY-MM-DD）。 */
  date: string
  /** 节点标题（section 的 cluster_label）。 */
  title: string
  /** 当前归属泳道 id（'' = 无归属）。 */
  topicId: string
  /** 归属泳道名（其它泳道只读参照用）。 */
  topicLabel: string
  /**
   * 归属泳道的状态（'active' / 'candidate' / 'archived' / '' = 无归属）。
   *
   * 候选口径用：属 **candidate（动态）** 泳道的节点可作为候选（改挂进本泳道，
   * 对方尚未转正、素材仍在流动）；属 **active** 泳道的节点只作只读参照。
   * 拿不到状态时（后端未升级）为 '' → 按只读参照处理（不虚构成候选）。
   */
  topicStatus?: string
  /** 接近度 = 1 − 余弦距离；没有距离口径时为 null（不伪造）。 */
  proximity: number | null
  /**
   * 接近度来源（fix-lane-metric-provenance）：两把尺子必须可区分——
   *  - `snapshot` = 归属快照距离换算（`1 − topic_match_distance`，日报生成时冻结）；
   *  - `estimate` = 对当前成员质心的实时估算（关联推荐行）。
   * 展示层据此给不同标签，MUST NOT 同名同形。
   */
  proximityKind: 'snapshot' | 'estimate'
  /** 是否落在当前取数窗口之外（更早折叠带用；按日期判断，不写死）。 */
  outsideWindow: boolean
}

/** 空态种类（各自身份，不共用一句话）。 */
export type LaneCorrectionEmpty = 'no-members' | 'no-nodes' | null

export type LaneAnchorSourceGroup = 'self' | 'other' | 'none'
export type LaneAnchorScope = 'all' | LaneAnchorSourceGroup
export type LaneAnchorDateRange = 'window' | 'early' | 'd30' | 'd90' | 'all'

export interface LaneAnchorCandidate extends LaneCorrectionNode {
  sourceGroup: LaneAnchorSourceGroup
  hasEmbedding: boolean
}

/** 辅助标签 PUT 载荷（全量覆盖语义；后端 PUT 一次写整集）。 */
export interface LaneConstraintInput {
  term: string
  mode: 'required' | 'preferred'
  margin: number | null
  maxDistance: number | null
}

/**
 * 一次落库请求。`constraint` 带的是**提交那一刻**的整集目标（基线 + 本项），不是单条：
 * 后端 PUT 全量覆盖，逐项提交时每项都按当时的基线算出整集。
 */
export type LaneCorrectionChange =
  | { kind: 'assignment', sectionId: number, topicId: number | null }
  | { kind: 'anchor', topicId: number, sectionIds: number[] }
  | { kind: 'rename', topicId: number, label: string }
  | { kind: 'constraint', topicId: number, constraints: LaneConstraintInput[] }
  | { kind: 'subject-term', topicId: number, constraints: LaneConstraintInput[], subject: LaneSubjectTerms }

/** 落库回执：`constraints` 为服务端归一后的行集（锚向量由后端算），自定义 transport 可不回。 */
export interface LaneCorrectionWriteResult {
  success: boolean
  error?: string
  constraints?: TopicLaneConstraint[]
  subject?: LaneSubjectTerms
  termFeedback?: LaneTermFeedback
  anchor?: TopicAnchorWriteResult
}

/** 草稿项的保存回执（逐项；失败项留在草稿里）。 */
export interface LaneDraftReceipt {
  key: string
  label: string
  ok: boolean
  error: string | null
}

/** 一次保存的汇总。 */
export interface LaneDraftSaveResult {
  saved: number
  failed: number
}

/**
 * 首义来源节点（归一后的展示态）。
 *
 * `resolved=false` 是**最终形态而非占位**：来源不可考就是不可考，节点字段为 null，
 * 前端不用「最早成员」等推测值顶替（虚构即编造）。
 */
export interface LaneAnchorOriginState {
  /** 来源是否可考。 */
  resolved: boolean
  /** 来源节点 id（不可考时为 null）。 */
  sectionId: number | null
  /** 来源节点标题（不可考时为 null）。 */
  title: string | null
  /** 来源节点报告期 YYYY-MM-DD（不可考时为 null）。 */
  periodDate: string | null
}

/**
 * 质心滚动窗口口径（归一后的展示态）。
 *
 * 这是**第二把尺子**（质心滚动窗），与成员计数口径「窗口内 N · 全部 M」
 * （报告期观察窗 = 成员总数）不同源，命名必须分开（design D11）。
 */
export interface LaneCentroidScope {
  /** 滚动窗口大小（配置默认 30）。 */
  windowSize: number
  /** 首义权重 α（配置默认 0.5）。 */
  anchorWeight: number
  /** 参与滚动计算的 section 集合。 */
  sectionIds: number[]
  /** 参与滚动计算的节点数。 */
  sectionCount: number
  /** 参与滚动计算的节点明细（只读）。 */
  members: { sectionId: number, title: string, periodDate: string }[]
  /** 退化标记（单一布尔；两种退化分支落点不同，文案不得断言其中一种）。 */
  degraded: boolean
}

/** 首义来源的展示三态（读失败独立成一态：只读块失败不阻断写入口）。 */
export type LaneAnchorOriginKind = 'loading' | 'error' | 'resolved' | 'unresolved'

/** 质心滚动窗口默认大小（后端未给时兜底；与后端配置默认值同口径）。 */
const DEFAULT_CENTROID_WINDOW = 30
/** 质心首义权重默认值（后端未给时兜底；与后端配置默认值同口径）。 */
const DEFAULT_CENTROID_ANCHOR_WEIGHT = 0.5

/** 取数窗口档位（unify-lane-workbench OQ-2 后 365 可用）。 */
export type LaneCorrectionWindow = 7 | 14 | 30 | 365

const DAY_MS = 86_400_000
/** 可编排窗口上限（含首末天；与后端三处同源）。 */
const CORRECTION_WINDOW_MAX_DAYS = 365

function parseUtcDay(value: string): number {
  return Date.parse(`${value}T00:00:00Z`)
}

function formatUtcDay(ts: number): string {
  return new Date(ts).toISOString().slice(0, 10)
}

/** 折叠带最多显示的节点数（超出走「+M」溢出标记，全量在挑选弹窗与右栏「更早成员」分组）。 */
export const LANE_FOLD_MAX = 6

export interface UseLaneCorrectionOptions {
  boardId: Ref<number>
  /** 目标泳道（持久话题）id。 */
  topicId: Ref<number>
  /** 泳道显示名（工作面标题；可就地编辑）。 */
  laneLabel: Ref<string>
  /** 改名**保存成功**后通知宿主（外壳据此刷新列表；草稿阶段不通知）。 */
  onRenamed?: (label: string) => void
  /** 落库 transport（只在 `saveDraft()` 里被调用）；缺省直连 API。 */
  submitChange?: (change: LaneCorrectionChange) => Promise<LaneCorrectionWriteResult>
}

/** 辅助标签草稿项的三种意图。 */
export type LaneConstraintDraftOp = 'add' | 'mode' | 'delete'

export interface LaneConstraintDraftItem {
  op: LaneConstraintDraftOp
  row: LaneConstraintRow
}

export interface LaneSubjectDraftItem {
  action: 'add' | 'remove'
  list: 'terms' | 'aliases'
  value: string
}

export interface LaneAssignmentDraftItem {
  sectionId: string
  /** 目标归属：本泳道 id / null（解除归属）。 */
  topicId: number | null
  /** 回执用的节点标题（取不到时回退 `#id`）。 */
  title: string
}

/** 草稿项（保存顺序：改名 → 归属 → 首义 → 辅助标签；每项自带 commit）。 */
interface LaneDraftItem {
  key: string
  label: string
  commit: () => Promise<void | string>
}

export function useLaneCorrection(opts: UseLaneCorrectionOptions) {
  const { getComposeCandidates } = usePersistentTopicsApi()
  const { getTopicLifeline, getTopicAnchor, getBoardSectionTimeline, setSectionAssignment, updateTopicAnchor, updateTopic, getTopicLaneConstraints, putTopicLaneConstraints } = useDailyReportsApi()

  // 落库 transport：只被 saveDraft() 调用（工作面内的操作只改草稿，I12）。
  const submitChange: NonNullable<UseLaneCorrectionOptions['submitChange']> = opts.submitChange ?? (async (change) => {
    switch (change.kind) {
      case 'assignment': return setSectionAssignment(change.sectionId, change.topicId)
      case 'anchor': {
        const res = await updateTopicAnchor(change.topicId, change.sectionIds)
        return { success: res.success, error: res.error, anchor: res.data }
      }
      case 'rename': return updateTopic(change.topicId, { label: change.label })
      case 'constraint': {
        const res = await putTopicLaneConstraints(change.topicId, change.constraints)
        return { success: res.success, error: res.error, constraints: res.data?.constraints, termFeedback: res.data?.term_feedback }
      }
      case 'subject-term': {
        const res = await putTopicLaneConstraints(change.topicId, change.constraints, change.subject)
        return {
          success: res.success,
          error: res.error,
          constraints: res.data?.constraints,
          subject: res.data && ('subject_terms' in res.data || 'subject_aliases' in res.data)
            ? { subject_terms: res.data.subject_terms ?? [], subject_aliases: res.data.subject_aliases ?? [] }
            : undefined,
          termFeedback: res.data?.term_feedback,
        }
      }
    }
  })
  const { loadLaneDynamics } = useLaneDynamicsWindowApi()
  const { success: notifySuccess, error: notifyError, warn: notifyWarn } = useNotify()

  // ── 状态矩阵 ─────────────────────────────────────────────────────────────
  /** 首次加载中（骨架；失败转 error，不闪空态）。 */
  const loading = ref(false)
  /** 加载失败（行内错误 + 重试；保留本轮未提交改动）。 */
  const loadError = ref<string | null>(null)
  /** 写操作失败（行内错误 + 重试；改动留在画布上不丢）。 */
  const actionError = ref<string | null>(null)
  /** 正在提交的节点 id（按钮 loading，避免重复提交）。 */
  const pendingIds = ref<Set<string>>(new Set())
  /** 改名失败信息（就地编辑的输入框下方）。 */
  const renameError = ref<string | null>(null)

  // ── 取数 ─────────────────────────────────────────────────────────────────
  const windowDays = ref<LaneCorrectionWindow>(7)
  const sections = ref<ComposeCandidate[]>([])
  /** 窗口内两端可见的原关系（unify-lane-workbench 5.1：相关高亮的共享入口输入）。 */
  const relations = ref<ComposeRelation[]>([])
  const windowLabel = ref('')
  const windowFrom = ref('')
  const windowTo = ref('')
  /** 服务端回显的最新已完成日报日（自选下界校验用；null = 未知，跳过下界检查）。 */
  const windowLatest = ref<string | null>(null)
  /** 控件展示的观察范围（preview 直写；commit 成功后由服务端回显接管，模态本地）。 */
  const windowRange = ref<ObservationRange | null>(null)
  /** 自选范围非法的行内错误（非法保旧，不静默截断）。 */
  const windowError = ref<string | null>(null)
  const dates = ref<string[]>([])
  const matchThreshold = ref(0.3)
  /** 请求序号：只有最新一次取数能提交（迟到响应丢弃，B9）。 */
  let loadSeq = 0

  // ── 365 日本泳道曲线（6.3：lane-dynamics 目标泳道，独立于候选窗口） ──────────
  /** 目标泳道逐日线索曲线；null = 未取到/目标未返回（未知，不造全 0）。 */
  const curveSeries = ref<WorkbenchTrendPoint[] | null>(null)
  const curveLoading = ref(false)
  const curveError = ref<string | null>(null)
  /** 曲线日期轴（锚点日 − 364 ~ 锚点日；来自 lane-dynamics 回显锚点）。 */
  const curveBounds = ref<DateBounds | null>(null)
  /** 目标泳道是否出现在 lane-dynamics 响应里（false = 曲线未知）。 */
  const curveTargetKnown = ref(false)
  let curveSeq = 0
  /**
   * 更早成员（窗口外的本话题成员；数据全量、展示分层）。
   *
   * null = 后端未提供全量口径（旧后端 / 编排画布）→ 计数回退只显示窗口数。
   */
  const earlyMembers = ref<LaneCorrectionNode[] | null>(null)
  /** 全量泳道成员（任意日期；窗口外的成员只用于补全首义节点信息）。 */
  const laneHistory = ref<Map<string, LaneCorrectionNode>>(new Map())

  /** 当前首义来源：auto = 创建话题时写入（无节点集）；manual = 人工选定节点范围。 */
  const anchorSource = ref<'auto' | 'manual'>('auto')
  /** 来源是否**已确证**（读过成功响应，或本会话写入成功）——区分「已知 auto」与「没读到」。 */
  const anchorSourceConfirmed = ref(false)
  /** 当前首义节点集（人工改写的选定节点；自动首义恒为空）。 */
  const anchorSectionIds = ref<number[]>([])
  const reportedAnchorDrops = ref<number[]>([])
  const anchorDraftDrops = ref<number[]>([])
  const knownStaleIds = ref(new Set<number>())
  const droppedAnchorIds = computed(() => reportedAnchorDrops.value.filter(id => !anchorDraftDrops.value.includes(id)))

  // ── 首义来源与滚动窗口（只读块；读失败不阻断写入口） ─────────────────────
  /** 首义来源读取中（骨架 / 「读取中」）。 */
  const anchorLoading = ref(false)
  /** 首义来源读取失败（只读块显示「读取失败 · 重试」；画布与写入口照常可用）。 */
  const anchorError = ref<string | null>(null)
  /** 首义来源节点（可考时有值；不可考时为 null —— 不虚构）。 */
  const anchorOrigin = ref<LaneAnchorOriginState | null>(null)
  /** 质心滚动窗口口径（后端未升级时为 null —— 不造数，该块整体不渲染）。 */
  const centroidScope = ref<LaneCentroidScope | null>(null)

  // ── 会话内交互态 ─────────────────────────────────────────────────────────
  /** 已保存的本次移出；草稿上的移出和加回叠在这份会话记录之上。 */
  const savedRemovedIds = ref(new Set<string>())
  const editedNodes = ref(new Map<string, LaneCorrectionNode>())
  const removedIds = computed(() => {
    const ids = new Set(savedRemovedIds.value)
    for (const item of assignmentItems.value) {
      if (item.topicId === null) ids.add(item.sectionId)
      else ids.delete(item.sectionId)
    }
    return ids
  })
  /** 画布选中（只影响选中态，不改成员数）。 */
  const focusId = ref<string | null>(null)
  const anchorScope = ref<LaneAnchorScope>('all')
  const anchorDateRange = ref<LaneAnchorDateRange>('window')
  const anchorPoolLoading = ref(false)
  const anchorPoolError = ref<string | null>(null)
  const timelineSections = shallowRef<SectionTimelineNode[]>([])
  const timelineBoardId = ref<number>()
  const assignmentChanges = ref(new Map<string, string>())
  let timelineRequest: Promise<boolean> | undefined
  let timelineSeq = 0

  // ── 派生 ─────────────────────────────────────────────────────────────────
  /** 成员的接近度（现库 `topic_match_distance` 换算；读回泳道全量成员时写入）。 */
  const memberProximity = ref<Map<string, number>>(new Map())

  /** 窗口内节点（画布散点与右栏清单的共同来源）。 */
  const windowNodes = computed<LaneCorrectionNode[]>(() => {
    const out: LaneCorrectionNode[] = []
    for (const section of sections.value) {
      out.push({
        id: section.id,
        date: section.periodDate.slice(0, 10),
        title: section.clusterLabel,
        ...normalizeOwner(section.id, section.persistentTopicId ?? '', section.persistentTopic?.label, section.persistentTopic?.status),
        proximity: memberProximity.value.get(section.id) ?? null,
        // 窗口内节点的接近度来自归属快照（topic_match_distance）——实时估算只用于
        // 关联推荐行（recommendations 覆盖为 estimate）。
        proximityKind: 'snapshot',
        outsideWindow: false,
      })
    }
    return out
  })

  const memberNodes = computed(() => windowNodes.value.filter(node => node.topicId === String(opts.topicId.value)))
  const memberIds = computed(() => new Set(memberNodes.value.map(node => node.id)))

  const earlierMemberNodes = computed<LaneCorrectionNode[]>(() => {
    const own = String(opts.topicId.value)
    const nodes = new Map<string, LaneCorrectionNode>()
    const editedOutside = [...editedNodes.value.values()].filter(node => isOutsideWindow(node.date))
    for (const node of [...(earlyMembers.value ?? []), ...editedOutside]) {
      if (memberIds.value.has(node.id) || nodes.has(node.id)) continue
      const owner = normalizeOwner(node.id, node.topicId, node.topicLabel, node.topicStatus)
      if (owner.topicId === own) nodes.set(node.id, { ...node, ...owner, outsideWindow: true })
    }
    return [...nodes.values()]
  })

  /**
   * 全量成员数（= 本话题成员 section 总数：窗口内 + 窗口外；右栏计数徽标
   * 「窗口 N · 全部 M」的 M，也是首义范围面板「全部 M」的唯一来源）。
   *
   * 定义唯一（fix-lane-metric-provenance）：同一把尺子 = 成员 section 数；
   * 右栏徽标与挑选弹窗计数必须同数——不得一个用「窗口内 + 窗口外」加法、另一个
   * 用「去重并集」两套算法。
   * null = 后端未提供全量口径（旧后端 / 编排画布）→ 徽标回退只显示窗口数。
   */
  const totalMemberCount = computed<number | null>(() =>
    earlyMembers.value === null ? null : memberNodes.value.length + earlierMemberNodes.value.length,
  )

  const removedNodes = computed<LaneCorrectionNode[]>(() => {
    const windowById = new Map(windowNodes.value.map(node => [node.id, node]))
    return [...removedIds.value].flatMap((id) => {
      const node = windowById.get(id)
      if (node) return [node]
      const previous = editedNodes.value.get(id)
      return previous ? [{ ...previous, topicId: '', topicLabel: '', topicStatus: '', outsideWindow: true }] : []
    })
  })

  /**
   * 只读参照（属其它 **active** 泳道的节点）：不可选入、不可移出。
   *
   * 属 candidate（动态）泳道的节点不进只读参照 —— 它们是候选（可改挂进本泳道）。
   */
  const readonlyNodes = computed<LaneCorrectionNode[]>(() =>
    windowNodes.value.filter(node =>
      Boolean(node.topicId)
      && node.topicStatus !== 'candidate'
      && !memberIds.value.has(node.id)
      && !removedIds.value.has(node.id)),
  )

  /**
   * 关联推荐（成员质心）：候选 = 窗口内**无归属**或属 **candidate（动态）泳道**
   * 且未选入的节点，按与质心的距离排序。
   *
   * 口径与编排画布一致（`centroidRecommendations`：质心 = 有效成员向量均值，
   * 阈值内才算推荐）；与编排画布的差别只在于「属 active 泳道的节点不作候选」
   * —— 那属于已转正的其它泳道，只作只读参照。
   */
  const recommendations = computed<LaneCorrectionNode[]>(() => {
    const chosen = new Set(memberNodes.value.map(node => node.id))
    // 质心池扩容：窗口内成员 + 更早成员（向量可用者）——否则窗口内成员为 0 时
    // 质心为空、候选区全空（早成员已是本话题成员，入 chosen 不参与候选排序）。
    const centroidPool = [...sections.value]
    for (const node of earlierMemberNodes.value) {
      const embedding = earlyEmbeddings.get(node.id)
      if (!embedding) continue
      chosen.add(node.id)
      // 显式构造最小对象，不借道 `sections.value[0]`（空数组时会展开成 {}）。
      centroidPool.push({
        id: node.id,
        embedding,
        persistentTopicId: String(opts.topicId.value),
        persistentTopic: undefined,
        periodDate: node.date,
        clusterLabel: node.title,
      })
    }
    const result = centroidRecommendations(centroidPool, chosen, matchThreshold.value)
    const out: LaneCorrectionNode[] = []
    for (const item of result.unassigned) {
      const section = item.section
      // 候选口径：无归属，或属 candidate（动态）泳道（可改挂进本泳道）。
      // 属 active 泳道的节点不作候选（已转正 → 只读参照）。
      if (chosen.has(section.id) || removedIds.value.has(section.id)) continue
      const node = windowNodes.value.find(entry => entry.id === section.id)
      if (!node || (node.topicId && node.topicStatus !== 'candidate')) continue
      // 关联推荐的接近度 = 对当前成员质心的**实时估算**（不是归属快照）——
      // 与成员行必须可区分（fix-lane-metric-provenance）。
      out.push({ ...node, proximity: 1 - item.distance, proximityKind: 'estimate' })
    }
    return out
  })

  /** 候选（无归属、窗口内、未选入）——画布「候选区」的节点。 */
  const candidateNodes = computed<LaneCorrectionNode[]>(() => recommendations.value)

  /**
   * 当前首义节点集（人工改写才有节点集；自动首义恒为空 —— 不虚构）。
   * 节点信息来自窗口内候选或泳道全量成员（窗口外的首义节点据此展示标题与日期）。
   *
   * 解析顺序：窗口内节点 → 更早成员（后端全量口径，距离缺失时不伪造）→ 泳道全量
   * 成员（lifeline 兜底：更早成员里没有的历史节点）。
   */
  const anchorNodes = computed<LaneCorrectionNode[]>(() => {
    if (anchorSource.value !== 'manual') return []
    const out: LaneCorrectionNode[] = []
    for (const rawId of anchorSectionIds.value) {
      if (knownStaleIds.value.has(rawId)) continue
      const id = String(rawId)
      const inWindow = windowNodes.value.find(node => node.id === id)
      const node = inWindow
        ?? earlierMemberNodes.value.find(entry => entry.id === id)
        ?? laneHistory.value.get(id)
        ?? timelineById.value.get(id)
      if (!node) continue
      out.push({ ...node, outsideWindow: isOutsideWindow(node.date) })
    }
    return out
  })

  /** 「更早」节点：当前首义集里落在窗口之外的节点（按日期判断）。 */
  const earlierAnchorNodes = computed<LaneCorrectionNode[]>(() => anchorNodes.value.filter(node => node.outsideWindow))

  function normalizeOwner(id: string, originalTopicId: string, label = '', status = '') {
    const topicId = assignmentChanges.value.get(id) ?? baselineAssignment.value.get(id) ?? originalTopicId
    return {
      topicId,
      topicLabel: topicId === String(opts.topicId.value) ? opts.laneLabel.value : topicId ? label : '',
      topicStatus: topicId === originalTopicId ? status : topicId ? 'active' : '',
    }
  }

  function isOutsideWindow(date: string): boolean {
    return Boolean(windowFrom.value && (date < windowFrom.value || date > windowTo.value))
  }

  const timelineById = computed(() => new Map(
    (timelineBoardId.value === opts.boardId.value ? timelineSections.value : []).map((row) => {
      const id = String(row.id)
      const date = row.period_date.slice(0, 10)
      return [id, {
        id,
        date,
        title: row.cluster_label,
        ...normalizeOwner(id, row.persistent_topic_id == null ? '' : String(row.persistent_topic_id), row.persistent_topic?.label, row.persistent_topic?.status),
        proximity: null,
        proximityKind: 'snapshot',
        outsideWindow: isOutsideWindow(date),
        hasEmbedding: row.has_embedding === true,
      } satisfies LaneCorrectionNode & { hasEmbedding: boolean }] as const
    }),
  ))

  /**
   * 全版块首义候选（不做时间范围过滤；「全部 M」与弹窗「更早成员」预告的同源）。
   *
   * 三个来源叠成一份：时间线（整版块、含无向量行）← 更早成员（带向量与归属快照）← 窗口内
   * 候选（带向量）。后者覆盖前者的同 id 行。Compose 不返回无向量段落，所以无向量行只能来自
   * 时间线——没有时间线就没有「禁用行」，而不是「不存在」。
   */
  const anchorCandidates = computed<LaneAnchorCandidate[]>(() => {
    const nodes = new Map<string, LaneCorrectionNode & { hasEmbedding: boolean }>(timelineById.value)
    for (const node of earlierMemberNodes.value) {
      const hasEmbedding = earlyEmbeddings.has(node.id) || nodes.get(node.id)?.hasEmbedding === true
      nodes.set(node.id, { ...node, ...normalizeOwner(node.id, node.topicId, node.topicLabel, node.topicStatus), hasEmbedding })
    }
    const vectorIds = new Set(sections.value.filter(row => row.embedding.length).map(row => row.id))
    for (const node of windowNodes.value) nodes.set(node.id, { ...node, hasEmbedding: vectorIds.has(node.id) })
    const out: LaneAnchorCandidate[] = []
    for (const node of nodes.values()) {
      out.push({
        ...node,
        sourceGroup: !node.topicId ? 'none' : node.topicId === String(opts.topicId.value) ? 'self' : 'other',
      })
    }
    return out.sort((a, b) => b.date.localeCompare(a.date) || Number(a.id) - Number(b.id))
  })

  /** 时间范围过滤（纯日期判断，不取数）：窗口内 / 更早（早于窗口首日）/ 近 N 天（以最新日报日为底）。 */
  function inAnchorDateRange(node: LaneCorrectionNode, range: LaneAnchorDateRange): boolean {
    if (range === 'window') return !node.outsideWindow
    if (range === 'early') return Boolean(windowFrom.value) && node.date < windowFrom.value
    if (range === 'all') return true
    const end = parseUtcDay(windowLatest.value ?? windowTo.value)
    if (!Number.isFinite(end)) return true
    const cutoff = formatUtcDay(end - (range === 'd30' ? 29 : 89) * DAY_MS)
    return node.date >= cutoff && node.date <= formatUtcDay(end)
  }

  const anchorCandidatesByDate = computed(() =>
    anchorCandidates.value.filter(node => inAnchorDateRange(node, anchorDateRange.value)))

  /** 当前来源分组下的选择池（时间范围 + 来源；弹窗再叠加标题搜索）。 */
  const anchorPool = computed(() => anchorScope.value === 'all'
    ? anchorCandidatesByDate.value
    : anchorCandidatesByDate.value.filter(node => node.sourceGroup === anchorScope.value))

  function loadAnchorCandidates(force = false): Promise<boolean> {
    const boardId = opts.boardId.value
    if (timelineBoardId.value === boardId && !force) return timelineRequest ?? Promise.resolve(true)
    if (timelineBoardId.value !== boardId) timelineSections.value = []
    timelineBoardId.value = boardId
    const seq = ++timelineSeq
    anchorPoolLoading.value = true
    anchorPoolError.value = null
    timelineRequest = (async () => {
      try {
        const res = await getBoardSectionTimeline(boardId, SECTION_TIMELINE_ALL_DAYS)
        if (seq !== timelineSeq || boardId !== opts.boardId.value) return false
        if (!res.success || !res.data) {
          anchorPoolError.value = res.error || '段落加载失败'
          return false
        }
        timelineSections.value = res.data.sections
        return true
      } catch (e) {
        if (seq === timelineSeq) anchorPoolError.value = e instanceof Error ? e.message : '段落加载失败'
        return false
      } finally {
        if (seq === timelineSeq) {
          anchorPoolLoading.value = false
          timelineRequest = undefined
          if (anchorPoolError.value) timelineBoardId.value = undefined
        }
      }
    })()
    return timelineRequest
  }

  /**
   * 当前首义来源的展示结论（自动 / 人工 + 节点数）。
   *
   * **读失败且来源未经确证时返回空串**：`anchorSource` 的初值是 `'auto'`，读失败时
   * 它只是一条从未读到的猜测——不得播成「当前首义来源：自动」的断言（用户的泳道
   * 可能是人工首义）。空串 = 该行不渲染，同屏只留「读取失败 · 重试」（可考性如实）。
   *
   * 例外：本次会话**已写成功**（或读成功）过首义 → 来源是已知事实（人工 + 这 N 个
   * 节点），此时即使随后的重读失败也不得抹掉该结论；读失败只影响「来源节点细节」
   * （`anchorOriginKind` 回到 error），两件事分开。
   */
  const anchorSourceLabel = computed(() => {
    if (anchorError.value && !anchorSourceConfirmed.value) return ''
    return baselineAnchor.value.manual
      ? `人工（选定的 ${baselineAnchor.value.sectionIds.length} 个节点）`
      : '自动（创建话题时写入）'
  })

  /**
   * 首义来源的展示三态（外加「读取中」）。
   *
   * - `resolved`：来源可考 → 展示节点标题 + 日期；
   * - `unresolved`：来源不可考（`resolved=false` 或后端未给该段）→ 显式不可考，
   *   **不显示任何节点**（不得用「最早成员」等推测值顶替）；
   * - `error`：读取失败 → 只读块显示「读取失败 · 重试」，**不阻断写入口**；
   * - `loading`：读取中 → 骨架 / 「读取中」。
   */
  const anchorOriginKind = computed<LaneAnchorOriginKind>(() => {
    if (anchorLoading.value) return 'loading'
    if (anchorError.value) return 'error'
    return anchorOrigin.value?.resolved ? 'resolved' : 'unresolved'
  })

  /** 质心是否处于退化口径（窗口向量不足或首义不可用；单一布尔标记）。 */
  const centroidDegraded = computed(() => centroidScope.value?.degraded ?? false)

  /** 参与滚动计算的节点数（无口径时为 null —— 未知，不写 0）。 */
  const centroidSectionCount = computed<number | null>(() => centroidScope.value?.sectionCount ?? null)

  /** 空态（首次加载失败时恒为 null —— 失败不呈现业务空态）。 */
  const emptyKind = computed<LaneCorrectionEmpty>(() => {
    if (loading.value || loadError.value) return null
    if (!windowNodes.value.length) return 'no-nodes'
    if (!memberNodes.value.length) return 'no-members'
    return null
  })

  // ── 取数 ─────────────────────────────────────────────────────────────────
  /**
   * 首义来源节点归一（`anchor_origin` → 展示态）。
   *
   * `resolved=false` → 节点字段一律 null（不可考就是不可考，不推测）。
   * 旧后端整段缺失 → 返回 null（前端按「不可考」兜底，不造节点）。
   */
  function normalizeAnchorOrigin(raw: TopicAnchorOrigin | null | undefined): LaneAnchorOriginState | null {
    if (!raw) return null
    if (raw.resolved !== true) {
      return { resolved: false, sectionId: null, title: null, periodDate: null }
    }
    return {
      resolved: true,
      sectionId: typeof raw.section_id === 'number' ? raw.section_id : null,
      title: typeof raw.title === 'string' ? raw.title : null,
      periodDate: typeof raw.period_date === 'string' ? raw.period_date : null,
    }
  }

  /**
   * 质心滚动窗口口径归一（`centroid` → 展示态）。
   *
   * 后端未给该段（旧后端）→ 返回 null：该块整体不渲染（不造 0、不造窗口）。
   * `section_count` 后端未给时按 `section_ids.length` 回退（再回退到明细条数）。
   */
  function normalizeCentroid(raw: TopicAnchorCentroid | null | undefined): LaneCentroidScope | null {
    if (!raw) return null
    const members = (raw.members ?? []).map(member => ({
      sectionId: member.section_id,
      title: member.title ?? '',
      periodDate: member.period_date ?? '',
    }))
    const sectionIds = [...(raw.section_ids ?? [])]
    const count = typeof raw.section_count === 'number' && Number.isFinite(raw.section_count)
      ? raw.section_count
      : sectionIds.length || members.length
    return {
      windowSize: typeof raw.window_size === 'number' && raw.window_size > 0
        ? raw.window_size
        : DEFAULT_CENTROID_WINDOW,
      anchorWeight: typeof raw.anchor_weight === 'number' && Number.isFinite(raw.anchor_weight)
        ? raw.anchor_weight
        : DEFAULT_CENTROID_ANCHOR_WEIGHT,
      sectionIds,
      sectionCount: count,
      members,
      degraded: raw.degraded === true,
    }
  }

  /**
   * 落地一次 anchor 读结果（既有 5 字段 + 两段只读块）。
   *
   * 只写派生展示态与首义事实，**不触发任何写动作**（读端点零写副作用）。
   * 有未保存的首义草稿时只推进基线、不动工作副本（否则草稿会被读结果静默抹掉）。
   */
  function applyAnchorState(data: TopicAnchorState): void {
    const keepDraft = anchorDirty.value
    reportedAnchorDrops.value = data.dropped_section_ids ?? []
    for (const id of reportedAnchorDrops.value) knownStaleIds.value.add(id)
    baselineAnchor.value = { manual: data.source === 'manual', sectionIds: [...(data.section_ids ?? [])] }
    if (!keepDraft) {
      anchorSource.value = baselineAnchor.value.manual ? 'manual' : 'auto'
      anchorSectionIds.value = [...baselineAnchor.value.sectionIds]
    }
    anchorOrigin.value = normalizeAnchorOrigin(data.anchor_origin)
    centroidScope.value = normalizeCentroid(data.centroid)
    anchorSourceConfirmed.value = true
    anchorError.value = null
  }

  /**
   * 重读首义（只读块「重试」入口）。
   *
   * 失败只让该块显示「读取失败 · 重试」，**不阻断**画布拖拽 / 节点卡按钮 /
   * 右栏勾选等写入口（design D14）。
   */
  let anchorReadSeq = 0

  async function reloadAnchor(): Promise<boolean> {
    const seq = ++anchorReadSeq
    anchorLoading.value = true
    try {
      const res = await getTopicAnchor(opts.topicId.value)
      if (seq !== anchorReadSeq) return false
      if (!res.success || !res.data) {
        anchorError.value = res.error || '读取当前首义失败'
        return false
      }
      applyAnchorState(res.data)
      return true
    } catch (e) {
      if (seq === anchorReadSeq) anchorError.value = e instanceof Error ? e.message : '读取当前首义失败'
      return false
    } finally {
      if (seq === anchorReadSeq) anchorLoading.value = false
    }
  }

  function buildDates(from: string, to: string): string[] {
    if (!from || !to) return []
    const start = Date.parse(`${from}T00:00:00Z`)
    const end = Date.parse(`${to}T00:00:00Z`)
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return []
    const out: string[] = []
    for (let ts = start; ts <= end && out.length <= 400; ts += DAY_MS) {
      out.push(new Date(ts).toISOString().slice(0, 10))
    }
    return out
  }

  /** 泳道全量成员 → 节点映射（窗口外的首义节点据此展示标题 / 日期 / 接近度）。 */
  function buildLaneHistory(nodes: { id: number, period_date: string, cluster_label: string, topic_match_distance?: number }[]): Map<string, LaneCorrectionNode> {
    const map = new Map<string, LaneCorrectionNode>()
    for (const node of nodes) {
      const distance = node.topic_match_distance
      map.set(String(node.id), {
        id: String(node.id),
        date: String(node.period_date ?? '').slice(0, 10),
        title: node.cluster_label ?? '',
        topicId: String(opts.topicId.value),
        topicLabel: opts.laneLabel.value,
        topicStatus: 'active',
        proximity: typeof distance === 'number' && Number.isFinite(distance) ? 1 - distance : null,
        proximityKind: 'snapshot',
        outsideWindow: true,
      })
    }
    return map
  }

  /**
   * 更早成员行 → 节点（后端 `early_members`；接近度 = 1 − 锚定距离，
   * 无距离口径时为 null —— 不伪造数字）。
   */
  /** 早成员向量（id → embedding）：关联推荐的质心需要窗口外成员参与。 */
  const earlyEmbeddings = new Map<string, number[]>()

  function buildEarlyMembers(rows: ComposeEarlyMember[]): LaneCorrectionNode[] {
    earlyEmbeddings.clear()
    for (const row of rows) {
      if (row.embedding && row.embedding.length > 0) earlyEmbeddings.set(row.id, row.embedding)
    }
    return rows.map(row => ({
      id: row.id,
      date: row.periodDate.slice(0, 10),
      title: row.clusterLabel,
      topicId: String(opts.topicId.value),
      topicLabel: opts.laneLabel.value,
      topicStatus: 'active',
      proximity: typeof row.topicMatchDistance === 'number' && Number.isFinite(row.topicMatchDistance)
        ? 1 - row.topicMatchDistance
        : null,
      // 更早成员的接近度同样来自归属快照（topic_match_distance）。
      proximityKind: 'snapshot',
      outsideWindow: true,
    }))
  }

  /** 装载工作面数据（候选窗口 + 泳道全量成员 + 当前首义）。 */
  async function load(): Promise<boolean> {
    if (draftSaving.value) return false
    const seq = ++loadSeq
    loading.value = true
    loadError.value = null
    void loadConstraints()
    try {
      const [candidates, lifeline] = await Promise.all([
        getComposeCandidates(opts.boardId.value, { days: windowDays.value, allMembersTopicId: opts.topicId.value }),
        getTopicLifeline(opts.topicId.value),
        reloadAnchor(),
      ])
      if (seq !== loadSeq) return false // 迟到响应丢弃：不改清单/范围/曲线
      if (!candidates.success || !candidates.data) {
        loadError.value = candidates.error || '加载泳道成员失败'
        return false
      }

      sections.value = candidates.data.sections
      relations.value = candidates.data.relations
      matchThreshold.value = candidates.data.matchThreshold
      const from = candidates.data.window?.from ?? ''
      const to = candidates.data.window?.to ?? ''
      windowFrom.value = from
      windowTo.value = to
      windowLatest.value = candidates.data.window?.latestCompletedDate ?? null
      windowLabel.value = from && to ? `${from} — ${to}` : ''
      windowRange.value = from && to ? { start: from, end: to } : null
      dates.value = buildDates(from, to)

      // 成员的接近度走现库距离（1 − topic_match_distance）；窗口外节点用泳道全量成员补全。
      const distanceOf = new Map<string, number>()
      const historyNodes = lifeline.success && lifeline.data ? lifeline.data.sections : []
      for (const node of historyNodes) {
        if (typeof node.topic_match_distance === 'number' && Number.isFinite(node.topic_match_distance)) {
          distanceOf.set(String(node.id), 1 - node.topic_match_distance)
        }
      }
      memberProximity.value = distanceOf
      laneHistory.value = buildLaneHistory(historyNodes)

      // 更早成员（窗口外的本话题成员）：null = 后端未提供全量口径 → 徽标回退
      // 只显示窗口数（兼容旧后端）。
      earlyMembers.value = candidates.data.earlyMembers === null || candidates.data.earlyMembers === undefined
        ? null
        : buildEarlyMembers(candidates.data.earlyMembers)

      refreshAssignmentBaseline()
      resolveHistoricalAnchors()
      focusId.value = null
      actionError.value = null
      return true
    } catch (e) {
      if (seq !== loadSeq) return false
      loadError.value = e instanceof Error ? e.message : '加载泳道成员失败'
      return false
    } finally {
      if (seq === loadSeq) loading.value = false
    }
  }

  /**
   * 切窗口（按日期重新判定「更早」；失败保旧——档位/范围回退到生效值，迟到丢弃）。
   */
  async function setWindow(days: LaneCorrectionWindow): Promise<boolean> {
    if (draftSaving.value) return false
    if (days === windowDays.value) return true
    const seqBefore = loadSeq
    const previous = windowDays.value
    windowDays.value = days
    const ok = await load()
    if (!ok && loadSeq === seqBefore + 1) {
      // 失败且没有更新的取数接管 → 档位保旧
      windowDays.value = previous
      windowRange.value = windowFrom.value && windowTo.value ? { start: windowFrom.value, end: windowTo.value } : null
    }
    return ok
  }

  /** 控件档位（档按钮激活态；非 7/14/30/365 时无激活档）。 */
  const tierDays = computed<number>(() =>
    [7, 14, 30, 365].includes(windowDays.value) ? windowDays.value : 0)

  /** 手势/键盘预览：只更新选区显示，不请求（松手 commit 才取候选）。 */
  function previewWindow(range: ObservationRange): void {
    if (!draftSaving.value) windowRange.value = range
  }

  /** 自选起止 commit：校验（非法保旧）后一次取数（带 from/to/allMembersTopicId）。 */
  async function commitWindow(range: ObservationRange): Promise<boolean> {
    return applyWindowRange(range.start, range.end)
  }

  /** 应用自选起止（同值不重取，J1；非法 → 行内报错 + 保旧）。 */
  async function applyWindowRange(from: string, to: string): Promise<boolean> {
    if (draftSaving.value) return false
    windowError.value = null
    const problem = validateWorkbenchRange(from, to, CORRECTION_WINDOW_MAX_DAYS, windowLatest.value)
    if (problem) {
      windowError.value = problem
      windowRange.value = windowFrom.value && windowTo.value ? { start: windowFrom.value, end: windowTo.value } : null
      return false
    }
    if (from === windowFrom.value && to === windowTo.value) return true
    const prevFrom = windowFrom.value
    const prevTo = windowTo.value
    const seq = ++loadSeq
    loading.value = true
    try {
      const res = await getComposeCandidates(opts.boardId.value, { from, to, allMembersTopicId: opts.topicId.value })
      if (seq !== loadSeq) return false // 迟到响应丢弃：不改清单/范围
      if (!res.success || !res.data) {
        windowError.value = res.error || '切换日期范围失败'
        windowRange.value = prevFrom && prevTo ? { start: prevFrom, end: prevTo } : null
        return false
      }
      // 成功：原子替换清单/范围/回显（不复用 load()——它按快捷档取数）
      sections.value = res.data.sections
      relations.value = res.data.relations
      matchThreshold.value = res.data.matchThreshold
      const newFrom = res.data.window?.from ?? from
      const newTo = res.data.window?.to ?? to
      windowFrom.value = newFrom
      windowTo.value = newTo
      windowLatest.value = res.data.window?.latestCompletedDate ?? windowLatest.value
      windowLabel.value = newFrom && newTo ? `${newFrom} — ${newTo}` : ''
      windowRange.value = newFrom && newTo ? { start: newFrom, end: newTo } : null
      dates.value = buildDates(newFrom, newTo)
      earlyMembers.value = res.data.earlyMembers == null ? null : buildEarlyMembers(res.data.earlyMembers)
      refreshAssignmentBaseline()
      loadError.value = null
      resolveHistoricalAnchors()
      focusId.value = null
      return true
    } catch (e) {
      if (seq === loadSeq) {
        windowError.value = e instanceof Error ? e.message : '切换日期范围失败'
        windowRange.value = prevFrom && prevTo ? { start: prevFrom, end: prevTo } : null
      }
      return false
    } finally {
      if (seq === loadSeq) loading.value = false
    }
  }

  /**
   * 365 日本泳道曲线（6.3）：lane-dynamics 目标泳道逐日 clue_count，独立于候选窗口。
   *
   * - 一次打开只保留一份会话 payload；切窗/关闭用请求序号隔离迟到响应；
   * - 目标泳道未出现在响应里 → 曲线未知（不造全 0）；轴上断档日 = 未知（不补 0）；
   * - 失败保旧曲线并标记错误，可单独重试；写操作成功后重取。
   */
  async function reloadCurve(): Promise<boolean> {
    const seq = ++curveSeq
    curveLoading.value = true
    curveError.value = null
    try {
      const res = await loadLaneDynamics(Number(opts.boardId.value), 365)
      if (seq !== curveSeq) return false
      if (!res.success) {
        curveError.value = res.error || res.message || '本泳道曲线加载失败'
        return false
      }
      if (!res.data) {
        curveError.value = res.message || '本泳道曲线数据为空'
        return false
      }
      const anchor = res.data.window.anchorDate
      if (!anchor) {
        curveError.value = '尚无已完成日报，取不到曲线锚点'
        return false
      }
      const endTs = parseUtcDay(anchor)
      const start = formatUtcDay(endTs - (CORRECTION_WINDOW_MAX_DAYS - 1) * DAY_MS)
      curveBounds.value = { start, end: anchor }
      const series = laneSeriesFromDynamics(res.data.window.lanes, String(opts.topicId.value))
      curveTargetKnown.value = series !== null
      if (!series) {
        curveSeries.value = null // 目标泳道未返回：未知，不造全 0
        return true
      }
      const valueByDate = new Map(series.map(point => [point.date, point.value]))
      const out: WorkbenchTrendPoint[] = []
      for (let ts = parseUtcDay(start); ts <= endTs && out.length <= 400; ts += DAY_MS) {
        const date = formatUtcDay(ts)
        out.push({ date, value: valueByDate.has(date) ? valueByDate.get(date)! ?? null : null })
      }
      curveSeries.value = out
      return true
    } catch (e) {
      if (seq !== curveSeq) return false
      curveError.value = e instanceof Error ? e.message : '本泳道曲线加载失败'
      return false
    } finally {
      if (seq === curveSeq) curveLoading.value = false
    }
  }

  // ── 草稿（I12：全部变更先入草稿，点「保存」才批量落库）────────────────────
  /** 归属基线：节点 id → 最近一次已知的服务端归属（'' = 无归属）。取数时播种，保存成功时推进。 */
  const baselineAssignment = ref(new Map<string, string>())
  /** 首义基线（最近一次已知的服务端首义）。 */
  const baselineAnchor = ref<{ manual: boolean, sectionIds: number[] }>({ manual: false, sectionIds: [] })
  /** 泳道名基线。 */
  const baselineLabel = ref(opts.laneLabel.value.trim())
  /**
   * 辅助标签基线（服务端行集）。null = 未就绪（未取 / 取失败）：此时不开写入口——
   * 后端 PUT 是全量覆盖，没有基线就新增会把既有约束整集抹掉。
   */
  const constraintBaseline = ref<LaneConstraintRow[] | null>(null)
  /** 辅助标签草稿（含新增与改模式；「待删除」= 基线有、草稿无，由 diff 派生）。 */
  const constraintDraft = ref<LaneConstraintRow[]>([])
  /** 主体词基线；null = 未就绪，与约束一样禁止保存。 */
  const subjectBaseline = ref<LaneSubjectTerms | null>(null)
  /** 主体词 / 别名草稿。 */
  const subjectDraft = ref<LaneSubjectTerms>({ subject_terms: [], subject_aliases: [] })
  /** 最近一次成功保存返回的反馈；打开弹窗不请求反馈。 */
  const subjectFeedback = ref<LaneTermFeedback | null>(null)
  const subjectError = ref<string | null>(null)
  const constraintsLoading = ref(false)
  const constraintsError = ref<string | null>(null)
  /** 保存中（写入口全部只读；保存按钮 loading）。 */
  const draftSaving = ref(false)
  /** 最近一次保存的逐项回执（成功 / 失败；失败项留在草稿里）。 */
  const draftReceipts = ref<LaneDraftReceipt[]>([])

  const constraintsReady = computed(() => constraintBaseline.value !== null)
  /** 顶部条徽标：约束条数 + 主体词数 + 别名数；未就绪为 null。 */
  const constraintCount = computed<number | null>(() => {
    if (constraintBaseline.value === null || subjectBaseline.value === null) return null
    return constraintDraft.value.length + subjectDraft.value.subject_terms.length + subjectDraft.value.subject_aliases.length
  })

  function toConstraintRows(list: TopicLaneConstraint[]): LaneConstraintRow[] {
    return list.map(item => ({
      term: item.term,
      mode: item.mode,
      margin: item.margin,
      maxDistance: item.maxDistance,
      anchorSource: item.anchor_source,
      anchorHint: item.anchor_hint,
      computing: false,
      error: null,
    }))
  }

  function toConstraintInput(row: LaneConstraintRow): LaneConstraintInput {
    return { term: row.term, mode: row.mode, margin: row.margin, maxDistance: row.maxDistance }
  }

  /** 辅助标签草稿项：新增 / 改模式 / 删除，逐条计一项（与原型「保存 · N」口径一致）。 */
  const constraintItems = computed<LaneConstraintDraftItem[]>(() => {
    const base = constraintBaseline.value
    if (base === null) return []
    const baseByTerm = new Map(base.map(row => [row.term, row]))
    const out: LaneConstraintDraftItem[] = []
    for (const row of constraintDraft.value) {
      const saved = baseByTerm.get(row.term)
      if (!saved) out.push({ op: 'add', row })
      else if (saved.mode !== row.mode) out.push({ op: 'mode', row })
    }
    const draftTerms = new Set(constraintDraft.value.map(row => row.term))
    for (const row of base) {
      if (!draftTerms.has(row.term)) out.push({ op: 'delete', row })
    }
    return out
  })

  /** 把一条标签草稿项叠到基线上，得到本次 PUT 的整集目标。 */
  function applyConstraintItem(base: LaneConstraintRow[], item: LaneConstraintDraftItem): LaneConstraintRow[] {
    switch (item.op) {
      case 'add': return [...base, { ...item.row }]
      case 'mode': return base.map(row => (row.term === item.row.term ? { ...row, mode: item.row.mode } : row))
      case 'delete': return base.filter(row => row.term !== item.row.term)
    }
  }

  const constraintDirtyTerms = computed<Set<string>>(() => new Set(constraintItems.value.map(item => item.row.term)))

  const subjectItems = computed<LaneSubjectDraftItem[]>(() => {
    const base = subjectBaseline.value
    if (base === null) return []
    const out: LaneSubjectDraftItem[] = []
    for (const list of ['terms', 'aliases'] as const) {
      const key = list === 'terms' ? 'subject_terms' : 'subject_aliases'
      const before = new Set(base[key].map(value => value.toLowerCase()))
      const after = new Set(subjectDraft.value[key].map(value => value.toLowerCase()))
      // 同列先删后加：单列有 30 个的上限，满额替换（删一个、加一个）时先加会以 31 个
      // 被整单拒绝，只剩删除成功——用户的「换一个」变成「少一个」。
      for (const value of base[key]) {
        if (!after.has(value.toLowerCase())) out.push({ action: 'remove', list, value })
      }
      for (const value of subjectDraft.value[key]) {
        if (!before.has(value.toLowerCase())) out.push({ action: 'add', list, value })
      }
    }
    return out
  })

  const subjectDirtyKeys = computed<Set<string>>(() => new Set(
    subjectItems.value.filter(item => item.action === 'add').map(item => subjectKey(item.list, item.value)),
  ))

  function subjectKey(list: 'terms' | 'aliases', value: string): string {
    return `${list}:${value.toLowerCase()}`
  }

  function applySubjectItem(base: LaneSubjectTerms, item: LaneSubjectDraftItem): LaneSubjectTerms {
    const key = item.list === 'terms' ? 'subject_terms' : 'subject_aliases'
    const values = base[key].filter(value => value.toLowerCase() !== item.value.toLowerCase())
    return {
      ...base,
      [key]: item.action === 'add' ? [...values, item.value] : values,
    }
  }

  /** 归属草稿项：工作副本（`assignmentChanges` 覆盖值）≠ 基线即为一项。 */
  const assignmentItems = computed<LaneAssignmentDraftItem[]>(() => {
    const out: LaneAssignmentDraftItem[] = []
    const base = baselineAssignment.value
    const titleOf = (id: string): string => editedNodes.value.get(id)?.title ?? `#${id}`
    for (const [id, override] of assignmentChanges.value) {
      if (override === (base.get(id) ?? '')) continue
      out.push({
        sectionId: id,
        topicId: override === '' ? null : Number(override),
        title: titleOf(id),
      })
    }
    return out
  })

  /** 未保存归属变更涉及的节点 id（右栏 / 节点卡的「未保存」标）。 */
  const draftNodeIds = computed<string[]>(() => assignmentItems.value.map(item => item.sectionId))

  function sameNumberSet(a: number[], b: number[]): boolean {
    return a.length === b.length && a.every(id => b.includes(id))
  }

  /** 首义草稿：工作副本（source / 节点集）≠ 基线。 */
  const anchorDirty = computed<boolean>(() => (
    anchorDraftDrops.value.length > 0
    || anchorSource.value !== (baselineAnchor.value.manual ? 'manual' : 'auto')
    || !sameNumberSet(anchorSectionIds.value, baselineAnchor.value.sectionIds)
  ))

  /** 泳道名草稿：标题 ≠ 基线（空白不计）。 */
  const renameDirty = computed<boolean>(() => {
    const label = opts.laneLabel.value.trim()
    return label !== '' && label !== baselineLabel.value
  })

  async function commitRenameItem(label: string): Promise<void> {
    const res = await submitChange({ kind: 'rename', topicId: opts.topicId.value, label })
    if (!res.success) throw new Error(res.error || '改名失败')
    baselineLabel.value = label
    opts.onRenamed?.(label)
  }

  async function commitAssignmentItem(item: LaneAssignmentDraftItem): Promise<void> {
    const res = await submitChange({ kind: 'assignment', sectionId: Number(item.sectionId), topicId: item.topicId })
    if (!res.success) throw new Error(res.error || '归属保存失败')
    baselineAssignment.value.set(item.sectionId, item.topicId === null ? '' : String(item.topicId))
    assignmentChanges.value.delete(item.sectionId)
    if (item.topicId === null) savedRemovedIds.value.add(item.sectionId)
    else savedRemovedIds.value.delete(item.sectionId)
  }

  function pruneStaleAnchorDraft(): void {
    const dropped = anchorSectionIds.value.filter(id => knownStaleIds.value.has(id))
    if (!dropped.length) return
    anchorSectionIds.value = anchorSectionIds.value.filter(id => !knownStaleIds.value.has(id))
    anchorDraftDrops.value = [...new Set([...anchorDraftDrops.value, ...dropped])]
    notifyWarn(`已剔除 ${dropped.length} 个失效节点（日报重生成后已不存在）`)
  }

  async function commitAnchorItem(): Promise<string | void> {
    pruneStaleAnchorDraft()
    const sectionIds = [...anchorSectionIds.value]
    if (!sectionIds.length) throw new Error('所选节点已随日报重跑失效，请重新挑选')
    const res = await submitChange({ kind: 'anchor', topicId: opts.topicId.value, sectionIds })
    if (!res.success) throw new Error(res.error || '首义保存失败')
    const result = res.anchor
    const serverDrops = result?.dropped_section_ids ?? []
    const dropped = new Set([...anchorDraftDrops.value, ...serverDrops])
    for (const id of serverDrops) knownStaleIds.value.add(id)
    const savedIds = result?.selected_sections ?? sectionIds.filter(id => !dropped.has(id))
    baselineAnchor.value = { manual: true, sectionIds: [...savedIds] }
    anchorSectionIds.value = [...savedIds]
    anchorDraftDrops.value = []
    reportedAnchorDrops.value = []
    anchorSourceConfirmed.value = true
    void reloadAnchor()
    if (dropped.size) return `已剔除 ${dropped.size} 个失效节点`
  }

  async function commitConstraintItem(item: LaneConstraintDraftItem): Promise<void> {
    const base = constraintBaseline.value
    if (base === null) throw new Error('尚未读取辅助标签')
    const target = applyConstraintItem(base, item)
    const res = await submitChange({ kind: 'constraint', topicId: opts.topicId.value, constraints: target.map(toConstraintInput) })
    if (!res.success) throw new Error(res.error || '辅助标签保存失败')
    // PUT 覆盖整集。只把其余未保存的意图叠到服务端回执上，下次 PUT 不会带上前一项的失败意图。
    const remaining = constraintItems.value.filter(pending => pending.row.term !== item.row.term)
    const saved = res.constraints ? toConstraintRows(res.constraints) : target
    constraintBaseline.value = saved
    constraintDraft.value = remaining.reduce(applyConstraintItem, saved)
    if (res.termFeedback) subjectFeedback.value = res.termFeedback
  }

  async function commitSubjectItem(item: LaneSubjectDraftItem): Promise<void> {
    const baseSubject = subjectBaseline.value
    const baseConstraints = constraintBaseline.value
    if (baseSubject === null || baseConstraints === null) throw new Error('尚未读取辅助标签与主体词')
    const target = applySubjectItem(baseSubject, item)
    const res = await submitChange({
      kind: 'subject-term',
      topicId: opts.topicId.value,
      constraints: baseConstraints.map(toConstraintInput),
      subject: target,
    })
    if (!res.success) throw new Error(res.error || '主体词保存失败')
    const remaining = subjectItems.value.filter(pending => !sameSubjectItem(pending, item))
    const saved = res.subject ?? target
    subjectBaseline.value = saved
    subjectDraft.value = remaining.reduce(applySubjectItem, saved)
    if (res.termFeedback) subjectFeedback.value = res.termFeedback
  }

  function sameSubjectItem(a: LaneSubjectDraftItem, b: LaneSubjectDraftItem): boolean {
    return a.action === b.action && a.list === b.list && a.value.toLowerCase() === b.value.toLowerCase()
  }

  /** 草稿清单（保存顺序：改名 → 归属 → 首义 → 辅助标签；辅助标签逐项按当时基线算整集）。 */
  const draftItems = computed<LaneDraftItem[]>(() => {
    const items: LaneDraftItem[] = []
    const label = opts.laneLabel.value.trim()
    if (renameDirty.value) {
      items.push({ key: 'rename', label: `泳道改名：${label}`, commit: () => commitRenameItem(label) })
    }
    for (const item of assignmentItems.value) {
      items.push({
        key: `assignment:${item.sectionId}`,
        label: `${item.topicId === null ? '移出成员' : '加入成员'}：${item.title}`,
        commit: () => commitAssignmentItem(item),
      })
    }
    if (anchorDirty.value) {
      items.push({ key: 'anchor', label: '重设首义', commit: commitAnchorItem })
    }
    for (const item of constraintItems.value) {
      const verb = item.op === 'add' ? '新增辅助标签' : item.op === 'delete' ? '删除辅助标签' : '切换标签模式'
      items.push({ key: `constraint:${item.op}:${item.row.term}`, label: `${verb}：${item.row.term}`, commit: () => commitConstraintItem(item) })
    }
    for (const item of subjectItems.value) {
      const noun = item.list === 'terms' ? '主体词' : '别名'
      const verb = item.action === 'add' ? '新增' : '移除'
      items.push({
        key: `subject:${item.action}:${subjectKey(item.list, item.value)}`,
        label: `${verb}${noun}：${item.value}`,
        commit: () => commitSubjectItem(item),
      })
    }
    return items
  })

  /** 右栏「保存 · N」的 N。 */
  const draftCount = computed(() => draftItems.value.length)

  async function saveDraft(): Promise<LaneDraftSaveResult | null> {
    if (draftSaving.value || loading.value) return null
    if (anchorDirty.value) pruneStaleAnchorDraft()
    for (const id of assignmentChanges.value.keys()) {
      if (!knownStaleIds.value.has(Number(id))) continue
      assignmentChanges.value.delete(id)
      notifyWarn(`节点 #${id} 已被日报重生成替换，已从待保存中移除`)
    }
    const items = draftItems.value
    if (!items.length) return { saved: 0, failed: 0 }
    draftSaving.value = true
    actionError.value = null
    draftReceipts.value = []
    pendingIds.value = new Set(assignmentItems.value.map(item => item.sectionId))
    let saved = 0
    let failed = 0
    let refreshCurve = false
    try {
      for (const item of items) {
        try {
          const note = await item.commit()
          const label = note ? `${item.label} · ${note}` : item.label
          draftReceipts.value.push({ key: item.key, label, ok: true, error: null })
          saved += 1
          refreshCurve ||= item.key.startsWith('assignment:')
        } catch (e) {
          const error = e instanceof Error ? e.message : '保存失败'
          if (item.key.startsWith('assignment:') && error.includes('已被日报重生成替换')) {
            const id = item.key.slice('assignment:'.length)
            knownStaleIds.value.add(Number(id))
            assignmentChanges.value.delete(id)
            notifyWarn(`节点 #${id} 已被日报重生成替换，已从待保存中移除`)
          }
          draftReceipts.value.push({ key: item.key, label: item.label, ok: false, error })
          actionError.value ??= error
          failed += 1
        }
      }
    } finally {
      pendingIds.value = new Set()
      draftSaving.value = false
    }
    if (refreshCurve) void reloadCurve()
    if (failed) notifyError(`已保存 ${saved} 项，${failed} 项失败，请重试`)
    else notifySuccess(`已保存 ${saved} 项`)
    return { saved, failed }
  }

  /** 放弃草稿：工作副本回到基线（不落库、不发请求）。 */
  function discardDraft(): void {
    if (draftSaving.value) return
    assignmentChanges.value.clear()
    anchorSource.value = baselineAnchor.value.manual ? 'manual' : 'auto'
    anchorSectionIds.value = [...baselineAnchor.value.sectionIds]
    anchorDraftDrops.value = []
    opts.laneLabel.value = baselineLabel.value
    renameError.value = null
    constraintDraft.value = (constraintBaseline.value ?? []).map(row => ({ ...row }))
    subjectDraft.value = {
      subject_terms: [...(subjectBaseline.value?.subject_terms ?? [])],
      subject_aliases: [...(subjectBaseline.value?.subject_aliases ?? [])],
    }
    subjectError.value = null
    actionError.value = null
    draftReceipts.value = []
  }

  function refreshAssignmentBaseline(): void {
    const next = new Map(baselineAssignment.value)
    for (const section of sections.value) next.set(section.id, section.persistentTopicId ?? '')
    for (const node of earlyMembers.value ?? []) next.set(node.id, node.topicId)
    baselineAssignment.value = next
    for (const [id, owner] of assignmentChanges.value) {
      if (next.get(id) === owner) assignmentChanges.value.delete(id)
    }
    for (const id of savedRemovedIds.value) {
      if (next.get(id)) savedRemovedIds.value.delete(id)
    }
  }

  function syncLaneLabel(value: string): void {
    const keepDraft = renameDirty.value
    baselineLabel.value = value.trim()
    if (!keepDraft) opts.laneLabel.value = value
  }

  // ── 辅助标签（草稿：增删 / 切模式只改行集；保存时逐项 PUT 整集）────────────
  let constraintsRequest: Promise<boolean> | undefined

  function loadConstraints(): Promise<boolean> {
    if (constraintsReady.value) return Promise.resolve(true)
    if (constraintsRequest) return constraintsRequest
    constraintsLoading.value = true
    constraintsError.value = null
    constraintsRequest = (async () => {
      try {
        const res = await getTopicLaneConstraints(opts.topicId.value)
        if (!res.success || !res.data) {
          constraintsError.value = res.error || '读取辅助标签失败'
          return false
        }
        const rows = toConstraintRows(res.data.constraints)
        constraintBaseline.value = rows
        constraintDraft.value = rows
        subjectBaseline.value = {
          subject_terms: res.data.subject_terms ?? [],
          subject_aliases: res.data.subject_aliases ?? [],
        }
        subjectDraft.value = {
          subject_terms: [...subjectBaseline.value.subject_terms],
          subject_aliases: [...subjectBaseline.value.subject_aliases],
        }
        subjectFeedback.value = null
        return true
      } catch (e) {
        constraintsError.value = e instanceof Error ? e.message : '读取辅助标签失败'
        return false
      }
    })().finally(() => {
      constraintsLoading.value = false
      constraintsRequest = undefined
    })
    return constraintsRequest
  }

  function addConstraint(rawTerm: string, mode: 'required' | 'preferred' = 'required', selection?: LaneConstraintSelection): boolean {
    if (!constraintsReady.value || draftSaving.value) return false
    const term = rawTerm.trim().slice(0, 100)
    if (!term) return false
    if (constraintDraft.value.some(row => row.term === term)) return false
    constraintDraft.value = [...constraintDraft.value, { term, mode, margin: null, maxDistance: null, selection, computing: false, error: null }]
    return true
  }

  function removeConstraint(term: string): boolean {
    if (!constraintsReady.value || draftSaving.value) return false
    const next = constraintDraft.value.filter(row => row.term !== term)
    if (next.length === constraintDraft.value.length) return false
    constraintDraft.value = next
    return true
  }

  function restoreConstraint(term: string): void {
    if (draftSaving.value || constraintDraft.value.some(row => row.term === term)) return
    const row = constraintBaseline.value?.find(saved => saved.term === term)
    if (row) constraintDraft.value = [...constraintDraft.value, row]
  }

  function setConstraintMode(term: string, mode: 'required' | 'preferred'): boolean {
    if (!constraintsReady.value || draftSaving.value) return false
    let changed = false
    const next = constraintDraft.value.map((row) => {
      if (row.term !== term || row.mode === mode) return row
      changed = true
      return { ...row, mode }
    })
    if (!changed) return false
    constraintDraft.value = next
    return true
  }

  function addSubjectTerm(list: 'terms' | 'aliases', rawValue: string): boolean {
    subjectError.value = null
    if (subjectBaseline.value === null || draftSaving.value) return false
    const value = rawValue.trim()
    const key = list === 'terms' ? 'subject_terms' : 'subject_aliases'
    const error = laneSubjectTermError(value, subjectDraft.value[key])
    if (error) {
      subjectError.value = error
      return false
    }
    subjectDraft.value = { ...subjectDraft.value, [key]: [...subjectDraft.value[key], value] }
    return true
  }

  function removeSubjectTerm(list: 'terms' | 'aliases', value: string): boolean {
    if (subjectBaseline.value === null || draftSaving.value) return false
    const key = list === 'terms' ? 'subject_terms' : 'subject_aliases'
    const next = subjectDraft.value[key].filter(item => item.toLowerCase() !== value.toLowerCase())
    if (next.length === subjectDraft.value[key].length) return false
    subjectError.value = null
    subjectDraft.value = { ...subjectDraft.value, [key]: next }
    return true
  }

  // ── 归属变更（只改草稿；保存后才落库）────────────────────────────────────
  function stageAssignment(node: LaneCorrectionNode, owner: string): boolean {
    const id = Number(node.id)
    if (!Number.isSafeInteger(id) || id <= 0 || knownStaleIds.value.has(id) || loading.value || draftSaving.value) return false
    actionError.value = null
    editedNodes.value.set(node.id, node)
    if (owner === baselineAssignment.value.get(node.id)) assignmentChanges.value.delete(node.id)
    else assignmentChanges.value.set(node.id, owner)
    return true
  }

  function removeMember(id: string): boolean {
    const node = memberNodes.value.find(member => member.id === id)
    if (!node) return false
    const base = baselineAssignment.value.get(id) ?? ''
    const undoAdd = base !== String(opts.topicId.value)
    if (!stageAssignment(node, undoAdd ? base : '')) return false
    notifySuccess(undoAdd ? '已撤销加入' : '已移出，保存后生效')
    return true
  }

  function addMember(id: string): boolean {
    const node = windowNodes.value.find(item => item.id === id && item.topicId !== String(opts.topicId.value))
    if (!node || !stageAssignment(node, String(opts.topicId.value))) return false
    notifySuccess(node.topicLabel ? `已从「${node.topicLabel}」移入草稿，保存后生效` : '已加入草稿，保存后生效')
    return true
  }

  function restoreMember(id: string): boolean {
    const node = removedNodes.value.find(item => item.id === id)
    if (!node || !stageAssignment(node, String(opts.topicId.value))) return false
    notifySuccess(assignmentChanges.value.has(id) ? '已加回本泳道，保存后生效' : '已撤销移出')
    return true
  }

  // ── 首义范围 ─────────────────────────────────────────────────────────────
  function resolveHistoricalAnchors(): void {
    if (anchorSource.value === 'manual' && anchorNodes.value.length < anchorSectionIds.value.length) {
      void loadAnchorCandidates()
    }
  }

  /** 挑选弹窗「确定」的唯一入口：只更新草稿，保存时才写首义。 */
  function requestAnchorApply(selection: readonly string[], dropped: readonly string[] = []): boolean {
    if (draftSaving.value || !selection.length) return false
    // 兜住预勾集合里可能残留的无向量节点。未取到详情的历史节点不等于无向量。
    const noVector = new Set(anchorCandidates.value.filter(node => !node.hasEmbedding).map(node => node.id))
    const selectable = selection.filter(id => !noVector.has(id))
    const ids = [...new Set(selectable.map(Number).filter(id => Number.isSafeInteger(id) && id > 0))]
    if (!ids.length) {
      actionError.value = selectable.length ? '先勾选至少一个节点' : '所选段落都没有可用向量，不能定首义'
      return false
    }
    const ignored = selection.length - selectable.length
    if (ignored) notifyWarn(`已忽略 ${ignored} 条无可用向量的段落`)
    actionError.value = null
    anchorSource.value = 'manual'
    anchorSectionIds.value = ids
    anchorDraftDrops.value = [...new Set([...anchorDraftDrops.value, ...dropped.map(Number).filter(id => knownStaleIds.value.has(id))])]
    if (anchorDirty.value) notifySuccess('首义已加入待保存')
    return true
  }

  // ── 泳道名就地编辑 ───────────────────────────────────────────────────────
  /** 提交改名到草稿（Enter；空白拒绝；与基线相同 = 撤销改名草稿）。保存后才写 label。 */
  function commitRename(label: string): boolean {
    if (draftSaving.value) return false
    renameError.value = null
    const trimmed = label.trim()
    if (!trimmed) {
      renameError.value = '泳道名不能为空'
      return false
    }
    opts.laneLabel.value = trimmed
    return true
  }

  // ── 画布选中（只改选中态，不改成员数） ───────────────────────────────────
  function setFocus(id: string | null): void {
    focusId.value = focusId.value === id ? null : id
  }

  function clearFocus(): void {
    focusId.value = null
  }

  return {
    // 状态矩阵
    loading,
    loadError,
    actionError,
    renameError,
    pendingIds,
    // 草稿（I12）
    draftCount,
    draftReceipts,
    draftSaving,
    draftNodeIds,
    anchorDirty,
    renameDirty,
    saveDraft,
    discardDraft,
    // 辅助标签（草稿行集 + 基线；弹窗只渲染）
    constraintDraft,
    constraintDeleted: computed(() => (constraintBaseline.value ?? []).filter(row => !constraintDraft.value.some(item => item.term === row.term))),
    constraintDirtyTerms,
    constraintCount,
    subjectDraft,
    subjectItems,
    subjectDirtyKeys,
    subjectFeedback,
    subjectError,
    constraintsLoading,
    constraintsError,
    constraintsReady,
    loadConstraints,
    addConstraint,
    removeConstraint,
    restoreConstraint,
    setConstraintMode,
    addSubjectTerm,
    removeSubjectTerm,
    // 取数
    windowDays,
    windowLabel,
    windowFrom,
    windowTo,
    windowRange,
    windowError,
    tierDays,
    relations,
    dates,
    matchThreshold,
    earlyMembers: computed(() => earlyMembers.value === null && !earlierMemberNodes.value.length ? null : earlierMemberNodes.value),
    // 365 日本泳道曲线
    curveSeries,
    curveLoading,
    curveError,
    curveBounds,
    curveTargetKnown,
    reloadCurve,
    // 会话态
    memberIds,
    removedIds,
    focusId,
    // 首义
    anchorSource,
    anchorSectionIds,
    droppedAnchorIds,
    anchorSourceLabel,
    anchorNodes,
    earlierAnchorNodes,
    // 首义选择池（同版块全部段落）：全量 / 当前时间范围 / 当前来源分组三层
    anchorCandidates,
    anchorWindowCount: computed(() => anchorCandidates.value.filter(node => !node.outsideWindow).length),
    anchorTotalCount: computed(() => anchorCandidates.value.length),
    anchorCandidatesByDate,
    anchorRangeCount: computed(() => anchorCandidatesByDate.value.length),
    anchorPool,
    anchorScope,
    anchorDateRange,
    anchorPoolLoading,
    anchorPoolError,
    loadAnchorCandidates,
    // 首义来源与滚动窗口（只读块）
    anchorLoading,
    anchorError,
    anchorSourceConfirmed,
    anchorOrigin,
    anchorOriginKind,
    centroidScope,
    centroidDegraded,
    centroidSectionCount,
    reloadAnchor,
    // 派生
    memberNodes,
    earlierMemberNodes,
    totalMemberCount,
    removedNodes,
    readonlyNodes,
    candidateNodes,
    recommendations,
    emptyKind,
    // 动作
    load,
    setWindow,
    previewWindow,
    commitWindow,
    applyWindowRange,
    removeMember,
    addMember,
    restoreMember,
    requestAnchorApply,
    commitRename,
    syncLaneLabel,
    setFocus,
    clearFocus,
  }
}

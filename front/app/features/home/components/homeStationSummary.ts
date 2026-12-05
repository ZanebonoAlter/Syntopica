import type { HomeMapSnapshot, HomeQueueCounts } from '~/api'
import { dailyReportTodayState, reportsOnLatest, type HomeMapDerivation } from '../composables/deriveHomeMap'
import type { StationId } from '../scene/stations'

export type PanelStation = Exclude<StationId, 6 | 9>

export function isPanelStation(id: StationId | null): id is PanelStation {
  return id !== null && id !== 6 && id !== 9
}

export const count = (n: number) => n.toLocaleString('zh-CN')
export const percent = (ratio: number) => `${Math.round(ratio * 100)}%`

const timestamp = new Intl.DateTimeFormat('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
export function timeLabel(iso?: string | null) {
  if (!iso) return null
  const time = Date.parse(iso)
  return Number.isFinite(time) ? timestamp.format(time) : null
}

export function activeBoards(snapshot: HomeMapSnapshot) {
  return snapshot.boards?.filter(b => b.status === 'active')
}

function hitTotals(snapshot: HomeMapSnapshot) {
  return snapshot.boardHitStats?.items.reduce((acc, row) => {
    acc.articles += row.articles
    acc.inBoard += row.inBoard
    acc.taggedNoBoard += row.taggedNoBoard
    return acc
  }, { articles: 0, inBoard: 0, taggedNoBoard: 0 })
}

function queueRows(queue: HomeQueueCounts, unit: string) {
  return [
    ['在岗', `${count(queue.processing)} ${unit}`],
    ['今日完成', `${count(queue.completedToday)} ${unit}`],
    ['失败', `${count(queue.failed)} ${unit}`],
  ]
}

export function ageLabel(seconds: number) {
  if (seconds < 60) return `${count(seconds)} 秒`
  const minutes = Math.floor(seconds / 60)
  return minutes < 60 ? `${minutes} 分钟` : `${count(Math.floor(minutes / 60))} 小时 ${minutes % 60} 分钟`
}

function todayLabel(snapshot: HomeMapSnapshot) {
  switch (dailyReportTodayState(snapshot)) {
    case 'out': return '今天已出报'
    case 'generating': return '正在生成'
    case 'notOut': {
      const time = snapshot.dailyReportScheduler?.scheduleTime
      return time ? `今天未出报（${time} 生成）` : '今天未出报'
    }
    default: return null
  }
}

type Summary = { status?: string; main?: string; rows?: string[][] }
export function stationSummary(station: PanelStation, snapshot: HomeMapSnapshot, derived: HomeMapDerivation): Summary {
  switch (station) {
    case 1: {
      const { feeds } = snapshot
      const lastRefresh = timeLabel(feeds?.items.reduce<string | undefined>((last, feed) => {
        const candidate = feed.lastRefreshAt
        return candidate && Date.parse(candidate) > (last ? Date.parse(last) : -Infinity) ? candidate : last
      }, undefined))
      const totals = hitTotals(snapshot)
      return {
        status: feeds?.errors ? `${count(feeds.errors)} 个抓不动` : undefined,
        main: feeds ? `${count(feeds.total - feeds.errors)}/${count(feeds.total)} 源正常` : undefined,
        rows: [
          ...(lastRefresh ? [['最近抓取', lastRefresh]] : []),
          ...(totals?.articles && snapshot.boardHitStats ? [[`近 ${snapshot.boardHitStats.windowDays} 天入板块率`, percent(totals.inBoard / totals.articles)]] : []),
        ],
      }
    }
    case 2: {
      const { ingestStats, contentCompletion } = snapshot
      return {
        status: contentCompletion?.failed ? `补全失败 ${count(contentCompletion.failed)}` : undefined,
        main: ingestStats ? `近 ${ingestStats.hours}h 入库 ${count(ingestStats.total)} 篇` : undefined,
        rows: [
          ...(ingestStats ? [['来自', `${count(ingestStats.feeds.filter(feed => feed.count > 0).length)} 个源`]] : []),
          ...(contentCompletion ? [['待补全（仅自动总结）', `${count(contentCompletion.pending)} 篇`]] : []),
        ],
      }
    }
    case 3:
    case 4: {
      const isTag = station === 3
      const queue = isTag ? snapshot.tagQueue : snapshot.embeddingQueue
      const unreachable = derived.alerts.some(alert => alert.station === station && alert.action === 'configure_ai')
      const rows = queue ? queueRows(queue, isTag ? '篇' : '标签') : []
      const oldest = snapshot.embeddingQueue?.oldestPendingAgeSeconds
      if (!isTag && oldest != null) rows.push(['最老任务年龄', ageLabel(oldest)])
      return {
        status: unreachable ? '引擎不可达' : derived.halted ? '分析已停' : undefined,
        main: queue ? `${count(queue.pending)} ${isTag ? '篇' : '标签'}排队` : undefined,
        rows,
      }
    }
    case 5: {
      const totals = hitTotals(snapshot)
      const windowDays = snapshot.boardHitStats?.windowDays
      return {
        status: windowDays ? `近 ${windowDays} 天` : undefined,
        main: totals?.articles ? `近 ${windowDays} 天归板率 ${percent(totals.inBoard / totals.articles)}` : undefined,
        rows: totals ? [['窗口内', `${count(totals.articles)} 篇`], ['有标签没进版块', `${count(totals.taggedNoBoard)} 篇`]] : [],
      }
    }
    case 7: {
      const boards = activeBoards(snapshot)
      const boardIds = new Set(boards?.map(board => board.id))
      const latest = derived.latestReportDate
      const reports = latest && boards && snapshot.overview
        ? snapshot.overview.boards.filter(row => boardIds.has(row.boardId) && row.reportDate === latest).length
        : null
      return {
        status: boards ? '仅有效版块' : undefined,
        main: reports !== null ? `${count(reports)} 个版块有报` : boards ? `${count(boards.length)} 个版块` : undefined,
        rows: boards ? [['增强已开', `${count(boards.filter(b => b.enrichmentEnabled).length)} 个`]] : [],
      }
    }
    case 8:
    case 10: {
      const reports = reportsOnLatest(snapshot)
      return {
        status: station === 8 ? todayLabel(snapshot) ?? undefined : undefined,
        main: reports ? `最近一期 ${station === 8 ? `${reports.date} · ` : ''}${reports.boardsWithReport}/${reports.boardsTotal} 板有报` : undefined,
        rows: station === 10 && snapshot.annotationCount !== null ? [['页边注', `${count(snapshot.annotationCount)} 条`]] : [],
      }
    }
  }
}

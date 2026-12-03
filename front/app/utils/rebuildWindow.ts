/**
 * 日报重建窗口（add-daily-report-regenerate-entry D4）。
 *
 * 窗口下界 = 今天 − `retention_days`，天数**只从服务端**来（`GET /daily-reports/gaps`
 * 的 `retention_days`，默认 7，可被 `ai_settings` 改）。前端不得硬编码 7：配置一改
 * 就会给出错的可选范围（选得进、提交被 400）。
 *
 * 日期一律按**本地**年月日拼（与 `todayKey` 同口径）：`toISOString()` 是 UTC 截断，
 * 在 UTC+8 的 00:00–08:00 会算成「昨天」，窗口下界会错一天。
 */
import { todayKey } from './todayKey'

/** 窗口下界 key（`YYYY-MM-DD`）：默认今天往前 `retentionDays` 天。 */
export function rebuildWindowFloorKey(retentionDays: number, today: Date = new Date()): string {
  const days = Math.floor(retentionDays)
  if (!Number.isFinite(days) || days < 0) return todayKey(today)
  // 用本地年月日构造再减天数：跨月/跨年由 Date 自己进位，不做手工进制换算。
  const floor = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  floor.setDate(floor.getDate() - days)
  return todayKey(floor)
}

/** 报告日（可能带时间后缀）截成 `YYYY-MM-DD`；取不到时返回空串。 */
export function toPeriodDateKey(periodDate: string | null | undefined): string {
  if (!periodDate) return ''
  return periodDate.slice(0, 10)
}

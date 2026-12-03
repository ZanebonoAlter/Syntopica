import type { DateValue } from '@internationalized/date'
import { parseDate } from '@internationalized/date'

export type DateRangePick = [start: string, end: string | null] | null

export function applyRangePick(
  current: DateRangePick,
  clicked: string,
  min?: string,
  max?: string,
): DateRangePick {
  if ((min && clicked < min) || (max && clicked > max)) return current
  if (!current) return [clicked, null]
  if (clicked < current[0]) return [clicked, null]
  return [current[0], clicked]
}

export function calendarDate(value: string | undefined): DateValue | undefined {
  return value ? parseDate(value) : undefined
}

export function dateKey(value: DateValue): string {
  return `${value.year}-${String(value.month).padStart(2, '0')}-${String(value.day).padStart(2, '0')}`
}

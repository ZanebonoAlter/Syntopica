/**
 * 泳道主体词 / 别名的录入校验，与后端 `LaneSubjectTermMaxLen` / `LaneSubjectTermMaxCount`
 * 同一口径。修正弹窗、新建面板与修正状态机三处共用，免得各写一份慢慢走样。
 */

/** 单条上限（按码点计）。 */
export const LANE_SUBJECT_TERM_MAX_LEN = 100

/** 单列上限。 */
export const LANE_SUBJECT_TERM_MAX_COUNT = 30

/**
 * 按码点计数——后端 Go 用 `[]rune`，是同一把尺子。
 * `String.length` 数的是 UTF-16 码元：emoji、扩展区汉字会被算成 2 个。
 */
export function codePointLength(text: string): number {
  return Array.from(text).length
}

/**
 * 校验一条待加入的主体词 / 别名（调用方先 trim）。
 * 返回给用户看的错误文案，通过返回 null。超限只提示、不截断——截断会存进用户没看到的词。
 */
export function laneSubjectTermError(value: string, existing: readonly string[]): string | null {
  if (!value) return '请输入主体词或别名'
  if (codePointLength(value) > LANE_SUBJECT_TERM_MAX_LEN) return `主体词或别名不能超过 ${LANE_SUBJECT_TERM_MAX_LEN} 字`
  if (existing.length >= LANE_SUBJECT_TERM_MAX_COUNT) return `主体词或别名最多 ${LANE_SUBJECT_TERM_MAX_COUNT} 个`
  if (existing.some(item => item.toLowerCase() === value.toLowerCase())) return '该词已存在'
  return null
}

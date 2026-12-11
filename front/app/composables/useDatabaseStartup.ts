import { getApiOrigin } from '~/utils/api'

const POLL_INTERVAL_MS = 1500
const STAGE_LABELS = new Map([
  ['pg_initdb', '初始化数据目录…'],
  ['pg_start', '启动数据库…'],
  ['pg_database', '建库…'],
  ['migrate', '升级表结构…'],
])

export function useDatabaseStartup() {
  // null: normal app startup; empty string: the backend is starting without a known stage.
  const stageLabel = ref<string | null>(null)

  async function waitForStartup(signal: AbortSignal) {
    try {
      const url = `${getApiOrigin()}/health`
      while (!signal.aborted) {
        const { status, _data } = await $fetch.raw<{ status?: string, stage?: string, pg?: string }>(url, {
          cache: 'no-store',
          ignoreResponseError: true,
          retry: 0,
          signal: AbortSignal.any([signal, AbortSignal.timeout(POLL_INTERVAL_MS)]),
        })
        // 只对包内库显示启动屏：外部库模式的 503 是既有失败路径，文案也不该说「本地数据库」。
        if (signal.aborted || status !== 503 || _data?.status !== 'starting' || _data?.pg !== 'embedded') return

        stageLabel.value = STAGE_LABELS.get(_data.stage ?? '') ?? ''
        await new Promise(resolve => setTimeout(resolve, POLL_INTERVAL_MS))
      }
    } catch {
      // Health is optional on older backends; ordinary failures use the existing app startup path.
    } finally {
      stageLabel.value = null
    }
  }

  return { stageLabel, waitForStartup }
}

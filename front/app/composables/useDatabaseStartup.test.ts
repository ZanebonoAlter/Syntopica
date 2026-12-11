import { expect, it, vi } from 'vitest'
import { useDatabaseStartup } from './useDatabaseStartup'

it('shows database startup stages and enters the app when health is ready', async () => {
  vi.useFakeTimers()
  const raw = vi.fn()
    .mockResolvedValueOnce({ status: 503, _data: { status: 'starting', stage: 'pg_initdb', pg: 'embedded' } })
    .mockResolvedValueOnce({ status: 503, _data: { status: 'starting', stage: 'migrate', pg: 'embedded' } })
    .mockResolvedValueOnce({ status: 200, _data: { status: 'ready' } })
  vi.stubGlobal('$fetch', { raw })
  const controller = new AbortController()

  try {
    const { stageLabel, waitForStartup } = useDatabaseStartup()
    const enter = vi.fn()
    const entered = waitForStartup(controller.signal).then(enter)

    await vi.advanceTimersByTimeAsync(0)
    expect(raw).toHaveBeenCalledWith('http://localhost:5100/health', expect.objectContaining({ ignoreResponseError: true }))
    expect(stageLabel.value).toBe('初始化数据目录…')
    expect(enter).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1500)
    expect(stageLabel.value).toBe('升级表结构…')
    expect(enter).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1500)
    await entered
    expect(stageLabel.value).toBeNull()
    expect(enter).toHaveBeenCalledOnce()
  } finally {
    controller.abort()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  }
})

// I0 测量栈共用 API 客户端（仅允许请求隔离实例，禁止触碰日常实例）。
// 全部使用 Node 26 内置 fetch，零外部依赖。

export const DEFAULT_APP_BASE = 'http://127.0.0.1:5180'
export const DEFAULT_FIXTURE_BASE = 'http://127.0.0.1:5181'

// 拒绝指向日常端口（5100 / 3000 / 80 / 443）或非回环默认地址。
export function assertIsolatedAppBase(raw) {
  const u = new URL(raw)
  const port = u.port || (u.protocol === 'https:' ? '443' : '80')
  if (['5100', '3000', '80', '443', '5432'].includes(port)) {
    throw new Error(`禁止回放：目标地址 ${raw} 命中日常实例端口 ${port}`)
  }
  if (port !== '5180' && process.env.I0_ALLOW_CUSTOM_PORT !== '1') {
    throw new Error(`禁止回放：I0 应用默认端口为 5180，收到 ${raw}（如需自定义请设 I0_ALLOW_CUSTOM_PORT=1）`)
  }
  return u.origin
}

export async function apiJson(baseUrl, path, init = {}) {
  const url = `${baseUrl}${path}`
  const res = await fetch(url, {
    ...init,
    headers: {
      Accept: 'application/json',
      ...(init.body && !(init.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers || {}),
    },
  })
  const text = await res.text()
  let body = null
  try {
    body = text ? JSON.parse(text) : null
  } catch {
    body = { raw: text }
  }
  return { ok: res.ok, status: res.status, body, url }
}

// 调度器红线（scheduler.md #2 / #3）：
//   - trigger 成败必须按响应 data.accepted 字段判定，不得只看 HTTP 200
//   - 同一 job 执行中再触发返回 HTTP 409 + data.accepted=false（reason=already_running），
//     归类为 already_running 而非失败重试
export async function triggerScheduler(baseUrl, name) {
  const res = await apiJson(baseUrl, `/api/schedulers/${encodeURIComponent(name)}/trigger`, { method: 'POST' })
  const data = res.body?.data ?? {}
  const accepted = data.accepted === true
  const reason = typeof data.reason === 'string' ? data.reason : ''

  if (res.status === 409 && data.accepted === false) {
    return {
      outcome: 'already_running',
      accepted: false,
      status: res.status,
      reason: reason || 'already_running',
      data,
    }
  }
  if (accepted) {
    return {
      outcome: reason === 'execution_failed' ? 'accepted_but_failed' : 'accepted',
      accepted: true,
      status: res.status,
      reason,
      data,
    }
  }
  return {
    outcome: 'rejected',
    accepted: false,
    status: res.status,
    reason: reason || res.body?.error || `http_${res.status}`,
    data,
  }
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

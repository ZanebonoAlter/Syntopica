#!/usr/bin/env node
// I0 本地 RSS fixture 服务器：零外部镜像、零依赖，只用 node:http。
//
// 监听 127.0.0.1:5181（只绑回环，不对局域网开放）。由 start.sh 通过
// systemd-run --user --unit syntopica-i0-fixture 启动。
//
// 路由：
//   GET  /health                         → 200 {"ok":true,"loadRevision":N,"requests":M}
//   GET  /feeds/I0-SRC-<n>.xml           → 计时源：静态、逐字节恒定（A 组确定性）
//   GET  /feeds/I0-LOAD-<m>.xml          → 负载源：按 loadRevision 给条目追加确定性修订句，
//                                          使每次刷新都真实触发 refreshExistingArticle 的解析+写库，
//                                          而不是命中 dedupe-rss-articles 的「内容未变 no-op」
//   POST /_control/advance               → {"revision": N+1}（只接受 127.0.0.1）
//   POST /_control/reset                 → {"revision": 0}
//   POST /_control/hold                  → 暂停供源（/feeds/*.xml 返 503），供 seed.mjs 在导入
//                                          建源后覆盖开关前拦住导入自带的异步首刷（避免 tagging
//                                          默认 true 先入队 tag_jobs 后永远 pending）
//   POST /_control/release               → 恢复供源（与 hold 配对）
//   GET  /icon.png                       → 1x1 透明 PNG（让 resolveFeedIcon 落盘后进入 auto 冻结态）
//   GET  /disabled-rsshub                → 404（rsshub_base_url 指向这里，防访问公网）
//   其余                                → 404
//
// 用法：node fixture-server.mjs [--seed-dir <dir>] [--port 5181]

import { createServer } from 'node:http'
import { readFileSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
)

function parseArgs(argv) {
  const opt = {
    seedDir: resolve(
      process.env.I0_DATA_DIR ||
        join(process.env.XDG_DATA_HOME || join(process.env.HOME || '/tmp', '.local/share'), 'syntopica-i0'),
      'seed',
    ),
    port: 5181,
    host: '127.0.0.1',
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--seed-dir') opt.seedDir = resolve(argv[++i])
    else if (a === '--port') opt.port = Number(argv[++i])
    else throw new Error(`未知参数：${a}`)
  }
  return opt
}

function startFixtureServer(opt) {
  let loadRevision = 0
  let requests = 0
  let hold = false
  const cache = new Map()

  function readFeed(code) {
    if (cache.has(code)) return cache.get(code)
    const path = join(opt.seedDir, 'feeds', `${code}.xml`)
    if (!existsSync(path)) return null
    const xml = readFileSync(path, 'utf8')
    cache.set(code, xml)
    return xml
  }

  // 给负载源的 content:encoded 追加一行修订句。按 (revision, 条目序号) 确定性选择条目：
  // 每个修订号固定修改 1/3 的条目（10 条），内容随修订号单调变化。
  function applyRevision(xml, revision) {
    if (revision <= 0) return xml
    const marker = '<content:encoded><![CDATA['
    const parts = xml.split(marker)
    // parts[0] = 头部；parts[i] (i>=1) = 第 i 条正文（以 "]]></content:encoded>" 结尾）
    for (let i = 1; i < parts.length; i++) {
      const itemIndex = i - 1
      if ((itemIndex + revision) % 3 !== 0) continue
      parts[i] = parts[i].replace(']]></content:encoded>', `\n<p>Load replay revision r${revision} on item ${itemIndex + 1}.</p>]]></content:encoded>`)
    }
    return parts.join(marker)
  }

  const server = createServer((req, res) => {
    requests++
    const url = new URL(req.url, `http://${opt.host}:${opt.port}`)
    const send = (status, type, body) => {
      res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(body) })
      res.end(body)
    }

    if (req.method === 'GET' && url.pathname === '/health') {
      return send(200, 'application/json', JSON.stringify({ ok: true, loadRevision, requests, hold }))
    }

    const feed = /^\/feeds\/(I0-(?:SRC|LOAD)-\d+)\.xml$/.exec(url.pathname)
    if (req.method === 'GET' && feed) {
      if (hold) return send(503, 'text/plain', 'feeds held')
      const xml = readFeed(feed[1])
      if (!xml) return send(404, 'text/plain', 'feed not generated')
      const body = feed[1].startsWith('I0-LOAD-') ? applyRevision(xml, loadRevision) : xml
      return send(200, 'application/rss+xml; charset=utf-8', body)
    }

    if (req.method === 'POST' && url.pathname.startsWith('/_control/')) {
      if (req.socket.remoteAddress !== '127.0.0.1' && req.socket.remoteAddress !== '::ffff:127.0.0.1') {
        return send(403, 'application/json', JSON.stringify({ ok: false, error: 'loopback only' }))
      }
      const action = url.pathname.slice('/_control/'.length)
      if (action === 'advance' || action === 'reset') {
        loadRevision = action === 'advance' ? loadRevision + 1 : 0
        return send(200, 'application/json', JSON.stringify({ ok: true, revision: loadRevision, hold }))
      }
      if (action === 'hold' || action === 'release') {
        hold = action === 'hold'
        return send(200, 'application/json', JSON.stringify({ ok: true, hold }))
      }
      return send(404, 'application/json', JSON.stringify({ ok: false, error: `unknown control action: ${action}` }))
    }

    if (req.method === 'GET' && url.pathname === '/icon.png') {
      return send(200, 'image/png', PNG_1X1)
    }

    return send(404, 'text/plain', 'not found')
  })

  server.listen(opt.port, opt.host, () => {
    console.log(`[i0-fixture] listening on http://${opt.host}:${opt.port} seedDir=${opt.seedDir}`)
  })
  return server
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const opt = parseArgs(process.argv.slice(2))
  startFixtureServer(opt)
}

export { startFixtureServer }

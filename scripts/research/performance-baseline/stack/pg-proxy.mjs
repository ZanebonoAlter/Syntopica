#!/usr/bin/env node
// 宿主回环 TCP 转发：127.0.0.1:5433 → 内网 PG 容器 IP:5432。
//
// 为什么需要：Docker（实测 29.8.0）不为只接入 `internal: true` 网络的容器发布端口——
// compose 的 ports 虽写进 HostConfig.PortBindings，但 NetworkSettings.Ports=null、`docker port` 为空。
// 为不降级「PG 容器无外网路由」的隔离（仍保持 internal: true），改由本进程把宿主回环
// 127.0.0.1:5433 转进容器 IP；只绑回环，不暴露到局域网。每次建连重新解析容器 IP，
// 容器重建后自动跟上（启动时也解析一次做日志）。
//
// 用法：node pg-proxy.mjs --listen 127.0.0.1:5433 --container syntopica-i0-postgres-1
//                        --container-port 5432 [--docker /usr/bin/docker]

import net from 'node:net'
import { execFileSync } from 'node:child_process'

const args = process.argv.slice(2)
const opt = { listen: '127.0.0.1:5433', container: 'syntopica-i0-postgres-1', containerPort: 5432, docker: 'docker' }
for (let i = 0; i < args.length; i++) {
  const a = args[i]
  if (a === '--listen') opt.listen = args[++i]
  else if (a === '--container') opt.container = args[++i]
  else if (a === '--container-port') opt.containerPort = Number(args[++i])
  else if (a === '--docker') opt.docker = args[++i]
  else throw new Error(`未知参数：${a}`)
}
const [host, portStr] = String(opt.listen).split(':')
const port = Number(portStr)
if (!host || !Number.isFinite(port) || port <= 0) throw new Error('--listen 必须是 host:port')
if (!['127.0.0.1', 'localhost', '::1'].includes(host)) throw new Error('只允许绑定回环地址')
if (!Number.isFinite(opt.containerPort) || opt.containerPort <= 0) throw new Error('--container-port 必须为正整数')

const log = (...a) => console.log(new Date().toISOString(), '[i0-pgproxy]', ...a)
let cachedIp = ''

function resolveContainerIp() {
  try {
    const out = execFileSync(
      opt.docker,
      ['inspect', '-f', '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}', opt.container],
      { encoding: 'utf8' },
    ).trim()
    const ip = out.split(/\s+/).find(Boolean) || ''
    if (ip) cachedIp = ip
  } catch (err) {
    log(`解析容器 IP 失败：${String(err.message || err).split('\n')[0]}`)
  }
  return cachedIp
}

const server = net.createServer((client) => {
  const ip = cachedIp || resolveContainerIp()
  if (!ip) {
    log('容器 IP 未知，关闭连接')
    client.destroy()
    return
  }
  const upstream = net.connect({ host: ip, port: opt.containerPort })
  client.on('error', () => upstream.destroy())
  upstream.on('error', (err) => {
    cachedIp = '' // 容器可能刚重建换了 IP，下次连接重查
    log(`转发到 ${ip}:${opt.containerPort} 失败：${err.code || err.message}`)
    client.destroy()
  })
  upstream.on('connect', () => {
    client.pipe(upstream)
    upstream.pipe(client)
  })
  client.on('close', () => upstream.destroy())
  upstream.on('close', () => client.destroy())
})

server.on('error', (err) => {
  log(`监听 ${opt.listen} 失败：${err.message}`)
  process.exit(1)
})
server.listen(port, host, () => {
  const ip = resolveContainerIp()
  log(`监听 ${host}:${port} → ${opt.container}:${opt.containerPort}（当前 IP=${ip || 'unknown'}）`)
})
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    server.close()
    process.exit(0)
  })
}

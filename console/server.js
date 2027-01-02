import { createServer, STATUS_CODES } from 'node:http'
import { once } from 'node:events'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { WebSocketServer } from 'ws'
import { assets } from './assets.js'
import { consoleConfig, wsPath } from './config.js'
import { createBridge } from './bridge.js'

const host = '127.0.0.1'
const webOrigin = 'https://xasyer.github.io'

function matches (value, expected) {
  const actual = Buffer.from(value)
  const secret = Buffer.from(expected)
  return actual.length === secret.length && timingSafeEqual(actual, secret)
}

function authorization (config, header) {
  if (!config.token) return 200
  if (!header) return 401
  const match = /^(\S+)\s+(.+)$/.exec(header)
  const schemes = [(config.accessKey || 'Token').toLowerCase(), 'bearer']
  return match && schemes.includes(match[1].toLowerCase()) && matches(match[2], config.token) ? 200 : 403
}

// 配对码只授权远程页面的一次握手。令牌、配对码都不进 URL，也不随事件广播。
function pairing () {
  let code
  let expires
  const sessions = new Set()
  return {
    issue () {
      code = randomBytes(18).toString('base64url')
      expires = Date.now() + 120_000
      return { code, expires, count: sessions.size }
    },
    accept (protocol) {
      if (!code || Date.now() >= expires || !matches(protocol || '', 'ws-console.' + code)) return false
      code = undefined
      return true
    },
    track (ws) {
      sessions.add(ws)
      ws.once('close', () => sessions.delete(ws))
    },
    revoke () {
      code = undefined
      for (const ws of sessions) ws.terminate()
    }
  }
}

function reject (socket, code) {
  socket.end(`HTTP/1.1 ${code} ${STATUS_CODES[code]}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`)
}

async function start (port, options) {
  const web = pairing()
  const fromLocalPage = req => req.headers.origin === 'http://' + req.headers.host
  const validHost = value => value === `${host}:${port}` || value === `localhost:${port}` ||
    (port === 80 && (value === host || value === 'localhost'))
  const server = createServer(async (req, res) => {
    if (!validHost(req.headers.host)) return res.writeHead(403).end()
    if (req.method === 'POST' && (req.url === '/pair' || req.url === '/unpair')) {
      if (!fromLocalPage(req) || req.headers['x-ws-console'] !== '1') return res.writeHead(403).end()
      if (req.url === '/unpair') {
        web.revoke()
        return res.writeHead(204).end()
      }
      return res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
        .end(JSON.stringify(web.issue()))
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405).end()
    const path = req.url.split('?')[0]
    const file = path === '/' ? 'index.html' : path.slice(1)
    if (!path.startsWith('/') || !Object.hasOwn(assets, file)) return res.writeHead(404).end()
    try {
      let content = await readFile(new URL('./public/' + file, import.meta.url), 'utf8')
      if (file === 'index.html') content = content.replace('<html ', '<html data-local ')
      res.writeHead(200, {
        'Content-Type': assets[file] + '; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy': `default-src 'self'; connect-src 'self' ws://${req.headers.host}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'`
      }).end(content)
    } catch {
      res.writeHead(500).end()
    }
  })

  // 先成功占用端口，再决定是否写入本地连接，避免端口冲突时改动用户配置。
  server.listen(port, host)
  await once(server, 'listening')
  port = server.address().port
  let config
  try {
    config = consoleConfig(port, options)
  } catch (error) {
    server.close()
    throw error
  }
  const bridge = createBridge(config)
  const bots = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 * 1024 })
  const pages = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 })
  server.on('upgrade', (req, socket, head) => {
    socket.on('error', () => socket.destroy())
    if (!validHost(req.headers.host)) return reject(socket, 403)
    const page = req.url === '/console'
    if (!page && req.url !== wsPath) return reject(socket, 404)
    const remote = page && !fromLocalPage(req)
    if (remote && (req.headers.origin !== webOrigin || !web.accept(req.headers['sec-websocket-protocol']))) {
      return reject(socket, 403)
    }
    const selfId = req.headers['x-self-id']
    const role = req.headers['x-client-role'] || 'Universal'
    if (!page) {
      if (req.headers.origin != null) return reject(socket, 403)
      const status = authorization(config, req.headers.authorization)
      if (status !== 200) return reject(socket, status)
      if (!selfId || selfId.length > 256 || !['API', 'Universal', 'Event'].includes(role)) return reject(socket, 400)
    }
    const wss = page ? pages : bots
    wss.handleUpgrade(req, socket, head, ws => {
      ws.alive = true
      ws.on('error', () => ws.terminate())
      ws.on('pong', () => { ws.alive = true })
      if (remote) web.track(ws)
      if (page) bridge.attachPage(ws)
      else bridge.attachBot(ws, selfId, role)
    })
  })
  const ping = setInterval(() => {
    for (const wss of [pages, bots]) {
      for (const socket of wss.clients) {
        if (!socket.alive) socket.terminate()
        else {
          socket.alive = false
          socket.ping()
        }
      }
    }
  }, 30_000)
  ping.unref()
  const stop = () => {
    clearInterval(ping)
    for (const wss of [pages, bots]) {
      for (const socket of wss.clients) socket.terminate()
      wss.close()
    }
    server.close()
  }
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  console.log(`ws-plugin API 调试台  http://${host}:${port}/`)
  console.log(`反向 WebSocket       ${config.address}`)
  if (config.disabled) console.log('ws-console 已停用，请在插件配置中开启')
  else if (config.linked) console.log('已配置 ws-console，等待云崽账号接入')
  else console.log('请添加反向 WS 连接，或使用 --link 写入本地配置')
}

async function main () {
  const { values } = parseArgs({
    options: {
      port: { type: 'string', default: '17811' },
      config: { type: 'string', default: process.env.WS_PLUGIN_CONFIG },
      link: { type: 'boolean' },
      unlink: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' }
    }
  })
  if (values.help) {
    console.log('npm start -- [--port 17811] [--config 文件路径] [--link | --unlink]\n--link 添加本地反向 WS 连接并启动服务\n--unlink 移除同名同地址的连接并退出\n--config 或 WS_PLUGIN_CONFIG 指定插件的 ws-config.yaml\nWS_CONSOLE_TOKEN 可指定连接令牌')
    return
  }
  const port = Number(values.port)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('端口应为 1 到 65535 的整数')
  if (values.link && values.unlink) throw new Error('--link 和 --unlink 不能同时使用')
  const token = process.env.WS_CONSOLE_TOKEN
  if (token && (!/^[\x20-\x7e]+$/.test(token) || token.trim() !== token)) throw new Error('令牌必须可用于 HTTP 请求头且首尾无空格')
  if (values.unlink) {
    const { removed } = consoleConfig(port, values)
    console.log(removed ? '已移除 ws-console 连接' : '没有匹配的 ws-console 连接')
    return
  }
  await start(port, { ...values, token })
}

main().catch(error => {
  console.error(error.code === 'EADDRINUSE' ? '端口已被占用，请检查已启动的调试台，或通过 --port 指定其他端口' : error.message)
  process.exitCode = 1
})

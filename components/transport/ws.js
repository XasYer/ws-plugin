import { STATUS_CODES } from 'node:http'
import WebSocket, { WebSocketServer } from 'ws'
import { authorization, listen } from './common.js'
import { badRequest, stringifyResponse } from './actions.js'
import Version from '../Version.js'

export function sendFrame (socket, data, client) {
  if (socket?.readyState !== WebSocket.OPEN) return false
  if (socket.bufferedAmount > client.other.maxBufferedBytes) {
    logger.warn(`[ws-plugin] ${client.name} 发送积压过多，断开慢连接`)
    socket.terminate()
    return false
  }
  try {
    socket.send(data, error => {
      if (error) logger.warn(`[ws-plugin] ${client.name} 发送失败：${error.code ?? error.name}`)
    })
    return true
  } catch {
    return false
  }
}

/** 协议元事件不要求回包。用可选的 WS 控制帧检查底层连接，包括只调用 API 的客户端。 */
function monitorPeer (client, socket) {
  const interval = client.other.pingInterval * 1000
  if (!interval) return
  let waiting = false
  const onPong = () => { waiting = false }
  const timer = setInterval(() => {
    if (client.stopped || socket.readyState !== WebSocket.OPEN) return
    if (waiting) {
      logger.warn(`[ws-plugin] ${client.name} 未收到 WebSocket pong，断开连接`)
      socket.terminate()
      return
    }
    waiting = true
    socket.ping(error => {
      if (error && socket.readyState === WebSocket.OPEN) socket.terminate()
    })
  }, interval)
  timer.unref()
  socket.on('pong', onPong)
  socket.once('close', () => {
    clearInterval(timer)
    socket.off('pong', onPong)
  })
}

function bindActions (client, socket, selfId, boundId) {
  socket.on('message', async raw => {
    let reply
    try {
      const data = JSON.parse(raw.toString())
      reply = await client.dispatcher.handle(data, { selfId, boundId })
    } catch {
      reply = badRequest('WebSocket 消息不是有效 JSON', client.strictMode, client.name)
    }
    // 回复原始连接，禁止重连后把上一条连接的 echo 发给新对端。
    if (!client.stopped) sendFrame(socket, stringifyResponse(reply, client.strictMode, client.name), client)
  })
}

export function connectReverse (client) {
  const headers = {
    'X-Self-ID': String(client.self_id),
    'X-Client-Role': client.other.role,
    'User-Agent': `ws-plugin/${Version.version}`
  }
  if (client.accessToken) headers.Authorization = `${client.accessKey} ${client.accessToken}`
  const socket = new WebSocket(client.address, {
    headers, maxPayload: client.other.maxPayload, handshakeTimeout: client.other.requestTimeout * 1000,
    perMessageDeflate: false
  })
  client.ws = socket
  if (client.other.role !== 'Event') bindActions(client, socket)
  socket.on('open', () => {
    if (client.stopped || socket !== client.ws) return socket.terminate()
    monitorPeer(client, socket)
    client.onOpen()
  })
  socket.on('close', () => {
    if (!client.stopped && socket === client.ws) client.onDisconnect()
  })
  socket.on('error', error => {
    if (!client.stopped) {
      client.startError = error
      logger.warn(`[ws-plugin] ${client.name} 连接失败：${error.code ?? error.name}`)
    }
  })
}

const paths = new Map([['/', 'Universal'], ['/api', 'API'], ['/api/', 'API'], ['/event', 'Event'], ['/event/', 'Event']])

function reject (socket, code) {
  socket.end(`HTTP/1.1 ${code} ${STATUS_CODES[code]}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`)
}

export function startWebSocketServer (client) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: client.other.maxPayload })
  const server = listen(client, (req, res) => res.writeHead(404).end())
  client.wss = wss
  server.on('upgrade', (req, socket, head) => {
    socket.on('error', () => socket.destroy())
    let url
    try {
      url = new URL(req.url, 'http://localhost')
    } catch {
      return reject(socket, 400)
    }
    const tokens = url.searchParams.getAll('access_token')
    if (client.accessToken && tokens.length > 1) return reject(socket, 403)
    const auth = authorization(client, req.headers.authorization, tokens[0])
    if (auth !== 200) return reject(socket, auth)
    const role = paths.get(url.pathname)
    if (!role) return reject(socket, 404)
    if (client.stopped) return reject(socket, 503)
    const selectors = [req.headers['x-self-id'], ...url.searchParams.getAll('self_id')].filter(id => id != null)
    if (new Set(selectors).size > 1) return reject(socket, 403)
    const [selfId] = selectors
    const boundId = client.accountFor(selfId)
    if (selfId != null && boundId == null) return reject(socket, 403)
    const accept = connection => {
      monitorPeer(client, connection)
      connection.on('error', error => logger.warn(`[ws-plugin] ${client.name} WS 客户端异常：${error.code ?? error.name}`))
      if (role !== 'Event') bindActions(client, connection, selfId, boundId)
      if (role !== 'API') {
        client.subscribers.set(connection, boundId)
        connection.once('close', () => client.subscribers.delete(connection))
        client.sendLifecycle(connection)
      }
    }
    try {
      wss.handleUpgrade(req, socket, head, accept)
    } catch (error) {
      logger.warn(`[ws-plugin] ${client.name} WS 握手失败：${error.code ?? error.name}`)
      socket.destroy()
    }
  })
}

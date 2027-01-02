import { randomUUID } from 'node:crypto'
import WebSocket from 'ws'

const timeout = 30_000
const maxPending = 32
const maxBuffered = 8 * 1024 * 1024

function send (socket, data) {
  if (socket.readyState !== WebSocket.OPEN) return false
  if (socket.bufferedAmount > maxBuffered) {
    socket.terminate()
    return false
  }
  socket.send(data, error => {
    if (error) socket.terminate()
  })
  return true
}

function parse (buffer) {
  try {
    const value = JSON.parse(buffer.toString())
    if (value && typeof value === 'object' && !Array.isArray(value)) return value
  } catch {}
}

/** 每条连接拥有独立的待响应队列。同号 Bot、不同标签页和重连前后的请求都不能互相接管。 */
export function createBridge (config) {
  const peers = new Map()
  const pages = new Set()

  function broadcast (data) {
    const text = JSON.stringify(data)
    for (const page of pages) send(page, text)
  }

  function snapshot () {
    return {
      type: 'peers',
      peers: Array.from(peers.values(), peer => peer.info),
      address: config.address,
      linked: !!config.linked,
      disabled: !!config.disabled,
      auth: !!config.token
    }
  }

  function finish (peer, echo, result) {
    const call = peer.pending.get(echo)
    if (!call) return
    peer.pending.delete(echo)
    clearTimeout(call.timer)
    if (result) send(call.page, JSON.stringify({ type: 'result', echo, ...result }))
  }

  function dispatch (page, message) {
    const { target, request } = message
    const { action, params = {}, echo } = request ?? {}
    const fail = error => send(page, JSON.stringify({ type: 'result', echo, error }))
    if (typeof echo !== 'string' || !/^[a-zA-Z0-9_-]{8,80}$/.test(echo) ||
      typeof action !== 'string' || !action.trim() || action.length > 160 ||
      !params || typeof params !== 'object' || Array.isArray(params)) return fail('请求格式错误')
    const peer = peers.get(target)
    if (!peer) return fail('目标连接已断开，请重新选择 Bot')
    if (peer.info.role === 'Event') return fail('Event 连接只能接收事件，请选择 API 或 Universal 连接')
    if (peer.pending.size >= maxPending) return fail('该连接的待处理请求已达上限')
    if (peer.pending.has(echo)) return fail('该请求标识正在使用中')

    const timer = setTimeout(() => finish(peer, echo, { error: '等待响应超过 30 秒，操作可能已执行，请先核实再重试' }), timeout)
    peer.pending.set(echo, { timer, page })
    const frame = { action, params, echo }
    if (request.self_id != null) frame.self_id = request.self_id
    if (!send(peer.socket, JSON.stringify(frame))) finish(peer, echo, { error: '目标连接不可用' })
  }

  function attachPage (page) {
    pages.add(page)
    send(page, JSON.stringify(snapshot()))
    page.on('message', buffer => {
      const message = parse(buffer)
      if (message?.type === 'call') dispatch(page, message)
    })
    page.once('close', () => {
      pages.delete(page)
      for (const peer of peers.values()) {
        for (const [echo, call] of peer.pending) {
          if (call.page === page) finish(peer, echo)
        }
      }
    })
  }

  function attachBot (socket, selfId, role) {
    const info = { id: randomUUID(), selfId, role, connectedAt: Date.now() }
    const peer = { info, socket, pending: new Map() }
    peers.set(info.id, peer)
    broadcast(snapshot())
    socket.on('message', buffer => {
      const frame = parse(buffer)
      if (!frame) return
      // 心跳的 status 也是对象。只转发带 post_type 的事件，不广播其他页面的 API 响应。
      if (typeof frame.post_type === 'string') {
        if (role !== 'API') broadcast({ type: 'event', peer: info, time: Date.now(), data: frame })
      } else if (typeof frame.echo === 'string' && ('retcode' in frame || typeof frame.status === 'string')) {
        finish(peer, frame.echo, { raw: buffer.toString() })
      }
    })
    socket.once('close', () => {
      peers.delete(info.id)
      for (const echo of peer.pending.keys()) finish(peer, echo, { error: 'Bot 已断开，执行结果未知，未自动重发' })
      broadcast(snapshot())
    })
  }

  return { attachPage, attachBot }
}

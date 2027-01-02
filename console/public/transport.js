const loopback = ['127.0.0.1', 'localhost', '[::1]']

export function localPort (value) {
  if (!/^\d{1,5}$/.test(value) || Number(value) < 1 || Number(value) > 65535) throw new Error('请填写有效的本机端口')
  return Number(value)
}

export function directUrl (address) {
  let url
  try { url = new URL(address) } catch { throw new Error('请填写完整的 ws:// 或 wss:// 地址') }
  if (url.protocol !== 'wss:' && !(url.protocol === 'ws:' && loopback.includes(url.hostname))) {
    throw new Error('本机地址可用 ws://，远程地址请使用 wss://')
  }
  if (url.username || url.password || url.search || url.hash) throw new Error('地址不能包含凭据、查询参数或片段，请单独填写令牌和账号')
  if (url.port === '0') throw new Error('请填写 1 到 65535 之间的端口')
  return url
}

function endpoint ({ mode, port, code, address, selfId, token }) {
  if (mode === 'local') return { url: 'ws://' + location.host + '/console' }
  if (mode === 'pair') {
    const servicePort = localPort(port)
    if (!/^[A-Za-z0-9_-]{24}$/.test(code)) throw new Error('请从本机调试台复制完整的配对码')
    return { url: 'ws://127.0.0.1:' + servicePort + '/console', protocol: 'ws-console.' + code }
  }
  const url = directUrl(address)
  if (token) url.searchParams.set('access_token', token)
  if (selfId) url.searchParams.set('self_id', selfId)
  const role = /\/event\/?$/.test(url.pathname) ? 'Event' : /\/api\/?$/.test(url.pathname) ? 'API' : 'Universal'
  return { url, direct: { address: url.origin + url.pathname, role, selfId } }
}

// 正向 WS 直接收发 OneBot 报文。每次连接的账号、echo 和超时计时器互相隔离。
function directConnection (target, handlers) {
  const peers = new Map()
  const pending = new Map()
  function account (id) {
    const key = String(target.selfId || (id ?? ''))
    if (peers.has(key)) return peers.get(key)
    if (key) peers.delete('')
    const peer = { id: crypto.randomUUID(), selfId: key || '默认路由', role: target.role, defaultRoute: !key }
    peers.set(key, peer)
    handlers.snapshot({ direct: true, address: target.address, peers: [...peers.values()] })
    return peer
  }
  function finish (echo, result) {
    if (!pending.has(echo)) return
    clearTimeout(pending.get(echo))
    pending.delete(echo)
    handlers.finish({ echo, ...result })
  }
  return {
    open: () => account(''),
    receive (frame, raw) {
      if (typeof frame.post_type === 'string') {
        const peer = account(frame.self_id ?? peers.keys().next().value)
        handlers.receive({ peer, time: Date.now(), data: frame })
      } else if (typeof frame.echo === 'string' && ('retcode' in frame || typeof frame.status === 'string')) {
        finish(frame.echo, { raw })
      }
    },
    prepare (peer, request) {
      if (pending.size >= 32) throw new Error('该连接的待处理请求已达上限')
      if (!peer.defaultRoute) {
        const ids = [request.self_id, request.params.self_id, request.params.context?.self_id]
        if (ids.some(id => id != null && String(id) !== peer.selfId)) throw new Error('请求中的 self_id 与目标 Bot 不一致')
        request.self_id = peer.selfId
      }
    },
    track (echo) {
      pending.set(echo, setTimeout(() => finish(echo, { error: '等待响应超过 30 秒，操作可能已执行，请先核实再重试' }), 30_000))
    },
    close () {
      for (const timer of pending.values()) clearTimeout(timer)
      pending.clear()
    }
  }
}

export function openTransport (options, handlers) {
  if (window !== window.top) throw new Error('请在独立标签页打开调试台')
  const { url, protocol, direct } = endpoint(options)
  const failed = direct
    ? '连接失败，请核对正向 WS 地址、令牌、账号和浏览器的本地网络权限。'
    : '配对失败，请检查本机服务和端口，允许本地网络访问后获取新配对码。也可以直接使用本机页面。'
  let socket
  try { socket = new WebSocket(url, protocol) } catch { throw new Error(failed) }
  let resolve, reject
  const ready = new Promise((yes, no) => { resolve = yes; reject = no })
  const timer = setTimeout(() => socket.close(), 15_000)
  let connected = false

  function snapshot (frame) {
    clearTimeout(timer)
    connected = true
    handlers.snapshot(frame)
    resolve()
  }
  const wire = direct && directConnection(direct, { ...handlers, snapshot })
  socket.onopen = () => {
    if (socket.readyState === WebSocket.OPEN) wire?.open()
  }
  socket.onmessage = ({ data }) => {
    if (socket.readyState !== WebSocket.OPEN || typeof data !== 'string') return
    let frame
    try { frame = JSON.parse(data) } catch { return }
    if (!frame || typeof frame !== 'object' || Array.isArray(frame)) return
    if (wire) wire.receive(frame, data)
    else if (frame.type === 'peers' && Array.isArray(frame.peers)) snapshot(frame)
    else if (frame.type === 'result') handlers.finish(frame)
    else if (frame.type === 'event') handlers.receive(frame)
  }
  socket.onclose = () => {
    clearTimeout(timer)
    wire?.close()
    handlers.closed(connected)
    if (!connected) reject(new Error(failed))
  }
  return {
    ready,
    get open () { return connected && socket.readyState === WebSocket.OPEN },
    close: () => socket.close(),
    send (peer, request) {
      if (!this.open) throw new Error('连接已断开，请重新连接')
      if (socket.bufferedAmount > 2 * 1024 * 1024) throw new Error('发送队列繁忙，请稍后再试')
      wire?.prepare(peer, request)
      const message = JSON.stringify(wire ? request : { type: 'call', target: peer.id, request })
      if (new Blob([message]).size > 1024 * 1024) throw new Error('请求超过 1 MiB，请缩小消息体')
      socket.send(message)
      wire?.track(request.echo)
    }
  }
}

import { timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'
import { parseListenAddress } from '../settings.js'

export function authorization (client, header, token) {
  if (!client.accessToken) return 200
  if (header) {
    const match = /^(\S+)\s+(.+)$/.exec(header)
    if (!match || ![client.accessKey.toLowerCase(), 'bearer'].includes(match[1].toLowerCase())) return 403
    token = match[2]
  }
  if (token == null || token === '') return 401
  if (typeof token !== 'string') return 403
  const actual = Buffer.from(token)
  const expected = Buffer.from(client.accessToken)
  return actual.length === expected.length && timingSafeEqual(actual, expected) ? 200 : 403
}

export function listen (client, handler) {
  const { host, port } = parseListenAddress(client.address)
  client.host = host
  client.port = port
  const server = createServer({
    maxHeaderSize: client.other.maxHeaderSize,
    headersTimeout: Math.min(60000, client.other.requestTimeout * 1000),
    connectionsCheckingInterval: Math.min(30000, client.other.requestTimeout * 1000),
    requestTimeout: client.other.requestTimeout * 1000
  }, handler)
  client.server = server
  server.on('error', error => {
    client.status = 0
    client.startError = error
    logger.error(`[ws-plugin] ${client.name} 监听失败：${error.code}`)
  })
  server.listen(port, host, () => {
    if (client.stopped) return server.close()
    client.status = 1
    client.port = server.address().port
    logger.mark(`[ws-plugin] ${client.name} 已监听 ${host}:${client.port}`)
  })
  return server
}

export function closeServer (server) {
  if (!server) return
  return new Promise(resolve => {
    server.close(() => resolve())
    server.closeAllConnections?.()
  })
}

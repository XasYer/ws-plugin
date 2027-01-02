import { isDeepStrictEqual } from 'node:util'
import Client from './Client.js'
import Config from './Config.js'
import { isReverse, isSupportedConnectionType } from './connectionType.js'
import { normalizeServer } from './settings.js'
import { isAllUin, allowedBots } from '../model/bots.js'

export { isSupportedConnectionType }
export let allSocketList = []
export let sendSocketList = []

const servers = new Map()
const clients = new Map()
let active = false
let refreshTimer
let pending = Promise.resolve()

// 串行应用文件修改、账号上线和管理命令，避免同一端口重入以及已关闭的连接被异步创建回来。
function enqueue (operation) {
  const next = pending.then(operation)
  pending = next.catch(error => logger.error('[ws-plugin] 更新连接失败', error.message))
  return next
}

function desiredClients () {
  const result = new Map()
  for (const server of servers.values()) {
    if (!isSupportedConnectionType(server.type)) continue
    const expand = !server.closed && isReverse(server.type) && (isAllUin(server.uin) || Array.isArray(server.uin))
    if (!expand) {
      result.set(JSON.stringify([server.name]), server)
      continue
    }
    const ids = isAllUin(server.uin)
      ? allowedBots('all', server.excludeUin).map(account => account.uin)
      : server.uin
    for (const uin of ids) {
      const key = JSON.stringify([server.name, String(uin)])
      result.set(key, { ...server, name: `${server.name}(${uin})`, uin, rawName: server.name })
    }
  }
  return result
}

function publish (desired) {
  // 重建单个实例后保持 YAML 中的展示顺序，避免管理指令中的连接序号漂移。
  allSocketList = Array.from(desired.keys(), key => clients.get(key).client)
  sendSocketList = allSocketList.filter(client => !client.closed && client.type !== 3 &&
    !(client.type === 1 && client.other.role === 'API'))
}

// 可以原地生效的设置。严格模式会影响握手、账号映射和在途请求，变更时仍要重建连接。
const liveKeys = ['heartbeatInterval', 'messagePostFormat', 'messageRetentionDays', 'ignoreOnlyReplyAt', 'onlyReplyAt']

function applySettings (current, next) {
  if (!next) return false
  if (isDeepStrictEqual(current.options, next)) return true
  const settings = Object.fromEntries(liveKeys.map(key => [key, next[key]]))
  if (!isDeepStrictEqual({ ...current.options, ...settings }, next)) return false
  current.client.updateSettings(settings)
  current.options = next
  return true
}

async function reconcile ({ restart, refresh = false } = {}) {
  const desired = desiredClients()
  const closing = []
  for (const [key, previous] of clients) {
    const { client } = previous
    if (client !== restart && applySettings(previous, desired.get(key))) {
      if (!refresh || client.closed || client.type === 3 || await client.refreshAccounts()) continue
    }
    clients.delete(key)
    closing.push(previous.client.close())
  }
  await Promise.all(closing)
  const started = []
  for (const [key, options] of desired) {
    if (clients.has(key)) continue
    const client = new Client(options)
    clients.set(key, { options, client })
    try {
      await client.start()
      started.push(client)
    } catch (error) {
      client.startError = error
      logger.error(`[ws-plugin] ${client.name} 启动失败：${error.code ?? error.name}`)
    }
  }
  publish(desired)
  return started
}

function updateServers (settings) {
  // 比较生效值，切换全局模式只重建真正切换协议的连接，既有握手和在途请求不能混用两套 ID。
  const next = settings.servers.map(server => normalizeServer(server, undefined, settings))
  servers.clear()
  for (const server of next) servers.set(server.name, server)
}

function configChanged (name, next) {
  if (name !== 'ws-config') return
  enqueue(async () => {
    if (!active) return
    updateServers(next)
    await reconcile()
  })
}

export function refreshBots () {
  return enqueue(() => active && reconcile({ refresh: true }))
}

export function initWebSocket () {
  return enqueue(async () => {
    if (!active) {
      active = true
      Config.on('change', configChanged)
      Bot.on('connect', refreshBots)
      Bot.on('disconnect', refreshBots)
      // 部分 TRSS 适配器只从 Bot.uin 删除账号，不发送 disconnect。
      refreshTimer = setInterval(refreshBots, 15000)
      refreshTimer.unref()
    }
    updateServers(Config.getDefOrConfig('ws-config'))
    await reconcile({ refresh: true })
  })
}

function clientsFor (name) {
  return allSocketList.filter(client => client.other.rawName === name)
}

export function createWebSocket (data) {
  return enqueue(async () => {
    const server = normalizeServer(data, undefined, Config.getDefOrConfig('ws-config'))
    servers.set(server.name, server)
    await reconcile()
    const result = clientsFor(server.name)
    if (isReverse(server.type) && (Array.isArray(server.uin) || isAllUin(server.uin))) return result
    return result[0]
  })
}

export function modifyWebSocket ({ type, data }) {
  if (type === 'add' || type === 'open') return createWebSocket({ ...data, closed: type === 'open' ? false : data.closed })
  return enqueue(async () => {
    const name = data.rawName ?? data.name
    if (type === 'del') servers.delete(name)
    if (type === 'close' && servers.has(name)) servers.set(name, { ...servers.get(name), closed: true })
    await reconcile()
  })
}

export async function waitForConnection (client) {
  if (!client) throw new Error('无法启动连接，请检查地址和 Bot 账号')
  await client.ready()
}

export async function restartWebSocket (client) {
  const replacement = await enqueue(async () => {
    const current = [...clients].find(([, record]) => record.client === client)
    if (!current || client.closed) throw new Error('连接已被关闭或替换')
    await reconcile({ restart: client })
    return clients.get(current[0])?.client
  })
  await waitForConnection(replacement)
  return replacement
}

export function clearWebSocket () {
  return enqueue(async () => {
    if (active) {
      active = false
      clearInterval(refreshTimer)
      Config.off('change', configChanged)
      Bot.off('connect', refreshBots)
      Bot.off('disconnect', refreshBots)
    }
    servers.clear()
    await reconcile()
  })
}

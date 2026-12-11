import Client from './Client.js'
import { getUnsupportedConnectionLabel, normalizeConnectionType } from './connectionType.js'
import { Config, Version } from './index.js'
import { getUserId, isAllUin, isExcludedUin, matchUin } from '../model/index.js'
import _ from 'lodash'
import { once } from 'node:events'

let sendSocketList = []
let allSocketList = []
const allExpandServers = new Map()
const expandingKeys = new Set()
const restartingNames = new Set()
let connectListenerBound = false

function isSupportedConnectionType (type) {
  return [1, 2, 3, 4].includes(normalizeConnectionType(type))
}

function isExpandableAllServer (data) {
  return isAllUin(data.uin) && (data.type === 1 || data.type === 4)
}

function getOnlineAllowedUins (excludeUin) {
  if (typeof Bot === 'undefined') return []
  const raw = Array.isArray(Bot.uin) ? Bot.uin : [Bot.uin]
  const seen = new Set()
  const result = []
  for (const id of raw) {
    if (!id || id === 'stdin' || isExcludedUin(id, excludeUin)) continue
    const key = String(id)
    if (seen.has(key)) continue
    seen.add(key)
    result.push(id)
  }
  return result
}

async function ensureExpandedAllClient (template, uin) {
  const rawName = template.rawName || template.name
  const uinStr = String(uin)
  const childName = `${rawName}(${uinStr})`
  const key = `${rawName}:${uinStr}`
  if (!matchUin(template.uin, uin, template.excludeUin) || expandingKeys.has(key)) return
  if (sendSocketList.some(c => c.other?.rawName === rawName && String(c.uin) === uinStr)) return
  expandingKeys.add(key)
  try {
    const child = _.cloneDeep(template)
    child.rawName = rawName
    child.name = childName
    child.uin = uin
    child.closed = false
    return await createWebSocket(child)
  } finally {
    expandingKeys.delete(key)
  }
}

function bindConnectListener () {
  if (connectListenerBound || typeof Bot?.on !== 'function') return
  connectListenerBound = true
  Bot.on('connect', async e => {
    const selfId = e?.self_id ?? e?.uin ?? e?.bot?.uin
    if (!selfId) return
    for (const server of allExpandServers.values()) {
      if (!matchUin(server.uin, selfId, server.excludeUin)) continue
      try {
        await ensureExpandedAllClient(server, selfId)
      } catch (err) {
        logger.error(`[ws-plugin] ${server.rawName || server.name} 为新上线账号 ${selfId} 补建连接失败`, err)
      }
    }
  })
}

const adapterName = {
  qg_: {
    name: 'QQGuild',
    user_like: 'qg_%',
    group_like: 'qg_%'
  },
  wx_: {
    name: 'WeChat',
    user_like: 'wx_%',
    group_like: 'wx_%'
  },
  wxi: {
    name: 'WeChat',
    user_like: 'wxid_%',
    group_like: '%@chatroom'
  },
  mv_: {
    name: 'mysVilla',
    user_like: 'mv_%',
    group_like: 'mv_%'
  },
  ko_: {
    name: 'KOOK',
    user_like: 'ko_%',
    group_like: 'ko_%'
  },
  tg_: {
    name: 'Telegram',
    user_like: 'tg_%',
    group_like: 'tg_%'
  },
  dc_: {
    name: 'Discord',
    user_like: 'dc_%',
    group_like: 'dc_%'
  },
  std: {
    name: 'stdin',
    user_like: 'std%',
    group_like: 'std%'
  }
}

async function createWebSocket (data) {
  if (!isSupportedConnectionType(data.type)) {
    const label = getUnsupportedConnectionLabel(data.type) ?? `不支持的连接类型：${data.type}`
    logger.warn(`[ws-plugin] ${data.name} ${label}`)
    return
  }
  data = { ...data, type: normalizeConnectionType(data.type) }
  if (typeof data.close != 'undefined' && typeof data.closed == 'undefined') {
    data.closed = data.close
    delete data.close
  }
  data.rawName = data.rawName || data.name
  if (Array.isArray(data.uin)) {
    const clients = []
    for (const uin of data.uin) {
      const str = String(uin)
      const i = _.cloneDeep(data)
      i.name += `(${str.slice(0, 4) + '...' + str.slice(-2)})`
      i.rawName = data.name
      i.uin = uin
      clients.push(await createWebSocket(i))
    }
    return clients
  }
  if (isExpandableAllServer(data)) {
    const rawName = data.rawName || data.name
    if (data.address == 'ws_address' || data.closed) {
      allExpandServers.delete(rawName)
      for (const i of allSocketList) {
        if (i.other?.rawName === rawName) i.close()
      }
      sendSocketList = sendSocketList.filter(i => i.other?.rawName !== rawName)
      allSocketList = allSocketList.filter(i => i.other?.rawName !== rawName)
      setAllSocketList(new Client(data))
      return []
    }
    allSocketList = allSocketList.filter(i => !(i.name === rawName && isAllUin(i.uin)))
    sendSocketList = sendSocketList.filter(i => !(i.name === rawName && isAllUin(i.uin)))
    for (const i of allSocketList) {
      if (i.other?.rawName === rawName && !matchUin(data.uin, i.uin, data.excludeUin)) {
        i.close()
      }
    }
    allSocketList = allSocketList.filter(i => !(i.other?.rawName === rawName && !matchUin(data.uin, i.uin, data.excludeUin)))
    sendSocketList = sendSocketList.filter(i => !(i.other?.rawName === rawName && !matchUin(data.uin, i.uin, data.excludeUin)))
    const template = _.cloneDeep({ ...data, rawName })
    allExpandServers.set(rawName, template)
    bindConnectListener()
    const uins = getOnlineAllowedUins(data.excludeUin)
    if (uins.length === 0) {
      logger.info(`[ws-plugin] ${rawName} 当前暂无可用在线 Bot，将在新 Bot 上线后自动建立独立连接`)
      return []
    }
    const clients = []
    for (const uin of uins) {
      clients.push(await ensureExpandedAllClient(template, uin))
    }
    return clients
  }
  const client = new Client(data)
  const getQQBotAdapter = (self_id) => ({
    name: 'QQBot',
    user_like: [
      self_id + '%',
      'qg_%'
    ],
    group_like: [
      self_id + '%',
      'qg_%'
    ]
  })
  const isQQBotLikeId = (self_id) => {
    if (!self_id) return false
    return (/^(2854|3889|401)/.test(self_id) && self_id.length === 10) || (!Version.isTrss && self_id.startsWith('1020') && self_id.length === 9)
  }

  if (isAllUin(client.uin)) {
    // all 模式服务多适配器，不写入 'all' 到数据库，仅把非数字兜底 self_id 转为整数
    if (typeof client.self_id === 'string') {
      client.self_id = await getUserId({ user_id: client.self_id })
    }
  } else {
    const botAdapterId = Bot?.[client.uin]?.adapter?.id || Bot?.[client.self_id]?.adapter?.id

    if (typeof client.self_id === 'string') {
      client.self_id = await getUserId({ user_id: client.self_id })
      client.adapter = adapterName[client.uin?.substring?.(0, 3)]
      const self_id = String(client.self_id)
      if (!client.adapter && (botAdapterId === 'QQBot' || isQQBotLikeId(self_id))) {
        client.adapter = getQQBotAdapter(self_id)
      }
    } else {
      const self_id = String(client.self_id)
      if (botAdapterId === 'QQBot' || isQQBotLikeId(self_id)) {
        client.adapter = getQQBotAdapter(self_id)
      }
    }
  }
  setAllSocketList(client)
  if (data.address == 'ws_address') return
  if (data.closed) return
  sendSocketList = sendSocketList.filter(i => i.name != data.name)
  switch (data.type) {
    case 1:
      if (!await checkVersion(data)) return
      client.createWs()
      sendSocketList.push(client)
      break
    case 2:
      if (!await checkVersion(data)) return
      client.createServer()
      sendSocketList.push(client)
      break
    case 3:
      if (!await checkVersion(data)) return
      client.createHttp()
      break
    case 4:
      if (!await checkVersion(data)) return
      client.createHttpPost()
      sendSocketList.push(client)
      break
    default:
  }
  return client
}

async function waitForConnection (client) {
  if (!client?.ws) throw new Error('无法启动连接，请检查地址和 Bot 账号')
  if (client.status === 1) return
  const signal = AbortSignal.timeout(15000)
  try {
    if (client.server) await once(client.server, 'listening', { signal })
    else if (Number(client.type) === 1) await once(client.ws, 'open', { signal })
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('等待连接启动超时')
    throw error
  }
}

async function restartWebSocket (client) {
  if (restartingNames.has(client.name)) throw new Error('连接正在重建')
  restartingNames.add(client.name)
  let replacement
  try {
    await client.close()
    replacement = await createWebSocket({
      ...client.other,
      name: client.name,
      address: client.address,
      type: client.type,
      reconnectInterval: client.reconnectInterval,
      maxReconnectAttempts: client.maxReconnectAttempts,
      uin: client.uin,
      accessToken: client.accessToken,
      accessKey: client.accessKey
    })
    await waitForConnection(replacement)
    return replacement
  } catch (error) {
    if (replacement) {
      await replacement.close()
      sendSocketList = sendSocketList.filter(connection => connection !== replacement)
    }
    throw error
  } finally {
    restartingNames.delete(client.name)
  }
}

function setAllSocketList (data) {
  allSocketList = allSocketList.filter(i => i.name != data.name)
  allSocketList.push(data)
}

async function checkVersion (data) {
  if (Version.isTrss) {
    if (!data.uin) {
      logger.warn(`[ws-plugin] ${data.name} 缺少配置项uin 请删除连接后重新#ws添加连接`)
      return false
    }
  } else if (Bot.uin == '88888') {
    if (!data.uin) {
      logger.warn(`[ws-plugin] ${data.name} 缺少配置项uin 请删除连接后重新#ws添加连接`)
      return false
    }
  }
  return true
}

async function modifyWebSocket (target) {
  // if (Version.isTrss) return
  switch (target.type) {
    case 'add':
    case 'open':
      await createWebSocket(target.data)
      break
    case 'del':
    case 'close': {
      const targetName = target.data.rawName || target.data.name
      const isTarget = i => i.name == targetName || i.other?.rawName == targetName
      allExpandServers.delete(targetName)
      for (const i of allSocketList) {
        if (isTarget(i)) {
          i.close()
        }
      }
      sendSocketList = sendSocketList.filter(i => !isTarget(i))
      if (target.type === 'del') {
        allSocketList = allSocketList.filter(i => !isTarget(i))
      }
      break
    }
    default:
  }
}

function clearWebSocket () {
  allExpandServers.clear()
  for (const i of allSocketList) {
    i.close()
  }
  sendSocketList = []
}

async function initWebSocket () {
  bindConnectListener()
  // if (Version.isTrss) return
  for (const i of Config.servers) {
    await createWebSocket(i)
  }
}

export {
  initWebSocket,
  clearWebSocket,
  modifyWebSocket,
  allSocketList,
  sendSocketList,
  createWebSocket,
  waitForConnection,
  restartWebSocket,
  isSupportedConnectionType
}

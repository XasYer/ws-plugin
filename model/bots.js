import { isNumericId, sameId, validId } from './ids.js'

export function isAllUin (id) {
  return typeof id === 'string' && id.trim().toLowerCase() === 'all'
}

export function isExcludedUin (id, excluded) {
  return excluded != null && [].concat(excluded).some(value => value != null && String(value).trim() === String(id))
}

export function excludedAccounts (excluded) {
  return new Set(['stdin', ...[].concat(excluded ?? []).map(id => String(id).trim())])
}

export function matchUin (configured, id, excluded) {
  if (id == null || id === '') return false
  if (isAllUin(configured)) return id !== 'stdin' && !isExcludedUin(id, excluded)
  return [].concat(configured).some(candidate => sameId(candidate, id))
}

export function eventBotId (event, host = globalThis.Bot) {
  return event.self_id ?? event.bot?.uin ?? event.bot?.self_id ?? (Array.isArray(host?.uin) ? undefined : host?.uin)
}

export function isIcqq (bot) {
  if (bot?.version?.name === 'ICQQ' || bot?.adapter?.name === 'ICQQ') return true
  return !Array.isArray(globalThis.Bot?.uin) && (!bot?.adapter || bot === globalThis.Bot)
}

export function canReadLegacyMessage (uin, host = globalThis.Bot) {
  return !Array.isArray(host?.uin) && !sameId(host?.uin, 88888) && sameId(host?.uin, uin)
}

function registeredIds (host) {
  if (Array.isArray(host.uin)) return host.uin
  if (!sameId(host.uin, 88888)) return [host.uin]
  // Miao skip_login 使用 88888 占位，其他适配器把实际账号挂在 Bot[uin]。
  return Object.keys(host).filter(key => {
    if (sameId(key, 88888)) return false
    const value = Object.getOwnPropertyDescriptor(host, key)?.value
    return sameId(value?.uin ?? value?.self_id, key)
  })
}

/** TRSS 的全局 Bot 是代理，访问不存在的方法时可能转到任意账号。只取已登记的实例。 */
export function botFor (id, host = globalThis.Bot, registered) {
  if (!host || id == null) return
  if (!Array.isArray(host.uin)) {
    if (sameId(host.uin, 88888) && sameId(host.uin, id)) return
    if (Object.hasOwn(host, id) && sameId(host[id]?.uin ?? host[id]?.self_id, id)) return host[id]
    if (sameId(host.uin, id)) return host
    return
  }
  if (registered ? !registered.has(String(id)) : !host.uin.some(value => sameId(value, id))) return
  const bots = host.bots ?? host
  if (Object.hasOwn(bots, id)) return bots[id]
}

export function disconnected (bot) {
  return !bot || bot.online === false || bot.isOnline === false || bot.ws?.readyState >= 2
}

/** YAML 常用引号保存数字账号。上报类型以注册实例为准，不能从配置里的引号推断。 */
export function nativeBotId (configured, bot) {
  const actual = bot?.uin ?? bot?.self_id
  return sameId(actual, configured) ? actual : configured
}

export function allowedBots (configured, excluded, host = globalThis.Bot, includeOffline = false) {
  if (!host) return []
  const all = isAllUin(configured)
  const ids = all ? registeredIds(host) : [].concat(configured)
  // 列表和 all 模式只构建一次索引，避免对每个账号重复扫描整个 Bot.uin。
  const registered = Array.isArray(host.uin) && ids.length > 1 ? new Set(host.uin.map(String)) : undefined
  const ignored = all ? excludedAccounts(excluded) : null
  const accounts = new Map()
  for (const id of ids) {
    if (!validId(id) || ignored?.has(String(id)) || accounts.has(String(id))) continue
    const bot = botFor(id, host, registered)
    if (!bot || (!includeOffline && disconnected(bot))) continue
    const uin = nativeBotId(id, bot)
    if (validId(uin)) accounts.set(String(id), { uin, bot })
  }
  return [...accounts.values()]
}

/** 原生数字账号可能与另一平台的映射号重叠。遇到歧义时拒绝选取，不能把消息交给错误的 Bot。 */
export function accountIdFor (wireIds, requested) {
  let match
  for (const [native, wire] of wireIds) {
    if (!sameId(requested, native) && !sameId(requested, wire)) continue
    if (match !== undefined) return
    match = native
  }
  return match
}

export function isOneBot (bot) {
  return bot?.adapter?.id === 'OneBotv11' || bot?.adapter?.name === 'OneBotv11'
}

export function resolveAllBotId (excluded) {
  return allowedBots('all', excluded)[0]?.uin ?? 0
}

const adapters = [
  ['qg_', 'QQGuild'], ['wx_', 'WeChat'], ['mv_', 'mysVilla'], ['ko_', 'KOOK'],
  ['tg_', 'Telegram'], ['dc_', 'Discord'], ['std', 'stdin']
]

/** 接入非 QQ 适配器时按原生 ID 前缀反查，避免把普通 QQ 号当成其他平台的自增 ID。 */
export function adapterFor (uin, bot) {
  const id = String(uin)
  const name = bot?.adapter?.id ?? bot?.adapter?.name
  if (isOneBot(bot) || ['QQ', 'ICQQ', 'icqq', 'Milky'].includes(name)) return
  if (id.startsWith('wxid_')) return { name: 'WeChat', user_like: 'wxid_%', group_like: '%@chatroom' }
  const prefix = adapters.find(([prefix]) => id.startsWith(prefix))
  if (prefix) return { name: prefix[1], user_like: prefix[0] + '%', group_like: prefix[0] + '%' }
  if (name === 'QQBot' || name === 'QQGuild' || (!name && (/^(2854|3889)\d{6}$|^401\d{7}$/.test(id) ||
    (!Array.isArray(globalThis.Bot?.uin) && /^1020\d{5}$/.test(id))))) {
    const patterns = [id + '%', 'qg_%']
    return { name: name === 'QQGuild' ? name : 'QQBot', user_like: patterns, group_like: patterns }
  }
  if (!isNumericId(uin) || name) return { name: name ?? 'Yunzai' }
}

export async function botStatus (bot) {
  if (disconnected(bot)) return { online: false, good: false }
  const online = typeof bot.isOnline === 'function' ? await bot.isOnline() : bot.isOnline ?? bot.online ?? true
  return { online: !!online, good: !!online }
}

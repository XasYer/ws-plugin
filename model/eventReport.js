import Config from '../components/Config.js'
import { sendSocketList } from '../components/WebSocket.js'
import { setMsg } from './DataBase.js'
import { oneBotValues } from './onebotValues.js'
import { eventBotId, isIcqq, matchUin } from './bots.js'
import { sameId, wireJson } from './ids.js'
import { privatePeerId } from './message/native.js'

export { eventIds, getEventTime } from './onebotValues.js'

export function groupByMode (connections) {
  const groups = new Map()
  for (const connection of connections) {
    const values = oneBotValues(connection.strictMode)
    if (!groups.has(values)) groups.set(values, [])
    groups.get(values).push(connection)
  }
  return groups
}

export async function reportEvent (connections, selfId, build) {
  await Promise.all(Array.from(groupByMode(connections), async ([values, clients]) => {
    const event = await build(values)
    if (event) reportTo(clients, wireJson(event), selfId)
  }))
}

export function getReportConnections (selfId, event) {
  const group = event.group_id
  const ownMessage = event.message_type != null && sameId(selfId, event.user_id)
  if (ownMessage && Config.ignoreSelf) return []
  return sendSocketList.filter(connection => {
    const options = connection.other
    if (ownMessage && options.ignoreSelf) return false
    if (group != null && (!allows(options.yesGroup, group) || includes(options.noGroup, group))) return false
    return matchUin(connection.uin, selfId, options.excludeUin) && connection.canReportFor(selfId)
  })
}

function includes (list, id) {
  return Array.isArray(list) && list.some(item => sameId(item, id))
}

function allows (list, id) {
  return !Array.isArray(list) || !list.length || includes(list, id)
}

export function isEventAllowed (event) {
  if (!Config.reportingEnabled) return false
  if (Config.muteStop && (event.group?.mute_left > 0 || event.group?.all_muted)) return false
  const { group_id: group, user_id: user } = event
  const host = Config.other
  if (group != null && (!allows(host.whiteGroup, group) || !allows(Config.yesGroup, group) ||
    includes(host.blackGroup, group) || includes(Config.noGroup, group))) return false
  return user == null || (allows(host.whiteUser, user) && allows(host.whiteQQ, user) &&
    !includes(host.blackUser, user) && !includes(host.blackQQ, user))
}

export function reportTo (connections, payload, selfId) {
  for (const connection of connections) {
    try {
      connection.send(payload, selfId)
    } catch (error) {
      logger.error(`[ws-plugin] ${connection.name} 事件发送失败：${error.name}`)
    }
  }
}

const wrapped = new WeakSet()

/** 保留 ICQQ 原始回复语义。记录回执出错不能让其他插件误以为消息发送失败。 */
export function wrapEventReply (event) {
  if (!isIcqq(event.bot)) return
  if (wrapped.has(event) || typeof event.reply !== 'function') return
  const descriptor = Object.getOwnPropertyDescriptor(event, 'reply')
  if (!descriptor && !Object.isExtensible(event)) return
  if (descriptor && !descriptor.writable && !descriptor.set) return
  const reply = event.reply
  const self_id = eventBotId(event)
  const group_id = event.message_type === 'private' ? undefined : event.group_id
  const user_id = group_id == null ? privatePeerId(event, self_id) ?? event.user_id : self_id
  event.reply = async function (...args) {
    const result = await reply.apply(this, args)
    if (result?.message_id != null) {
      const { message_id, time, seq, rand } = result
      await setMsg({ self_id, message_id, time, seq, rand, user_id, group_id }).catch(error => {
        logger.warn(`[ws-plugin] 回复消息映射保存失败：${error.name}`)
      })
    }
    return result
  }
  wrapped.add(event)
}

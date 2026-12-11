import { Config, Version, sendSocketList } from '../components/index.js'
import { setMsg } from './DataBase.js'
import { matchUin } from './tool.js'

const reportTypes = new Set([1, 2, 4])

export function getReportConnections (selfId) {
  return sendSocketList.filter(connection => connection.status === 1 &&
    reportTypes.has(Number(connection.type)) &&
    matchUin(connection.uin, selfId, connection.other?.excludeUin))
}

export function isEventAllowed (event) {
  if (Config.muteStop && (event.group?.mute_left > 0 || event.group?.all_muted)) return false
  if (event.group_id) {
    const allows = list => !Array.isArray(list) || !list.length || list.some(id => id == event.group_id)
    const blocks = list => Array.isArray(list) && list.some(id => id == event.group_id)
    if (!allows(Config.whiteGroup) || !allows(Config.yesGroup) || blocks(Config.blackGroup) || blocks(Config.noGroup)) return false
  }
  return !(event.user_id && Array.isArray(Config.blackQQ) && Config.blackQQ.some(id => id == event.user_id))
}

export function getEventTime (value) {
  if (value == null || value === '') return Math.floor(Date.now() / 1000)
  const numeric = value instanceof Date ? value.getTime() : Number(value)
  if (Number.isFinite(numeric)) {
    const seconds = value instanceof Date || Math.abs(numeric) >= 1e12 ? numeric / 1000 : numeric
    return Math.floor(seconds)
  }
  const milliseconds = typeof value === 'string' ? Date.parse(value) : NaN
  return Math.floor((Number.isFinite(milliseconds) ? milliseconds : Date.now()) / 1000)
}

export function wrapEventReply (event) {
  if (Version.isTrss && event.bot?.version?.name !== 'ICQQ') return
  const isGroup = event.isGroup ?? (event.group_id != null)
  const reply = typeof event.reply === 'function' ? event.reply : (...args) => {
    if (isGroup && typeof event.group?.sendMsg === 'function') return event.group.sendMsg(...args)
    if (!isGroup && typeof event.friend?.sendMsg === 'function') return event.friend.sendMsg(...args)
    const contact = isGroup ? event.bot?.pickGroup?.(event.group_id) : event.bot?.pickFriend?.(event.user_id)
    return contact?.sendMsg?.(...args)
  }
  event.reply = async function (...args) {
    const result = await reply.apply(this, args)
    if (result?.message_id != null) {
      await setMsg({
        message_id: result.message_id,
        time: result.time,
        seq: result.seq,
        rand: result.rand,
        user_id: event.user_id,
        group_id: event.group_id
      })
    }
    return result
  }
}

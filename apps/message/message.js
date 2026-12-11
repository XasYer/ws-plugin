import { Config, Version } from '../../components/index.js'
import { makeOneBotReportMsg, setLatestMsg, setMsg, getGroupId, getUserId } from '../../model/index.js'
import { getEventTime, getReportConnections, isEventAllowed, wrapEventReply } from '../../model/eventReport.js'
import _ from 'lodash'
import cfg from '../../../../lib/config/config.js'

Bot.on('message', async e => {
  if (!e.user_id || !isEventAllowed(e)) return false
  const isPrivate = e.message_type === 'private'
  if (Config.tempMsgReport && isPrivate && e.sub_type === 'group') return false
  if (Array.isArray(Config.noMsgStart) && e.message?.[0]?.type === 'text' &&
    Config.noMsgStart.some(prefix => e.message[0].text.startsWith(prefix))) return false

  const connections = getReportConnections(e.self_id)
  if (!connections.length) return false

  const time = getEventTime(e.time)
  if (e.guild_id || e.bot?.adapter?.id === 'QQBot' || e.bot?.adapter?.id === 'QQGuild' || e.adapter === 'QQBot' || e.adapter === 'QQGuild') {
    const targetId = e.group_id ?? (e.guild_id != null && e.channel_id != null ? `qg_${e.guild_id}-${e.channel_id}` : e.user_id)
    const type = e.group_id != null || e.guild_id != null ? 'group' : e.message_type
    setLatestMsg(e.self_id, type, targetId, { time, message_id: e.message_id, reply: e.reply?.bind(e) })
  }

  if ((!isPrivate && e.message_type !== 'group') || !e.message?.length) return false
  const message = {
    time,
    message_id: e.message_id,
    message: _.cloneDeep(e.message),
    rand: e.rand,
    seq: e.seq,
    source: e.source,
    user_id: e.user_id,
    group_id: isPrivate ? undefined : e.group_id,
    self_id: e.self_id,
    isPrivate,
    isMaster: e.isMaster || (Version.isTrss && cfg.master?.[e.self_id]?.includes(String(e.user_id)))
  }
  if (!onlyReplyAt(message, 'yz')) return false

  const replyFilters = Config.onlyReplyAt
  const filteredMessages = new Map()
  const reports = []
  for (const connection of connections) {
    const filter = replyFilters?.[connection.other?.rawName || connection.name] ?? replyFilters
    if (!filteredMessages.has(filter)) {
      const filtered = filter?.enable
        ? onlyReplyAt({ ...message, message: _.cloneDeep(message.message), onlyReplyAt: filter }, 'ws')
        : message
      filteredMessages.set(filter, filtered)
    }
    const filtered = filteredMessages.get(filter)
    if (filtered) reports.push({ connection, filtered })
  }
  if (!reports.length) return false

  const [selfId, userId, groupId, contact] = await Promise.all([
    getUserId({ user_id: e.self_id }),
    getUserId({ user_id: e.user_id }),
    isPrivate ? undefined : getGroupId({ group_id: e.group_id }),
    isPrivate ? e.bot?.pickFriend?.(e.user_id) : e.bot?.pickMember?.(e.group_id, e.user_id)
  ])
  const avatar = await contact?.getAvatarUrl?.()
  const param = {
    time,
    self_id: selfId,
    post_type: e.post_type,
    message_type: e.message_type,
    sub_type: e.sub_type ?? (isPrivate ? 'friend' : 'normal'),
    message_id: null,
    user_id: userId,
    group_id: groupId,
    avatar: avatar || undefined,
    font: 0,
    sender: {
      user_id: userId,
      nickname: e.sender?.nickname,
      card: e.sender?.card,
      sex: e.sender?.sex || 'unknown',
      role: e.sender?.role || 'member'
    }
  }

  wrapEventReply(e)
  let mapping
  const saveMapping = values => {
    mapping ??= setMsg(values)
    return mapping
  }
  const payloads = new Map()
  for (const { connection, filtered } of reports) {
    if (connection.status !== 1) continue
    const format = connection.other?.messagePostFormat || Config.messagePostFormat
    if (!payloads.has(filtered)) payloads.set(filtered, new Map())
    const byFormat = payloads.get(filtered)
    if (!byFormat.has(format)) {
      byFormat.set(format, await makeOneBotReportMsg({ ...filtered, group: e.group, param, messagePostFormat: format }, saveMapping))
    }
    const payload = byFormat.get(format)
    if (payload && connection.status === 1) connection.ws.send(payload)
  }
})

function onlyReplyAt (e, type) {
  if (!e.message) return false

  if (type === 'yz') {
    let groupCfg = Version.isTrss ? cfg.getGroup(e.self_id, e.group_id) : cfg.getGroup(e.group_id)
    if (groupCfg.onlyReplyAt == 0 || !groupCfg.botAlias) return e
    if (groupCfg.onlyReplyAt === 2 && e.isMaster) return e
    if (e.isPrivate) return e

    if (Config.ignoreOnlyReplyAt) {
      return rmAlias(e, groupCfg)
    }
    if (atBot(e)) {
      e.atBot = true
      return e
    }
    e = hasAlias(e, groupCfg)
    if (e) return e
  } else if (type === 'ws') {
    if (!e.onlyReplyAt.enable) {
      return e
    }
    if (atBot(e)) {
      return e
    }
    e = hasAlias(e, { botAlias: e.onlyReplyAt.prefix })
    if (e) return e
  }

  return false
}

function atBot (e) {
  for (const i of e.message) {
    if (i.type === 'at') {
      if (i.qq == e.self_id) return true
    }
  }
  return false
}

function hasAlias (e, groupCfg) {
  if (e.message[0].type === 'text') {
    let alias = groupCfg.botAlias
    if (!Array.isArray(alias)) {
      alias = [alias]
    }
    for (let name of alias) {
      if (e.message[0].text.startsWith(name)) {
        e.message[0].text = _.trimStart(e.message[0].text, name).trim()
        return e
      }
    }
  }
  return false
}

function rmAlias (e, groupCfg) {
  let alias = groupCfg.botAlias
  if (!Array.isArray(alias)) {
    alias = [alias]
  }
  for (let name of alias) {
    for (const i in e.message) {
      if (e.message[i].type === 'text') {
        if (e.message[i].text?.startsWith(name)) {
          e.message[i].text = _.trimStart(e.message[i].text, name).trim()
        }
        break
      }
    }
  }
  return e
}

import cfg from '../../../../lib/config/config.js'
import Config from '../../components/Config.js'
import { isConnectionInput } from '../../components/adminSettings.js'
import Version from '../../components/Version.js'
import { setLatestMsg, setMsg } from '../../model/DataBase.js'
import { rememberGroupUser, rememberReply } from '../../model/context.js'
import { eventBotId } from '../../model/bots.js'
import { sameId } from '../../model/ids.js'
import { oneBotFrame } from '../../model/nativeFields.js'
import { getEventTime, getReportConnections, groupByMode, isEventAllowed, reportTo, wrapEventReply } from '../../model/eventReport.js'
import { blockedMessage, groupReports } from '../../model/message/filters.js'
import { privatePeerId } from '../../model/message/native.js'
import { eventSegments, messageParams, prepareReport, formatReport } from '../../model/message/incoming.js'

async function avatarOf (event, isPrivate) {
  try {
    const contact = isPrivate
      ? event.friend ?? await event.bot?.pickFriend?.(event.user_id)
      : event.member ?? await event.bot?.pickMember?.(event.group_id, event.user_id)
    return await contact?.getAvatarUrl?.() ?? event.sender?.avatar ?? contact?.avatar
  } catch {
    return event.sender?.avatar
  }
}

export async function onMessage (e) {
  const selfId = eventBotId(e)
  const isPrivate = e.message_type === 'private'
  const guild = !isPrivate && e.guild_id != null && e.channel_id != null
  const groupId = e.group_id ?? (guild ? `qg_${e.guild_id}-${e.channel_id}` : undefined)
  const userId = e.user_id ?? e.sender?.user_id ?? e.sender_id
  const messageType = guild ? 'group' : e.message_type
  if (selfId == null || userId == null || (!isPrivate && (messageType !== 'group' || groupId == null))) return
  if (isConnectionInput(e)) return
  const scope = { group_id: groupId, user_id: userId, group: e.group, message_type: messageType }
  const connections = getReportConnections(selfId, scope)
  if (!connections.length || !isEventAllowed(scope)) return
  const frame = oneBotFrame(e, 'message')
  const segments = eventSegments(e, frame ?? null)
  if (!segments.length || blockedMessage(e, segments, Config)) return

  const group = Version.isTrss ? cfg.getGroup(selfId, groupId) : cfg.getGroup(groupId)
  const masters = Version.isTrss ? cfg.master?.[selfId] : cfg.masterQQ
  const isMaster = e.isMaster || masters?.some(id => sameId(id, userId))
  const atBot = e.atBot || segments.some(item => item.type === 'at' &&
    (sameId(item.qq ?? item.data?.qq, selfId) || sameId(item.id ?? item.data?.id, e.bot?.tiny_id)))
  const event = { message_type: messageType, atBot, source: e.source }
  const reports = []
  for (const [values, clients] of groupByMode(connections)) {
    const filtered = groupReports(clients, segments, event, group ?? {}, isMaster)
    if (filtered.length) reports.push({ values, filtered })
  }
  if (!reports.length) return
  if (!isPrivate && reports.some(({ values }) => values.strict)) {
    const account = { uin: selfId, bot: e.bot }
    rememberGroupUser(account, groupId, userId)
    for (const item of segments) {
      if (item.type !== 'at') continue
      const id = item.data?.qq ?? item.qq ?? item.data?.id ?? item.id
      if (id !== 'all') rememberGroupUser(account, groupId, id)
    }
  }

  const time = getEventTime(e.time)
  const adapter = e.bot?.adapter?.id ?? e.adapter_id ?? e.adapter
  const targetId = isPrivate ? privatePeerId(e, selfId) ?? userId : groupId
  let context
  if (e.guild_id != null || ['QQBot', 'QQGuild'].includes(adapter)) {
    context = { time, message_id: e.message_id, bot: e.bot, reply: e.reply?.bind(e) }
    setLatestMsg(selfId, messageType, targetId, context)
  }
  wrapEventReply(e)
  const avatar = reports.some(({ values }) => !values.strict)
    ? frame?.avatar ?? e.avatar ?? await avatarOf(e, isPrivate) : undefined
  // 两种模式共享一个会话记录。非严格客户端只看原始 ID，本地编号仅用于回查与延迟回复。
  let mapping
  const save = values => {
    if (!mapping) {
      mapping = setMsg(values).then(row => {
        if (context) rememberReply(selfId, messageType, targetId, row.id, context)
        return row
      })
    }
    return mapping
  }
  await Promise.all(reports.map(async ({ values, filtered }) => {
    const param = await messageParams(e, values, selfId, scope, avatar, frame)
    for (const { message, formats, messageRetentionDays } of filtered) {
      const report = await prepareReport({
        self_id: selfId, message_id: e.message_id, time, seq: e.seq ?? e.message_seq, rand: e.rand,
        user_id: isPrivate ? targetId : userId, group_id: isPrivate ? undefined : groupId,
        raw_message: message === segments ? e.raw_message ?? frame?.raw_message : undefined,
        message, source: e.source, group: e.group, param, values, messageRetentionDays, hostEvent: e
      }, save)
      if (!report) continue
      for (const [format, targets] of formats) reportTo(targets, formatReport(report, format), selfId)
    }
  }))
}

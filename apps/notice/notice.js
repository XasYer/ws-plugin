import { Config } from '../../components/index.js'
import { getMsg, setMsg, getGroupId, getUserId } from '../../model/index.js'
import { getEventTime, getReportConnections, isEventAllowed, wrapEventReply } from '../../model/eventReport.js'

const noticeSettings = {
  'group.increase': 'groupIncrease',
  'group.decrease': 'groupDecrease',
  'group.poke': 'groupPoke',
  'group.admin': 'groupAdmin',
  'group.ban': 'groupBan',
  'group.recall': 'groupRecall',
  'friend.increase': 'friendIncrease',
  'friend.recall': 'friendRecall'
}

Bot.on('notice', async e => {
  const kind = e.notice_type + '.' + e.sub_type
  if (!Object.hasOwn(noticeSettings, kind) || !Config[noticeSettings[kind]] || !isEventAllowed(e)) return false
  const connections = getReportConnections(e.self_id)
  if (!connections.length) return false

  const isGroup = e.notice_type === 'group'
  const selfId = getUserId({ user_id: e.self_id })
  const userId = e.user_id == null ? undefined : e.user_id === e.self_id ? selfId : getUserId({ user_id: e.user_id })
  const [self_id, user_id, group_id, operator_id] = await Promise.all([
    selfId,
    userId,
    isGroup ? getGroupId({ group_id: e.group_id }) : undefined,
    isGroup && e.operator_id != null ? getUserId({ user_id: e.operator_id }) : undefined
  ])
  const notice = { time: getEventTime(e.time), self_id, post_type: 'notice', user_id, group_id, operator_id }
  switch (kind) {
    case 'group.increase':
      Object.assign(notice, { notice_type: 'group_increase', sub_type: 'approve', operator_id: user_id })
      break
    case 'group.decrease': {
      const left = e.operator_id == e.user_id
      const subType = left ? 'leave' : e.user_id == e.self_id ? 'kick_me' : 'kick'
      Object.assign(notice, { notice_type: 'group_decrease', sub_type: subType })
      break
    }
    case 'group.poke':
      Object.assign(notice, {
        notice_type: 'notify',
        sub_type: 'poke',
        user_id: operator_id,
        target_id: e.target_id == null ? undefined : await getUserId({ user_id: e.target_id })
      })
      break
    case 'group.admin':
      Object.assign(notice, { notice_type: 'group_admin', sub_type: e.set ? 'set' : 'unset' })
      break
    case 'group.ban':
      Object.assign(notice, {
        notice_type: 'group_ban',
        sub_type: e.duration == 0 ? 'lift_ban' : 'ban',
        duration: e.duration
      })
      break
    case 'friend.increase':
      notice.notice_type = 'friend_add'
      break
    case 'group.recall':
    case 'friend.recall': {
      notice.notice_type = isGroup ? 'group_recall' : 'friend_recall'
      notice.message_id = null
      if (e.message_id != null) {
        const where = { message_id: e.message_id, ...(isGroup ? { group_id: e.group_id } : { user_id: e.user_id }) }
        const message = await getMsg(where) ?? await setMsg(where)
        notice.message_id = message.id
      }
      break
    }
  }

  wrapEventReply(e)
  const payload = JSON.stringify(notice)
  for (const connection of connections) {
    if (connection.status === 1) connection.ws.send(payload)
  }
})

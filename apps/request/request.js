import { Config } from '../../components/index.js'
import { getGroupId, getUserId } from '../../model/index.js'
import { getEventTime, getReportConnections } from '../../model/eventReport.js'

const requestSettings = {
  'friend.add': 'friendAdd',
  'group.add': 'groupAdd',
  'group.invite': 'groupInvite'
}

Bot.on('request', async e => {
  const kind = e.request_type + '.' + e.sub_type
  if (!Object.hasOwn(requestSettings, kind) || !Config[requestSettings[kind]]) return false
  const connections = getReportConnections(e.self_id)
  if (!connections.length) return false

  const isGroup = e.request_type === 'group'
  const selfId = getUserId({ user_id: e.self_id })
  const [self_id, user_id, group_id] = await Promise.all([
    selfId,
    e.user_id === e.self_id ? selfId : getUserId({ user_id: e.user_id }),
    isGroup ? getGroupId({ group_id: e.group_id }) : undefined
  ])
  const payload = JSON.stringify({
    time: getEventTime(e.time),
    self_id,
    post_type: 'request',
    request_type: e.request_type,
    sub_type: isGroup ? e.sub_type : undefined,
    group_id,
    flag: e.flag,
    user_id,
    comment: e.comment
  })
  for (const connection of connections) {
    if (connection.status === 1) connection.ws.send(payload)
  }
})

import Config from '../../components/Config.js'
import { eventBotId } from '../../model/bots.js'
import { nativeEventFields, oneBotFrame } from '../../model/nativeFields.js'
import { requests, contextKey } from '../../model/context.js'
import { eventIds, getReportConnections, isEventAllowed, reportEvent } from '../../model/eventReport.js'

const settings = {
  'friend.add': 'friendAdd',
  'group.add': 'groupAdd',
  'group.invite': 'groupInvite'
}

export async function onRequest (e) {
  const group = e.request_type === 'group'
  const kind = e.request_type + '.' + (e.sub_type ?? 'add')
  if (!Object.hasOwn(settings, kind) || !Config[settings[kind]] || !isEventAllowed(e)) return
  if (e.flag == null || e.user_id == null || (group && e.group_id == null)) return
  const selfId = eventBotId(e)
  const connections = getReportConnections(selfId, e)
  if (!connections.length) return
  requests.set(contextKey(selfId, e.request_type, e.flag), e)
  await reportEvent(connections, selfId, async values => {
    const ids = await eventIds({ self_id: selfId, user_id: e.user_id, group_id: group ? e.group_id : undefined }, values)
    const request = {
      time: values.time(e.time), ...ids, post_type: 'request', request_type: e.request_type,
      sub_type: group ? e.sub_type ?? 'add' : undefined, flag: values.string(e.flag), comment: values.string(e.comment ?? '')
    }
    if (values.strict) return request
    return { ...request, ...nativeEventFields(e, oneBotFrame(e, 'request')) }
  })
}

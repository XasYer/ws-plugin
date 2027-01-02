import Config from '../../components/Config.js'
import { eventBotId, isOneBot } from '../../model/bots.js'
import { sameId } from '../../model/ids.js'
import { nativeData, nativeEventFields, oneBotFrame } from '../../model/nativeFields.js'
import { flagEnabled } from '../../model/onebotFields.js'
import { nativeMapping, privatePeerId } from '../../model/message/native.js'
import { eventIds, getReportConnections, isEventAllowed, reportEvent, wrapEventReply } from '../../model/eventReport.js'

const settings = {
  group_increase: 'groupIncrease',
  group_decrease: 'groupDecrease',
  group_admin: 'groupAdmin',
  group_ban: 'groupBan',
  group_upload: 'groupUpload',
  group_lucky_king: 'groupLuckyKing',
  group_honor: 'groupHonor',
  group_recall: 'groupRecall',
  group_poke: 'groupPoke',
  friend_poke: 'friendPoke',
  friend_add: 'friendIncrease',
  friend_recall: 'friendRecall'
}

function noticeKind (e) {
  if (e.notice_type === 'notify') return (e.group_id != null ? 'group_' : 'friend_') + e.sub_type
  if (e.notice_type === 'friend' && e.sub_type === 'increase') return 'friend_add'
  if (['group', 'friend'].includes(e.notice_type)) return e.notice_type + '_' + e.sub_type
  return e.notice_type
}

// TRSS 会把 group_ban 拆成 group / ban，此时 ban 只是通知种类，不能用来判断是否解禁。
function originalSubType (event) {
  const fallback = event.notice_type === 'group' ? undefined : event.sub_type
  if (isOneBot(event.bot)) return fallback
  if (typeof event.raw !== 'string') return event.raw?.sub_type ?? fallback
  try {
    return JSON.parse(event.raw)?.sub_type ?? fallback
  } catch {
    return fallback
  }
}

export async function onNotice (e) {
  const kind = noticeKind(e)
  if (!Object.hasOwn(settings, kind) || !Config[settings[kind]] || !isEventAllowed(e)) return
  const selfId = eventBotId(e)
  const connections = getReportConnections(selfId, e)
  if (!connections.length) return
  const group = kind.startsWith('group_')
  if (group && e.group_id == null) return
  wrapEventReply(e)
  const raw = oneBotFrame(e, 'notice')
  const frame = raw?.notice_type && noticeKind(raw) !== kind ? undefined : raw
  await reportEvent(connections, selfId, values => buildNotice(e, kind, selfId, group, values, frame))
}

async function buildNotice (e, kind, selfId, group, values, frame) {
  // v11 的 poke 只定义了群内通知。私聊戳一戳不能用虚构的 group_id 补齐。
  if (values.strict && kind === 'friend_poke') return
  if (values.strict && kind === 'group_honor' && !['talkative', 'performer', 'emotion'].includes(e.honor_type)) return
  // Milky 的入群事件可能只有邀请人，宿主缺少操作者时会产生字符串 "undefined"。
  const operator = e.event_type === 'group_member_increase' && (e.operator_id == null || e.operator_id === 'undefined')
    ? e.invitor_id : e.operator_id
  const { self_id, user_id, group_id, operator_id, target_id } = await eventIds({
    self_id: selfId, user_id: e.user_id ?? e.sender_id ?? e.sender?.user_id, group_id: group ? e.group_id : undefined,
    operator_id: operator, target_id: e.target_id
  }, values)
  const notice = { time: values.time(e.time), self_id, post_type: 'notice', notice_type: kind, user_id, group_id }
  const subType = frame?.sub_type ?? originalSubType(e)
  switch (kind) {
    case 'group_upload': {
      const file = e.file
      const id = file?.id ?? file?.fid ?? file?.file_id
      if (id == null || !file.name || user_id == null) return
      notice.file = { id: values.string(id), name: values.string(file.name), size: values.int64(file.size), busid: values.int64(file.busid) }
      if (!values.strict) Object.assign(notice.file, nativeData(frame?.file ?? file, e))
      break
    }
    case 'group_lucky_king':
      if (target_id == null || user_id == null) return
      notice.notice_type = 'notify'
      notice.sub_type = 'lucky_king'
      notice.target_id = target_id
      break
    case 'group_honor':
      if (!e.honor_type || user_id == null) return
      notice.notice_type = 'notify'
      notice.sub_type = 'honor'
      notice.honor_type = e.honor_type
      break
    case 'group_increase':
      notice.sub_type = subType === 'invite' || (subType == null && e.invitor_id) ? 'invite' : 'approve'
      notice.operator_id = operator_id ?? user_id
      break
    case 'group_decrease':
      notice.operator_id = operator_id ?? user_id
      notice.sub_type = ['leave', 'kick_me', 'kick'].includes(subType) ? subType
        : sameId(notice.operator_id, user_id) ? 'leave' : sameId(e.user_id, selfId) ? 'kick_me' : 'kick'
      break
    case 'group_poke':
    case 'friend_poke':
      notice.notice_type = 'notify'
      notice.sub_type = 'poke'
      notice.user_id = operator_id ?? user_id
      notice.target_id = target_id ?? self_id
      break
    case 'group_admin':
      notice.sub_type = flagEnabled(e.set ?? e.is_set ?? (subType === 'set')) ? 'set' : 'unset'
      break
    case 'group_ban': {
      notice.operator_id = operator_id ?? (values.strict ? 0 : undefined)
      notice.duration = values.int64(e.duration ?? 0)
      const muted = flagEnabled(e.is_mute ?? (Number(notice.duration) !== 0))
      notice.sub_type = ['ban', 'lift_ban'].includes(subType) ? subType : muted ? 'ban' : 'lift_ban'
      break
    }
    case 'group_recall':
    case 'friend_recall':
      if (e.message_id == null || (!group && e.user_id == null)) return
      if (group) notice.operator_id = operator_id ?? user_id
      notice.message_id = values.strict ? (await nativeMapping({
        self_id: selfId, group_id: group ? e.group_id : undefined,
        user_id: group ? e.user_id : privatePeerId(e, selfId) ?? e.user_id
      }, e.message_id)).id : e.message_id
      break
  }
  if (values.strict) return notice.user_id == null ? undefined : notice
  const original = nativeEventFields(e, frame)
  // TRSS 会把 group_recall 等拆成 group / recall，非 OneBot 宿主仍需拼回通知类型。
  return frame?.notice_type ? { ...notice, ...original } : { ...original, ...notice }
}

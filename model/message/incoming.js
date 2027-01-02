import { isDeepStrictEqual } from 'node:util'
import { CQToMsg, MsgToCQ } from '../CQCode.js'
import { nativeData, nativeEventFields, oneBotFrame } from '../nativeFields.js'
import { getRetainedMsg, setMsg } from '../DataBase.js'
import { eventIds, oneBotValues } from '../onebotValues.js'
import { flagEnabled, memberRole, messageFields } from '../onebotFields.js'
import { wireJson } from '../ids.js'
import { nativeMapping } from './native.js'

export function nativeSegments (message) {
  return [].concat(message ?? []).map(item => typeof item === 'string' ? { type: 'text', text: item } : item)
    .filter(item => typeof item?.type === 'string')
}

/** 恢复 TRSS 展平时丢失的 data.type。已被插件编辑的正文不能被原始帧覆盖。 */
export function eventSegments (event, frame = oneBotFrame(event, 'message')) {
  const segments = nativeSegments(event.message)
  const original = frame?.message
  if (typeof original === 'string' && segments.length === 1 && segments[0].type === 'text' &&
    segments[0].text === original) return CQToMsg(original)
  if (!Array.isArray(original) || original.length !== segments.length) return segments
  return segments.map((item, index) => {
    const source = original[index]
    if (source?.type !== item.type) return item
    if ((source.data == null || typeof source.data === 'object') &&
      isDeepStrictEqual(item, { ...source.data, type: source.type })) return source
    if (source.data?.type == null || item.data != null) return item
    return { type: item.type, data: { ...item, type: source.data.type } }
  })
}

// 平台原生卡片的正文也可能含有 data，不能把整张卡片误当成消息段参数。
function cardParams (payload) {
  return payload != null && typeof payload === 'object' && Object.hasOwn(payload, 'data') &&
    (Object.keys(payload).every(key => key === 'data' || key === 'resid') ||
      (typeof payload.data === 'string' && !('app' in payload) && !('meta' in payload)))
}

// OneBot 数组已经分好层，保留每个参数及其原始类型。宿主扁平段只补 type / data 外壳。
function nativeSegment (item, owner) {
  const card = item.type === 'json' || item.type === 'xml'
  const wrapped = card && cardParams(item.data)
  const body = card && (wrapped ? item.data.data : item.data)
  const segment = nativeData(item, owner, typeof body === 'object' ? body : undefined)
  if (!segment) return
  const { type, ...params } = segment
  if (card) {
    if (wrapped) return segment
    if (params.data && typeof params.data === 'object') params.data = wireJson(params.data)
  } else if (Object.hasOwn(params, 'data')) return segment
  return { type, data: params }
}

async function quotedId (event, source, values) {
  if (!source) return
  if (event?.self_id == null || (event.group_id == null && event.user_id == null)) {
    return values.strict ? undefined : source.message_id
  }
  if (source.message_id != null) {
    // 引用的原消息可能早于插件启动。两种模式都需要会话关联，原始模式保留引用中的类型。
    const row = await nativeMapping(event, source.message_id)
    return values.strict ? row.id : source.message_id
  }
  if (source.seq == null && source.rand == null) return
  const where = { self_id: event.self_id }
  if (event.group_id != null) where.group_id = event.group_id
  else where.user_id = event.user_id
  if (source.seq != null) where.seq = source.seq
  if (source.rand != null) where.rand = source.rand
  return values.message(await getRetainedMsg(where, event.messageRetentionDays))
}

export async function msgToOneBotMsg (message, event) {
  const values = event?.values ?? oneBotValues(event?.strictMode)
  const segments = nativeSegments(message)
  const report = []
  const mentions = []
  const hasReply = segments.some(item => item.type === 'reply' && (!values.strict || (item.data?.id ?? item.id) != null))
  const quote = hasReply ? undefined : await quotedId(event, event?.source, values)
  // 数组消息段沿用 CQ 参数语义，reply.id 等是数字的字符串表示，外层 message_id 才是 int32。
  if (quote != null) report.push({ type: 'reply', data: { id: values.string(quote) } })

  for (const item of segments) {
    const { type } = item
    const data = item.data && typeof item.data === 'object' ? item.data : item
    if (type === 'reply' && data.id != null) {
      const id = await quotedId(event, { message_id: data.id }, values)
      // 合并转发内的引用不一定能确定原会话，保留引用段，但不能把平台 ID 当作本地可撤回的编号。
      if (values.strict) report.push({ type, data: { id: values.string(id ?? 0) } })
    }
    if (!values.strict) {
      const segment = nativeSegment(item, event?.hostEvent ?? event)
      if (segment) report.push(segment)
      continue
    }
    switch (type) {
      case 'at': {
        if (data.qq == null && data.id == null) break
        const mention = { qq: data.qq ?? data.id }
        if (mention.qq !== 'all') mentions.push(mention)
        report.push({ type, data: mention })
        break
      }
      case 'text':
        if (typeof data.text === 'string') report.push({ type, data: { text: data.text } })
        break
      case 'image':
      case 'record': {
        const file = typeof data.file === 'string' && data.file ? data.file : data.url
        if (typeof file !== 'string' || !file) break
        const url = typeof data.url === 'string' ? data.url : /^https?:\/\//i.test(file) ? file : undefined
        const media = { file, url }
        if (type === 'image') {
          if (data.type === 'flash' || flagEnabled(data.flash)) media.type = 'flash'
        } else if (data.magic != null) media.magic = flagEnabled(data.magic) ? '1' : '0'
        report.push({ type, data: media })
        break
      }
      case 'video': {
        let url = typeof data.url === 'string' ? data.url : undefined
        if (!url && typeof data.file === 'string' && /^https?:\/\//i.test(data.file)) url = data.file
        if (!url && data.fid && event?.group?.getVideoUrl) {
          try {
            url = await event.group.getVideoUrl(data.fid, data.md5)
          } catch {
            logger.warn('[ws-plugin] 视频链接获取失败，保留文件信息')
          }
        }
        const file = typeof data.file === 'string' && data.file ? data.file : data.name ?? url
        if (typeof file === 'string') report.push({ type, data: { file, url } })
        break
      }
      case 'json':
      case 'xml': {
        const payload = item.data
        const value = cardParams(payload) ? payload.data : payload
        if (value != null) {
          const card = { data: typeof value === 'string' ? value : wireJson(value) }
          report.push({ type, data: card })
        }
        break
      }
      case 'contact':
        if (['qq', 'group'].includes(data.type) && data.id != null) {
          const id = await (data.type === 'qq' ? values.user(data.id) : values.group(data.id))
          report.push({ type, data: { type: data.type, id: values.string(id) } })
        }
        break
      case 'poke':
        if (data.type != null && data.type !== type) {
          report.push({ type, data: { type: values.string(data.type), id: values.string(data.id ?? -1), name: values.string(data.name ?? '') } })
        }
        break
      case 'face':
      case 'forward':
        if (data.id != null) report.push({ type, data: { id: values.string(data.id) } })
        break
      case 'rps':
      case 'dice':
        report.push({ type, data: {} })
        break
      case 'share':
        if (typeof data.url === 'string') report.push({ type, data: {
          url: data.url, title: values.string(data.title ?? ''), content: values.string(data.content), image: values.string(data.image)
        } })
        break
      case 'location':
        if (data.lat != null && data.lon != null) report.push({ type, data: {
          lat: values.string(data.lat), lon: values.string(data.lon), title: values.string(data.title), content: values.string(data.content)
        } })
        break
    }
  }
  if (mentions.length) {
    const ids = await values.users(mentions.map(item => item.qq))
    mentions.forEach((item, index) => { item.qq = values.string(ids[index]) })
  }
  return report
}

function messageSubType (event, isPrivate) {
  if (isPrivate) {
    if (['friend', 'group', 'other'].includes(event.sub_type)) return event.sub_type
    if (event.group_id != null) return 'group'
    return event.sub_type == null ? 'friend' : 'other'
  }
  if (event.anonymous || event.sub_type === 'anonymous') return 'anonymous'
  return event.sub_type === 'notice' ? 'notice' : 'normal'
}

export async function messageParams (e, values, selfId, scope, avatar, frame) {
  const { message_type: messageType, user_id: userId, group_id: groupId } = scope
  const isPrivate = messageType === 'private'
  const sender = e.sender ?? {}
  if (!values.strict) {
    const original = nativeEventFields(e, frame)
    return {
      time: values.time(e.time), self_id: selfId, post_type: 'message', message_type: messageType,
      sub_type: e.sub_type ?? messageSubType(e, isPrivate), user_id: userId, group_id: groupId,
      font: e.font ?? 0, avatar: e.avatar ?? avatar, ...original,
      anonymous: nativeData(frame?.anonymous ?? e.anonymous, e) ?? (isPrivate ? undefined : null),
      sender: nativeData(frame?.sender ?? sender, e) ?? {}
    }
  }
  const { self_id, user_id, group_id, senderId, anonymousId } = await eventIds({
    self_id: selfId, user_id: userId, group_id: isPrivate ? undefined : groupId,
    senderId: sender.user_id, anonymousId: isPrivate ? undefined : e.anonymous?.id
  }, values)
  const anonymous = e.anonymous
    ? { id: anonymousId ?? 0, name: values.string(e.anonymous.name ?? ''), flag: values.string(e.anonymous.flag ?? '') }
    : null
  return {
    time: values.time(e.time), self_id, post_type: 'message', message_type: messageType,
    sub_type: messageSubType(e, isPrivate),
    user_id, group_id, font: values.int32(e.font ?? 0),
    anonymous: isPrivate ? undefined : anonymous,
    sender: {
      user_id: senderId ?? user_id, nickname: sender.nickname ?? sender.nick ?? '', card: sender.card,
      sex: sender.sex ?? 'unknown', age: values.int32(sender.age), area: sender.area, title: sender.title,
      level: values.string(sender.level), role: memberRole(sender)
    }
  }
}

export async function prepareReport (event, saveMapping = setMsg) {
  const segments = await msgToOneBotMsg(event.message, event)
  if (!segments.length) return null
  const { self_id, message_id, time, seq, rand, user_id, group_id } = event
  const saved = message_id == null ? null : await saveMapping({ self_id, message_id, time, seq, rand, user_id, group_id })
  const values = event.values ?? oneBotValues(event.strictMode)
  const id = values.strict ? saved?.id ?? values.int32(event.param?.message_id) : message_id ?? event.param?.message_id
  const param = values.strict ? messageFields(event.param ?? {}) : event.param
  const supplied = event.raw_message ?? param?.raw_message
  const raw = !values.strict && typeof supplied === 'string' ? supplied : MsgToCQ(segments)
  return { ...param, message_id: id, message: segments, raw_message: raw }
}

export function formatReport (report, format) {
  if (format === 'string' || Number(format) === 1) return wireJson({ ...report, message: MsgToCQ(report.message) })
  return wireJson(report)
}

export async function makeOneBotReportMsg (event, saveMapping) {
  // 兼容入口收到的 param 可能尚未映射。复用事件的转换逻辑，数据库仍按原始账号和会话保存。
  const values = event.values ?? oneBotValues(event.strictMode)
  const source = event.param ?? event
  const self_id = event.self_id ?? source.self_id
  const user_id = event.user_id ?? source.user_id ?? source.sender?.user_id
  const group = event.group_id ?? source.group_id
  const message_type = source.message_type ?? event.message_type ?? (group == null ? 'private' : 'group')
  const group_id = message_type === 'group' ? group : undefined
  const param = await messageParams(source, values, self_id, { user_id, group_id, message_type })
  if (event.message_id == null && source.message_id != null) param.message_id = source.message_id
  if (source.time == null && event.time != null) param.time = values.time(event.time)
  const input = {
    ...event, self_id, user_id, group_id, values, param, hostEvent: event,
    message: event.message ?? source.message, raw_message: event.raw_message ?? source.raw_message
  }
  const report = await prepareReport(input, saveMapping)
  return report && formatReport(report, event.messagePostFormat)
}

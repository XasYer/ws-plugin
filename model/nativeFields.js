import { eventBotId, isOneBot } from './bots.js'
import { sameId } from './ids.js'

// 原始模式也不能序列化宿主连接、回调、账号凭据或指向事件自身的引用。
const internal = new Set([
  '__proto__', 'constructor', 'prototype', 'toJSON', 'bot', 'adapter', 'client', 'ws', 'socket',
  'group', 'friend', 'member', 'group_member', 'channel', 'guild', 'raw', 'request', 'response',
  'config', 'cfg', 'logger', 'headers', 'session', 'context', 'runtime', 'event', 'sourceEvent', 'originalEvent'
])
const credential = /(?:auth(?:orization)?|credentials?|token|secret(?:key)?|password|passwd|passphrase|cookies?|cookiejar|bkn|csrf|apikey|sessionid|privatekey)$/i

// 宿主在事件顶层附加了解析结果、权限和日志字段。消息正文另行处理，不能从原始帧绕过前缀过滤。
const eventInternal = new Set([
  'message', 'segments', 'raw_message', 'sender', 'anonymous', 'file', 'source', 'msg', 'img', 'at',
  'atBot', 'isMaster', 'isAdmin', 'isOwner', 'isPrivate', 'isGroup', 'hasAlias', 'only_reply_at',
  'logFnc', 'logText', 'game', 'reply_id', 'reply', 'recall', 'approve',
  'values', 'param', 'hostEvent', 'strictMode', 'messagePostFormat', 'messageRetentionDays'
])

function copyData (value, parents, skip, cardBody) {
  if (value == null || ['string', 'number', 'boolean', 'bigint'].includes(typeof value)) return value
  if (typeof value !== 'object' || parents.has(value) || parents.size >= 32) return
  const array = Array.isArray(value)
  const prototype = Object.getPrototypeOf(value)
  if (!skip && !array && prototype !== Object.prototype && prototype !== null) return
  const result = array ? [] : {}
  // 卡片正文由发送者编写，group、config 等键在这里属于内容，不是云崽对象。
  const content = cardBody === true || value === cardBody
  parents.add(value)
  for (const key of Object.keys(value)) {
    if (key === '__proto__' || skip?.has(key)) continue
    if (!content && (internal.has(key) || credential.test(key.replace(/[_-]/g, '')))) continue
    // 跳过 getter，避免读取诸如 e.member、e.friend 等动态宿主对象。
    const item = Object.getOwnPropertyDescriptor(value, key)?.value
    const copy = copyData(item, parents, undefined, content || cardBody)
    if (copy !== undefined) result[key] = copy
  }
  parents.delete(value)
  return result
}

export function nativeData (value, owner, cardBody) {
  // 消息段或 sender 可能持有回到整个事件的引用，不能由这条路径重新带出被裁剪的消息。
  const parents = new Set([globalThis.Bot, owner, owner?.bot, owner?.raw])
  if (owner?.message !== value) parents.add(owner?.message)
  return copyData(value, parents, undefined, cardBody)
}

// TRSS 展平消息段、重命名通知类型前的 OneBot 帧。只使用同一账号、会话和事件的数据。
export function oneBotFrame (event, postType) {
  if (!isOneBot(event.bot) || !event.raw) return
  let frame
  try {
    frame = typeof event.raw === 'string' ? JSON.parse(event.raw) : event.raw
  } catch {
    return
  }
  if (!frame || typeof frame !== 'object' || Array.isArray(frame)) return
  if (frame.post_type && frame.post_type !== postType && !(postType === 'message' && frame.post_type === 'message_sent')) return
  if (frame.self_id != null && !sameId(frame.self_id, eventBotId(event))) return
  if (frame.message_type && event.message_type && frame.message_type !== event.message_type &&
    !(frame.message_type === 'guild' && event.message_type === 'group')) return
  if (frame.request_type && event.request_type && frame.request_type !== event.request_type) return
  for (const key of ['user_id', 'group_id', 'message_id', 'flag']) {
    const current = key === 'user_id' ? event.user_id ?? event.sender?.user_id ?? event.sender_id : event[key]
    if (frame[key] != null && !sameId(frame[key], current)) return
  }
  return frame
}

export function nativeEventFields (event, frame) {
  const source = frame?.post_type ? frame : event
  const fields = copyData(source, new Set([globalThis.Bot, event.bot, event.message, frame?.message]), eventInternal) ?? {}
  // 账号和消息归属取自通过过滤、参与路由的事件，不允许原始帧改写。
  for (const key of ['self_id', 'user_id', 'group_id', 'message_id', 'flag']) {
    if (event[key] == null) delete fields[key]
  }
  return fields
}

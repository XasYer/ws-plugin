import { getMsg, getRetainedMsg, setMsg } from '../DataBase.js'
import { findNativeMessages } from '../db/messageId.js'
import { mapKey, numericId, sameId } from '../ids.js'
import { canReadLegacyMessage } from '../bots.js'
import { ApiError, invalidParams, invoke } from '../api/error.js'

export function pickContact (bot, { message_type: type, group_id: group, user_id: user }) {
  if (type !== 'private' && group != null) return bot.pickGroup?.(mapKey(bot.gl, group) ?? group)
  if (user != null) {
    const id = mapKey(bot.fl, user) ?? user
    return bot.pickFriend?.(id) ?? bot.pickUser?.(id)
  }
}

export function receiptDetails (receipt) {
  const data = receipt?.data ?? receipt
  const seq = receipt?.seq ?? data?.seq ?? data?.message_seq
  const id = receipt?.message_id ?? data?.message_id ?? (data?.message_seq != null ? String(data.message_seq) : undefined)
  return {
    message_id: id, seq, rand: receipt?.rand ?? data?.rand, time: receipt?.time ?? data?.time,
    forward_id: receipt?.forward_id ?? data?.forward_id
  }
}

// TRSS OneBotv11 拆分发送时会返回一组 ID。单条消息操作沿用首条，批量撤回仍传完整回执。
export function firstMessageId ({ message_id: id }) {
  return Array.isArray(id) ? id[0] : id
}

// 私聊会话按对端归档。Bot 自己发送的消息可能再次作为事件到达，发送者仍应原样上报。
export function privatePeerId (message, selfId) {
  if (message.peer_id != null) return message.peer_id
  const sender = message.sender_id ?? message.user_id ?? message.sender?.user_id ?? message.from_id
  return sameId(sender, selfId) ? message.target_id ?? message.to_id : sender
}

// Milky 在 get_message / get_history_messages 中使用原始 segments，需由当前适配器解析。
function nativeMessage (bot, raw) {
  if (!raw?.segments || !bot.adapter?.parseMsg) return raw
  const user_id = raw.sender_id ?? raw.user_id
  const profile = raw.sender ?? raw.group_member ?? raw.friend
  // 自己发出的私聊也可能带有对方的 friend 资料，不能把对方的昵称和账号当作发送者。
  const sender = user_id != null && profile?.user_id != null && !sameId(profile.user_id, user_id) ? undefined : profile
  return {
    ...raw, user_id, sender,
    message_id: raw.message_id ?? (raw.message_seq != null ? String(raw.message_seq) : undefined),
    seq: raw.message_seq ?? raw.seq,
    message: bot.adapter.parseMsg(raw.segments)
  }
}

// Milky 使用 message_scene 和 peer_id。先核对适配器返回的会话，再把正文交给查询、引用或转发。
function checkNativeConversation (message, mapping, bot) {
  if (!message) return
  const scene = message.message_scene
  const isGroup = message.message_type === 'group' || scene === 'group'
  const isPrivate = message.message_type === 'private' || (scene != null && scene !== 'group')
  if (mapping.group_id != null) {
    const mismatch = id => id != null && !sameId(id, mapping.group_id)
    if (isPrivate || mismatch(message.group_id) || mismatch(message.peer_id)) {
      throw new ApiError('原消息所属群不匹配')
    }
    return
  }
  if (isGroup || (!isPrivate && message.group_id != null)) {
    throw new ApiError('原消息不属于私聊')
  }
  // 部分适配器只返回发送者，不提供接收者。
  const peer = privatePeerId(message, mapping.self_id ?? bot.uin ?? bot.self_id)
  if (peer != null && mapping.user_id != null && !sameId(peer, mapping.user_id)) {
    throw new ApiError('原消息所属私聊不匹配')
  }
}

export async function fetchNative (bot, mapping) {
  const id = firstMessageId(mapping)
  const source = typeof bot.getMsg === 'function' ? bot : pickContact(bot, mapping)
  const response = await invoke(source, 'getMsg', id)
  // OneBot 的 data.message 是消息段数组，Milky 的 data.message 是含 segments 的完整消息。
  // 兼容已解包的宿主返回值，不能把发送者和会话信息一起剥掉。
  const data = response?.data?.message != null ? response.data : response
  const raw = data?.message?.segments || data?.message?.message ? data.message : data
  const message = nativeMessage(bot, raw)
  checkNativeConversation(message, mapping, bot)
  return message
}

export async function messageHistory (bot, { group_id: id, message_seq: seq = 0, count }) {
  const group = bot.pickGroup?.(id)
  const method = typeof group?.getChatHistory === 'function' ? 'getChatHistory' : 'getHistory'
  const history = await invoke(group, method, seq, count)
  const items = history?.data?.messages ?? history?.messages ?? history
  if (!Array.isArray(items)) throw new ApiError('适配器未提供有效的历史消息')
  const messages = items.map(msg => nativeMessage(bot, msg)).filter(msg => msg?.message_id != null)
  for (const message of messages) checkNativeConversation(message, { group_id: id }, bot)
  return messages
}

export async function nativeMessageFor (accounts, id, target, days) {
  // 临时私聊也会带来源群号。该群只说明会话来源，不得选中同群中恰好同号的消息。
  const scope = target?.message_type === 'private' ? { user_id: target.user_id }
    : target?.message_type === 'group' ? { group_id: target.group_id } : target
  const matches = await findNativeMessages(accounts, id, scope, days)
  if (matches.length > 1) throw new ApiError('原始消息 ID 不唯一，请指定 self_id 和 group_id 或私聊 user_id', invalidParams)
  if (!matches.length) throw new ApiError('当前账号或会话找不到原始消息', invalidParams)
  return matches[0]
}

export async function scopedMessage (uin, id, target, strictMode = true, days = 0) {
  if (!strictMode) return nativeMessageFor([uin], id, target, days)
  const mapped = numericId(id)
  if (!Number.isSafeInteger(mapped) || mapped === 0 || mapped < -2147483648 || mapped > 2147483647) throw new ApiError('无效的引用 ID', invalidParams)
  const message = await getRetainedMsg({ id: mapped }, days)
  if (!message || (message.self_id == null ? !canReadLegacyMessage(uin) : !sameId(message.self_id, uin))) {
    throw new ApiError('当前账号找不到该消息', invalidParams)
  }
  if (target) {
    const group = target.message_type === 'group'
    if (group ? !sameId(message.group_id, target.group_id)
      : message.group_id != null || !sameId(message.user_id, target.user_id)) {
      throw new ApiError('引用消息不属于目标会话', invalidParams)
    }
  }
  return message
}

/** TRSS 既会把引用 ID 存在 reply.id，也可能把数字 ID 序列化成字符串。 */
export async function nativeMapping (event, id) {
  const chat = event.group_id != null ? { group_id: event.group_id } : { user_id: event.user_id }
  const where = { self_id: event.self_id, ...chat, message_id: id }
  // 上游重新提供了原始消息 ID，刷新映射时间，保持本地编号和已有序号不变。
  const alt = typeof id === 'number' ? String(id) : numericId(id)
  if (alt !== id && !await getMsg(where)) {
    const other = await getMsg({ ...where, message_id: alt })
    if (other) where.message_id = alt
  }
  return setMsg(where)
}

import { CQToMsg, MsgToCQ } from '../CQCode.js'
import { isOneBot } from '../bots.js'
import { messageSender } from '../onebotFields.js'
import { nativeData } from '../nativeFields.js'
import { makeSendMsg, makeForwardMsg, msgToOneBotMsg } from '../makeMsg.js'
import { fetchNative, firstMessageId, messageHistory, pickContact, receiptDetails } from '../message/native.js'
import { setMsg } from '../DataBase.js'
import { replyContext } from '../context.js'
import { resolveMentionId } from '../targets.js'
import { callOneBot } from './onebot.js'
import { publicFields } from './contacts.js'
import { ApiError, invalidParams, invoke, requireFields } from './error.js'

export async function saveReceipt (ctx, target, receipt, forwardId) {
  if (receipt === false || receipt === null || receipt instanceof Error) throw new ApiError('发送消息失败')
  const { message_id: id, time, seq, rand, forward_id } = receiptDetails(receipt)
  if (id == null || (Array.isArray(id) && !id.length)) return null
  const group = target.message_type === 'group'
  const saved = await setMsg({
    self_id: ctx.uin, message_id: id, time, seq, rand,
    user_id: group ? undefined : target.user_id, group_id: group ? target.group_id : undefined
  })
  return { message_id: ctx.values.message(saved), forward_id: forwardId ?? forward_id, time, seq, rand }
}

async function deliver (ctx, target, message, quote, replyId) {
  const isGroup = target.message_type === 'group'
  const id = isGroup ? target.group_id : target.user_id
  const context = replyContext(ctx.uin, target.message_type, id, replyId)
  if (context?.reply && (!context.bot || context.bot === ctx.bot)) return invoke(context, 'reply', message)
  const contact = pickContact(ctx.bot, target)
  if (typeof contact?.sendMsg === 'function') return invoke(contact, 'sendMsg', message, quote)
  if (!isGroup && typeof ctx.bot.sendFriendMsg === 'function') return invoke(ctx.bot, 'sendFriendMsg', id, message, quote)
  return invoke(ctx.bot, isGroup ? 'sendGroupMsg' : 'sendPrivateMsg', id, message, quote)
}

export async function sendMessage (ctx, params, type, atSender) {
  if (!['group', 'private'].includes(type)) throw new ApiError('无效的 message_type', invalidParams)
  requireFields(params, type === 'group' ? 'group_id' : 'user_id', 'message')
  const target = { ...params, message_type: type }
  const { sendMsg, quote, receipt, replyId } = await makeSendMsg(target, ctx)
  if (atSender != null && sendMsg.length) {
    sendMsg.unshift(segment.at(await resolveMentionId(ctx, atSender, target.group_id, target.message_id)))
  }
  const contextId = replyId ?? ctx.mapping?.id ?? params.message_id
  const result = sendMsg.length ? await deliver(ctx, target, sendMsg, quote, contextId) : receipt
  const saved = await saveReceipt(ctx, target, result)
  // 部分适配器只确认成功，不返回消息号。沿用无 ID 消息事件的 0 占位，不创建可误撤回的映射。
  return ctx.values.strict ? { message_id: saved?.message_id ?? 0 } : saved
}

async function sendForward (ctx, params, type) {
  requireFields(params, type === 'group' ? 'group_id' : 'user_id', 'messages')
  const target = { ...params, message_type: type }
  const message = await makeForwardMsg(target, ctx)
  const data = message?.data
  const id = typeof data === 'string' ? data.match(/m_resid="(.*?)"/)?.[1] : data?.meta?.detail?.resid
  const result = await deliver(ctx, target, message)
  return saveReceipt(ctx, target, result, id)
}

function senderId (msg, mapping) {
  return msg.sender?.user_id ?? msg.user_id ?? msg.sender_id ?? mapping.user_id
}

async function describeMessage (ctx, msg, mapping, userId, history = false) {
  const { values } = ctx
  const group = mapping.group_id != null
  const source = isOneBot(ctx.bot) && typeof msg.message === 'string' ? CQToMsg(msg.message) : msg.message
  const message = await msgToOneBotMsg(source, {
    self_id: ctx.uin, group_id: mapping.group_id, user_id: mapping.user_id, source: msg.source, values,
    messageRetentionDays: ctx.messageRetentionDays, hostEvent: msg
  })
  const sender = values.strict ? messageSender(msg.sender ?? {}, group) : nativeData(msg.sender, msg) ?? publicFields(msg.sender)
  if (values.strict && sender.nickname == null && msg.sender?.nick != null) sender.nickname = values.string(msg.sender.nick)
  if (sender.level != null) sender.level = values.string(sender.level)
  if (sender.age != null) sender.age = values.int32(sender.age)
  sender.user_id = userId ?? await values.user(senderId(msg, mapping))
  const messageId = values.message(mapping)
  const seq = msg.seq ?? msg.message_seq ?? mapping.seq
  const time = msg.time ?? mapping.time
  const result = {
    time: values.time32(time), message_type: group ? 'group' : 'private',
    message_id: messageId, real_id: values.int32(msg.real_id ?? seq ?? messageId, messageId),
    sender, message
  }
  // 扩展的群历史接口需要 message_seq 分页，get_msg 的标准结构只有上述六项。
  if (values.strict && !history) return result
  return {
    ...result, group: group || undefined, group_id: group ? await values.group(msg.group_id ?? mapping.group_id) : undefined,
    user_id: sender.user_id, message_seq: seq,
    raw_message: !values.strict && typeof msg.raw_message === 'string' ? msg.raw_message : MsgToCQ(message)
  }
}

export const messageApi = {
  send_private_msg: (ctx, params) => sendMessage(ctx, params, 'private'),
  send_group_msg: (ctx, params) => sendMessage(ctx, params, 'group'),
  send_msg: (ctx, params) => sendMessage(ctx, params, params.message_type ?? (params.group_id != null ? 'group' : 'private')),

  async get_msg (ctx) {
    const message = await fetchNative(ctx.bot, ctx.mapping)
    if (!message) throw new ApiError('原消息已不可用')
    return describeMessage(ctx, message, ctx.mapping)
  },

  async delete_msg ({ bot, mapping }) {
    if (typeof bot.deleteMsg === 'function') {
      await invoke(bot, 'deleteMsg', mapping.message_id)
      return
    }
    const result = await invoke(pickContact(bot, mapping), 'recallMsg', mapping.message_id)
    if (Array.isArray(result) && result.some(item => item instanceof Error || item === false || item?.status === 'failed')) {
      throw new ApiError('消息撤回失败')
    }
  },

  async mark_msg_as_read ({ bot, mapping }) {
    const message_id = firstMessageId(mapping)
    if (typeof bot.markMsgAsRead === 'function') await invoke(bot, 'markMsgAsRead', message_id)
    else await callOneBot(bot, 'mark_msg_as_read', { message_id })
  },

  async get_forward_msg ({ bot, values }, params) {
    const id = params.id ?? params.message_id
    if (id == null) throw new ApiError('缺少合并转发 ID', invalidParams)
    const result = typeof bot.getForwardMsg === 'function'
      ? await invoke(bot, 'getForwardMsg', id)
      : await callOneBot(bot, 'get_forward_msg', values.strict ? { id } : { id, message_id: id })
    const nodes = (values.strict ? result?.message ?? result?.messages : result?.messages ?? result?.message) ?? result
    if (!Array.isArray(nodes)) throw new ApiError('适配器未返回合并转发内容')
    const message = []
    const messages = []
    const items = nodes.map(node => node?.type === 'node' ? node.data : node).filter(Boolean)
    const ids = await values.users(items.map(item => item.user_id ?? item.uin ?? item.sender?.user_id ?? item.sender_id))
    for (const [index, item] of items.entries()) {
      const raw = values.strict ? item.content ?? item.message : item.message ?? item.content
      const content = await msgToOneBotMsg(isOneBot(bot) && typeof raw === 'string' ? CQToMsg(raw) : raw, { values })
      const sender = {
        nickname: item.nickname ?? item.name ?? item.sender?.nickname ?? item.sender?.nick,
        user_id: ids[index]
      }
      const data = values.strict
        ? { nickname: values.string(sender.nickname ?? ''), user_id: values.string(sender.user_id ?? 0), content }
        : { ...sender, content }
      message.push({ type: 'node', data })
      if (!values.strict) messages.push({ content: MsgToCQ(content), sender, time: item.time })
    }
    return values.strict ? { message } : { message, messages }
  },

  send_forward_msg: (ctx, params) => sendForward(ctx, params, params.group_id != null ? 'group' : 'private'),
  send_group_forward_msg: (ctx, params) => sendForward(ctx, params, 'group'),
  send_private_forward_msg: (ctx, params) => sendForward(ctx, params, 'private'),

  async get_group_msg_history (ctx, params) {
    const items = await messageHistory(ctx.bot, params)
    const mappings = await Promise.all(items.map(item => setMsg({
      self_id: ctx.uin, message_id: item.message_id, seq: item.seq ?? item.message_seq, rand: item.rand, time: item.time,
      user_id: item.user_id ?? item.sender_id ?? item.sender?.user_id, group_id: item.group_id ?? params.group_id
    })))
    const users = await ctx.values.users(items.map((item, index) => senderId(item, mappings[index])))
    const messages = await Promise.all(items.map((item, index) => describeMessage(ctx, item, mappings[index], users[index], true)))
    return { messages }
  },

  async set_reaction ({ bot, mapping }, { is_add = true, code, type = 1 }) {
    requireFields(mapping, 'group_id')
    if (code == null) throw new ApiError('缺少表情 code', invalidParams)
    // TRSS OneBotv11 将第一个参数原样传给 set_msg_emoji_like 的 message_id。
    const id = isOneBot(bot) ? firstMessageId(mapping) : mapping.seq
    if (id == null) throw new ApiError('缺少消息序号', invalidParams)
    await invoke(bot.pickGroup?.(mapping.group_id), is_add ? 'setReaction' : 'delReaction', id, code, type)
  }
}

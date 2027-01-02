import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { CQToMsg, MsgToCQ } from '../CQCode.js'
import { resolveMentionId, resolveUserId } from '../targets.js'
import { isIcqq, isOneBot } from '../bots.js'
import { numericId } from '../ids.js'
import { fields } from '../onebotFields.js'
import { TMP_DIR } from '../temp.js'
import { downloadFile, readLocalMedia } from '../net.js'
import { ApiError, invalidParams, invoke, requireFields, unsupportedAction } from '../api/error.js'
import { isObject } from '../api/params.js'
import { fetchNative, firstMessageId, pickContact, scopedMessage } from './native.js'
import { sendMusicShare } from './music.js'

// 按发送方向保留参数。例如 url 是接收图片时的字段，发送网络图片用 file。
const mediaOptions = ['file', 'cache', 'proxy', 'timeout']
const sendFields = {
  text: fields('text'),
  face: fields('id'),
  image: fields(...mediaOptions, 'type'),
  record: fields(...mediaOptions, 'magic'),
  video: fields(...mediaOptions),
  at: fields('qq'),
  rps: fields(),
  dice: fields(),
  shake: fields(),
  poke: fields('type', 'id'),
  anonymous: fields('ignore'),
  share: fields('url', 'title', 'content', 'image'),
  contact: fields('type', 'id'),
  location: fields('lat', 'lon', 'title', 'content'),
  music: fields('type', 'id'),
  reply: fields('id'),
  node: fields('id', 'user_id', 'nickname', 'content'),
  xml: fields('data'),
  json: fields('data')
}
const customMusic = fields('type', 'url', 'audio', 'title', 'content', 'image')

function segmentData (type, data, strict) {
  if (!isObject(data)) throw new ApiError('消息段 data 无效', invalidParams)
  if (!strict) return data
  if (type === 'music' && data.type === 'custom') return customMusic(data)
  if (!Object.hasOwn(sendFields, type)) throw new ApiError('OneBot v11 不支持发送该消息段', invalidParams)
  return sendFields[type](data)
}

function normalizeSegments (message, autoEscape) {
  if (typeof message === 'string') {
    return autoEscape ? [{ type: 'text', data: { text: message } }] : CQToMsg(message)
  }
  const segments = [].concat(message ?? [])
  if (segments.some(item => !isObject(item) || typeof item.type !== 'string' || (item.data != null && !isObject(item.data)))) {
    throw new ApiError('消息段需要 type 和对象类型的 data', invalidParams)
  }
  return segments
}

async function media (type, data, bot) {
  let file = data.file ?? data.url
  if (typeof file !== 'string' || !file) throw new ApiError(`${type} 消息段需要 file`, invalidParams)
  if (file.startsWith('file://')) {
    try {
      file = await readLocalMedia(new URL(file))
    } catch (error) {
      // 部分实现端与云崽不在同一主机，由下游适配器继续解析路径。
      if (!['ENOENT', 'ENOTDIR'].includes(error.code)) throw error
    }
  } else if (type === 'video' && !isOneBot(bot) && /^https?:\/\//i.test(file)) {
    const path = join(TMP_DIR, randomUUID() + '.mp4')
    file = await downloadFile(file, path)
    setTimeout(() => {
      rm(path, { force: true }).catch(() => logger.warn('[ws-plugin] 清理临时视频失败'))
    }, 100000).unref()
  }
  if (isOneBot(bot)) return { type, data: { ...data, file } }
  if (typeof segment[type] !== 'function') throw new ApiError(`当前适配器不支持 ${type}`, unsupportedAction)
  return segment[type](file)
}

export async function makeSendMsg (params, ctx, depth = 0) {
  const { bot, uin } = ctx
  const sendMsg = []
  const mentionIds = new Map()
  let quote
  let replyId
  let receipt
  let handled = false
  const segments = normalizeSegments(params.message, params.auto_escape)
  if (segments.length > 1 && segments.some(({ type }) => type === 'poke' || type === 'music')) {
    throw new ApiError('戳一戳和音乐分享需要单独发送', invalidParams)
  }
  for (const { type, data: raw = {} } of segments) {
    const data = segmentData(type, raw, ctx.values?.strict !== false)
    switch (type) {
      case 'reply': {
        if (data.text != null) {
          quote = { message: data.text, user_id: data.qq, time: data.time, seq: data.seq }
          break
        }
        requireFields(data, 'id')
        const mapped = await scopedMessage(uin, data.id, params, ctx.values?.strict, ctx.messageRetentionDays)
        replyId = mapped.id
        if (!isIcqq(bot)) {
          sendMsg.push({ type: 'reply', id: firstMessageId(mapped) })
        } else {
          quote = await fetchNative(bot, mapped)
          if (!quote) throw new ApiError('原消息已不可用', invalidParams)
        }
        break
      }
      case 'text':
        if (typeof data.text !== 'string') throw new ApiError('text 消息段需要字符串 text', invalidParams)
        if (data.text) sendMsg.push(data.text)
        break
      case 'at': {
        requireFields(data, 'qq')
        // 只有显式的 at 段能指定全体成员，用户映射和快速回复不能隐式产生 @全体。
        if (data.qq === 'all') {
          sendMsg.push(segment.at('all'))
          break
        }
        const id = ctx.values?.strict === false ? data.qq : numericId(data.qq)
        if (!mentionIds.has(id)) {
          mentionIds.set(id, await resolveMentionId(ctx, id, params.group_id))
        }
        sendMsg.push(segment.at(mentionIds.get(id)))
        break
      }
      case 'image':
      case 'record':
      case 'video':
        sendMsg.push(await media(type, data, bot))
        break
      case 'contact':
        requireFields(data, 'type', 'id')
        if (!['qq', 'group'].includes(data.type)) throw new ApiError('推荐联系人类型无效', invalidParams)
        if (!isOneBot(bot)) throw new ApiError('当前适配器不支持联系人卡片', unsupportedAction)
        sendMsg.push({ type, data: { type: data.type, id: data.id } })
        break
      case 'anonymous':
        if (params.message_type !== 'group') throw new ApiError('仅支持匿名群消息', invalidParams)
        if (isOneBot(bot)) sendMsg.push({ type, data: { ...data } })
        else if (![true, 'true', 1, '1'].includes(data.ignore)) throw new ApiError('当前适配器不支持匿名消息', unsupportedAction)
        break
      case 'music': {
        if (depth) throw new ApiError('转发节点不能直接分享音乐', invalidParams)
        requireFields(data, 'type')
        if (data.type === 'custom') requireFields(data, 'url', 'title')
        else requireFields(data, 'id')
        if (isOneBot(bot)) {
          sendMsg.push({ type, data: { ...data } })
          break
        }
        const contact = pickContact(bot, params)
        receipt = data.type === 'custom'
          ? await sendMusicShare(bot, contact, { ...data, message_type: params.message_type, user_id: params.user_id, group_id: params.group_id })
          : await invoke(contact, 'shareMusic', data.type, data.id)
        handled = true
        break
      }
      case 'poke': {
        if (depth) throw new ApiError('转发节点不能触发戳一戳', invalidParams)
        if (ctx.values?.strict !== false) requireFields(data, 'type', 'id')
        if (isOneBot(bot) && data.type != null && data.qq == null) {
          requireFields(data, 'id')
          sendMsg.push({ type, data: { type: data.type, id: data.id } })
          break
        }
        const contact = pickContact(bot, params)
        if (params.message_type === 'group') {
          requireFields(data, 'qq')
          const id = ctx.values?.strict === false ? data.qq : numericId(data.qq)
          receipt = await invoke(contact, 'pokeMember', await resolveUserId(ctx, id, params.group_id))
        } else receipt = await invoke(contact, 'poke')
        handled = true
        break
      }
      case 'face':
        requireFields(data, 'id')
        sendMsg.push({ type, id: data.id })
        break
      case 'node':
        sendMsg.push(await makeForwardMsg({ ...params, messages: [{ type, data }] }, ctx, depth))
        break
      case 'json':
      case 'xml': {
        requireFields(data, 'data')
        const payload = typeof data.data === 'string' ? data.data : JSON.stringify(data.data)
        sendMsg.push({ type, data: isOneBot(bot) ? { ...data, data: payload } : payload })
        break
      }
      case 'dice':
      case 'rps':
      case 'shake':
      case 'share':
      case 'location':
        sendMsg.push({ ...data, type })
        break
      default:
        sendMsg.push(MsgToCQ([{ type, data }]))
    }
  }
  if (!sendMsg.length && !handled) throw new ApiError('缺少有效消息内容', invalidParams)
  return { sendMsg, quote, receipt, replyId }
}

export async function makeForwardMsg (params, ctx, depth = 0) {
  if (depth >= 8) throw new ApiError('转发嵌套层级过深', invalidParams)
  const nodes = []
  for (const node of normalizeSegments(params.messages)) {
    const data = node?.data
    if (data?.id != null && data.content == null) {
      const mapped = await scopedMessage(ctx.uin, data.id, undefined, ctx.values?.strict, ctx.messageRetentionDays)
      const original = await fetchNative(ctx.bot, mapped)
      if (!original?.message) throw new ApiError('找不到待转发的消息', invalidParams)
      nodes.push({
        nickname: original.sender?.nickname ?? original.nickname,
        user_id: original.sender?.user_id ?? original.user_id,
        message: original.message
      })
      continue
    }
    if (data?.content == null) throw new ApiError('合并转发节点缺少 content 或 id', invalidParams)
    const content = ctx.values?.strict === false && data.content.type === 'image' && data.content.data == null
      ? { type: 'image', data: { file: data.content.file } } : data.content
    const { sendMsg } = await makeSendMsg({ ...params, message: content, auto_escape: false }, ctx, depth + 1)
    const user = data.user_id ?? data.uin
    nodes.push({ nickname: data.nickname ?? data.name, user_id: ctx.values?.strict === false ? user : numericId(user), message: sendMsg })
  }
  if (!nodes.length) throw new ApiError('合并转发缺少有效的消息节点', invalidParams)
  const contact = pickContact(ctx.bot, params)
  return await contact?.makeForwardMsg?.(nodes) || { type: 'node', data: nodes }
}

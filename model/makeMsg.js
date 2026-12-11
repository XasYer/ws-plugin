import { readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import common from '../../../lib/common/common.js'
import { Config } from '../components/index.js'
import { CQToMsg, MsgToCQ } from './CQCode.js'
import { getMsg, getUserId, setMsg } from './DataBase.js'
import { isAllUin, SendMusicShare, TMP_DIR } from './tool.js'

function numericId (id) {
  if (typeof id !== 'string' || !/^-?(0|[1-9]\d*)$/.test(id)) return id
  const number = Number(id)
  return Number.isSafeInteger(number) ? number : id
}

function normalizeSegments (message, autoEscape) {
  if (typeof message === 'string') {
    return autoEscape ? [{ type: 'text', data: { text: message } }] : CQToMsg(message)
  }
  if (message == null) return []
  return Array.isArray(message) ? message : [message]
}

function pickContact (bot, params) {
  const type = params.message_type ?? (params.group_id != null ? 'group' : 'private')
  if (type === 'group') return params.group_id == null ? undefined : bot.pickGroup?.(params.group_id)
  return params.user_id == null ? undefined : bot.pickFriend?.(params.user_id)
}

async function findNativeMessage (bot, id) {
  const mappedId = numericId(id)
  if (!Number.isInteger(mappedId)) return null
  const mapped = await getMsg({ id: mappedId })
  if (!mapped) return null
  const message = await bot.getMsg?.(mapped.message_id)
  return message || await pickContact(bot, mapped)?.getMsg?.(mapped.message_id) || null
}

async function readMediaFile (file) {
  if (typeof file !== 'string' || !file.startsWith('file://')) return file
  try {
    return await readFile(new URL(file))
  } catch (error) {
    if (['ENOENT', 'ENOTDIR'].includes(error.code)) return file
    throw error
  }
}

function removeTemporaryVideo (path) {
  return rm(path, { force: true }).catch(error => {
    logger.warn('[ws-plugin] 清理临时视频失败', error)
  })
}

async function makeVideo (data) {
  if (typeof data.file !== 'string' || !/^https?:\/\//i.test(data.file)) {
    return segment.video(await readMediaFile(data.file))
  }

  const path = join(TMP_DIR, randomUUID() + '.mp4')
  try {
    if (await common.downFile(data.file, path)) {
      const video = segment.video(path)
      setTimeout(() => { void removeTemporaryVideo(path) }, 100000).unref()
      return video
    }
  } catch (error) {
    logger.warn('[ws-plugin] 下载或转换视频失败', error)
  }
  await removeTemporaryVideo(path)
  return MsgToCQ([{ type: 'video', data }])
}

async function makeOneBotReportMsg (event, saveMapping = setMsg) {
  const segments = await msgToOneBotMsg(event.message, event)
  if (!segments.length) return false

  const rawMessage = MsgToCQ(segments)
  const useString = event.messagePostFormat === 'string' || String(event.messagePostFormat) === '1'
  let messageId = event.param?.message_id
  if (event.message_id != null) {
    const saved = await saveMapping({
      message_id: event.message_id,
      time: event.time,
      seq: event.seq,
      rand: event.rand,
      user_id: event.user_id,
      group_id: event.group_id
    })
    messageId = saved.id
  }
  return JSON.stringify({
    ...event.param,
    message_id: messageId,
    message: useString ? rawMessage : segments,
    raw_message: rawMessage
  })
}

async function makeSendMsg (params, uin, adapter) {
  const bot = Bot[uin] || Bot
  const sendMsg = []
  const mentionIds = new Map()
  let quote = null

  for (const item of normalizeSegments(params.message, params.auto_escape)) {
    if (typeof item?.type !== 'string') throw new TypeError('消息段缺少有效的 type')
    const { type } = item
    const data = item.data ?? {}
    switch (type) {
      case 'reply':
        quote = data.text != null
          ? { message: data.text, user_id: data.qq, time: data.time, seq: data.seq }
          : await findNativeMessage(bot, data.id)
        break
      case 'text':
        if (typeof data.text === 'string') sendMsg.push(data.text)
        break
      case 'at': {
        if (data.qq == null) break
        const qq = numericId(data.qq)
        if (typeof qq === 'number' && (adapter?.name || isAllUin(uin)) && !mentionIds.has(qq)) {
          mentionIds.set(qq, await getUserId({ custom: qq, like: adapter?.user_like }))
        }
        sendMsg.push(segment.at(mentionIds.get(qq) ?? qq))
        break
      }
      case 'image':
      case 'record':
        sendMsg.push(segment[type](await readMediaFile(data.file)))
        break
      case 'video':
        sendMsg.push(await makeVideo(data))
        break
      case 'music':
        if (data.type === 'custom') {
          await SendMusicShare({
            ...data, bot_id: uin, message_type: params.message_type,
            user_id: params.user_id, group_id: params.group_id
          })
        } else {
          try {
            const contact = pickContact(bot, params)
            if (typeof contact?.shareMusic !== 'function') throw new Error('当前会话不支持音乐分享')
            await contact.shareMusic(data.type, data.id)
          } catch (error) {
            logger.warn('[ws-plugin] 分享歌曲失败', error)
          }
        }
        break
      case 'poke':
        if (params.group_id != null) await bot.pickGroup?.(params.group_id)?.pokeMember?.(numericId(data.qq))
        break
      case 'face':
        sendMsg.push({ type: 'face', id: data.id })
        break
      case 'node':
        sendMsg.push(await makeForwardMsg({ ...params, messages: [item] }, uin, adapter))
        break
      case 'json':
        sendMsg.push({ type: 'json', data: typeof data.data === 'string' ? data.data : JSON.stringify(data.data) })
        break
      default:
        sendMsg.push(MsgToCQ([{ type, data }]))
        logger.warn(`[ws-plugin] 未适配的消息段类型：${type}`)
    }
  }
  return { sendMsg, quote }
}

async function makeForwardMsg (params, uin, adapter) {
  const bot = Bot[uin] || Bot
  const nodes = []
  for (const node of normalizeSegments(params.messages)) {
    const data = node?.data
    if (data?.id != null && data.content == null) {
      const original = await findNativeMessage(bot, data.id)
      if (!original?.message) throw new Error(`找不到待转发的消息：${data.id}`)
      nodes.push({
        nickname: original.sender?.nickname ?? original.nickname,
        user_id: original.sender?.user_id ?? original.user_id,
        message: original.message
      })
      continue
    }
    if (data?.content == null) throw new TypeError('合并转发节点缺少 content 或 id')
    const content = data.content.type === 'image' && data.content.data == null
      ? { type: 'image', data: { file: data.content.file } }
      : data.content
    const { sendMsg } = await makeSendMsg({ ...params, message: content, auto_escape: false }, uin, adapter)
    if (sendMsg.length) {
      nodes.push({
        nickname: data.nickname ?? data.name,
        user_id: numericId(data.user_id ?? data.uin),
        message: sendMsg
      })
    }
  }
  if (!nodes.length) throw new TypeError('合并转发缺少有效的消息节点')
  const contact = pickContact(bot, params)
  return await contact?.makeForwardMsg?.(nodes) || { type: 'node', data: nodes }
}

async function msgToOneBotMsg (message, event) {
  const segments = normalizeSegments(message, true).filter(item => typeof item?.type === 'string')
  const blocked = Config.noMsgInclude
  if (Array.isArray(blocked) && blocked.length && segments.some(item => {
    if (item.type !== 'text') return false
    const text = item.data?.text ?? item.text
    return typeof text === 'string' && blocked.some(word => text.includes(word))
  })) return []

  const report = []
  const source = event?.source
  if (source && !segments.some(item => item.type === 'reply' && item.data?.id != null)) {
    const lookup = {}
    for (const key of ['message_id', 'rand', 'seq']) {
      if (source[key] != null) lookup[key] = source[key]
    }
    if (Object.keys(lookup).length) {
      if (lookup.message_id == null) {
        if (event.group_id != null) lookup.group_id = event.group_id
        else if (event.user_id != null) lookup.user_id = event.user_id
      }
      const reply = await getMsg(lookup)
      if (reply) report.push({ type: 'reply', data: { id: reply.id } })
    }
  }

  const mentionIds = new Map()
  for (const item of segments) {
    const { type } = item
    const data = type === 'json' ? item : item.data ?? item
    switch (type) {
      case 'at': {
        const qq = data.qq
        if (qq == null) break
        if (qq !== 'all' && !mentionIds.has(qq)) mentionIds.set(qq, await getUserId({ user_id: qq }))
        report.push({ type, data: { qq: mentionIds.get(qq) ?? qq } })
        break
      }
      case 'text':
        if (typeof data.text === 'string') report.push({ type, data: { text: data.text } })
        break
      case 'image':
        report.push({ type, data: { file: data.file, subType: data.subType ?? (data.asface ? 1 : 0), url: data.url } })
        break
      case 'video': {
        const isRemote = typeof data.file === 'string' && /^https?:\/\//i.test(data.file)
        const url = data.url ?? (isRemote ? data.file : await event?.group?.getVideoUrl?.(data.fid, data.md5))
        const file = data.name ?? url ?? data.file
        if (typeof file === 'string') report.push({ type, data: { file, ...(url != null ? { url } : {}) } })
        break
      }
      case 'json': {
        const payload = data.data
        const json = payload && Object.hasOwn(payload, 'data') && Object.keys(payload).length === 1 ? payload.data : payload
        if (json != null) report.push({ type, data: { data: typeof json === 'string' ? json : JSON.stringify(json) } })
        break
      }
      case 'reply':
        if (item.data?.id != null) report.push({ type, data: { id: item.data.id } })
        break
      case 'face':
      case 'forward':
        if (data.id != null) report.push({ type, data: { id: data.id } })
        break
      case 'record':
        report.push({ type, data: { file: data.file } })
        break
    }
  }
  return report
}

export { makeOneBotReportMsg, makeSendMsg, makeForwardMsg, msgToOneBotMsg }

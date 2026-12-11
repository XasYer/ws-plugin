import { Config } from '../components/index.js'
import { MsgToCQ, CQToMsg } from './CQCode.js'
import { getMsg, setMsg, getUser_id } from './DataBase.js'
import { SendMusicShare, TMP_DIR, decodeHtml, isAllUin } from './tool.js'
import common from '../../../lib/common/common.js'
import { randomUUID } from 'crypto'
import fs from 'fs'

/**
 * 制作OneBot上报消息
 * @param {*} e
 * @returns
 */
async function makeOneBotReportMsg (e) {
  let reportMsg = await msgToOneBotMsg(e.message, e)
  if (reportMsg.length === 0) {
    return false
  }
  let raw_message = MsgToCQ(reportMsg)
  if (e.messagePostFormat == 'string' || e.messagePostFormat == '1') {
    reportMsg = raw_message
  }
  setMsg({
    message_id: e.message_id,
    time: e.time,
    seq: e.seq,
    rand: e.rand,
    user_id: e.user_id,
    group_id: e.group_id,
    onebot_id: e.param.message_id
  })
  let Message = {
    message: reportMsg,
    raw_message,
    ...e.param
  }

  return JSON.stringify(Message)
}

/**
 * 制作onebot发送的消息
 * @param {*} params
 * @returns sendMsg , quote
 */
async function makeSendMsg (params, uin, adapter) {
  const bot = Bot[uin] || Bot
  let msg = params.message
  if (typeof msg == 'string') msg = CQToMsg(msg)
  if (!Array.isArray(msg)) msg = [msg]
  let target; let uid; let sendMsg = []; let quote = null
  for (const i of msg) {
    if (i.data.file) {
      let file = decodeURIComponent(i.data.file)
      if (file.startsWith('file:///')) {
        if (fs.existsSync(file.replace('file:///', ''))) {
          file = fs.readFileSync(file.replace('file:///', ''))
        } else
        // 有可能是linux
          if (fs.existsSync(file.replace('file://', ''))) {
            file = fs.readFileSync(file.replace('file://', ''))
          }
      }
      i.data.file = file
    }
    switch (i.type) {
      case 'reply':
        if (i.data.text) {
          quote = {
            message: i.data.text,
            user_id: i.data.qq,
            time: i.data.time,
            seq: i.data.seq
          }
        } else {
          quote = await getMsg({ onebot_id: i.data.id })
          if (quote) {
            quote = await bot.getMsg?.(quote.message_id)
          }
          // else {
          //     sendMsg.push(MsgToCQ([i]))
          // }
        }
        break
      case 'image':
        sendMsg.push(segment.image(i.data.file))
        break
      case 'text':
        sendMsg.push(decodeHtml(i.data.text))
        break
      case 'at': {
        let qq = i.data.qq
        if ((adapter?.name || isAllUin(uin)) && qq != 'all' && !isNaN(Number(qq))) {
          qq = await getUser_id({ custom: qq, like: adapter?.user_like })
        }
        sendMsg.push(segment.at(Number(qq) || String(qq)))
      }
        break
      case 'video':
        if (typeof i.data.file === "string" && i.data.file.startsWith('http')) {
          const path = TMP_DIR + '/' + randomUUID({ disableEntropyCache: true }) + '.mp4'
          if (await common.downFile(i.data.file, path)) {
            sendMsg.push(segment.video(path))
            setTimeout(() => {
              fs.unlinkSync(path)
            }, 100000)
          } else {
            sendMsg.push(MsgToCQ([i]))
          }
        } else {
          sendMsg.push(segment.video(i.data.file))
        }
        break
      case 'music':
        if (params.message_type == 'group') {
          target = 'pickGroup'
          uid = params.group_id
        } else {
          target = 'pickFriend'
          uid = params.user_id
        }
        if (i.data.type == 'custom') {
          let data = i.data
          data.bot_id = uin
          data.message_type = params.message_type
          data.user_id = params.user_id
          data.group_id = params.group_id
          await SendMusicShare(data)
        } else {
          try {
            await bot[target](uid).shareMusic(i.data.type, i.data.id)
          } catch (error) {
            logger.warn('[ws-plugin] 分享歌曲失败,可能是当前协议不支持分享音乐')
          }
        }
        break
      case 'poke':
        await bot.pickGroup(params.group_id)?.pokeMember?.(Number(i.data.qq))
        break
      case 'record':
        sendMsg.push(segment.record(i.data.file))
        break
      case 'face':
        sendMsg.push({ type: 'face', id: i.data.id })
        break
      case 'node':{
        let data = {
          ...params,
          messages: [{ data: i.data }]
        }
        sendMsg.push(await makeForwardMsg(data, uin, adapter))
        break
      }
      case 'json':
        sendMsg.push({ type: 'json', data: decodeHtml(i.data.data) })
        break
      default:
        sendMsg.push(MsgToCQ([i]))
        logger.warn(`[ws-plugin] 出现了未适配的消息的类型${JSON.stringify(i)}`)
        break
    }
  }
  return { sendMsg, quote }
}

/**
 * 制作合并转发的消息
 * @param {*} params
 */
async function makeForwardMsg (params, uin, adapter) {
  let forwardMsg = []
  if (!Array.isArray(params.messages)) params.messages = [params.messages]
  for (const msg of params.messages) {
    if (typeof msg.data.content == 'string') {
      msg.data.content = [CQToMsg(msg.data.content)]
    }
    if (msg.data.content.type == 'image') {
      msg.data.content = [{
        type: 'image',
        data: {
          file: msg.data.content.file || msg.data.content.data.file
        }
      }]
    }
    if (!Array.isArray(msg.data.content)) {
      msg.data.content = [msg.data.content]
    }
    let node = null
    for (let i of msg.data.content) {
      if (i.type == 'node') {
        if (node) {
          node.messages.push({ data: i.data })
        } else {
          node = {
            ...params,
            messages: [{ data: i.data }]
          }
        }
        continue
      }
      if (!Array.isArray(i)) i = [i]
      const data = {
        ...params,
        message: i
      }
      let { sendMsg } = await makeSendMsg(data, uin, adapter)
      forwardMsg.push({
        nickname: msg.data.nickname,
        user_id: Number(msg.data.user_id),
        message: sendMsg
      })
    }
    if (node) {
      forwardMsg.push({
        nickname: msg.data.name,
        user_id: Number(msg.data.uin),
        message: await makeForwardMsg(node, uin, adapter)
      })
    }
  }
  const bot = Bot[uin] || Bot
  if (params.group_id) {
    forwardMsg = await bot.pickGroup(params.group_id).makeForwardMsg?.(forwardMsg) || { type: 'node', data: forwardMsg }
  } else if (params.user_id) {
    forwardMsg = await bot.pickFriend(params.user_id).makeForwardMsg?.(forwardMsg) || { type: 'node', data: forwardMsg }
  }
  return forwardMsg
}

/**
 * 转换成onebot消息
 * @returns
 */
async function msgToOneBotMsg (msg, e) {
  let reportMsg = []
  if (e?.source) {
    const keys = ['message_id', 'rand', 'seq']
    const getData = keys.reduce((obj, key) => {
      if (e.source[key] !== undefined) {
        obj[key] = e.source[key]
      }
      return obj
    }, {})
    const replyMsg = await getMsg(getData)
    if (replyMsg) {
      reportMsg.push({
        type: 'reply',
        data: {
          id: replyMsg.onebot_id
        }
      })
    }
  }
  for (const i of msg) {
    switch (i.type) {
      case 'at': {
        let qq = i.qq
        if (qq != 'all') {
          qq = await getUser_id({ user_id: qq })
        }
        reportMsg.push({
          type: 'at',
          data: {
            qq
          }
        })
        break
      }
      case 'text':
        if (Array.isArray(Config.noMsgInclude) && Config.noMsgInclude.length > 0) {
          if (Config.noMsgInclude.some(item => i.text.includes(item))) {
            return []
          }
        }
        reportMsg.push({
          type: 'text',
          data: {
            text: i.text
          }
        })
        break
      case 'image':
        reportMsg.push({
          type: 'image',
          data: {
            file: i.file,
            subType: i.asface ? 1 : 0,
            url: i.url
          }
        })
        break
      case 'video': {
        let url = i.file
        if (!url?.startsWith?.('http')) {
          if (!e?.group?.getVideoUrl) break
          url = await e.group.getVideoUrl(i.fid, i.md5)
        }
        reportMsg.push({
          type: 'video',
          data: {
            file: i.name || url,
            url
          }
        })
        break
      }
      case 'json':
        reportMsg.push({
          type: 'json',
          data: {
            data: i.data
          }
        })
        break
      case 'face':
        reportMsg.push({
          type: 'face',
          data: {
            id: i.id
          }
        })
        break
      case 'record':
        reportMsg.push({
          type: 'record',
          data: {
            file: i.file
          }
        })
        break
      default:
        break
    }
  }
  return reportMsg
}

export {
  makeOneBotReportMsg,
  makeSendMsg,
  makeForwardMsg,
  msgToOneBotMsg
}

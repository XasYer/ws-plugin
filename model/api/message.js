import fetch from 'node-fetch'
import { MsgToCQ } from '../CQCode.js'
import { makeSendMsg, makeForwardMsg, msgToOneBotMsg } from '../makeMsg.js'
import { getMsg, setMsg, getUserId, getGroupId } from '../DataBase.js'
import { ApiError, invalidParams, unsupportedAction } from './error.js'

export function createMessageApi (state) {
  const { bot, adapter, uin, name, getReplyContext } = state

  async function sendTo (type, targetId, message, quote) {
    if (targetId == null) throw new ApiError('缺少消息发送目标', invalidParams)
    const context = getReplyContext(type, targetId)
    if (typeof context?.reply === 'function') {
      state.sendRet = await context.reply(message)
    } else {
      const contact = type === 'group' ? bot.pickGroup?.(targetId) : bot.pickFriend?.(targetId)
      if (typeof contact?.sendMsg !== 'function') {
        throw new ApiError('当前适配器不支持发送此消息', unsupportedAction)
      }
      state.sendRet = await contact.sendMsg(message, quote)
    }
    if (state.sendRet === false || state.sendRet === null) throw new ApiError('发送消息失败')
    if (typeof state.sendRet !== 'object') state.sendRet = null
    logger.info(`[ws-plugin] 连接名字:${name} 处理完成`)
  }

  async function sendMessage (type, params) {
    if (type !== 'group' && type !== 'private') throw new ApiError('无效的 message_type', invalidParams)
    const targetId = type === 'group' ? params.group_id : params.user_id
    if (targetId == null || params.message == null) throw new ApiError('缺少发送目标或消息内容', invalidParams)
    const { sendMsg, quote } = await makeSendMsg({ ...params, message_type: type }, uin, adapter)
    if (sendMsg.length) await sendTo(type, targetId, sendMsg, quote)
  }

  async function sendForward (type, params) {
    const targetId = type === 'group' ? params.group_id : params.user_id
    if (targetId == null || params.messages == null) throw new ApiError('缺少发送目标或转发内容', invalidParams)
    const forwardMsg = await makeForwardMsg({ ...params, message_type: type }, uin, adapter)
    const data = forwardMsg?.data
    const forwardId = typeof data === 'string' ? data.match(/m_resid="(.*?)"/)?.[1] : data?.meta?.detail?.resid
    await sendTo(type, targetId, forwardMsg)
    if (state.sendRet && forwardId) state.sendRet = { ...state.sendRet, forward_id: forwardId }
  }

  return {
    send_private_msg: async params => sendMessage('private', params),
    send_group_msg: async params => sendMessage('group', params),
    // 发送消息
    send_msg: async params => sendMessage(params.message_type ?? (params.group_id != null ? 'group' : 'private'), params),
    // 获取消息
    get_msg: async (params) => {
      const oldMsg = await getMsg({ id: params.message_id })
      if (oldMsg) {
        let msg = await bot.getMsg?.(oldMsg.message_id)
        if (!msg) {
          if (oldMsg.group_id) {
            msg = await bot.pickGroup(oldMsg.group_id)?.getMsg?.(oldMsg.message_id)
          } else if (oldMsg.user_id) {
            msg = await bot.pickFriend(oldMsg.user_id)?.getMsg?.(oldMsg.message_id)
          }
        }
        if (msg) {
          const message = await msgToOneBotMsg(msg.message)
          msg.sender.level = String(msg.sender.level);
          state.responseData = {
            time: msg.time,
            message_type: 'private',
            sender: msg.sender,
            real_id: Number(msg.seq),
            message_id: oldMsg.id,
            message,
            raw_message: MsgToCQ(message)
          }
          if (msg.user_id) {
            const user_id = await getUserId({ user_id: msg.user_id })
            state.responseData.sender = {
              ...state.responseData.sender,
              user_id
            }
          }
          if (msg.group_id) {
            state.responseData.message_type = 'group'
            state.responseData.group = true
            state.responseData.group_id = await getGroupId({ group_id: msg.group_id })
          }
        } else {
          throw { message: 'get_msg API error', noLog: true }
        }
      } else {
        throw { message: 'get_msg API error', noLog: true }
      }
    },
    // 撤回消息
    delete_msg: async (params) => {
      if (params.message_id == null) throw new ApiError('缺少 message_id', invalidParams)
      const msg = await getMsg({ id: params.message_id })
      if (!msg) throw new ApiError('消息映射不存在', invalidParams)

      let firstError
      if (typeof bot.deleteMsg === 'function') {
        try {
          const result = await bot.deleteMsg(msg.message_id)
          if (result !== false && result !== null) return
          firstError = new ApiError('撤回消息失败')
        } catch (error) {
          firstError = error
        }
      }
      const contact = msg.group_id != null ? bot.pickGroup?.(msg.group_id) : msg.user_id != null ? bot.pickFriend?.(msg.user_id) : null
      if (typeof contact?.recallMsg !== 'function') {
        throw firstError ?? new ApiError('当前适配器不支持撤回消息', unsupportedAction)
      }
      const result = await contact.recallMsg(msg.message_id)
      if (result === false || result === null) throw new ApiError('撤回消息失败')
    },
    // 标记消息已读
    mark_msg_as_read: async params => {
      throw new ApiError('当前适配器不支持标记消息已读', unsupportedAction)
    },
    // 获取合并转发内容
    get_forward_msg: async params => {
      let result = await bot.getForwardMsg?.(params.message_id) || []
      let messages = []
      for (const item of result) {
        messages.push({
          content: MsgToCQ(await msgToOneBotMsg(item.message)),
          sender: {
            nickname: item.nickname,
            user_id: await getUserId({ user_id: item.user_id })
          },
          time: item.time
        })
      }
      state.responseData = {
        messages
      }
    },
    send_forward_msg: async params => sendForward(params.group_id != null ? 'group' : 'private', params),
    send_group_forward_msg: async params => sendForward('group', params),
    send_private_forward_msg: async params => sendForward('private', params),
    // 获取群消息历史记录
    get_group_msg_history: async (params) => {
      const group = bot.pickGroup?.(params.group_id)
      if (typeof group?.getChatHistory !== 'function') {
        throw new ApiError('当前适配器不支持获取群消息历史', unsupportedAction)
      }
      const history = await group.getChatHistory(params.message_seq ?? 0, params.count) || []
      const messages = []
      for (const item of history) {
        const message = await msgToOneBotMsg(item.message)
        const saved = await setMsg({
          message_id: item.message_id,
          seq: item.seq,
          rand: item.rand,
          time: item.time,
          user_id: item.user_id,
          group_id: params.group_id
        })
        const userId = await getUserId({ user_id: item.user_id })
        messages.push({
          time: item.time,
          message_type: 'group',
          message_id: saved.id,
          message_seq: item.seq,
          real_id: item.seq,
          group_id: await getGroupId({ group_id: params.group_id }),
          user_id: userId,
          sender: { ...item.sender, user_id: userId },
          message,
          raw_message: MsgToCQ(message)
        })
      }
      state.responseData = { messages }
    },

    // 设置表情表态
    set_reaction: async (params) => {
      /**
       * https://bot.q.qq.com/wiki/develop/api-v2/openapi/emoji/model.html#EmojiType
       * @param code 表情ID
       * @param type 表情类型 EmojiType
       */
      let seq = (await getMsg({ id: params.message_id }))?.seq
      if (!seq) {
        throw { message: "消息不存在", noLog: true };
      }
      if (params.is_add) {
        await bot
          .pickGroup(params.group_id)
          .setReaction?.(seq, params.code, params.type || 1);
      } else {
        await bot
          .pickGroup(params.group_id)
          .delReaction?.(seq, params.code, params.type || 1);
      }
    },

    // --------------------------------------------------------
    // 图片
    // 图片相关 API
    // --------------------------------------------------------

    // 获取图片信息
    get_image: async ({ file }) => {
      let url
      if (file.startsWith('https://gchat.qpic.cn/gchatpic_new')) {
        url = file
      } else {
        const md5 = file.substring(0, 32)
        url = `https://gchat.qpic.cn/gchatpic_new/0/0-0-${md5.toUpperCase()}/0?term=2&is_origin=0`
      }
      const result = await fetch(url)
      const size = result?.headers?.size || 9999
      state.responseData = {
        size,
        filename: 'image',
        url
      }
    },
    // 检查是否可以发送图片
    can_send_image: async () => {
      state.responseData = {
        // 应该都能发吧
        yes: true
      }
    },
    // 图片 OCR
    // TODO ocr_image .ocr_image 没找到例子

    // --------------------------------------------------------
    // 语音
    // 语音相关 API
    // --------------------------------------------------------

    // 获取语音
    // TODO get_record
    // 检查是否可以发送语音
    can_send_record: async () => {
      state.responseData = {
        // 应该都能发吧
        yes: true
      }
    },

    // --------------------------------------------------------
    // 处理
    // 上报处理相关 API
    // --------------------------------------------------------

    // 处理加好友请求

  }
}

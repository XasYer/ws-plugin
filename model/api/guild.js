import { makeSendMsg } from '../makeMsg.js'
import { ApiError, invalidParams, unsupportedAction } from './error.js'

export function createGuildApi (state) {
  const { bot, adapter, uin, name, getReplyContext } = state
  return {
    send_guild_channel_msg: async params => {
      if (params.guild_id == null || params.channel_id == null || params.message == null) {
        throw new ApiError('缺少频道、子频道或消息内容', invalidParams)
      }
      const targetId = `qg_${params.guild_id}-${params.channel_id}`
      let { sendMsg } = await makeSendMsg(params, uin, adapter)
      const msg = getReplyContext('group', targetId)
      if (msg?.message_id != null) {
        sendMsg.unshift({
          type: 'reply',
          data: {
            id: msg.message_id
          }
        })
      }
      const channel = bot.pickGroup?.(targetId)
      if (typeof channel?.sendMsg !== 'function') throw new ApiError('当前适配器不支持发送频道消息', unsupportedAction)
      if ((await channel.sendMsg(sendMsg)) === false) throw new ApiError('发送频道消息失败')
      logger.info(`[ws-plugin] 连接名字:${name} 处理完成`)
    },
    get_guild_service_profile: async params => {
      state.responseData = {
        avatar_url: bot.avatar,
        nickname: bot.nickname,
        tiny_id: bot.tiny_id
      }
    },
    get_guild_list: async params => {
      state.responseData = await bot.getGuildList?.()
    },
    get_guild_channel_list: async params => {
      throw new ApiError('当前适配器不支持获取频道列表', unsupportedAction)
    }
  }
}

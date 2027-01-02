import { sendMessage } from './message.js'
import { invoke, requireFields } from './error.js'
import { callOneBot } from './onebot.js'
import { isOneBot } from '../bots.js'

export const guildApi = {
  async send_guild_channel_msg (ctx, params) {
    requireFields(params, 'guild_id', 'channel_id', 'message')
    const channel = String(params.channel_id)
    const combined = `${params.guild_id}-${channel}`
    const group_id = [combined, channel].find(id => ctx.bot.gl?.has(id)) ?? (isOneBot(ctx.bot) ? combined : `qg_${combined}`)
    return sendMessage(ctx, { ...params, group_id }, 'group')
  },
  get_guild_service_profile ({ bot }) {
    if (bot.guild_info) return bot.guild_info
    return { avatar_url: bot.avatar, nickname: bot.nickname, tiny_id: bot.tiny_id }
  },
  get_guild_list: ({ bot }) => typeof bot.getGuildList === 'function'
    ? invoke(bot, 'getGuildList') : callOneBot(bot, 'get_guild_list'),
  get_guild_channel_list ({ bot }, params) {
    requireFields(params, 'guild_id')
    return typeof bot.getGuildChannelList === 'function'
      ? invoke(bot, 'getGuildChannelList', params.guild_id)
      : callOneBot(bot, 'get_guild_channel_list', { guild_id: params.guild_id, no_cache: params.no_cache })
  }
}

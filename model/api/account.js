import { ApiError, invalidParams, invoke, requireFields } from './error.js'
import { callOneBot } from './onebot.js'

export const accountApi = {
  async get_login_info ({ bot, uin, values }) {
    return { user_id: await values.user(uin), nickname: values.string(bot.nickname ?? bot.info?.nickname ?? String(uin)) }
  },

  async set_qq_profile ({ bot }, params) {
    if (params.nickname == null && params.personal_note == null) throw new ApiError('缺少昵称或签名', invalidParams)
    if (typeof bot.setProfile === 'function') {
      await invoke(bot, 'setProfile', { nickname: params.nickname, personal_note: params.personal_note })
      return
    }
    if (params.nickname != null) await invoke(bot, 'setNickname', params.nickname)
    if (params.personal_note != null) await invoke(bot, 'setDescription', params.personal_note)
  },

  async _set_model_show ({ bot }, params) {
    requireFields(params, 'model', 'model_show')
    await callOneBot(bot, '_set_model_show', { model: params.model, model_show: params.model_show })
  },
  async get_online_clients ({ bot }, { no_cache = false }) {
    if (!no_cache && Array.isArray(bot.clients)) return { clients: bot.clients }
    return callOneBot(bot, 'get_online_clients', { no_cache })
  }
}

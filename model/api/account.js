import { resolveAllBotId } from '../tool.js'
import { getUserId } from '../DataBase.js'
import { ApiError, unsupportedAction } from './error.js'

export function createAccountApi (state) {
  const { bot, uin, isAll, excludeUin } = state
  return {
    get_login_info: async params => {
      const loginUin = isAll ? resolveAllBotId(excludeUin) : uin
      const loginBot = Bot[loginUin] || bot
      state.responseData = {
        user_id: loginUin ? await getUserId({ user_id: loginUin }) : 0,
        nickname: loginBot.nickname
      }
    },
    // 设置登录号资料
    set_qq_profile: async params => {
      // company公司 email邮箱 college学校 在icqq文档中没找到
      if (params.nickname) {
        await bot.setNickname?.(params.nickname)
      }
      if (params.personal_note) {
        await bot.setDescription?.(params.personal_note)
      }
    },
    // 获取企点账号信息
    // TODO qidian_get_account_info
    // 获取在线机型
    // TODO _get_model_show
    // 设置在线机型
    _set_model_show: async params => {
      throw new ApiError('当前适配器不支持设置在线机型', unsupportedAction)
    },
    // 获取当前账号在线客户端列表
    get_online_clients: async params => {
      throw new ApiError('当前适配器不支持获取在线客户端列表', unsupportedAction)
    },

    // --------------------------------------------------------
    // 好友信息
    // --------------------------------------------------------

    // 获取陌生人信息

  }
}

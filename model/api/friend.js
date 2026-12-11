import { isExcludedUin } from '../tool.js'
import { getUserId } from '../DataBase.js'

export function createFriendApi (state) {
  const { bot, adapter, name, isAll, excludeUin } = state
  return {
    get_stranger_info: async (params) => {
      state.responseData = await bot.getStrangerInfo?.(params.user_id) || await (bot.pickUser(params.user_id))?.getSimpleInfo?.() || await (bot.pickUser(params.user_id))?.getInfo?.()
      if (!state.responseData) {
        state.responseData = {
          user_id: await getUserId({ user_id: params.user_id }),
          nickname: adapter?.name || 'QQ用户',
          sex: 'unknown',
          age: 18
        }
      }
    },
    // 获取好友列表
    get_friend_list: async params => {
      let list = await bot.getFriendArray?.() || await bot.getFriendList?.() || []
      if (Array.isArray(list)) {
        state.responseData = list
      } else if (list instanceof Map) {
        state.responseData = Array.from(list.values())
      }
      if (isAll) {
        state.responseData = state.responseData.filter(i => i?.user_id !== 'stdin' && !isExcludedUin(i?.bot_id, excludeUin))
      }
      for (const i in state.responseData) {
        state.responseData[i].user_id = await getUserId({ user_id: state.responseData[i].user_id })
      }
    },
    // 获取单向好友列表
    get_unidirectional_friend_list: async params => {
      // 感觉不像这个
      // state.responseData = Array.from(bot.sl.values())
      state.responseData = []
    },

    // --------------------------------------------------------
    // 好友操作
    // 好友操作 API
    // --------------------------------------------------------

    // 发送名片赞
    send_like: async params => {
      state.responseData = await bot.sendLike?.(params.user_id, params.times) ?? false;
      if (!state.responseData) {
        throw { message: '今日同一好友点赞数已达上限', noLog: true };
      }
    },
    // 删除好友
    delete_friend: async params => {
      await bot.deleteFriend?.(params.user_id) || await bot.pickFriend(params.user_id)?.delete?.()
    },
    // 删除单向好友
    // TODO delete_unidirectional_friend

    // --------------------------------------------------------
    // 消息
    // 有关消息操作的 API
    // --------------------------------------------------------

    // 发送私聊消息
    set_friend_add_request: async params => {
      let ret = (await bot.getSystemMsg?.() || []).filter(i => i.request_type == 'friend' && i.flag == params.flag)
      if (ret.length > 0) {
        ret = ret[0]
        if (ret.approve(params.approve)) {
          if (params.remark) {
            bot.pickFriend(ret.user_id).setRemark(params.remark)
          }
        }
      }
    },
    // 处理加群请求／邀请

  }
}

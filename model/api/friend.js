import { ApiError, invalidParams, invoke } from './error.js'
import { asRecords, contactInfo, contactList, publicFields } from './contacts.js'
import { sexOf } from '../onebotFields.js'

export const friendApi = {
  async get_stranger_info ({ bot, adapter, values }, { user_id: id, no_cache: refresh }) {
    const contact = bot.pickUser?.(id) ?? bot.pickFriend?.(id)
    const result = await bot.getStrangerInfo?.(id, refresh) ?? await contact?.getSimpleInfo?.() ??
      await contactInfo(contact, refresh) ?? bot.fl?.get(id) ?? contact
    return {
      sex: values.strict ? sexOf(result?.sex) : result?.sex ?? 'unknown',
      ...(!values.strict && publicFields(result)),
      age: values.int32(result?.age ?? 0),
      user_id: await values.user(result?.user_id ?? id),
      nickname: values.string(result?.nickname ?? result?.nick ?? adapter?.name ?? 'QQ用户')
    }
  },

  async get_friend_list (ctx) {
    const rows = await contactList(ctx, 'Friend')
    return rows.map(item => ({
      ...(ctx.values.strict ? { user_id: item.user_id } : item),
      nickname: ctx.values.string(item.nickname ?? item.nick ?? ''), remark: ctx.values.string(item.remark ?? '')
    }))
  },

  async get_unidirectional_friend_list ({ bot, values }) {
    const list = asRecords(bot.sl, 'user_id')
    const mapped = await values.users(list.map(row => row.user_id))
    return list.map((item, index) => ({ ...item, user_id: mapped[index] }))
  },

  async send_like ({ bot }, { user_id: id, times = 1 }) {
    if (times < 1 || times > 10) throw new ApiError('times 应为 1 到 10', invalidParams)
    if (typeof bot.sendLike === 'function') await invoke(bot, 'sendLike', id, times)
    else await invoke(bot.pickFriend?.(id), 'thumbUp', times)
  },

  async delete_friend ({ bot }, { user_id: id }) {
    if (typeof bot.deleteFriend === 'function') await invoke(bot, 'deleteFriend', id)
    else await invoke(bot.pickFriend?.(id), 'delete')
  }
}

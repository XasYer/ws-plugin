import { contextKey, requests } from '../context.js'
import { sameId } from '../ids.js'
import { ApiError, invalidParams, invoke, requireFields } from './error.js'

async function approveRequest ({ bot, uin }, type, params) {
  requireFields(params, 'flag')
  const { flag, approve = true, remark = '', reason = '' } = params
  const subType = params.sub_type ?? params.type
  if (type === 'group' && !['add', 'invite'].includes(subType)) {
    throw new ApiError('群请求需要 sub_type 为 add 或 invite', invalidParams)
  }
  const key = contextKey(uin, type, flag)
  const matches = item => item?.request_type === type && (!item.bot || item.bot === bot) && sameId(item.flag, flag) &&
    (type !== 'group' || (item.sub_type ?? 'add') === subType)
  let request = requests.get(key)
  if (!matches(request)) request = (await bot.getSystemMsg?.() ?? []).find(matches)
  if (typeof request?.approve === 'function') {
    const extra = type === 'friend' ? remark : reason
    await invoke(request, 'approve', approve, extra)
    if (type === 'friend' && approve && remark && request.approve.length < 2) {
      const friend = bot.pickFriend?.(request.user_id)
      if (friend?.setRemark) await invoke(friend, 'setRemark', remark)
    }
  } else if (type === 'friend') {
    await invoke(bot, 'setFriendAddRequest', flag, approve, remark)
  } else {
    await invoke(bot, 'setGroupAddRequest', flag, approve, reason, subType)
  }
  requests.delete(key)
}

export const requestApi = {
  set_friend_add_request: (ctx, params) => approveRequest(ctx, 'friend', params),
  set_group_add_request: (ctx, params) => approveRequest(ctx, 'group', params)
}

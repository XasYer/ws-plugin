import { isAllUin, isExcludedUin } from '../tool.js'
import { getLatestMsg, getUserId, getGroupId, setMsg } from '../DataBase.js'
import { createAccountApi } from './account.js'
import { createFriendApi } from './friend.js'
import { createMessageApi } from './message.js'
import { createGroupApi } from './group.js'
import { createFileApi } from './file.js'
import { createSystemApi } from './system.js'
import { createGuildApi } from './guild.js'
import { ApiError, invalidParams, unknownAction } from './error.js'
import { normalizeApiParams } from './params.js'

function isNumericId (value) {
  if (typeof value === 'string') return /^-?(0|[1-9]\d*)$/.test(value) && Number.isSafeInteger(Number(value))
  return Number.isSafeInteger(value)
}

function createAllowedBotProxy (excludeUin) {
  if (typeof Bot === 'undefined' || !Array.isArray(Bot.uin) || !excludeUin) return Bot
  const list = Array.isArray(excludeUin) ? excludeUin : [excludeUin]
  if (!list.some(i => i != null && i !== '')) return Bot
  const getAllowedIds = () => Bot.uin.filter(id => id && id !== 'stdin' && !isExcludedUin(id, list))
  return new Proxy(Bot, {
    get (target, prop) {
      if (prop === 'pickGroup') {
        return (groupId, strict) => {
          const gid = isNumericId(groupId) ? Number(groupId) : groupId
          const ids = getAllowedIds()
          const hit = ids.find(id => target[id]?.gl?.has?.(gid) || target[id]?.gl?.has?.(groupId))
          if (hit) return target[hit].pickGroup(groupId)
          if (strict || ids.length === 0) return false
          return target[ids[0]]?.pickGroup?.(groupId)
        }
      }
      if (prop === 'pickFriend' || prop === 'pickUser') {
        return (userId, strict) => {
          const uid = isNumericId(userId) ? Number(userId) : userId
          const ids = getAllowedIds()
          const hit = ids.find(id => {
            if (target[id]?.fl?.has?.(uid) || target[id]?.fl?.has?.(userId)) return true
            for (const ml of target[id]?.gml?.values?.() || []) {
              if (ml?.has?.(uid) || ml?.has?.(userId)) return true
            }
            return false
          })
          if (hit) return target[hit].pickFriend(userId)
          if (strict || ids.length === 0) return false
          return target[ids[0]]?.pickFriend?.(userId)
        }
      }
      const val = target[prop]
      return typeof val === 'function' ? val.bind(target) : val
    }
  })
}

async function getApiData (api, params = {}, name, uin, adapter, other = {}) {
  if (typeof api !== 'string' || api.length === 0) {
    throw new ApiError('缺少有效的 API action', invalidParams)
  }
  api = api.replace(/_async$/, '')
  const isAll = isAllUin(uin)
  const excludeUin = other?.excludeUin
  const bot = isAll ? createAllowedBotProxy(excludeUin) : (Bot[uin] || Bot)
  const resolveParamsId = async (target, skipOwnQQBot = false) => {
    if (!adapter && !isAll) return
    if (target.user_id != null) {
      if (skipOwnQQBot && target.user_id == uin && adapter?.name == 'QQBot') {
        target.user_id = String(target.user_id)
      } else if (isNumericId(target.user_id)) {
        target.user_id = await getUserId({ custom: target.user_id, like: adapter?.user_like })
      }
    }
    if (isNumericId(target.group_id)) {
      target.group_id = await getGroupId({ custom: target.group_id, like: adapter?.group_like })
    }
  }
  const getReplyContext = (type, targetId) => {
    if (!isAll) return getLatestMsg(uin, type, targetId)

    const contacts = type === 'group' ? Bot.gl : Bot.fl
    const contact = contacts?.get?.(targetId) ?? (isNumericId(targetId) ? contacts?.get?.(Number(targetId)) : undefined)
    const botId = contact?.bot_id
    const isAllowed = id => id != null && id !== 'stdin' && !isExcludedUin(id, excludeUin)
    if (isAllowed(botId)) {
      const context = getLatestMsg(botId, type, targetId)
      if (context) return context
    }
    const ids = Array.isArray(Bot.uin) ? Bot.uin : [Bot.uin]
    let latest = null
    for (const id of ids) {
      if (!isAllowed(id)) continue
      const context = getLatestMsg(id, type, targetId)
      if (context && (!latest || context.time > latest.time)) latest = context
    }
    return latest
  }
  const state = { bot, adapter, uin, name, isAll, excludeUin, getReplyContext, resolveParamsId, sendRet: null, responseData: null }
  const publicApi = {
    ...createAccountApi(state),
    ...createFriendApi(state),
    ...createMessageApi(state),
    ...createGroupApi(state),
    ...createFileApi(state),
    ...createSystemApi(state),
    ...createGuildApi(state)
  }
  state.publicApi = publicApi

  if (Object.hasOwn(publicApi, api)) {
    params = normalizeApiParams(api, params)
    await resolveParamsId(params, true)
    await publicApi[api](params)
    if (state.sendRet) {
      if (adapter?.name === 'QQ频道Bot' && Array.isArray(state.sendRet.message_id)) {
        state.sendRet = { ...state.sendRet, message_id: state.sendRet.message_id[0] }
      }
      let messageId = null
      if (state.sendRet.message_id != null) {
        const saved = await setMsg({
          message_id: state.sendRet.message_id,
          time: state.sendRet.time,
          seq: state.sendRet.seq,
          rand: state.sendRet.rand,
          user_id: params.user_id,
          group_id: params.group_id
        })
        messageId = saved.id
      }
      state.responseData = { ...state.sendRet, message_id: messageId }
    }
    const del = ['bot', 'group', 'friend', 'member', 'guild', 'channel']
    if (state.responseData) {
      for (const i of del) {
        if (state.responseData[i] && typeof state.responseData[i] != 'boolean') {
          delete state.responseData[i]
        }
      }
    }
    return state.responseData
  }
  throw new ApiError(`未知 API: ${api}`, unknownAction)
}

export {
  getApiData
}

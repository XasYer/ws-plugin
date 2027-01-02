import { accountIdFor, allowedBots, adapterFor, botStatus, canReadLegacyMessage, disconnected } from '../bots.js'
import { getRetainedMsg } from '../DataBase.js'
import { oneBotValues } from '../onebotValues.js'
import { nativeMessageFor } from '../message/native.js'
import { requests, contextKey, getLatestMsg } from '../context.js'
import { mapKey, sameId } from '../ids.js'
import { resolveGroupQuery, resolveTarget } from '../targets.js'
import { ApiError, invalidParams, unavailableBot, requireFields } from './error.js'
import { mappedActions } from './params.js'

const aggregate = new Set(['get_group_list', 'get_friend_list', 'get_group_system_msg'])
const groupQueries = new Set(['get_group_info', 'get_group_member_list', 'get_group_member_info'])
const defaultable = new Set(['get_login_info', 'get_status', 'get_version_info', 'can_send_image', 'can_send_record'])

function unavailable () {
  throw new ApiError('指定 Bot 不在线或不在当前连接的账号范围内', unavailableBot)
}

async function restrictTo (accounts, selfId, values) {
  if (selfId == null) return accounts
  const ids = await values.users(accounts.map(account => account.uin))
  const match = accountIdFor(accounts.map((account, i) => [account.uin, ids[i]]), selfId)
  if (match == null) unavailable()
  return accounts.filter(account => sameId(account.uin, match))
}

function matchesTarget ({ bot, uin, target }, action) {
  if (target.flag != null && (action.endsWith('_add_request') || target.post_type === 'request')) {
    const type = target.request_type ?? (action === 'set_friend_add_request' ? 'friend' : 'group')
    return !!requests.get(contextKey(uin, type, target.flag)) ||
      bot.request_list?.some(item => item.request_type === type && sameId(item.flag, target.flag))
  }
  const group = target.group_id != null
  const id = group ? target.group_id : target.user_id
  if (id == null) return false
  return mapKey(group ? bot.gl : bot.fl, id) != null || !!getLatestMsg(uin, group ? 'group' : 'private', id)
}

// 单独传 message_id 时由映射决定会话。显式指定的会话必须一致，临时私聊的来源群不参与匹配。
function checkConversation (mapping, { message_type: type, group_id: group, user_id: user }) {
  if (type === 'private' || (type == null && group == null && user != null)) {
    if (mapping.group_id != null || (user != null && !sameId(mapping.user_id, user))) {
      throw new ApiError('消息不属于目标私聊', invalidParams)
    }
  } else if (type === 'group' || group != null) {
    if (mapping.group_id == null || (group != null && !sameId(mapping.group_id, group))) {
      throw new ApiError('消息不属于目标群', invalidParams)
    }
  }
}

/** 只选择一次账号。查消息、转换 ID、发送和保存回执都沿用同一个实例。 */
export async function routeAction (action, params, connection, strictMode = true, hints) {
  const { uin = globalThis.Bot?.uin, excludeUin, name, messageRetentionDays } = connection
  const values = oneBotValues(strictMode)
  const quick = action === '.handle_quick_operation'
  const selfId = hints?.self_id ?? params.self_id ?? (quick ? params.context.self_id : undefined)
  const conversation = hints?.conversation
  const target = quick ? params.context : conversation ? { ...params, ...conversation } : params
  const rawReply = quick && !values.strict && target.post_type === 'message' &&
    target.message_id != null && params.operation.reply != null
  const needsMessage = mappedActions.has(action) || (quick && params.operation.delete) || rawReply
  // 先在完整账号范围内消歧，再判断在线状态，避免离线账号的映射号被另一个 Bot 接管。
  const status = action === 'get_status'
  let accounts = allowedBots(uin, excludeUin, globalThis.Bot, status || selfId != null || needsMessage)
  if (!accounts.length && selfId == null && ['get_status', 'get_version_info'].includes(action)) {
    return { name, accounts, params, values }
  }
  if (!accounts.length) unavailable()
  accounts = await restrictTo(accounts, selfId, values)
  if (selfId != null && !status && disconnected(accounts[0].bot)) unavailable()
  if (status && selfId == null) {
    accounts = [accounts.find(account => !disconnected(account.bot)) ?? accounts[0]]
  }

  let mapping
  if (needsMessage) {
    requireFields(target, 'message_id')
    if (values.strict && target.message_id === 0) throw new ApiError('原消息没有可用的消息 ID', invalidParams)
    mapping = values.strict
      ? await getRetainedMsg({ id: target.message_id }, messageRetentionDays)
      : await nativeMessageFor(accounts.map(account => account.uin), target.message_id, target, messageRetentionDays)
    if (!mapping) throw new ApiError('消息映射不存在', invalidParams)
    if (mapping.self_id == null && (accounts.length !== 1 || !canReadLegacyMessage(accounts[0].uin))) {
      throw new ApiError('历史消息缺少所属账号，不能在多 Bot 环境中操作', invalidParams)
    }
    if (mapping.self_id != null) accounts = accounts.filter(account => sameId(account.uin, mapping.self_id))
    if (!accounts.length || disconnected(accounts[0].bot)) unavailable()
  }

  const candidates = await Promise.all(accounts.map(async account => {
    const adapter = connection.adapter ?? adapterFor(account.uin, account.bot)
    return { ...account, adapter, target: await resolveTarget({ ...account, adapter, values }, target) }
  }))
  let selected = candidates[0]
  if (candidates.length > 1 && !aggregate.has(action) && !defaultable.has(action)) {
    const matches = candidates.filter(candidate => matchesTarget(candidate, action))
    if (matches.length !== 1) throw new ApiError('无法唯一确定 Bot，请提供 self_id 或 X-Self-ID', invalidParams)
    selected = matches[0]
  }
  if (values.strict && selected.adapter?.name === 'QQBot' && groupQueries.has(action)) {
    selected.target = await resolveGroupQuery(selected, target.user_id)
  }
  if (mapping) checkConversation(mapping, selected.target)
  if (!status && action !== 'get_version_info' && typeof selected.bot.isOnline === 'function' &&
    !(await botStatus(selected.bot)).online) unavailable()
  connection.onRoute?.(accounts.length > 1 && aggregate.has(action) ? 'all' : selected.uin)
  return {
    name, accounts, mapping, values, messageRetentionDays, bot: selected.bot, uin: selected.uin, adapter: selected.adapter,
    // 路由恢复的 user_id 用于成员操作。自动艾特保留客户端传回的编号，按实际发消息的群独立消歧。
    quickSenderId: quick ? params.context.user_id : undefined,
    params: quick ? { ...params, context: selected.target } : conversation ? params : selected.target
  }
}

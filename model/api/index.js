import { accountApi } from './account.js'
import { friendApi } from './friend.js'
import { messageApi } from './message.js'
import { mediaApi } from './media.js'
import { groupApi } from './group.js'
import { groupNoticeApi } from './groupNotice.js'
import { fileApi } from './file.js'
import { systemApi } from './system.js'
import { guildApi } from './guild.js'
import { requestApi } from './request.js'
import { ApiError, invalidParams, requireFields, unknownAction } from './error.js'
import { normalizeApiParams, routingHints } from './params.js'
import { routeAction } from './routing.js'
import Config from '../../components/Config.js'
import { resolveServerSettings } from '../../components/settings.js'

const actions = Object.freeze({
  ...accountApi, ...friendApi, ...messageApi, ...mediaApi, ...groupApi, ...groupNoticeApi,
  ...fileApi, ...requestApi, ...systemApi, ...guildApi
})
export const supportedActions = Object.freeze(Object.keys(actions))

const userActions = new Set([
  'get_stranger_info', 'send_like', 'delete_friend', 'get_group_member_info',
  'set_group_ban', 'set_group_kick', 'set_group_special_title', 'set_group_admin', 'set_group_card'
])
const groupActions = new Set([
  ...Object.keys(groupApi), ...Object.keys(groupNoticeApi),
  ...Object.keys(fileApi).filter(action => action.includes('_group_')), 'get_group_msg_history'
])
for (const action of ['get_group_list', 'get_group_system_msg', 'set_essence_msg', 'delete_essence_msg']) {
  groupActions.delete(action)
}

export function prepareAction (api, input = {}, strictMode = true) {
  if (typeof api !== 'string' || !api) throw new ApiError('缺少有效的 API action', invalidParams)
  const action = api.replace(/_(async|rate_limited)$/, '')
  if (!Object.hasOwn(actions, action)) throw new ApiError('未知 API', unknownAction)
  const params = normalizeApiParams(action, input, strictMode)
  if (userActions.has(action)) requireFields(params, 'user_id')
  if (groupActions.has(action)) requireFields(params, 'group_id')
  const hints = strictMode ? routingHints(action, input) : undefined
  return { action, params, mode: api.slice(action.length), strictMode, hints }
}

export async function executeAction ({ action, params, strictMode, hints }, connection) {
  const ctx = await routeAction(action, params, connection, strictMode, hints)
  return await actions[action](ctx, ctx.params) ?? null
}

/** 保留原有调用入口。异步与限速由持有队列的连接处理。 */
export async function getApiData (action, params, name, uin, adapter, other = {}) {
  const global = Config.getDefOrConfig('ws-config')
  const server = global.servers.find(server => server.name === name)
  const { strictMode, messageRetentionDays } = resolveServerSettings({ ...server, ...other, name }, global)
  return executeAction(prepareAction(action, params, strictMode), { ...other, name, uin, adapter, messageRetentionDays })
}

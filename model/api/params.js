import { ApiError, invalidParams } from './error.js'
import { numericId } from '../ids.js'
import { standardParams } from './fields.js'

const booleanFields = ['auto_escape', 'approve', 'enable', 'is_add', 'is_dismiss', 'no_cache', 'reject_add_request']
const integerFields = ['count', 'duration', 'message_seq', 'times']
const nativeHistoryFields = integerFields.filter(field => field !== 'message_seq')
const mappedFields = [...integerFields, 'message_id']
export const mappedActions = new Set(['delete_msg', 'get_msg', 'set_essence_msg', 'delete_essence_msg', 'set_reaction', 'mark_msg_as_read'])
const quickBooleanFields = ['approve', 'at_sender', 'auto_escape', 'ban', 'delete', 'kick']

export function isObject (value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function parseEnvelope (data, ...selectors) {
  if (!isObject(data)) throw new ApiError('请求必须为 JSON 对象', invalidParams)
  const { action, echo, params = {} } = data
  if (!isObject(params)) throw new ApiError('API 参数必须为对象', invalidParams)
  const ids = [...selectors, data.self_id, params.self_id].filter(value => value != null)
  if (ids.some(value => typeof value !== 'string' && !Number.isSafeInteger(value))) throw new ApiError('self_id 无效', invalidParams)
  if (new Set(ids.map(String)).size > 1) throw new ApiError('请求中的 self_id 不一致', invalidParams)
  return { action, echo, params: ids.length ? { ...params, self_id: ids[0] } : params }
}

function normalizeId (key, input, strictMode) {
  const value = strictMode ? numericId(input) : input
  if (!Number.isSafeInteger(value) && !(typeof value === 'string' && value.trim())) {
    throw new ApiError(`${key} 必须是有效 ID，长整数请传入字符串`, invalidParams)
  }
  return value
}

function normalizeFields (params, booleans, integers, strictMode) {
  if (!isObject(params)) throw new ApiError('API 参数必须为对象', invalidParams)
  const normalized = { ...params }
  for (const key of booleans) {
    const value = normalized[key]
    if (value == null || typeof value === 'boolean') continue
    if (value === 1 || value === '1' || value === 'true') normalized[key] = true
    else if (value === 0 || value === '0' || value === 'false') normalized[key] = false
    else throw new ApiError(`${key} 必须为布尔值`, invalidParams)
  }
  for (const key of integers) {
    const value = normalized[key]
    if (value == null) continue
    const number = typeof value === 'string' && /^-?\d+$/.test(value) ? Number(value) : value
    if (!Number.isSafeInteger(number)) throw new ApiError(`${key} 必须为整数`, invalidParams)
    normalized[key] = number
  }
  for (const key of ['user_id', 'group_id', 'self_id']) {
    if (normalized[key] != null) normalized[key] = normalizeId(key, normalized[key], strictMode)
  }
  return normalized
}

function validateMessageId (value, strictMode) {
  if (value == null) return
  if (strictMode) {
    if (!Number.isSafeInteger(value) || value < -2147483648 || value > 2147483647) {
      throw new ApiError('message_id 必须是有符号 32 位整数', invalidParams)
    }
    return
  }
  const ids = Array.isArray(value) ? value : [value]
  if (!ids.length || ids.some(id => !(typeof id === 'string' && id.length) && !Number.isSafeInteger(id))) {
    throw new ApiError('原始 message_id 需要字符串、整数或非空回执数组', invalidParams)
  }
}

// 账号选择和会话校验独立于 API 参数。丢掉这些提示可能让撤回操作命中其他会话。
export function routingHints (action, input) {
  const { self_id, group_id, user_id, message_type } = input
  const hints = {}
  if (self_id != null) hints.self_id = normalizeId('self_id', self_id, true)
  if ((action === 'get_msg' || action === 'delete_msg') && (group_id != null || user_id != null || message_type != null)) {
    hints.conversation = normalizeFields({ group_id, user_id, message_type }, [], [], true)
  }
  return hints
}

export function normalizeApiParams (action, params, strictMode = true) {
  if (!isObject(params)) throw new ApiError('API 参数必须为对象', invalidParams)
  const quick = action === '.handle_quick_operation'
  if (quick && (!isObject(params.context) || !isObject(params.operation))) {
    throw new ApiError('快速操作的 context 和 operation 必须为对象', invalidParams)
  }
  if ((quick || !strictMode) && params.context?.self_id != null) {
    if (params.self_id != null && String(params.self_id) !== String(params.context.self_id)) {
      throw new ApiError('请求中的 self_id 不一致', invalidParams)
    }
    if (!strictMode && params.self_id == null) params = { ...params, self_id: params.context.self_id }
  }
  if (strictMode) params = standardParams(action, params)
  const mapped = mappedActions.has(action)
  const nativeHistory = !strictMode && action === 'get_group_msg_history'
  let integers = integerFields
  if (nativeHistory) integers = nativeHistoryFields
  if (strictMode && mapped) integers = mappedFields
  const normalized = normalizeFields(params, booleanFields, integers, strictMode)
  if (nativeHistory && normalized.message_seq != null && !Number.isSafeInteger(normalized.message_seq) &&
      !(typeof normalized.message_seq === 'string' && normalized.message_seq.length)) {
    throw new ApiError('原始 message_seq 需要字符串或整数', invalidParams)
  }
  if (mapped) validateMessageId(normalized.message_id, strictMode)
  if (quick) {
    normalized.context = normalizeFields(params.context, [], strictMode ? ['message_id'] : [], strictMode)
    validateMessageId(normalized.context.message_id, strictMode)
    normalized.operation = normalizeFields(params.operation, quickBooleanFields, ['ban_duration'], strictMode)
  }
  return normalized
}

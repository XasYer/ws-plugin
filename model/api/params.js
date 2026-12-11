import { ApiError, invalidParams } from './error.js'

const booleanFields = ['auto_escape', 'approve', 'enable', 'is_add', 'is_dismiss', 'no_cache', 'reject_add_request']
const integerFields = ['count', 'duration', 'message_seq', 'times']
const mappedMessageActions = new Set(['delete_msg', 'get_msg', 'set_essence_msg', 'delete_essence_msg', 'set_reaction'])
const quickBooleanFields = ['approve', 'at_sender', 'auto_escape', 'ban', 'delete', 'kick']

function normalizeFields (params, booleans, integers) {
  if (!params || typeof params !== 'object' || Array.isArray(params)) {
    throw new ApiError('API 参数必须为对象', invalidParams)
  }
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
  return normalized
}

export function normalizeApiParams (action, params) {
  const integers = mappedMessageActions.has(action) ? [...integerFields, 'message_id'] : integerFields
  const normalized = normalizeFields(params, booleanFields, integers)
  if (action === '.handle_quick_operation') {
    normalized.context = normalizeFields(params.context, [], ['message_id'])
    normalized.operation = normalizeFields(params.operation, quickBooleanFields, ['ban_duration'])
  }
  return normalized
}

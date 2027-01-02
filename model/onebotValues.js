import { getUserId, getUserIds, getGroupId, getGroupIds } from './DataBase.js'

// 只转换协议标为整数的字段。保留非数值 ID 的精确表示，交给映射层处理。
export function int64 (value, fallback = 0) {
  const number = typeof value === 'bigint' || (typeof value === 'string' && /^-?\d+$/.test(value)) ? Number(value) : value
  return Number.isSafeInteger(number) ? number : fallback
}

export function int32 (value, fallback = 0) {
  const number = int64(value, fallback)
  return number >= -2147483648 && number <= 2147483647 ? number : fallback
}

function unixSeconds (value, fallback) {
  if (value == null || value === '') return fallback
  const numeric = value instanceof Date ? value.getTime() : Number(value)
  if (Number.isFinite(numeric)) {
    const seconds = value instanceof Date || Math.abs(numeric) >= 1e12 ? numeric / 1000 : numeric
    return int64(Math.floor(seconds), fallback)
  }
  const milliseconds = typeof value === 'string' ? Date.parse(value) : NaN
  return Number.isFinite(milliseconds) ? Math.floor(milliseconds / 1000) : fallback
}

export function getEventTime (value) {
  return unixSeconds(value, Math.floor(Date.now() / 1000))
}

const original = value => value
const nativeValues = Object.freeze({
  strict: false,
  user: original, users: original, group: original, groups: original,
  message: row => row?.message_id,
  int32: original, int64: original, string: original,
  time: value => value ?? getEventTime(), time32: original
})

const standardValues = Object.freeze({
  strict: true,
  user: user_id => getUserId({ user_id }), users: getUserIds,
  group: group_id => getGroupId({ group_id }), groups: getGroupIds,
  message: row => row?.id,
  int32, int64, string: value => value == null ? value : String(value),
  time: getEventTime, time32: value => int32(unixSeconds(value, 0))
})

/** 连接生命周期内使用同一套转换规则，异步任务、事件和握手互不影响。 */
export function oneBotValues (strictMode = true) {
  return strictMode === false ? nativeValues : standardValues
}

/** 事件中的账号、操作者和目标都是用户 ID，可合并解析。缺失的可选字段不创建映射。 */
export async function eventIds ({ group_id: group, ...users }, values = oneBotValues()) {
  const keys = Object.keys(users).filter(key => users[key] != null)
  const [ids, group_id] = await Promise.all([
    values.users(keys.map(key => users[key])),
    values.group(group)
  ])
  const result = { group_id }
  keys.forEach((key, index) => { result[key] = ids[index] })
  return result
}

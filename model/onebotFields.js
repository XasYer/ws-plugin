// 只选协议这一层定义的键。JSON 卡片正文、echo 等由调用方提供的内容不能递归裁剪。
export function fields (...keys) {
  return source => {
    const result = {}
    for (const key of keys) {
      if (!Object.hasOwn(source, key)) continue
      const value = source[key]
      if (value !== undefined) result[key] = value
    }
    return result
  }
}

const privateSender = fields('user_id', 'nickname', 'sex', 'age')
const groupSender = fields('user_id', 'nickname', 'card', 'sex', 'age', 'area', 'level', 'role', 'title')
export const anonymousFields = fields('id', 'name', 'flag')

export function sexOf (sex) {
  return sex === 'male' || sex === 'female' ? sex : 'unknown'
}

export function flagEnabled (value) {
  return value === true || value === 1 || value === '1' || value === 'true'
}

export function memberRole (row) {
  if (['owner', 'admin', 'member'].includes(row.role)) return row.role
  return flagEnabled(row.is_owner) ? 'owner' : flagEnabled(row.is_admin) ? 'admin' : 'member'
}

export function messageSender (sender, group) {
  const result = group ? groupSender(sender) : privateSender(sender)
  for (const key of Object.keys(result)) {
    if (result[key] == null || typeof result[key] === 'object') delete result[key]
  }
  for (const key of ['nickname', 'card', 'area', 'level', 'title']) {
    if (result[key] != null) result[key] = String(result[key])
  }
  if (result.sex != null) result.sex = sexOf(result.sex)
  if (result.role != null) result.role = memberRole(sender)
  return result
}

const base = ['time', 'self_id', 'post_type']
const message = fields(...base, 'message_type', 'sub_type', 'message_id', 'user_id', 'message', 'raw_message', 'font')
const friendRequest = fields(...base, 'request_type', 'user_id', 'comment', 'flag')
const groupRequest = fields(...base, 'request_type', 'sub_type', 'group_id', 'user_id', 'comment', 'flag')

// 消息上报和快速操作的 context 使用同一份事件结构。
export function messageFields (event) {
  const group = event.message_type === 'group'
  const result = message(event)
  if (group) {
    result.group_id = event.group_id
    result.anonymous = event.anonymous == null ? null : anonymousFields(event.anonymous)
  }
  if (event.sender != null) result.sender = messageSender(event.sender, group)
  return result
}

export function requestFields (event) {
  return event.request_type === 'group' ? groupRequest(event) : friendRequest(event)
}

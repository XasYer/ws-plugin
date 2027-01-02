import {
  findMessageId, saveMessageId,
  findUserId, getUserIds, updateUserId,
  findGroupId, getGroupIds, updateGroupId
} from './db/index.js'
import { numericId } from './ids.js'

export { findMessageId as getMsg, saveMessageId as setMsg, getUserIds, getGroupIds }
export { getLatestMsg, setLatestMsg } from './context.js'
export { userCandidates, groupCandidates } from './db/index.js'

/** 按当前连接的时限读取共享映射，不限制旧表中无账号归属的历史记录。 */
export function getRetainedMsg (where, days) {
  return findMessageId(where, undefined, days)
}

/** 原生 ID -> OneBot ID。反查优先按自定义绑定，无记录时保留原始数字。 */
function identity (field, resolveMany, find, update) {
  async function get (where) {
    if (Object.hasOwn(where, field)) {
      const id = numericId(where[field])
      if (id == null || Number.isSafeInteger(id)) return id
      return (await resolveMany([id]))[0]
    }
    const key = where.custom ?? where.id
    if (key == null) return
    const row = await find(where)
    return row?.[field] ?? numericId(key)
  }

  async function set (where, custom) {
    const id = numericId(custom)
    if (!Number.isSafeInteger(id)) return '输入有误，绑定 ID 应为 JavaScript 安全整数'
    if (where[field] == null) return '修改失败，未提供原始 ID'
    const [count] = await update(where, id)
    return count ? `修改成功~\n${where[field]} => ${id}` : '修改失败，未包含此 ID'
  }
  return { get, set }
}

export const { get: getUserId, set: setUserId } = identity('user_id', getUserIds, findUserId, updateUserId)
export const { get: getGroupId, set: setGroupId } = identity('group_id', getGroupIds, findGroupId, updateGroupId)

import {
  saveMessageId,
  findMessageId,
  findUserId,
  saveUserId,
  updateUserId,
  findGroupId,
  saveGroupId,
  updateGroupId
} from './db/index.js'

const latestMessages = new Map()
const replyContextTtl = 5 * 60 * 1000

setInterval(() => {
  const now = Date.now()
  for (const [key, entry] of latestMessages) {
    if (entry.expiresAt <= now) latestMessages.delete(key)
  }
}, replyContextTtl).unref()

async function getMsg (where, other) {
  if (Object.hasOwnProperty.call(where, 'message_id') && where.message_id == undefined) {
    return null
  }
  return findMessageId(where, other)
}

async function setMsg (value) {
  // 为来自NoneBot的消息补充可能缺失的seq和rand值
  if (value.seq == null) value.seq = Date.now()
  if (value.rand == null) value.rand = Math.floor(Math.random() * 1000000)

  return saveMessageId(value)
}

function getLatestMsg (botId, type, targetId) {
  if (botId == null || targetId == null) return null
  const key = JSON.stringify([String(botId), type, String(targetId)])
  const entry = latestMessages.get(key)
  if (!entry) return null
  if (entry.expiresAt > Date.now()) return entry.data
  latestMessages.delete(key)
  return null
}

function setLatestMsg (botId, type, targetId, data) {
  if (botId == null || targetId == null) return
  const now = Date.now()
  const expiresAt = Math.min(now, data.time * 1000) + replyContextTtl
  if (expiresAt <= now) return
  const key = JSON.stringify([String(botId), type, String(targetId)])
  const entry = latestMessages.get(key)
  if (entry && entry.expiresAt > now && entry.data.time > data.time) return
  latestMessages.set(key, { data, expiresAt })
}

async function getUserId (where) {
  if (where.user_id) {
    if (!isNaN(Number(where.user_id))) {
      return Number(where.user_id)
    }
    where.user_id = String(where.user_id)
  }
  let data = await findUserId(where)
  if (!data) {
    if (where.user_id) {
      data = await saveUserId(where.user_id)
    } else {
      return where.custom ?? where.id
    }
  }
  if (where.user_id) {
    return data.custom_id ?? data.id
  } else {
    return data.user_id
  }
}

async function setUserId (where, custom) {
  const user_id = Number(custom)
  if (!Number.isInteger(user_id) || user_id < -2147483648 || user_id > 2147483647) {
    return '输入有误,ID应为纯数字'
  }
  const result = await updateUserId(where, user_id)
  if (result[0]) {
    return `修改成功~\n${where.user_id} => ${custom}`
  }
  return '修改失败,未包含此ID'
}

async function getGroupId (where) {
  if (where.group_id) {
    if (!isNaN(Number(where.group_id))) {
      return Number(where.group_id)
    }
    where.group_id = String(where.group_id)
  }
  let data = await findGroupId(where)
  if (!data) {
    if (where.group_id) {
      data = await saveGroupId(where.group_id)
    } else {
      return where.custom ?? where.id
    }
  }
  if (where.group_id) {
    return data.custom_id ?? data.id
  } else {
    return data.group_id
  }
}

async function setGroupId (where, custom) {
  const group_id = Number(custom)
  if (!Number.isInteger(group_id) || group_id < -2147483648 || group_id > 2147483647) {
    return '输入有误,ID应为纯数字'
  }
  const result = await updateGroupId(where, group_id)
  if (result[0]) {
    return `修改成功~\n${where.group_id} => ${custom}`
  }
  return '修改失败,未包含此ID'
}

export {
  getMsg,
  setMsg,
  getLatestMsg,
  setLatestMsg,
  getUserId,
  setUserId,
  getGroupId,
  setGroupId
}

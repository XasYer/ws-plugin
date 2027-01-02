/** 回复闭包可能引用整个事件。按账号和会话隔离，同时限制过期时间和数量。 */
export function createContextCache (ttl, limit) {
  const entries = new Map()
  function get (key) {
    const entry = entries.get(key)
    if (!entry) return null
    if (entry.expires > Date.now()) return entry.value
    entries.delete(key)
    return null
  }
  function set (key, value, time = Date.now()) {
    const now = Date.now()
    const expires = Math.min(now, time) + ttl
    if (!Number.isFinite(expires) || expires <= now) return
    entries.delete(key)
    entries.set(key, { expires, value })
    if (entries.size > limit) entries.delete(entries.keys().next().value)
  }
  function prune () {
    const now = Date.now()
    for (const [key, entry] of entries) if (entry.expires <= now) entries.delete(key)
  }
  return { get, set, prune, clear: () => entries.clear(), delete: key => entries.delete(key) }
}

const replies = createContextCache(5 * 60_000, 2048)
const messageReplies = createContextCache(5 * 60_000, 2048)
const groupUsers = createContextCache(5 * 60_000, 4096)
export const requests = createContextCache(30 * 60_000, 1024)
export const adminPrompts = createContextCache(120_000, 128)
export const bindings = createContextCache(5 * 60_000, 512)
export const rendered = createContextCache(10 * 60_000, 128)
const caches = [replies, messageReplies, groupUsers, requests, adminPrompts, bindings, rendered]

export function contextKey (botId, type, id) {
  return JSON.stringify([String(botId), type, String(id)])
}

// 只记实际见过的原始身份。改绑后仍以数据库当前的候选为准，不能沿用旧数字。
export function rememberGroupUser ({ uin, bot }, groupId, userId) {
  if (uin == null || groupId == null || userId == null) return
  groupUsers.set(contextKey(uin, 'group:' + groupId, userId), bot ?? true)
}

export function seenInGroup ({ uin, bot }, groupId, userId) {
  if (groupId == null) return false
  const owner = groupUsers.get(contextKey(uin, 'group:' + groupId, userId))
  return owner === true || owner === bot
}

export function getLatestMsg (botId, type, targetId) {
  if (botId == null || targetId == null) return null
  return replies.get(contextKey(botId, type, targetId))
}

export function setLatestMsg (botId, type, targetId, data) {
  if (botId == null || targetId == null) return
  const key = contextKey(botId, type, targetId)
  if (replies.get(key)?.time > data.time) return
  replies.set(key, data, data.time * 1000)
}

// 多个事件的快速操作可能按不同顺序返回。引用和快速回复要使用原事件的 msg_id 和独立 msg_seq。
export function rememberReply (botId, type, targetId, localId, data) {
  if (localId == null || !data?.reply) return
  messageReplies.set(contextKey(botId, type, targetId) + ':' + localId, data, data.time * 1000)
}

export function replyContext (botId, type, targetId, localId) {
  if (localId == null) return getLatestMsg(botId, type, targetId)
  return messageReplies.get(contextKey(botId, type, targetId) + ':' + localId)
}

export function pruneContexts () {
  for (const cache of caches) cache.prune()
}

export function clearContexts () {
  for (const cache of caches) cache.clear()
}

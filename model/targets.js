import { getRetainedMsg, groupCandidates, userCandidates } from './DataBase.js'
import { isNumericId, mapKey, numericId, sameId, validId } from './ids.js'
import { isOneBot } from './bots.js'
import { getLatestMsg, seenInGroup } from './context.js'
import { ApiError, invalidParams } from './api/error.js'

function matchesPlatform (id, pattern) {
  const value = String(id)
  if (pattern.startsWith('%')) return value.endsWith(pattern.slice(1))
  if (pattern.endsWith('%')) return value.startsWith(pattern.slice(0, -1))
  return value === pattern
}

/**
 * 先用当前账号的通讯录恢复键类型，再按平台反查映射。
 * 无前缀的 OpenID 和频道 ID 必须能在本账号的缓存中找到，不能拿其他平台的映射替换普通 QQ 号。
 */
async function resolveId (id, lookup, adapter, pattern, find) {
  const key = lookup(id)
  if (key != null) return key
  if (!adapter || !isNumericId(id)) return id
  const candidates = await find(id)
  for (const raw of candidates) {
    const contact = lookup(raw)
    if (contact != null) return contact
  }
  if (adapter.requireContact) return id
  if (!pattern) return id
  return candidates.find(raw => [].concat(pattern).some(prefix => matchesPlatform(raw, prefix))) ?? id
}

function recentContact (bot, uin, type, id) {
  const event = getLatestMsg(uin, type, id)
  if (event && (!event.bot || event.bot === bot)) return id
}

function preferMatches (ids, matches) {
  if (ids.length < 2) return ids
  const found = ids.filter(matches)
  return found.length ? found : ids
}

// QQBot 的群和成员 OpenID 不一定带账号前缀。只在选定 Bot 后为只读查询补查，
// 不把未知平台的自动编号用于发消息、禁言等有副作用的操作。
async function queryOpenId (id, find, preferred, fallback = id) {
  const { ids, bindings } = await find(id, { withBindings: true })
  const local = preferred ? ids.filter(preferred) : []
  if (!local.length && !isNumericId(fallback)) return fallback
  const candidates = local.length ? local : ids.filter(raw => typeof raw === 'string' && /^[A-Za-z0-9_-]{32}$/.test(raw))
  const matches = preferMatches(candidates, raw => bindings.includes(raw))
  if (matches.length > 1) throw new ApiError('QQBot 映射不唯一，请指定原始 OpenID', invalidParams)
  return matches[0] ?? fallback
}

export async function resolveGroupQuery (account, requestedUser) {
  const { bot, uin } = account
  const result = { ...account.target }
  if (isNumericId(result.group_id) && mapKey(bot.gl, result.group_id) == null) {
    result.group_id = await queryOpenId(result.group_id, groupCandidates)
  }
  if (!isNumericId(requestedUser) || sameId(requestedUser, uin)) return result
  // 通用路由可能已匹配同号好友。用请求中的编号重新核对本群成员，优先使用本群的身份。
  const members = bot.gml?.get?.(mapKey(bot.gml, result.group_id))
  const inGroup = raw => mapKey(members, raw) != null || seenInGroup(account, result.group_id, raw)
  if (!inGroup(requestedUser)) {
    result.user_id = await queryOpenId(requestedUser, userCandidates, inGroup, result.user_id)
  }
  return result
}

async function originalSender (account, groupId, replyTo) {
  if (groupId == null || !Number.isSafeInteger(replyTo) || replyTo <= 0) return
  const message = account.mapping?.id === replyTo ? account.mapping
    : await getRetainedMsg({ id: replyTo }, account.messageRetentionDays)
  if (message?.self_id == null) return
  if (!sameId(message.self_id, account.uin) || !sameId(message.group_id, groupId)) {
    throw new ApiError('快速回复的原消息不属于当前 Bot 和群', invalidParams)
  }
  return message.user_id
}

function mentionTarget (id) {
  if (!validId(id) || id === 'all') throw new ApiError('无效的艾特用户 ID', invalidParams)
  return id
}

/** at.qq 是上报给应用的用户号。先反查映射，不能因为通讯录有同号数字就提前返回。 */
export async function resolveMentionId (account, qq, groupId, replyTo) {
  const { bot, uin, adapter, values } = account
  if (values?.strict === false) return qq
  // at_sender 指向当时发消息的人。之后的改绑不能让延迟回复艾特到新的绑定者。
  if (replyTo != null) {
    const sender = await originalSender(account, groupId, replyTo)
    if (sender != null) return mentionTarget(sender)
  }
  const id = mentionTarget(numericId(qq))
  if (!Number.isSafeInteger(id)) return id

  const members = bot.gml?.get?.(mapKey(bot.gml, groupId))
  const member = raw => mapKey(members, raw)
  const contact = raw => sameId(raw, uin) ? uin : mapKey(bot.fl, raw) ?? recentContact(bot, uin, 'private', raw)
  const { ids, bindings } = await userCandidates(id, { withBindings: true })
  const seen = raw => seenInGroup(account, groupId, raw)
  // 另一个平台可能恰好用了本群真实数字号作为虚拟号。仅通讯录同号不够，还需在本群实际出现过。
  if (!ids.length || (seen(id) && !ids.some(raw => seen(raw) || member(raw) != null))) {
    return member(id) ?? contact(id) ?? id
  }

  let candidates = preferMatches(ids, seen)
  candidates = preferMatches(candidates, raw => member(raw) != null)
  candidates = preferMatches(candidates, raw => contact(raw) != null)
  if (adapter?.user_like) {
    candidates = preferMatches(candidates, raw => [].concat(adapter.user_like).some(pattern => matchesPlatform(raw, pattern)))
  }
  candidates = preferMatches(candidates, raw => bindings.includes(raw))
  if (candidates.length !== 1) throw new ApiError('艾特用户的映射不唯一，请指定原始用户 ID', invalidParams)
  const [raw] = candidates
  return mentionTarget(member(raw) ?? contact(raw) ?? raw)
}

export async function resolveUserId ({ bot, uin, adapter, values }, id, groupId) {
  if (sameId(id, uin)) return uin
  const members = bot.gml?.get?.(mapKey(bot.gml, groupId))
  const lookup = key => mapKey(members, key) ?? mapKey(bot.fl, key) ?? recentContact(bot, uin, 'private', key)
  if (values?.strict === false) return lookup(id) ?? id
  // OneBot 扩展平台也可能给出 OpenID。仅在本账号通讯录中能确认身份时才使用反查结果。
  const mode = adapter ?? (isOneBot(bot) && (members?.size || bot.fl?.size) ? { requireContact: true } : null)
  return resolveId(id, lookup, mode, adapter?.user_like, userCandidates)
}

export async function resolveTarget (account, target) {
  const { bot, adapter } = account
  const result = { ...target }
  if (target.group_id != null) {
    const mode = adapter ?? (isOneBot(bot) && bot.gl?.size ? { requireContact: true } : null)
    const lookup = id => mapKey(bot.gl, id) ?? recentContact(bot, account.uin, 'group', id)
    result.group_id = account.values?.strict === false ? lookup(target.group_id) ?? target.group_id
      : await resolveId(target.group_id, lookup, mode, adapter?.group_like, groupCandidates)
  }
  if (target.user_id != null) result.user_id = await resolveUserId(account, target.user_id, result.group_id)
  return result
}

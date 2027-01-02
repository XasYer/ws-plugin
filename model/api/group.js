import { ApiError, checkResult, invalidParams, invoke, requireFields, unsupportedAction } from './error.js'
import { asRecords, contactInfo, contactList, publicFields } from './contacts.js'
import { callOneBot } from './onebot.js'
import { isOneBot } from '../bots.js'
import { firstMessageId } from '../message/native.js'
import { flagEnabled, memberRole, sexOf } from '../onebotFields.js'

const honorTypes = ['talkative', 'performer', 'legend', 'strong_newbie', 'emotion']

function honorMember (row, userId) {
  return { user_id: userId, nickname: String(row.nickname ?? row.nick ?? ''), avatar: String(row.avatar ?? row.avatar_url ?? '') }
}

function queryData (result, label, list = false) {
  if (result == null) throw new ApiError(`当前适配器未提供${label}`, unsupportedAction)
  checkResult(result, label)
  const data = result.retcode === 0 || result.status === 'ok' ? result.data : result
  if (list) {
    if (data instanceof Map || Array.isArray(data)) return data
  } else if (!Array.isArray(data)) {
    const info = publicFields(data)
    if (Object.keys(info).length) return info
  }
  throw new ApiError(`适配器未返回有效的${label}`)
}

async function queryInfo (label, contact, refresh, direct, cached) {
  // 只有 info 属性的联系人可能持有旧快照。明确要求刷新时优先调用宿主查询方法。
  const info = refresh && typeof contact?.getInfo !== 'function' ? undefined : await contactInfo(contact, refresh)
  const result = info ?? await direct()
  if (result == null && refresh) throw new ApiError(`刷新${label}失败，适配器没有返回数据`)
  return queryData(result ?? cached() ?? contact, label)
}

function groupInfo (row, values) {
  return {
    ...(values.strict ? { group_id: row.group_id } : {
      ...row,
      group_memo: row.group_memo ?? row.group_name,
      group_create_time: row.group_create_time ?? row.create_time,
      group_level: row.group_level ?? row.grade
    }),
    group_name: values.string(row.group_name ?? row.name ?? ''),
    member_count: values.int32(row.member_count ?? 0),
    max_member_count: values.int32(row.max_member_count ?? 0)
  }
}

function memberInfo (row, groupId, userId, values) {
  const role = row.role ?? (row.is_owner ? 'owner' : row.is_admin ? 'admin' : 'member')
  return {
    ...(values.strict ? {} : { ...row, shut_up_timestamp: row.shut_up_timestamp ?? row.shutup_time ?? 0 }),
    group_id: groupId, user_id: userId,
    nickname: values.string(row.nickname ?? row.nick ?? row.card ?? ''),
    card: values.string(row.card ?? ''), age: values.int32(row.age ?? 0), area: values.string(row.area ?? ''),
    sex: values.strict ? sexOf(row.sex) : row.sex ?? 'unknown', role: values.strict ? memberRole(row) : role,
    join_time: values.time32(row.join_time ?? 0), last_sent_time: values.time32(row.last_sent_time ?? 0),
    level: values.string(row.level ?? ''), title: values.string(row.title ?? ''), title_expire_time: values.time32(row.title_expire_time ?? 0),
    unfriendly: values.strict ? flagEnabled(row.unfriendly) : row.unfriendly ?? false,
    card_changeable: values.strict ? flagEnabled(row.card_changeable) : row.card_changeable ?? false
  }
}

async function groupAction (bot, group, direct, contact, ...args) {
  if (typeof bot[direct] === 'function') {
    await invoke(bot, direct, group, ...args)
    return
  }
  const target = bot.pickGroup?.(group)
  if (typeof target?.[contact] === 'function') {
    await invoke(target, contact, ...args)
    return
  }
  if (contact === 'muteAll') {
    await invoke(target, 'setWholeBan', ...args)
    return
  }
  const memberMethod = { setTitle: 'setTitle', setCard: 'setCard', setAdmin: 'setAdmin', muteMember: 'mute', kickMember: 'kick' }[contact]
  if (!memberMethod) throw new ApiError(`当前适配器不支持 ${contact}`, unsupportedAction)
  const [user, ...rest] = args
  const member = target?.pickMember?.(user) ?? bot.pickMember?.(group, user)
  await invoke(member, memberMethod, ...rest)
}

async function essence (ctx, add) {
  const { bot, mapping } = ctx
  const method = add ? 'setEssenceMessage' : 'removeEssenceMessage'
  requireFields(mapping, 'group_id')
  if (typeof bot[method] === 'function') await invoke(bot, method, firstMessageId(mapping))
  else {
    requireFields(mapping, 'seq')
    if (bot.adapter?.id !== 'Milky') requireFields(mapping, 'rand')
    await invoke(bot.pickGroup?.(mapping.group_id), add ? 'addEssence' : 'removeEssence', mapping.seq, mapping.rand)
  }
}

export const groupApi = {
  async get_group_info ({ bot, values }, { group_id: id, no_cache: refresh }) {
    const group = bot.pickGroup?.(id)
    const info = await queryInfo('群信息', group, refresh, () => bot.getGroupInfo?.(id, refresh), () => bot.gl?.get(id))
    return groupInfo({ ...info, group_id: await values.group(info.group_id ?? id) }, values)
  },

  async get_group_list (ctx) {
    return (await contactList(ctx, 'Group')).map(row => groupInfo(row, ctx.values))
  },

  async get_group_member_info ({ bot, values }, { group_id: group, user_id: user, no_cache: refresh }) {
    const member = bot.pickMember?.(group, user) ?? bot.pickGroup?.(group)?.pickMember?.(user)
    const info = await queryInfo('群成员信息', member, refresh,
      () => bot.getGroupMemberInfo?.(group, user, refresh), () => bot.gml?.get(group)?.get(user))
    return memberInfo(info, await values.group(info.group_id ?? group), await values.user(info.user_id ?? user), values)
  },

  async get_group_member_list ({ bot, adapter, values }, { group_id: id }) {
    const group = bot.pickGroup?.(id)
    const cache = bot.gml?.get(id)
    // QQBot 的 gml 也包含从消息事件单独缓存的成员。只有主动分页才能取得完整名单。
    const map = adapter?.name === 'QQBot' ? await group?.getMemberMap?.(true) : await group?.getMemberMap?.()
    const result = map ?? await group?.getMemberArray?.() ??
      await group?.getMemberList?.() ?? await bot.getGroupMemberList?.(id) ?? cache
    const value = queryData(result, '群成员列表', true)
    const rows = asRecords(value, 'user_id', cache)
    if (rows.length !== (value.size ?? value.length) || rows.some(row => row.user_id == null)) {
      throw new ApiError('适配器返回的群成员缺少用户 ID')
    }
    const [groupId, userIds] = await Promise.all([
      values.group(id), values.users(rows.map(row => row.user_id))
    ])
    return rows.map((row, i) => memberInfo(row, values.strict ? groupId : row.group_id ?? id, userIds[i], values))
  },

  async get_group_system_msg ({ accounts, values }) {
    const invited_requests = []
    const join_requests = []
    const requests = []
    for (const { bot, uin } of accounts) {
      for (const item of await bot.getSystemMsg?.() ?? []) {
        if (item.request_type === 'group') requests.push({ uin, item })
      }
    }
    const [groups, users, botIds] = await Promise.all([
      values.groups(requests.map(({ item }) => item.group_id)),
      values.users(requests.map(({ item }) => item.user_id)),
      accounts.length > 1 ? values.users(requests.map(({ uin }) => uin)) : undefined
    ])
    for (const [i, { item }] of requests.entries()) {
      const base = {
        request_id: item.seq ?? item.flag, group_name: item.group_name,
        group_id: groups[i], checked: false, actor: 0
      }
      if (botIds) base.bot_id = botIds[i]
      if (item.sub_type === 'invite') invited_requests.push({ ...base, invitor_uin: users[i], invitor_nick: item.nickname })
      if ((item.sub_type ?? 'add') === 'add') join_requests.push({ ...base, requester_uin: users[i], requester_nick: item.nickname, message: item.comment })
    }
    return { invited_requests, join_requests }
  },

  async get_group_at_all_remain ({ bot }, { group_id: id }) {
    const group = bot.pickGroup?.(id)
    if (typeof group?.getAtAllRemainder !== 'function') return callOneBot(bot, 'get_group_at_all_remain', { group_id: id })
    const remaining = await invoke(group, 'getAtAllRemainder')
    if (typeof remaining === 'object') return remaining
    return {
      can_at_all: !!group?.is_admin, remain_at_all_count_for_group: remaining, remain_at_all_count_for_uin: remaining
    }
  },

  async get_group_honor_info ({ bot, values }, { group_id: group, type = 'all' }) {
    if (values.strict && type !== 'all' && !honorTypes.includes(type)) throw new ApiError('无效的群荣誉类型', invalidParams)
    const response = isOneBot(bot) ? await callOneBot(bot, 'get_group_honor_info', { group_id: group, type })
      : await invoke(bot.pickGroup?.(group), 'getHonorInfo', type)
    const data = response?.data ?? response
    if (!values.strict || data == null) return data
    const result = { group_id: await values.group(data.group_id ?? group) }
    if (type === 'all' || type === 'talkative') {
      const current = data.current_talkative
      const id = current?.user_id ?? current?.uin
      result.current_talkative = id == null ? null : {
        ...honorMember(current, await values.user(id)), day_count: values.int32(current.day_count)
      }
    }
    for (const kind of type === 'all' ? honorTypes : [type]) {
      const key = `${kind}_list`
      const rows = Array.isArray(data[key]) ? data[key].filter(row => (row?.user_id ?? row?.uin) != null) : []
      const ids = await values.users(rows.map(row => row.user_id ?? row.uin))
      result[key] = rows.map((row, i) => ({ ...honorMember(row, ids[i]), description: String(row.description ?? '') }))
    }
    return result
  },

  async set_group_name ({ bot }, params) {
    requireFields(params, 'group_name')
    await groupAction(bot, params.group_id, 'setGroupName', 'setName', params.group_name)
  },
  async set_group_portrait ({ bot }, params) {
    requireFields(params, 'file')
    await groupAction(bot, params.group_id, 'setGroupPortrait', 'setAvatar', params.file)
  },
  async set_group_admin ({ bot }, { group_id, user_id, enable = true }) {
    await groupAction(bot, group_id, 'setGroupAdmin', 'setAdmin', user_id, enable)
  },
  async set_group_card ({ bot }, { group_id, user_id, card = '' }) {
    await groupAction(bot, group_id, 'setGroupCard', 'setCard', user_id, card)
  },
  async set_group_special_title ({ bot }, { group_id, user_id, special_title = '', duration = -1 }) {
    await groupAction(bot, group_id, 'setGroupSpecialTitle', 'setTitle', user_id, special_title, duration)
  },
  async set_group_ban ({ bot }, { group_id, user_id, duration = 1800 }) {
    if (duration < 0) throw new ApiError('禁言时长无效', invalidParams)
    await groupAction(bot, group_id, 'setGroupBan', 'muteMember', user_id, duration)
  },
  async set_group_whole_ban ({ bot }, { group_id, enable = true }) {
    await groupAction(bot, group_id, 'setGroupWholeBan', 'muteAll', enable)
  },
  async set_group_anonymous_ban ({ bot }, params) {
    if (params.duration < 0) throw new ApiError('禁言时长无效', invalidParams)
    const flag = params.anonymous?.flag ?? params.anonymous_flag ?? params.flag
    if (!flag) throw new ApiError('需要匿名用户标识', invalidParams)
    if (typeof bot.setGroupAnonymousBan === 'function') {
      await invoke(bot, 'setGroupAnonymousBan', params.group_id, flag, params.duration ?? 1800)
    } else {
      await callOneBot(bot, 'set_group_anonymous_ban', {
        group_id: params.group_id, anonymous_flag: flag, duration: params.duration ?? 1800
      })
    }
  },
  set_essence_msg: ctx => essence(ctx, true),
  delete_essence_msg: ctx => essence(ctx, false),
  async send_group_sign ({ bot }, { group_id }) {
    await groupAction(bot, group_id, 'sendGroupSign', 'sign')
  },
  async set_group_anonymous ({ bot }, { group_id, enable = true }) {
    if (typeof bot.setGroupAnonymous === 'function') await invoke(bot, 'setGroupAnonymous', group_id, enable)
    else await callOneBot(bot, 'set_group_anonymous', { group_id, enable })
  },
  async set_group_kick ({ bot }, { group_id, user_id, reject_add_request = false }) {
    await groupAction(bot, group_id, 'setGroupKick', 'kickMember', user_id, reject_add_request)
  },
  async set_group_leave ({ bot }, { group_id, is_dismiss = false }) {
    await groupAction(bot, group_id, 'setGroupLeave', 'quit', is_dismiss)
  }
}

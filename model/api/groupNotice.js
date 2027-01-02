import { checkedFetch, readBody } from '../net.js'
import { isOneBot } from '../bots.js'
import { getRetainedMsg, setMsg } from '../DataBase.js'
import { sameId } from '../ids.js'
import { mapUserFields } from './contacts.js'
import { ApiError, invoke, unsupportedAction, requireFields } from './error.js'

/** 优先使用适配器接口，只有带 QQ 群凭据的客户端才走旧版 Web 接口。 */
async function qqRequest (bot, endpoint, query, form) {
  const cookie = bot.cookies?.['qun.qq.com']
  if (!cookie || bot.bkn == null) throw new ApiError('当前适配器不支持此群接口', unsupportedAction)
  const url = new URL(endpoint)
  url.search = new URLSearchParams({ ...query, bkn: bot.bkn })
  const response = await checkedFetch(url, {
    headers: { Cookie: cookie }, redirect: 'error',
    method: form ? 'POST' : 'GET', body: form && new URLSearchParams(form)
  })
  const result = JSON.parse((await readBody(response, 4 * 1024 * 1024)).toString())
  if (Number(result.retcode ?? result.ec ?? 0) !== 0) throw new ApiError('群接口执行失败')
  return result
}

async function essencePage (bot, group, id, page) {
  if (group?.getEssence) {
    const result = bot.adapter?.id === 'Milky'
      ? await invoke(group, 'getEssence', page, 50)
      : await invoke(group, 'getEssence')
    const data = result?.data ?? result
    if (Array.isArray(data)) return { messages: data, is_end: true }
    if (!Array.isArray(data?.messages)) throw new ApiError('适配器未返回有效的精华消息列表')
    return { messages: data.messages, is_end: bot.adapter?.id !== 'Milky' || data.is_end !== false }
  }
  const { data } = await qqRequest(bot, 'https://qun.qq.com/cgi-bin/group_digest/digest_list', {
    group_code: id, page_start: page, page_limit: 50
  })
  return { messages: data?.msg_list ?? [], is_end: data?.is_end !== false }
}

async function describeEssence ({ bot, uin, values, messageRetentionDays }, groupId, item) {
  if (item.group_id != null && !sameId(groupId, item.group_id)) throw new ApiError('精华消息所属群不匹配')
  const seq = item.message_seq ?? item.msg_seq
  const rand = item.msg_random
  const time = item.sender_time ?? item.message_time
  const sender = item.sender_id ?? item.sender_uin
  const native = bot.adapter?.id === 'Milky' && seq != null ? String(seq) : item.message_id
  const chat = { self_id: uin, group_id: groupId }
  let mapping
  if (native != null) {
    mapping = await setMsg({ ...chat, message_id: native, user_id: sender, seq, rand, time })
  } else if (seq != null && rand != null) {
    // 旧 QQ 群 Web 接口只有序号和随机值。随机值不能作为可撤回的本地消息 ID。
    mapping = await getRetainedMsg({ ...chat, seq, rand }, messageRetentionDays)
  }
  return {
    sender_id: sender, sender_nick: item.sender_nick ?? item.sender_name, sender_time: time,
    operator_id: item.operator_id ?? item.add_digest_uin,
    operator_nick: item.operator_nick ?? item.operator_name ?? item.add_digest_nick,
    operator_time: item.operator_time ?? item.operation_time ?? item.add_digest_time,
    message_id: values.message(mapping) ?? null, message_seq: seq,
    content: item.content ?? item.segments
  }
}

export const groupNoticeApi = {
  async _send_group_notice ({ bot }, params) {
    requireFields(params, 'content')
    const group = bot.pickGroup?.(params.group_id)
    if (group?.sendNotice) {
      const options = isOneBot(bot) ? { image: params.image } : params.image
      await invoke(group, 'sendNotice', params.content, options)
      return
    }
    await qqRequest(bot, 'https://web.qun.qq.com/cgi-bin/announce/add_qun_notice', {}, {
      qid: params.group_id, bkn: bot.bkn, text: params.content, pinned: 0, type: 1,
      settings: JSON.stringify({ is_show_edit_card: 1, tip_window_type: 1, confirm_required: 1 })
    })
  },

  async _get_group_notice ({ bot, values }, { group_id: id }) {
    const group = bot.pickGroup?.(id)
    if (group?.getNotice) {
      const result = await invoke(group, 'getNotice')
      return mapUserFields(result?.data ?? result, ['sender_id'], values)
    }
    const result = await qqRequest(bot, 'https://web.qun.qq.com/cgi-bin/announce/get_t_list', { qid: id, ft: 23, s: -1, n: 20 })
    const items = (result.feeds ?? []).map(item => ({
      sender_id: item.u, publish_time: item.pubt, message: { text: item.msg.text },
      images: (item.pics ?? []).map(pic => ({ height: pic.h, width: pic.w, id: pic.id }))
    }))
    return mapUserFields(items, ['sender_id'], values)
  },

  async get_essence_msg_list (ctx, { group_id: id }) {
    const group = ctx.bot.pickGroup?.(id)
    const result = []
    for (let page = 0; page < 100; page++) {
      const { messages, is_end } = await essencePage(ctx.bot, group, id, page)
      for (let index = 0; index < messages.length; index += 100) {
        const batch = messages.slice(index, index + 100)
        result.push(...await Promise.all(batch.map(item => describeEssence(ctx, id, item))))
      }
      if (is_end || !messages.length) return mapUserFields(result, ['sender_id', 'operator_id'], ctx.values)
    }
    throw new ApiError('群精华消息分页超过上限')
  }
}

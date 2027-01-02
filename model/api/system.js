import Version from '../../components/Version.js'
import { botStatus } from '../bots.js'
import { ApiError, invalidParams, invoke, requireFields, unsupportedAction } from './error.js'
import { messageApi, sendMessage } from './message.js'
import { groupApi } from './group.js'
import { requestApi } from './request.js'
import { rendered } from '../context.js'
import { clearTemp } from '../temp.js'

async function quickOperation (ctx, { context, operation }) {
  if (context.post_type === 'request') {
    if (operation.approve == null) return
    const action = context.request_type === 'friend' ? 'set_friend_add_request' : 'set_group_add_request'
    if (!['friend', 'group'].includes(context.request_type)) throw new ApiError('请求类型无效', invalidParams)
    await requestApi[action](ctx, {
      flag: context.flag, sub_type: context.sub_type,
      approve: operation.approve, remark: operation.remark, reason: operation.reason
    })
    return
  }
  if (context.post_type !== 'message') return
  const group = context.message_type === 'group'
  requireFields(context, 'user_id')
  if (group) requireFields(context, 'group_id')
  if (operation.reply != null && operation.reply !== '') {
    const atSender = group && !context.anonymous && operation.at_sender !== false ? ctx.quickSenderId ?? context.user_id : undefined
    await sendMessage(ctx, { ...context, message: operation.reply, auto_escape: operation.auto_escape }, context.message_type, atSender)
  }
  if (!group) return
  if (operation.delete) await messageApi.delete_msg(ctx)
  if (operation.kick && !context.anonymous) await groupApi.set_group_kick(ctx, context)
  if (operation.ban) {
    const ban = context.anonymous ? groupApi.set_group_anonymous_ban : groupApi.set_group_ban
    await ban(ctx, { ...context, duration: operation.ban_duration ?? 1800 })
  }
}

export const systemApi = {
  async get_cookies ({ bot }, { domain }) {
    const cookies = await invoke(bot, 'getCookies', domain ?? null)
    if (cookies == null) throw new ApiError('当前适配器未提供 Cookie', unsupportedAction)
    return { cookies }
  },
  async get_csrf_token ({ bot, values }) {
    const token = await invoke(bot, 'getCsrfToken')
    if (token == null) throw new ApiError('当前适配器未提供 CSRF Token', unsupportedAction)
    const number = values.int32(token, null)
    if (number == null) throw new ApiError('适配器未提供有效的 CSRF Token', unsupportedAction)
    return { token: number }
  },
  async get_credentials (ctx, params) {
    const { cookies } = await systemApi.get_cookies(ctx, params)
    const { token } = await systemApi.get_csrf_token(ctx)
    return ctx.values.strict ? { cookies, csrf_token: token } : { cookies, csrf_token: token, token }
  },
  get_version_info () {
    return { app_name: 'ws-plugin', app_version: Version.version, protocol_version: 'v11' }
  },
  async get_status ({ bot, values }) {
    if (values.strict) return botStatus(bot)
    const stat = bot?.stat ?? {}
    return {
      ...await botStatus(bot), app_initialized: true, app_enabled: true, plugins_good: true, app_good: true,
      stat: {
        packet_received: stat.recv_pkt_cnt ?? 0, packet_send: stat.sent_pkt_cnt ?? 0,
        packet_lost: stat.lost_pkt_cnt ?? 0, message_received: stat.recv_msg_cnt ?? 0,
        message_send: stat.sent_msg_cnt ?? stat.send_msg_cnt ?? 0,
        disconnect_times: stat.disconnect_times ?? 0, lost_times: stat.lost_times ?? 0,
        last_message_time: stat.last_message_time ?? 0
      }
    }
  },
  async clean_cache ({ bot }) {
    if (typeof bot.cleanCache === 'function') await invoke(bot, 'cleanCache')
    await clearTemp()
    rendered.clear()
  },
  set_restart () {
    throw new ApiError('本插件不提供远程重启云崽的接口', unsupportedAction)
  },
  '.handle_quick_operation': quickOperation
}

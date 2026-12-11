import { Version } from '../../components/index.js'
import { makeSendMsg } from '../makeMsg.js'
import { ApiError, unsupportedAction } from './error.js'

export function createSystemApi (state) {
  const { bot, adapter, uin, resolveParamsId } = state
  return {
    get_cookies: async params => {
      state.responseData = {
        cookies: await bot.getCookies?.(params.domain || null)
      }
    },
    // 获取 CSRF Token
    get_csrf_token: async params => {
      state.responseData = {
        token: await bot.getCsrfToken?.()
      }
    },
    // 获取 QQ 相关接口凭证
    get_credentials: async params => {
      state.responseData = {
        cookies: await bot.getCookies?.(params.domain || null),
        token: await bot.getCsrfToken?.()
      }
    },
    // 获取版本信息
    get_version_info: async params => {
      state.responseData = {
        app_name: 'ws-plugin',
        app_version: Version.version,
        protocol_version: 'v11'
      }
    },
    // 获取状态
    get_status: async params => {
      state.responseData = {
        online: bot.isOnline?.() ?? true,
        good: bot.isOnline?.() ?? true,
        app_initialized: true,
        app_enabled: true,
        plugins_good: true,
        app_good: true,
        stat: {
          packet_receivend: bot.stat?.recv_pkt_cnt || 0,
          packet_send: bot.stat?.sent_pkt_cnt || 0,
          packet_lost: bot.stat?.lost_pkt_cnt || 0,
          message_received: bot.stat?.recv_msg_cnt || 0,
          message_send: bot.stat?.sent_msg_cnt || 0,
          disconnect_times: 0,
          lost_times: bot.stat?.lost_times || 0,
          last_message_time: bot.stat?.last_message_time || 0
        }
      }
    },
    // 重启 Go-CqHttp
    // set_restart 什么?已经没了?
    // 清理缓存
    clean_cache: async params => {
      if (typeof bot.cleanCache !== 'function') {
        throw new ApiError('当前适配器不支持清理缓存', unsupportedAction)
      }
      if ((await bot.cleanCache()) === false) throw new ApiError('清理缓存失败')
    },
    // 重载事件过滤器
    // TODO reload_event_filter 这是啥
    // 对事件执行快速操作
    '.handle_quick_operation': async ({ context, operation }) => {
      await resolveParamsId(context, true)
      switch (context.post_type) {
        case 'message':
          switch (context.message_type) {
            case 'group':
              if (operation.reply) {
                const { sendMsg, quote } = await makeSendMsg({ message: operation.reply, auto_escape: operation.auto_escape }, uin, adapter)
                if (operation.at_sender) {
                  sendMsg.unshift(segment.at(context.user_id))
                }
                const group = bot.pickGroup?.(context.group_id)
                if (typeof group?.sendMsg !== 'function') throw new ApiError('当前适配器不支持快速回复', unsupportedAction)
                if ((await group.sendMsg(sendMsg, quote)) === false) throw new ApiError('快速回复失败')
              }
              if (operation.delete) {
                await state.publicApi.delete_msg({ message_id: context.message_id })
              }
              if (operation.kick) {
                await state.publicApi.set_group_kick({ group_id: context.group_id, user_id: context.user_id })
              }
              if (operation.ban) {
                await state.publicApi.set_group_ban({ group_id: context.group_id, user_id: context.user_id, duration: operation.ban_duration ?? 1800 })
              }
              break
            case 'private':
              if (operation.reply) {
                const { sendMsg, quote } = await makeSendMsg({ message: operation.reply, auto_escape: operation.auto_escape }, uin, adapter)
                const friend = bot.pickFriend?.(context.user_id)
                if (typeof friend?.sendMsg !== 'function') throw new ApiError('当前适配器不支持快速回复', unsupportedAction)
                if ((await friend.sendMsg(sendMsg, quote)) === false) throw new ApiError('快速回复失败')
              }
              break
          }
          break
        case 'request':
          switch (context.request_type) {
            case 'friend':
              if (operation.approve) {
                let ret = (await bot.getSystemMsg?.() || []).filter(i => i.request_type == 'friend' && i.flag == context.flag)
                if (ret.length > 0) {
                  ret = ret[0]
                  if (ret.approve(operation.approve)) {
                    if (operation.remark) {
                      bot.pickFriend(ret.user_id).setRemark(operation.remark)
                    }
                  }
                }
              }
              break
            case 'group': {
              let type = context.sub_type
              let ret = (await bot.getSystemMsg?.() || []).filter(i => i.request_type == 'group' && i.sub_type == type && i.flag == context.flag)
              if (ret.length > 0) {
                ret = ret[0]
                ret.approve(operation.approve)
              }
            }
          }
      }
    },


  }
}

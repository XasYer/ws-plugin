import fetch from 'node-fetch'
import { isExcludedUin } from '../tool.js'
import { Version } from '../../components/index.js'
import { getMsg, getUserId, getGroupId } from '../DataBase.js'
import { ApiError, invalidParams, unsupportedAction } from './error.js'

export function createGroupApi (state) {
  const { bot, adapter, name, isAll, excludeUin } = state
  return {
    set_group_add_request: async params => {
      let type = params.sub_type || params.type
      let ret = (await bot.getSystemMsg?.() || []).filter(i => i.request_type == 'group' && i.sub_type == type && i.flag == params.flag)
      if (ret.length > 0) {
        ret = ret[0]
        ret.approve(params.approve)
        // 不会写拒绝理由捏
      }
    },

    // --------------------------------------------------------
    // 群信息
    // 群信息相关 API
    // --------------------------------------------------------

    // 获取群信息
    get_group_info: async params => {
      try {
        const group = await bot.pickGroup(params.group_id)
        state.responseData = await group.info || await group.info?.() || await group.getInfo?.()
      } catch (error) {
        logger.warn(`[ws-plugin] get_group_info error group_id: ${params.group_id}`)
      } finally {
        if (!state.responseData) {
          state.responseData = {
            group_id: params.group_id,
            group_name: 'QQ群'
          }
        }
      }
      state.responseData.group_id = await getGroupId({ group_id: params.group_id })
      if (state.responseData.group_name) {
        state.responseData.group_memo = state.responseData.group_name
      }
      if (state.responseData.create_time) {
        state.responseData.group_create_time = state.responseData.create_time
      }
      if (state.responseData.grade) {
        state.responseData.group_level = state.responseData.grade
      }
    },
    // 获取群列表
    get_group_list: async params => {
      let list = await bot.getGroupArray?.() || await bot.getGroupList?.() || []
      if (list instanceof Map) {
        list = Array.from(list.values())
      }
      state.responseData = []
      for (const i of list) {
        if (!i.group_id || (isAll && (i.group_id === 'stdin' || isExcludedUin(i.bot_id, excludeUin)))) continue
        i.group_id = await getGroupId({ group_id: i.group_id })
        if (i.group_name) {
          i.group_memo = i.group_name
        }
        if (i.create_time) {
          i.group_create_time = i.create_time
        }
        if (i.grade) {
          i.group_level = i.grade
        }
        state.responseData.push(i)
      }
    },
    // 获取群成员信息
    get_group_member_info: async ({ group_id, user_id }) => {
      try {
        const group = await bot.pickGroup(group_id).pickMember(user_id)
        state.responseData = await group?.info || await group.info?.() || await group.getInfo?.() || await bot.getGroupMemberInfo?.(group_id, user_id)
      } catch (error) {
        logger.warn(`[ws-plugin] get_group_member_info error group_id: ${group_id} user_id: ${user_id}`)
      } finally {
        if (!state.responseData) {
          state.responseData = {
            group_id,
            user_id,
            nickname: adapter?.name || 'QQ用户',
            card: adapter?.name || 'QQ用户',
            sex: 'unknown',
            last_sent_time: 0,
            role: 'member'
          }
        }
      }
      state.responseData.group_id = await getGroupId({ group_id })
      state.responseData.user_id = await getUserId({ user_id })
      if (state.responseData.shutup_time) {
        state.responseData.shut_up_timestamp = state.responseData.shutup_time
      }
      if (!state.responseData.last_sent_time) {
        state.responseData.last_sent_time = Date.now()
      }
      if (!state.responseData.role) {
        state.responseData.role = 'member'
      }
      if (!state.responseData.card) {
        state.responseData.card = state.responseData.nickname || state.responseData.nick || 'QQ用户'
      }
      if (!state.responseData.nickname) {
        state.responseData.nickname = state.responseData.card || 'QQ用户'
      }
      if (!state.responseData.sex) {
        state.responseData.sex = 'unknown'
      }
    },
    // 获取群成员列表
    get_group_member_list: async (params) => {
      const group = await bot.pickGroup(params.group_id)
      let list = await group.getMemberMap?.() || await group.getMemberList?.() || []
      if (list instanceof Map) {
        list = Array.from(list.values())
      }
      const group_id = await getGroupId({ group_id: params.group_id })
      for (const i in list) {
        list[i].group_id = group_id
        list[i].user_id = await getUserId({ user_id: list[i].user_id })
        if (list[i].group_name) {
          list[i].group_memo = list[i].group_name
        }
        if (list[i].shutup_time) {
          list[i].shut_up_timestamp = list[i].shutup_time
        }
        if (!list[i].last_sent_time) {
          list[i].last_sent_time = Date.now()
        }
        if (!list[i].role) {
          list[i].role = 'member'
        }
        if (!list[i].sex) {
          list[i].sex = 'unknown'
        }
      }
      state.responseData = list
    },
    // 获取群荣誉信息
    // TODO get_group_honor_info
    // 获取群系统消息
    get_group_system_msg: async params => {
      let invited_requests = []
      let join_requests = []
      for (const i of (await bot.getSystemMsg?.() || [])) {
        if (i.request_type == 'group') {
          switch (i.sub_type) {
            case 'add':
              join_requests.push({
                request_id: i.seq,
                requester_uin: i.user_id,
                requester_nick: i.nickname,
                message: i.comment,
                group_id: i.group_id,
                group_name: i.group_name,
                checked: false, // 好像这个只能获取没处理的
                actor: 0
              })
              break
            case 'invite':
              invited_requests.push({
                request_id: i.seq,
                invitor_uin: i.user_id,
                invitor_nick: i.nickname,
                group_id: i.group_id,
                group_name: i.group_name,
                checked: false, // 同上
                actor: 0
              })
              break
            default:
              break
          }
        }
      }
      state.responseData = {
        invited_requests,
        join_requests
      }
    },
    // 获取精华消息列表
    get_essence_msg_list: async params => {
      state.responseData = []
      let is_end = false; let page_start = 0; let page_limit = 50
      while (!is_end && !Version.isTrss) {
        let res = await fetch(`https://qun.qq.com/cgi-bin/group_digest/digest_list?bkn=${bot.bkn}&group_code=${params.group_id}&page_start=${page_start}&page_limit=${page_limit}`, {
          headers: {
            Cookie: bot.cookies['qun.qq.com']
          }
        }).then(r => r.json())
        if (res.retcode !== 0) return
        if (res.data?.is_end === false) {
          page_start++
        } else if (res.data?.is_end === true) {
          is_end = true
        }
        for (const i of res.data.msg_list) {
          state.responseData.push({
            sender_id: i.sender_uin,
            sender_nick: i.sender_nick,
            sender_time: i.sender_time,
            operator_id: i.add_digest_uin,
            operator_nick: i.add_digest_nick,
            operator_time: i.add_digest_time,
            message_id: i.msg_random
          })
        }
      }
    },
    // 获取群 @全体成员 剩余次数
    get_group_at_all_remain: async params => {
      let ret = await bot.pickGroup(params.group_id)
      state.responseData = {
        can_at_all: ret?.is_admin || false,
        // 群内所有管理当天剩余 @全体成员 次数 不会获取捏
        remain_at_all_count_for_group: ret.getAtAllRemainder?.() || 0,
        remain_at_all_count_for_uin: ret.getAtAllRemainder?.() || 0
      }
    },

    // --------------------------------------------------------
    // 群设置
    // 群设置相关 API
    // --------------------------------------------------------

    // 设置群名
    set_group_name: async params => {
      await bot.setGroupName?.(params.group_id, params.group_name) || await bot.pickGroup(params.group_id)?.setName?.(params.group_name)
    },
    // 设置群头像
    set_group_portrait: async params => {
      await bot.setGroupPortrait?.(params.group_id, params.file) || await bot.pickGroup(params.group_id)?.setAvatar?.(params.file)
    },
    // 设置群管理员
    set_group_admin: async params => {
      await bot.setGroupAdmin?.(params.group_id, params.user_id, params.enable) || await bot.pickGroup(params.group_id)?.setAdmin?.(params.user_id, params.enable)
    },
    // 设置群名片 ( 群备注 )
    set_group_card: async params => {
      await bot.setGroupCard?.(params.group_id, params.user_id, params.card) || await bot.pickGroup(params.group_id)?.setCard?.(params.user_id, params.card)
    },
    // 设置群组专属头衔
    set_group_special_title: async params => {
      await bot.setGroupSpecialTitle?.(params.group_id, params.user_id, params.special_title, params.duration || -1) || await bot.pickGroup(params.group_id)?.setTitle?.(params.user_id, params.special_title, params.duration || -1)
    },

    // --------------------------------------------------------
    // 群操作
    // 群操作相关 API
    // --------------------------------------------------------

    // 群单人禁言
    set_group_ban: async (params) => {
      const { group_id: groupId, user_id: userId } = params
      const duration = params.duration ?? 1800
      if (groupId == null || userId == null || duration < 0) {
        throw new ApiError('缺少群号、用户 ID 或禁言时长无效', invalidParams)
      }
      const hasDirectMethod = typeof bot.setGroupBan === 'function'
      if (hasDirectMethod && (await bot.setGroupBan(groupId, userId, duration)) !== false) return
      const group = bot.pickGroup?.(groupId)
      if (typeof group?.muteMember === 'function') {
        if ((await group.muteMember(userId, duration)) !== false) return
      } else if (!hasDirectMethod) {
        throw new ApiError('当前适配器不支持群禁言', unsupportedAction)
      }
      throw new ApiError('群禁言执行失败')
    },
    // 群全员禁言
    set_group_whole_ban: async params => {
      await bot.setGroupWholeBan?.(params.group_id, params.enable) || await bot.pickGroup(params.group_id)?.muteAll?.(params.enable)
    },
    // 群匿名用户禁言 没有匿名了
    set_group_anonymous_ban: async params => {
      let flag = params.anonymous?.flag || params.anonymous_flag || params.flag
      await bot.setGroupAnonymousBan?.(params.group_id, flag, params.duration)
    },
    // 设置精华消息
    set_essence_msg: async params => {
      let msg = (await getMsg({ id: params.message_id }))
      if (msg) await bot.setEssenceMessage?.(msg.message_id) || await bot.pickGroup(params.group_id)?.addEssence?.(msg.seq, msg.rand)
    },
    // 移出精华消息
    delete_essence_msg: async params => {
      let msg = (await getMsg({ id: params.message_id }))
      if (msg) await bot.removeEssenceMessage?.(msg.message_id) || await bot.pickGroup(params.group_id)?.removeEssence?.(msg.seq, msg.rand)
    },
    // 群打卡
    send_group_sign: async params => {
      await bot.sendGroupSign?.(params.group_id) || await bot.pickGroup(params.group_id)?.sign?.()
    },
    // 群设置匿名 没有匿名了
    set_group_anonymous: async params => {
      await bot.setGroupAnonymous?.(params.group_id, params.enable)
    },
    // 发送群公告 TODO
    _send_group_notice: async params => {
      // await bot.sendGroupNotice(params.group_id, params.content)
      if (!Version.isTrss) {
        await fetch(`https://web.qun.qq.com/cgi-bin/announce/add_qun_notice?bkn=${bot.bkn}`, {
          method: 'POST',
          body: `qid=${params.group_id}&bkn=${bot.bkn}&text=${params.content}&pinned=0&type=1&settings={"is_show_edit_card":1,"tip_window_type":1,"confirm_required":1}`,
          headers: {
            Cookie: bot.cookies['qun.qq.com']
          }
        })
      }
    },
    // 获取群公告 TODO
    _get_group_notice: async params => {
      if (!Version.isTrss) {
        let res = await fetch(`https://web.qun.qq.com/cgi-bin/announce/get_t_list?bkn=${bot.bkn}&qid=${params.group_id}&ft=23&s=-1&n=20`, {
          headers: {
            Cookie: bot.cookies['qun.qq.com']
          }
        }).then(r => r.json())
        state.responseData = []
        if (res.feeds) {
          for (const i of res.feeds) {
            let item = {
              sender_id: i.u,
              publish_time: i.pubt,
              message: {
                text: i.msg.text
              },
              images: []
            }
            if (i.pics) {
              for (const pic of i.pics) {
                item.images.push({
                  height: pic.h,
                  width: pic.w,
                  id: pic.id
                })
              }
            }
            state.responseData.push(item)
          }
        }
      }
    },
    // 群组踢人
    set_group_kick: async params => {
      await bot.setGroupKick?.(params.group_id, params.user_id, params.reject_add_request || false) || await bot.pickGroup(params.group_id)?.kickMember?.(params.user_id, params.reject_add_request || false)
    },
    // 退出群组
    set_group_leave: async params => {
      await bot.setGroupLeave?.(params.group_id) || await bot.pickGroup(params.group_id)?.quit?.()
    },

    // --------------------------------------------------------
    // 文件
    // --------------------------------------------------------

    // 上传群文件

  }
}

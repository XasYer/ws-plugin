import { fields, anonymousFields, messageFields, requestFields } from '../onebotFields.js'

// OneBot 11 的公开 API 和 .handle_quick_operation。独立扩展动作沿用各自的参数定义。
const none = fields()
const send = ['message', 'auto_escape']
const member = ['group_id', 'user_id']
const requests = {
  send_private_msg: fields('user_id', ...send),
  send_group_msg: fields('group_id', ...send),
  send_msg: fields('message_type', 'user_id', 'group_id', ...send),
  delete_msg: fields('message_id'),
  get_msg: fields('message_id'),
  get_forward_msg: fields('id'),
  send_like: fields('user_id', 'times'),
  set_group_kick: fields(...member, 'reject_add_request'),
  set_group_ban: fields(...member, 'duration'),
  set_group_anonymous_ban: fields('group_id', 'anonymous', 'anonymous_flag', 'flag', 'duration'),
  set_group_whole_ban: fields('group_id', 'enable'),
  set_group_admin: fields(...member, 'enable'),
  set_group_anonymous: fields('group_id', 'enable'),
  set_group_card: fields(...member, 'card'),
  set_group_name: fields('group_id', 'group_name'),
  set_group_leave: fields('group_id', 'is_dismiss'),
  set_group_special_title: fields(...member, 'special_title', 'duration'),
  set_friend_add_request: fields('flag', 'approve', 'remark'),
  set_group_add_request: fields('flag', 'sub_type', 'type', 'approve', 'reason'),
  get_login_info: none,
  get_stranger_info: fields('user_id', 'no_cache'),
  get_friend_list: none,
  get_group_info: fields('group_id', 'no_cache'),
  get_group_list: none,
  get_group_member_info: fields(...member, 'no_cache'),
  get_group_member_list: fields('group_id'),
  get_group_honor_info: fields('group_id', 'type'),
  get_cookies: fields('domain'),
  get_csrf_token: none,
  get_credentials: fields('domain'),
  get_record: fields('file', 'out_format'),
  get_image: fields('file'),
  can_send_image: none,
  can_send_record: none,
  get_status: none,
  get_version_info: none,
  set_restart: fields('delay'),
  clean_cache: none,
  '.handle_quick_operation': fields('context', 'operation')
}

const privateReply = fields('reply', 'auto_escape')
const groupReply = fields('reply', 'auto_escape', 'at_sender', 'delete', 'kick', 'ban', 'ban_duration')
const friendApproval = fields('approve', 'remark')
const groupApproval = fields('approve', 'reason')
const eventBase = fields('time', 'self_id', 'post_type')

function quickFields (params) {
  const { context, operation } = params
  if (context.post_type === 'message') {
    params.context = messageFields(context)
    params.operation = context.message_type === 'group' ? groupReply(operation) : privateReply(operation)
  } else if (context.post_type === 'request') {
    params.context = requestFields(context)
    params.operation = context.request_type === 'group' ? groupApproval(operation) : friendApproval(operation)
  } else {
    // 通知和元事件没有快速操作，不能让额外的 delete 等字段触发消息查找。
    params.context = eventBase(context)
    params.operation = {}
  }
}

export function standardParams (action, input) {
  if (!Object.hasOwn(requests, action)) return input
  const params = requests[action](input)
  if (params.anonymous != null) params.anonymous = anonymousFields(params.anonymous)
  if (action === '.handle_quick_operation') quickFields(params)
  return params
}

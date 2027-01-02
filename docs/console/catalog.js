// 字段后的 * 仅标记必填项。未填写的可选项交给插件使用当前默认值。
const messageTarget = 'message_id* group_id user_id'
const member = 'group_id* user_id*'
const forward = 'messages*'
const catalog = [
  ['账号', 'user', [
    ['get_login_info', '获取登录信息'],
    ['get_online_clients', '获取在线客户端', 'no_cache'],
    ['set_qq_profile', '设置账号资料', 'nickname personal_note'],
    ['_set_model_show', '设置设备型号', 'model* model_show*']
  ]],
  ['消息', 'message', [
    ['send_private_msg', '发送私聊消息', 'user_id* message* auto_escape'],
    ['send_group_msg', '发送群消息', 'group_id* message* auto_escape'],
    ['send_msg', '发送消息', 'message_type group_id user_id message* auto_escape'],
    ['get_msg', '获取消息', messageTarget],
    ['delete_msg', '撤回消息', messageTarget],
    ['mark_msg_as_read', '标记消息已读', messageTarget],
    ['get_group_msg_history', '获取群历史消息', 'group_id* message_seq count'],
    ['set_reaction', '设置表情回应', 'message_id* code* is_add type group_id']
  ]],
  ['好友', 'users', [
    ['get_friend_list', '获取好友列表'],
    ['get_stranger_info', '获取陌生人信息', 'user_id* no_cache'],
    ['get_unidirectional_friend_list', '获取单向好友列表'],
    ['send_like', '发送好友赞', 'user_id* times'],
    ['delete_friend', '删除好友', 'user_id*']
  ]],
  ['群查询', 'group', [
    ['get_group_list', '获取群列表'],
    ['get_group_info', '获取群信息', 'group_id* no_cache'],
    ['get_group_member_list', '获取群成员列表', 'group_id*'],
    ['get_group_member_info', '获取群成员信息', member + ' no_cache'],
    ['get_group_system_msg', '获取群系统消息'],
    ['get_group_at_all_remain', '查询全体艾特剩余次数', 'group_id*'],
    ['get_group_honor_info', '获取群荣誉信息', 'group_id* type']
  ]],
  ['群管理', 'shield', [
    ['set_group_name', '设置群名', 'group_id* group_name*'],
    ['set_group_portrait', '设置群头像', 'group_id* file*'],
    ['set_group_admin', '设置群管理员', member + ' enable'],
    ['set_group_card', '设置群名片', member + ' card'],
    ['set_group_special_title', '设置群专属头衔', member + ' special_title duration'],
    ['set_group_ban', '群成员禁言', member + ' duration'],
    ['set_group_whole_ban', '全员禁言', 'group_id* enable'],
    ['set_group_anonymous_ban', '匿名成员禁言', 'group_id* anonymous_flag* duration'],
    ['set_essence_msg', '设置精华消息', 'message_id* group_id'],
    ['delete_essence_msg', '取消精华消息', 'message_id* group_id'],
    ['send_group_sign', '群打卡', 'group_id*'],
    ['set_group_anonymous', '设置群匿名', 'group_id* enable'],
    ['set_group_kick', '移出群成员', member + ' reject_add_request'],
    ['set_group_leave', '退出或解散群', 'group_id* is_dismiss']
  ]],
  ['公告与精华', 'megaphone', [
    ['_get_group_notice', '获取群公告', 'group_id*'],
    ['_send_group_notice', '发布群公告', 'group_id* content* image'],
    ['get_essence_msg_list', '获取精华消息列表', 'group_id*']
  ]],
  ['合并转发', 'forward', [
    ['get_forward_msg', '获取合并转发', 'id*'],
    ['send_forward_msg', '发送合并转发', 'group_id user_id ' + forward],
    ['send_group_forward_msg', '发送群合并转发', 'group_id* ' + forward],
    ['send_private_forward_msg', '发送私聊合并转发', 'user_id* ' + forward]
  ]],
  ['媒体', 'image', [
    ['get_image', '获取图片', 'file*'],
    ['get_record', '获取语音', 'file* out_format*'],
    ['can_send_image', '检查图片发送能力'],
    ['can_send_record', '检查语音发送能力']
  ]],
  ['请求审批', 'check-circle', [
    ['set_friend_add_request', '处理好友请求', 'flag* approve remark'],
    ['set_group_add_request', '处理群请求', 'flag* sub_type* approve reason']
  ]],
  ['文件', 'folder', [
    ['get_group_file_system_info', '获取群文件系统信息', 'group_id*'],
    ['get_group_root_files', '获取群根目录文件', 'group_id*'],
    ['get_group_files_by_folder', '获取文件夹内容', 'group_id* folder_id*'],
    ['get_group_file_url', '获取群文件链接', 'group_id* file_id* busid'],
    ['upload_group_file', '上传群文件', 'group_id* file* name* folder'],
    ['upload_private_file', '上传私聊文件', 'user_id* file* name'],
    ['download_file', '下载文件', 'url*'],
    ['create_group_file_folder', '创建群文件夹', 'group_id* name*'],
    ['delete_group_file', '删除群文件', 'group_id* file_id* busid'],
    ['delete_group_folder', '删除群文件夹', 'group_id* folder_id*']
  ]],
  ['频道', 'hash', [
    ['get_guild_service_profile', '获取频道身份'],
    ['get_guild_list', '获取频道列表'],
    ['get_guild_channel_list', '获取子频道列表', 'guild_id* no_cache'],
    ['send_guild_channel_msg', '发送频道消息', 'guild_id* channel_id* message* auto_escape']
  ]],
  ['系统', 'monitor', [
    ['get_status', '获取运行状态'],
    ['get_version_info', '获取版本信息'],
    ['get_cookies', '获取 Cookies', 'domain'],
    ['get_csrf_token', '获取 CSRF Token'],
    ['get_credentials', '获取凭据', 'domain'],
    ['clean_cache', '清理缓存'],
    ['.handle_quick_operation', '处理快速操作', 'context* operation*'],
    ['set_restart', '重启服务（不支持）']
  ]]
]

const fields = {
  user_id: ['用户 ID', 'id'], group_id: ['群号', 'id'], message_id: ['消息 ID', 'id'],
  message_seq: ['消息序号', 'id'], message: ['消息内容', 'area', '输入文字或 CQ 码，消息段数组请使用 JSON 模式'],
  message_type: ['消息类型', ['group', 'private']], auto_escape: ['作为纯文本发送', 'bool'],
  nickname: ['昵称'], personal_note: ['个性签名'], model: ['设备型号'], model_show: ['显示名称'],
  group_name: ['群名称'], enable: ['是否开启', 'bool'], card: ['群名片'], special_title: ['专属头衔'],
  duration: ['时长（秒）', 'integer'], count: ['消息条数', 'integer'], times: ['次数', 'integer', '1～10'],
  anonymous_flag: ['匿名标识'], is_dismiss: ['解散群', 'bool'], reject_add_request: ['拒绝再次申请', 'bool'],
  no_cache: ['忽略缓存', 'bool'], code: ['表情 ID'], is_add: ['添加回应', 'bool'], type: ['表情类型', 'integer'],
  content: ['公告内容', 'area'], image: ['图片'], id: ['转发 ID'],
  messages: ['转发节点', 'json', '[{"type":"node","data":{"id":"消息 ID"}}]'],
  file: ['文件路径或标识'], name: ['名称'], url: ['下载地址'], file_id: ['文件 ID'],
  folder_id: ['文件夹 ID'], folder: ['目标文件夹'], busid: ['业务 ID', 'integer'],
  out_format: ['输出格式', ['mp3', 'amr', 'wma', 'm4a', 'spx', 'ogg', 'wav', 'flac']],
  flag: ['请求标识'], sub_type: ['请求类型', ['add', 'invite']], approve: ['是否同意', 'bool'],
  remark: ['好友备注'], reason: ['拒绝理由'], guild_id: ['频道 ID'], channel_id: ['子频道 ID'],
  domain: ['域名'], context: ['原始事件', 'json', '粘贴完整事件 JSON'], operation: ['操作', 'json', '{"reply":"你好"}']
}

function field (action, token) {
  const key = token.replace(/\*$/, '')
  const definition = action === 'get_group_honor_info' && key === 'type'
    ? ['荣誉类型', ['all', 'talkative', 'performer', 'legend', 'strong_newbie', 'emotion']]
    : fields[key]
  const [label, type = 'text', hint] = definition
  return { key, type, label, hint, required: token.endsWith('*') }
}

export const groups = catalog.map(([title, icon, entries]) => ({
  title, icon,
  entries: entries.map(([action, title, spec]) => ({
    action, title, fields: spec ? spec.split(' ').map(token => field(action, token)) : []
  }))
}))
export const actions = new Map(groups.flatMap(group => group.entries.map(item => [item.action, item])))
export const confirmActions = new Set([
  'delete_friend', 'delete_msg', 'delete_group_file', 'delete_group_folder', 'set_group_kick',
  'set_group_leave', 'set_group_admin', 'set_group_ban', 'set_group_whole_ban', 'set_group_anonymous_ban',
  'get_credentials', 'get_cookies', 'get_csrf_token', '.handle_quick_operation', 'clean_cache',
  'set_friend_add_request', 'set_group_add_request'
])

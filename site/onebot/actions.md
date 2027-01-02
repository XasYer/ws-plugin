# API 动作索引

以下是新版 dev 注册的基础动作。能否执行取决于账号、权限和[适配器能力](./adapters.md)。`allowedActions` 使用表中的原始动作名，不需要写 `_async` 和 `_rate_limited` 后缀。

## 最小调用

通过 WebSocket 发送以下对象，或将它作为 JSON 提交到正向 HTTP 的 `POST /`。成功时响应包含相同的 `echo`。用 `GET /get_status` 时无需再提交外层对象。

```json
{
  "action": "get_status",
  "params": { "self_id": "123456789" },
  "echo": "health-check"
}
```

查询群成员时把动作改成 `get_group_member_info`，在 `params` 中增加 `group_id`、`user_id`。多账号或长 ID 请先核对[账号路由与 ID 类型](./routing.md)。查看[HTTP 状态与业务返回值](./index.md#返回值)可以区分鉴权、参数和适配器错误。

## 动作清单

<script setup>
import ActionFilter from '../.vitepress/theme/ActionFilter.vue'
</script>

<ActionFilter>

| 动作名 | 分类 | 用途 |
| --- | --- | --- |
| `get_login_info` | 账号 | 获取当前登录账号及昵称 |
| `set_qq_profile` | 账号 | 设置 QQ 个人资料 |
| `_set_model_show` | 账号 | 设置设备机型显示 |
| `get_online_clients` | 账号 | 获取其他在线客户端 |
| `get_stranger_info` | 好友 | 查询陌生人信息 |
| `get_friend_list` | 好友 | 获取好友列表 |
| `get_unidirectional_friend_list` | 好友 | 获取单向好友列表 |
| `send_like` | 好友 | 发送好友赞 |
| `delete_friend` | 好友 | 删除好友 |
| `get_group_info` | 群查询 | 查询群信息 |
| `get_group_list` | 群查询 | 获取群列表 |
| `get_group_member_info` | 群查询 | 查询成员信息 |
| `get_group_member_list` | 群查询 | 获取群成员列表 |
| `get_group_system_msg` | 群查询 | 查询群系统消息 |
| `get_group_at_all_remain` | 群查询 | 查询剩余全体艾特次数 |
| `get_group_honor_info` | 群查询 | 查询群荣誉信息 |
| `set_group_name` | 群管理 | 修改群名 |
| `set_group_portrait` | 群管理 | 设置群头像 |
| `set_group_admin` | 群管理 | 设置或取消群管理员 |
| `set_group_card` | 群管理 | 修改群名片 |
| `set_group_special_title` | 群管理 | 设置专属头衔 |
| `set_group_ban` | 群管理 | 禁言或解除成员禁言 |
| `set_group_whole_ban` | 群管理 | 切换全员禁言 |
| `set_group_anonymous_ban` | 群管理 | 禁言匿名成员 |
| `set_essence_msg` | 群管理 | 设置精华消息 |
| `delete_essence_msg` | 群管理 | 取消精华消息 |
| `send_group_sign` | 群管理 | 群签到 |
| `set_group_anonymous` | 群管理 | 切换匿名聊天 |
| `set_group_kick` | 群管理 | 移出群成员 |
| `set_group_leave` | 群管理 | 退出或解散群 |
| `_send_group_notice` | 公告与精华 | 发送群公告 |
| `_get_group_notice` | 公告与精华 | 查询群公告 |
| `get_essence_msg_list` | 公告与精华 | 获取精华消息列表 |
| `send_private_msg` | 消息 | 发送私聊消息 |
| `send_group_msg` | 消息 | 发送群消息 |
| `send_msg` | 消息 | 按会话类型发送消息 |
| `get_msg` | 消息 | 获取单条消息 |
| `delete_msg` | 消息 | 撤回消息 |
| `mark_msg_as_read` | 消息 | 标记消息已读 |
| `get_group_msg_history` | 消息 | 获取群聊天记录 |
| `set_reaction` | 消息 | 设置消息表情回应 |
| `get_forward_msg` | 转发 | 读取合并转发内容 |
| `send_forward_msg` | 转发 | 按会话发送合并转发 |
| `send_group_forward_msg` | 转发 | 发送群合并转发 |
| `send_private_forward_msg` | 转发 | 发送私聊合并转发 |
| `get_image` | 媒体 | 获取图片信息 |
| `get_record` | 媒体 | 获取语音文件 |
| `can_send_image` | 媒体 | 检查是否能发送图片 |
| `can_send_record` | 媒体 | 检查是否能发送语音 |
| `set_friend_add_request` | 审批 | 处理好友申请 |
| `set_group_add_request` | 审批 | 处理加群申请或群邀请 |
| `upload_group_file` | 文件 | 上传群文件 |
| `delete_group_file` | 文件 | 删除群文件 |
| `create_group_file_folder` | 文件 | 创建群文件夹 |
| `delete_group_folder` | 文件 | 删除群文件夹 |
| `get_group_file_system_info` | 文件 | 查询群文件系统信息 |
| `get_group_root_files` | 文件 | 列出群根目录文件 |
| `get_group_files_by_folder` | 文件 | 列出文件夹内容 |
| `get_group_file_url` | 文件 | 获取群文件下载链接 |
| `upload_private_file` | 文件 | 上传私聊文件 |
| `download_file` | 文件 | 下载文件到本机 |
| `send_guild_channel_msg` | 频道 | 发送子频道消息 |
| `get_guild_service_profile` | 频道 | 获取频道身份资料 |
| `get_guild_list` | 频道 | 获取频道列表 |
| `get_guild_channel_list` | 频道 | 获取子频道列表 |
| `get_cookies` | 系统 | 获取 Cookie，仅限可信应用 |
| `get_csrf_token` | 系统 | 获取 CSRF 令牌，仅限可信应用 |
| `get_credentials` | 系统 | 获取合并凭据，仅限可信应用 |
| `get_version_info` | 系统 | 查询插件及协议版本 |
| `get_status` | 系统 | 查询账号状态与统计 |
| `clean_cache` | 系统 | 清理缓存 |
| `.handle_quick_operation` | 系统 | 针对事件执行快速操作 |
| `set_restart` | 系统 | 远程重启不受支持，返回 100 |

</ActionFilter>

::: warning 控制接口权限
凭据、文件、群管理和审批操作只应授予可信应用。对只读调用方，建议用 `allowedActions: [get_status, get_login_info]` 明确列出所需动作。空列表表示不限制。群过滤只控制事件上报，不能限制 API 调用。
:::

[OneBot 11 公开 API](https://github.com/botuniverse/onebot-11/blob/master/api/public.md) 提供标准动作参数。插件还包含扩展动作，处理结果应以实际 `retcode` 为准。

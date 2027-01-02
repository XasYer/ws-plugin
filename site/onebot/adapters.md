# 适配器差异

- Miao/ICQQ 直接使用宿主的好友、群、消息方法。`skip_login` 需要实际账号挂载到 `Bot[账号]`。不确定归属的历史消息不能在多 Bot 模式下撤回，详见[旧消息](../storage.md#旧消息)。
- TRSS 从已登记的账号实例调用方法，避免全局代理随机选 Bot。OneBotv11 适配器可以通过其 `sendApi` 补充群公告、群文件、媒体等能力。Milky、QQBot 等适配器的消息回执、引用方式和群管理能力不同。
- QQBot 等需要被动回复的适配器依赖最近事件。快速操作和引用使用原事件的上下文，普通发送使用同账号同会话最近的事件。两类缓存各保留最多 2048 条、最长 5 分钟，平台也可能提前限制回复时长或次数。重启、账号切换、过期后不能保证继续回复。`can_send_image` 和 `can_send_record` 检查宿主消息段构造能力，实际发送还受平台限制。
- TRSS OneBotv11 的[消息段](https://github.com/botuniverse/onebot-11/blob/master/message/segment.md) 有时会被展平，插件会从原始帧恢复联系人卡片、闪照、戳一戳的子类型。已标记为文本段的 CQ 码保留为文字。
- `get_forward_msg` 提供 `message` 节点数组，同时保留旧版 `messages` 字段。`get_record` 依赖适配器语音转换，`get_image` 在非 OneBotv11 适配器下仅处理支持的 QQ 图片标识。
- `get_essence_msg_list` 按连接模式返回 `message_id`，可以用于设置或取消精华。[Milky 群聊 API](https://milky.ntqqrev.org/api/group) 的[精华消息序号](https://milky.ntqqrev.org/struct/GroupEssenceMessage) 也关联到当前 Bot 和群。旧 QQ 网页接口若未提供消息 ID 且无法用序号和随机值查到已有映射，返回 `message_id: null`。
- `get_credentials` 同时返回 `csrf_token` 和兼容字段 `token`，两者数值相同。日志与问题反馈中请移除凭据。
- 音乐分享和戳一戳会直接调用宿主方法，须单独发送，不可混入转发节点。插件读取的本地媒体和下载文件最大 50 MiB，聊天转图单张图片最大 10 MiB。允许发送消息的调用方可能通过 `file://` 使用宿主可读的文件，请严格限制调用来源。
- `set_restart` 明确返回 100。凭据、文件、媒体和群管理操作只对受信任的应用开放。`clean_cache` 不会删除持久化 ID 映射。

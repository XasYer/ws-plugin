# OneBot v11 接入

本插件把应用的调用转交给云崽已登录的 Bot。接口是否可执行取决于对应适配器、平台权限、账号在线状态和上下文。标准行为参考 [OneBot 11 通信规范](https://github.com/botuniverse/onebot-11/tree/master/communication) 和 [公开 API](https://github.com/botuniverse/onebot-11/blob/master/api/public.md)。下文列出本插件的约定与扩展。

## 严格模式与原始值

[严格模式](configuration.md#严格模式)默认开启。每条连接独立控制数值转换和字段过滤。同一个事件可以同时发送给两类客户端。下表示例假设 `tg_main` 的本地映射号为 7，`"00123"` 的映射号为 42，原始消息 `"msg-A"` 的本地消息号为 68。实际映射取决于数据库。

| 字段 | 适配器原值 | `strictMode: true` | `strictMode: false` |
| --- | --- | --- | --- |
| `self_id` | `"tg_main"` | `7` | `"tg_main"` |
| `group_id` | `"123"` | `123` | `"123"` |
| `user_id`、`sender.user_id` | `"00123"` | `42` | `"00123"` |
| `message_id` | `"msg-A"` | `68` | `"msg-A"` |
| 消息段 `reply.id` | `"msg-A"` | `"68"` | `"msg-A"` |
| 消息段 `at.qq` | `123` | `"123"` | `123` |
| 事件 `time` | `"1755555555444"` | `1755555555` | `"1755555555444"` |
| `font`、`sender.age` | `"12"` | `12` | `"12"` |
| 请求 `flag` | `47` | `"47"` | `47` |
| 消息事件 `avatar` | `"https://example.org/a.jpg"` | 省略 | `"https://example.org/a.jpg"` |
| 图片消息段 `subType` | `1` | 省略 | `1` |
| 发送回执 `seq` | `213` | 省略 | `213` |
| 掷骰子消息段 `result` | `6` | 省略 | `6` |
| 自定义消息段 | `{"type":"x","data":{"id":"003"}}` | 省略该段 | 保留整段 |

严格模式按动作、事件类型和[消息段方向](https://github.com/botuniverse/onebot-11/blob/master/message/segment.md)筛选字段。

- 标准 API 在校验前忽略多余参数。例如，向 `get_status` 传入 `duration` 不会影响调用。多 Bot 的 `self_id` 仍用于选账号，`get_msg` 和 `delete_msg` 仍会核对显式指定的会话。
- `send_private_msg`、`send_group_msg` 和 `send_msg` 的成功回执只包含 `message_id`。汇总好友列表、群列表时不附加 `bot_id`，需要区分来源时请分别指定账号查询。群荣誉中的 `avatar` 是标准字段，仍会返回。
- 发送网络图片时将地址填入 `file`。接收图片时可以包含 `url`。严格模式下发送未知消息段或仅供接收的 `forward` 会返回 1400。JSON 和 XML 消息段保留正文，去掉外层的 `resid`。请求的 `echo` 原样回传。
- 群文件、群历史消息等独立扩展动作仍可使用，保留各自的参数和分页字段。要限制可调用的动作，请设置 `allowedActions`。
- 群荣誉按查询类型返回对应列表，没有记录时为 `[]`。查询龙王时若没有当前龙王，`current_talkative` 为 `null`。群成员的 `unfriendly` 和 `card_changeable` 是布尔值。消息事件的 `sender` 字段由适配器尽力提供，私聊和群聊的字段范围不同。

### 原始模式能保留什么

需要读取平台扩展参数时，在对应连接设置 `strictMode: false` 和 `messagePostFormat: array`。数组保留自定义消息段、参数类型、引用位置以及发送者和通知的公开扩展字段。TRSS 的 OneBotv11 适配器会展平消息段，插件可从同一事件的原始帧恢复被覆盖的子类型。其他适配器的扁平消息段会放到 `type` 和 `data` 结构里。

上游提供的 `raw_message` 字符串会保留。如果连接的前缀规则裁剪了正文，插件会按裁剪后的内容重建 `raw_message`。使用 CQ 字符串格式时，参数会转为文本，嵌套对象会序列化为 JSON。

两种模式都会执行鉴权、账号范围和消息过滤。原始模式不复制云崽的连接对象、回调、循环引用和宿主凭据。上游已经删除的字段或丢失的数字精度无法还原。没有原始事件的心跳和生命周期由插件生成。

### 数值转换与消息回查

- 严格模式按[消息事件](https://github.com/botuniverse/onebot-11/blob/master/event/message.md)区分整数和字符串。消息号为有符号 32 位本地 ID。账号、用户和群号按 64 位整数字段处理，数值限定在 JavaScript 可无损表示的安全整数范围。带前导零、过长或非数字的字符串使用持久化的数字映射。超长标识应让上游使用字符串传递。`uin: all` 会跳过宿主中已经丢失精度的 `Number` 账号。
- 入群时间、最后发言时间、头衔过期时间和 `get_msg` 的时间会先转为 Unix 秒，再按 32 位整数检查。原始模式保留适配器给出的时间格式。
- [数组消息段](https://github.com/botuniverse/onebot-11/blob/master/message/array.md)中的 `reply.id`、`at.qq`、`contact.id`、`node.user_id` 等按消息段参数输出字符串，`at.qq` 的 `"all"` 保持不变。原始模式保留对应参数的原始值和类型。CQ 码、`raw_message` 和 `X-Self-ID` 请求头都属于文本。JSON 无法直接表示 `BigInt`，插件按十进制字符串发送。
- 严格模式下，如果平台未给出消息 ID，事件或成功回执的 `message_id` 为 `0`。无法确定原会话的转发引用用 `reply.id: "0"` 表示。两者都是占位值，不能用于查询、引用或撤回。平台实际给出的原始 ID `0` 仍会获得独立的正整数映射。
- 调用 `get_msg`、`delete_msg` 或引用消息时，沿用同一模式返回的 `message_id`。原始模式只在当前连接允许的账号及已记录的会话中匹配原始 ID，不会用它猜测本地表主键。同一 ID 对应多个结果时返回 1400，请补充 `self_id` 和 `group_id`，私聊则用 `user_id`。例如 `{"action":"get_msg","params":{"self_id":"tg_main","group_id":"123","message_id":"msg-A"}}`。
- 数字与字符串的消息 ID 优先精确匹配，找不到才尝试能无损往返的十进制表示，兼容 GET、表单和 CQ 码。数组回执请通过 JSON 原样传回。关闭严格模式后虚拟账号和群号绑定不参与路由。保留期限与历史记录限制见[存储说明](storage.md)。
- TRSS OneBotv11 将一次发送拆成多条消息时，查询、引用、设置或取消精华、标记已读和表情回应均使用首条消息的 ID。撤回时将整组 ID 交给适配器。表情回应使用平台的 `message_id`，与群历史分页的 `message_seq` 分开处理。
- 原始模式下 `get_group_msg_history` 接受字符串或整数类型的 `message_seq`，可直接回传带前导零的历史序号。带来源群号的临时私聊引用仍按私聊对象查找。

### 用上报的用户号艾特成员

假设某个成员的原始 ID 是 `openid_A`，严格模式上报的 `user_id` 是 `1`。应用发送 `[CQ:at,qq=1]` 或 `{"type":"at","data":{"qq":"1"}}` 时，插件会先反查用户映射，再把 `openid_A` 交给云崽。即使群成员缓存为空，也能使用唯一的映射。没有映射的普通数字号沿用原值，`qq=all` 仍表示全体成员。

- 快速回复的 `at_sender` 优先核对同一 Bot、同一群的原消息。只要记录仍在保留期内且包含发送者，改绑后回复旧消息也会艾特当时的发送者。只有显式的 `at` 消息段能指定 `qq=all`。
- 多个用户共用一个数字时，插件结合当前 Bot 和群近期出现的用户、成员和好友列表、平台与手动绑定判断。若本群只见过同号的真实数字用户，且对应的映射用户不在成员缓存中，则保留该数字号。仍有歧义时返回 `1400`，此时可以直接使用原始用户 ID。
- 关闭严格模式后，`at.qq` 按传入值发送。纯文本消息段和设置了 `auto_escape: true` 的字符串不会解析为艾特。

## 账号路由

在 `ws-config.yaml` 的 `servers` 中用 `uin` 指定允许使用的**原始账号**。正常单账号 Miao 可省略。TRSS 与 Miao 的 `skip_login` 需要指定账号、账号数组或 `all`。占位账号 88888 不参与自动发现。`all` 忽略 `stdin` 以及 `excludeUin` 中的账号，指定账号列表时只用列表本身。

- 一条正向 HTTP 或正向 WS 连接可以让多个 Bot 共用一个监听端口。同时启用 HTTP 和 WS 时，为两条连接分别设置端口。反向 HTTP、反向 WS 为每个 Bot 建立独立连接，使用各自的 `X-Self-ID`。反向连接不能通过传参切换到其他账号。
- 调用时可用 `X-Self-ID`、`self_id` 或 `params.self_id`。快速操作还会检查 `context.self_id`。同时提供多个值时请使用相同表示。正向 WS 握手也支持 `?self_id=...`，绑定后仅订阅该账号的事件。
- 严格模式支持指定原始 ID 或事件中映射后的数字 ID。两者指向不同账号，或多个 Bot 绑定同一数字时，选择有歧义的数字会失败。请使用唯一的原始 ID 或拆分连接。
- 在选定账号的好友、群和群成员缓存中恢复 ID 类型，严格模式还按对应平台反查映射。数字 QQ 号、带前导零的字符串、超长平台 ID 不应混写。JSON 中超过安全整数范围的值请始终使用字符串。
- TRSS 登录、下线时会更新连接列表，也会定期检查宿主账号变化。账号断开后已保留的数据库映射不会自动转交给其他 Bot。

未指定账号，且连接包含多个 Bot 时，使用以下选择规则。

| 请求 | 选择方式 |
| --- | --- |
| `get_friend_list`、`get_group_list`、`get_group_system_msg` | 汇总允许范围内的在线账号。需要区分来源时分别指定账号调用 |
| `get_login_info`、`get_status`、`get_version_info`、`can_send_image`、`can_send_record` | 默认使用首个可用账号。查单个账号状态应明确指定 `self_id` |
| `get_msg`、`delete_msg`、已读、表情、精华消息 | 使用消息映射记录的所属账号。指定群或私聊对象时必须与映射一致。临时私聊的来源群不作为消息所属群 |
| 好友/群申请 | 用审批缓存或宿主请求列表匹配 `flag` 与请求类型 |
| 发送、成员管理和其他单账号操作 | 用群列表、好友列表或最近会话定位。无法唯一匹配则要求明确指定账号 |

例如，两个账号都加入了同一个群，在共享端口发送时显式指定账号。`echo` 可以是数字、布尔值、字符串、对象或 `null`。

```json
{
  "action": "send_group_msg",
  "params": {
    "self_id": 123456789,
    "group_id": 12345,
    "message": [{"type": "text", "data": {"text": "收到"}}]
  },
  "echo": {"id": 1}
}
```

## HTTP 调用

[正向 HTTP](https://github.com/botuniverse/onebot-11/blob/master/communication/http.md) 支持 `GET /动作名`、`POST /动作名`。POST 可用 JSON 或 URL 编码表单，消息段数组请用 JSON。扩展路径 `POST /` 接受上面的完整对象，也兼容把参数平铺在 `action` 旁边。路径形式直接提交参数，根路径形式可以回传 `echo`。

```bash
curl -H "Authorization: Bearer replace-with-http-token" -H "X-Self-ID: 123456789" http://127.0.0.1:5700/get_status
```

[鉴权](https://github.com/botuniverse/onebot-11/blob/master/communication/authorization.md) 优先检查 `Authorization`，也可用查询参数 `access_token`。查询参数容易被访问日志记录，建议使用请求头。配置 `accessToken` 后，Bearer 和所配置的 `accessKey` 前缀都能用于正向服务。

| HTTP 状态 | 说明 |
| --- | --- |
| 200 | 请求已进入 API 层，业务结果还需检查 `status` 和 `retcode` |
| 400 | JSON 或路径格式错误、请求体不是对象 |
| 401 / 403 | 缺少凭据 / 凭据错误 |
| 404 / 405 | 未知路径或动作 / 不允许的方法 |
| 406 / 413 | 请求类型不支持 / 请求体超过 `maxPayload` |

[反向 HTTP](https://github.com/botuniverse/onebot-11/blob/master/communication/http-post.md) 按账号依次 POST JSON。启用 `secret` 后，`X-Signature` 为 `sha1=` 加上对原始正文计算的 HMAC-SHA1 十六进制摘要。接收方应在解析 JSON 前验签。配置 `accessToken` 时另发 `Authorization`。请求不跟随重定向，非 2xx、超时、队列溢出都记录警告。失败不自动重放，防止重复触发应用逻辑。

`quickOperation` 默认关闭。开启后可在成功响应中直接返回操作对象，例如 `{"reply":"收到","at_sender":false}`。空正文、204 和空对象不执行操作。消息事件可回复，群消息还可按权限撤回、踢出或禁言。请求事件可返回 `{"approve":false,"reason":"请补充申请信息"}`。快速操作通过 `.handle_quick_operation` 执行，限制该动作需要使用连接的 `allowedActions`。它是独立授权的复合操作，不能用它构造只读连接。多个操作按顺序执行，部分成功后不会回滚。

## WebSocket 与事件

[正向 WS](https://github.com/botuniverse/onebot-11/blob/master/communication/ws.md) 按路径区分角色。`/` 双向通信，`/api` 只处理调用，`/event` 只推送事件。后两者允许结尾斜线。握手时鉴权，未知路径返回 404，账号选择冲突或不在范围内返回 403。[反向 WS](https://github.com/botuniverse/onebot-11/blob/master/communication/ws-reverse.md) 使用配置地址，不自动拼接路径，握手发送 `X-Client-Role`、`X-Self-ID`，角色为 `Universal`、`API` 或 `Event`。

- 每帧传一个 JSON 对象。响应回到发起调用的同一条连接。错误帧会收到失败结果，重连后不会补发上一条连接的响应。
- 有事件能力的 WS 在连接建立时发送 `lifecycle/connect`。反向 HTTP 仅在 `reportMeta` 开启时发送 `enable`、`disable` 和心跳。`time` 是 Unix 秒，心跳 `interval` 是毫秒，详见[元事件](https://github.com/botuniverse/onebot-11/blob/master/event/meta.md)。
- [消息事件](https://github.com/botuniverse/onebot-11/blob/master/event/message.md) 的 `message` 按连接输出 CQ 字符串或消息段数组，`raw_message` 保持字符串。`message_id` 在严格模式下使用插件本地映射，关闭后使用平台原始消息 ID。文字消息要求按字面处理 CQ 码时，发送参数设置 `auto_escape: true`。
- 通知、请求、群过滤、只上报未处理消息等选项见[配置指南](configuration.md)。临时消息拦截和忽略自身默认关闭。审批缓存按原始账号、请求类型和 `flag` 隔离。
- [通知事件](https://github.com/botuniverse/onebot-11/blob/master/event/notice.md) 支持群文件上传、管理员与成员变更、群禁言、好友添加、群和好友撤回、群内戳一戳、红包运气王及群成员荣誉。严格模式下，群禁言缺少操作者时 `operator_id` 为 `0`。好友戳一戳仅发往开启该通知的原始模式连接。
- 开启 `groupUpload` 后，严格模式的文件信息仅含 `id`、`name`、`size` 和 `busid`。原始模式还会保留上游公开的文件扩展字段，可能包含文件链接，请仅连接可信应用。
- 反向 WS 异常断开后按配置重连。担心网络中断后长时间未发现断线时，可设置 `pingInterval`，例如 30 秒。对端需支持 pong 控制帧。主动关闭或重配会取消旧计时器和等待队列。已执行的宿主操作可能继续完成，客户端超时后请先检查结果再重试发送或审批。

## 返回值

| `status` | `retcode` | 含义 |
| --- | --- | --- |
| `ok` | 0 | 同步调用成功，无数据时 `data` 为 `null` |
| `async` | 1 | `_async` 或 `_rate_limited` 调用已受理。后者按 `rateLimitInterval` 限制启动间隔，最终失败记录在服务日志 |
| `failed` | 100 / 101 | 当前适配器不支持，或指定 Bot 不可用、超出范围、账号有歧义 |
| `failed` | 1400 / 1403 / 1404 | 参数或路由错误、动作未授权、未知动作 |
| `failed` | 40012010 | QQ 应用无接口访问权限。能查群信息不代表能查群成员 |
| `failed` | -1 | 操作失败、队列已满或其他执行异常 |

按 [OneBot 11 HTTP 响应](https://github.com/botuniverse/onebot-11/blob/master/communication/http.md#响应)和 [WS 调用示例](https://github.com/botuniverse/onebot-11/blob/master/communication/ws.md#api-接口)，失败时检查 `retcode`，具体原因查看云崽日志。严格模式保留 `data: null` 和请求提供的 `echo`。关闭严格模式后，`msg` 和 `wording` 还会给出简短说明。

QQBot 返回的以 4 或 5 开头的八位业务错误码会保留在 `retcode` 中。以下响应表示当前 QQ 应用没有相应的接口权限。

```json
{"status":"failed","retcode":40012010,"data":null,"echo":"members"}
```

QQBot 的 `get_group_member_list` 会请求完整分页。机器人最近见过的成员可能只是群里的一小部分，权限不足时不会用这部分名单代替完整结果。`get_group_info` 和 `get_group_member_info` 默认允许使用缓存，传入 `no_cache: true` 可要求刷新。若平台拒绝访问，请核对当前应用的接口授权，切换严格模式不会改变平台权限。

参数中的布尔值接受 `true`、`false`、`1`、`0` 及其字符串形式。整数参数拒绝小数和不安全整数。`_async` 与 `_rate_limited` 都按去除后缀的动作名校验权限。队列仅存在于内存，详细配置见[单条连接](configuration.md#单条连接)。

## 动作清单

这里列出注册表中的基础动作名，含扩展和明确返回不支持的动作。适配器未提供底层方法时，请根据返回值处理。

| 分类 | 动作 |
| --- | --- |
| 账号 | `get_login_info`、`set_qq_profile`、`_set_model_show`、`get_online_clients` |
| 好友 | `get_stranger_info`、`get_friend_list`、`get_unidirectional_friend_list`、`send_like`、`delete_friend` |
| 群查询 | `get_group_info`、`get_group_list`、`get_group_member_info`、`get_group_member_list`、`get_group_system_msg`、`get_group_at_all_remain`、`get_group_honor_info` |
| 群管理 | `set_group_name`、`set_group_portrait`、`set_group_admin`、`set_group_card`、`set_group_special_title`、`set_group_ban`、`set_group_whole_ban`、`set_group_anonymous_ban`、`set_essence_msg`、`delete_essence_msg`、`send_group_sign`、`set_group_anonymous`、`set_group_kick`、`set_group_leave` |
| 公告与精华 | `_send_group_notice`、`_get_group_notice`、`get_essence_msg_list` |
| 消息 | `send_private_msg`、`send_group_msg`、`send_msg`、`get_msg`、`delete_msg`、`mark_msg_as_read`、`get_group_msg_history`、`set_reaction` |
| 转发 | `get_forward_msg`、`send_forward_msg`、`send_group_forward_msg`、`send_private_forward_msg` |
| 媒体 | `get_image`、`get_record`、`can_send_image`、`can_send_record` |
| 审批 | `set_friend_add_request`、`set_group_add_request` |
| 文件 | `upload_group_file`、`delete_group_file`、`create_group_file_folder`、`delete_group_folder`、`get_group_file_system_info`、`get_group_root_files`、`get_group_files_by_folder`、`get_group_file_url`、`upload_private_file`、`download_file` |
| 频道 | `send_guild_channel_msg`、`get_guild_service_profile`、`get_guild_list`、`get_guild_channel_list` |
| 系统 | `get_cookies`、`get_csrf_token`、`get_credentials`、`get_version_info`、`get_status`、`clean_cache`、`.handle_quick_operation`、`set_restart` |

## 适配器边界

- Miao/ICQQ 直接使用宿主的好友、群、消息方法。`skip_login` 需要实际账号挂载到 `Bot[账号]`。不确定归属的历史消息不能在多 Bot 模式下撤回，详见[旧消息](storage.md#旧消息)。
- TRSS 从已登记的账号实例调用方法，避免全局代理随机选 Bot。OneBotv11 适配器可以通过其 `sendApi` 补充群公告、群文件、媒体等能力。Milky、QQBot 等适配器的消息回执、引用方式和群管理能力不同。
- QQBot 等需要被动回复的适配器依赖最近事件。快速操作和引用使用原事件的上下文，普通发送使用同账号同会话最近的事件。两类缓存各保留最多 2048 条、最长 5 分钟，平台也可能提前限制回复时长或次数。重启、账号切换、过期后不能保证继续回复。`can_send_image` 和 `can_send_record` 检查宿主消息段构造能力，实际发送还受平台限制。
- TRSS OneBotv11 的[消息段](https://github.com/botuniverse/onebot-11/blob/master/message/segment.md) 有时会被展平，插件会从原始帧恢复联系人卡片、闪照、戳一戳的子类型。已标记为文本段的 CQ 码保留为文字。
- `get_forward_msg` 使用 `id` 查询，返回 `message` 节点数组。原始模式还接受 `message_id`，并保留旧版 `messages` 字段。`get_record` 依赖适配器语音转换，`get_image` 在非 OneBotv11 适配器下仅处理支持的 QQ 图片标识。
- `get_essence_msg_list` 按连接模式返回 `message_id`，可以用于设置或取消精华。[Milky 群聊 API](https://milky.ntqqrev.org/api/group) 的[精华消息序号](https://milky.ntqqrev.org/struct/GroupEssenceMessage) 也关联到当前 Bot 和群。旧 QQ 网页接口若未提供消息 ID 且无法用序号和随机值查到已有映射，返回 `message_id: null`。
- `get_credentials` 返回 `cookies` 和 `csrf_token`，原始模式额外返回同值的 `token`。`get_csrf_token` 在两种模式下都使用 `token`。日志与问题反馈中请移除凭据。
- 音乐分享和戳一戳会直接调用宿主方法，须单独发送，不可混入转发节点。插件读取的本地媒体和下载文件最大 50 MiB，聊天转图单张图片最大 10 MiB。允许发送消息的调用方可能通过 `file://` 使用宿主可读的文件，请严格限制调用来源。
- `set_restart` 明确返回 100。凭据、文件、媒体和群管理操作只对受信任的应用开放。`clean_cache` 不会删除持久化 ID 映射。

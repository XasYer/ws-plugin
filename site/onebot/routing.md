# 多 Bot 路由与 ID

::: info 适用版本
严格模式、单连接覆盖和多 Bot 共享端口等功能面向新版 dev。请先[确认本机模板](../guide/start.md#确认版本)。
:::

## 账号路由

在 `ws-config.yaml` 的 `servers` 中用 `uin` 指定允许使用的**原始账号**。正常单账号 Miao 可省略。TRSS 与 Miao 的 `skip_login` 需要指定账号、账号数组或 `all`。占位账号 88888 不参与自动发现。`all` 忽略 `stdin` 以及 `excludeUin` 中的账号，指定账号列表时只用列表本身。

- 正向 HTTP、正向 WS 在同一个监听端口服务多个 Bot。反向 HTTP、反向 WS 为每个 Bot 建立独立连接，使用各自的 `X-Self-ID`。反向连接不能通过传参切换到其他账号。
- 调用时可用 `X-Self-ID`、`self_id` 或 `params.self_id`。快速操作还会检查 `context.self_id`。同时提供多个值时请使用相同表示。正向 WS 握手也支持 `?self_id=...`，绑定后仅订阅该账号的事件。
- 严格模式支持指定原始 ID 或事件中映射后的数字 ID。两者指向不同账号，或多个 Bot 绑定同一数字时，选择有歧义的数字会失败。请使用唯一的原始 ID 或拆分连接。
- 在选定账号的好友、群和群成员缓存中恢复 ID 类型，严格模式还按对应平台反查映射。数字 QQ 号、带前导零的字符串、超长平台 ID 不应混写。JSON 中超过安全整数范围的值请始终使用字符串。
- TRSS 登录、下线时会更新连接列表，也会定期检查宿主账号变化。账号断开后已保留的数据库映射不会自动转交给其他 Bot。

未指定账号，且连接包含多个 Bot 时，使用以下选择规则。

| 请求 | 选择方式 |
| --- | --- |
| `get_friend_list`、`get_group_list`、`get_group_system_msg` | 汇总允许范围内的在线账号。需要区分来源时分别指定账号调用 |
| `get_login_info`、`get_status`、`get_version_info`、`can_send_image`、`can_send_record` | 默认使用首个可用账号。查单个账号状态应明确指定 `self_id` |
| `get_msg`、`delete_msg`、已读、表情、精华消息 | 使用消息映射记录的所属账号。不在连接范围内或不属于指定群的记录不能操作 |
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

## 严格模式与原始值

[严格模式](../config/index.md#严格模式)默认开启。每条连接独立选择事件、元事件和 API 返回值的转换方式。同一个事件可以同时发送给两类客户端。下表示例假设 `tg_main` 的本地映射号为 7，`"00123"` 的映射号为 42，原始消息 `"msg-A"` 的本地消息号为 68。实际映射取决于数据库。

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

- 严格模式按[消息事件](https://github.com/botuniverse/onebot-11/blob/master/event/message.md)区分整数和字符串。消息号为有符号 32 位本地 ID。账号、用户和群号按 64 位整数字段处理，数值限定在 JavaScript 可无损表示的安全整数范围。带前导零、过长或非数字的字符串使用持久化的数字映射。超长标识应让上游使用字符串传递。`uin: all` 会跳过宿主中已经丢失精度的 `Number` 账号。
- 入群时间、最后发言时间、头衔过期时间和 `get_msg` 的时间会先转为 Unix 秒，再按 32 位整数检查。原始模式保留适配器给出的时间格式。
- [数组消息段](https://github.com/botuniverse/onebot-11/blob/master/message/array.md)中的 `reply.id`、`at.qq`、`contact.id`、`node.user_id` 等按消息段参数输出字符串，`at.qq` 的 `"all"` 保持不变。原始模式保留对应参数的原始值和类型。CQ 码、`raw_message` 和 `X-Self-ID` 请求头都属于文本。JSON 无法直接表示 `BigInt`，插件按十进制字符串发送。
- 关闭后，已支持的字段沿用适配器提供的值，包括字符串 ID、数字 ID 和多段发送产生的消息 ID 数组。事件仍按 OneBot 结构封装，继续执行过滤、鉴权与权限检查。不会把宿主对象、回调函数、私有字段整体透传。平台未提供的时间、心跳间隔等由插件生成。
- 调用 `get_msg`、`delete_msg` 或引用消息时，沿用同一模式返回的 `message_id`。原始模式只在当前连接允许的账号及已记录的会话中匹配原始 ID，不会用它猜测本地表主键。同一 ID 对应多个结果时返回 1400，请补充 `self_id` 和 `group_id`，私聊则用 `user_id`。例如 `{"action":"get_msg","params":{"self_id":"tg_main","group_id":"123","message_id":"msg-A"}}`。
- 数字与字符串的消息 ID 优先精确匹配，找不到才尝试能无损往返的十进制表示，兼容 GET、表单和 CQ 码。数组回执请通过 JSON 原样传回。关闭严格模式后虚拟账号和群号绑定不参与路由。保留期限与历史记录限制见[存储说明](../storage.md)。
- 原始模式下 `get_group_msg_history` 接受字符串或整数类型的 `message_seq`，可直接回传带前导零的历史序号。带来源群号的临时私聊引用仍按私聊对象查找。

# 连接参数与示例

按连接类型选择需要的参数。也可以用[生成器](../guide/connections.md)创建一条最小配置。

::: info 适用版本
严格模式、单连接覆盖和多 Bot 共享端口等功能面向新版 dev。请先[确认本机模板](../guide/start.md#确认版本)。
:::

## 四种连接示例

以下示例覆盖四种连接。复制需要的条目，替换端口、路径、Bot 账号、群号和密钥。多个应用接收同一来源的事件时，应确认它们不会重复回复。以 `#` 开头的前缀、带前导零的值和超过 JavaScript 安全整数范围的 ID 都要加引号。

```yaml
strictMode: true
heartbeatInterval: 5
messagePostFormat: 2
messageRetentionDays: 7
ignoreOnlyReplyAt: false
onlyReplyAt:
  enable: false
  prefix: []

servers:
  - name: assistant
    type: 1
    address: "ws://127.0.0.1:8080/onebot/v11/ws"
    uin: all
    excludeUin: ["90000001"]
    role: Universal
    accessKey: Bearer
    accessToken: "replace-with-app-token"
    reconnectInterval: 5
    maxReconnectAttempts: 0
    yesGroup: ["12345", "tg_example"]
    ignoreSelf: true
    # 这六项只影响 assistant，其他连接仍按各自的设置上报
    strictMode: true
    messagePostFormat: array
    heartbeatInterval: 15
    messageRetentionDays: 3
    ignoreOnlyReplyAt: true
    onlyReplyAt:
      enable: true
      prefix: ["/", "助手"]

  - name: shared
    type: 2
    address: "127.0.0.1:6700"
    uin: ["123456789", "tg_main"]
    accessKey: Bearer
    accessToken: "replace-with-ws-token"
    messagePostFormat: string
    noGroup: ["12345"]
    maxPayload: 4194304
    maxBufferedBytes: 8388608

  - name: status
    type: 3
    address: "127.0.0.1:5700"
    uin: all
    accessKey: Bearer
    accessToken: "replace-with-http-token"
    allowedActions: [get_status, get_login_info, get_version_info]

  - name: event-sink
    type: 4
    strictMode: false
    address: "http://127.0.0.1:5701/onebot/event"
    uin: "123456789"
    secret: "replace-with-signing-secret"
    quickOperation: false
    reportMeta: false
    requestTimeout: 15
    maxPending: 128
```

## 单条连接

| 字段 | 默认或范围 | 说明 |
| --- | --- | --- |
| `name` | 必填且唯一 | 用于管理命令、日志和前缀匹配。首尾不能有空白 |
| `type` | 1 至 4 | 对应上面的四种传输模式 |
| `address` | 启用时必填 | 正向填 `host:port` 或 `[::1]:port`，端口 0 表示由操作系统分配。反向 WS 填 `ws://` 或 `wss://`，反向 HTTP 填 `http://` 或 `https://`。路径由应用端决定 |
| `uin` | 原始 Bot 账号 | 可以是单值、非空数组或 `all`。正常登录的单账号 Miao 可以省略。TRSS 和 Miao 的 `skip_login` 请明确指定 |
| `excludeUin` | `[]` | 仅 `all` 模式生效，支持单个账号和数组。`all` 默认排除 `stdin`，需要接入时单独指定 |
| `closed` | `false` | 保留配置并停用。兼容旧键 `close`，两个键并存时 `closed` 优先 |
| `accessToken` | 空 | 空值不启用鉴权。反向时放进请求头，使用可打印 ASCII 字符 |
| `accessKey` | `Token` | 兼容旧配置的前缀。新接入建议填 `Bearer`。正向服务同时接受 Bearer 和已配置前缀 |
| `allowedActions` | `[]` | 省略或空数组允许全部已注册接口。非空时只允许列出的原始 API 名称，`_async` 和 `_rate_limited` 共用这份限制 |
| `yesGroup`、`noGroup` | `[]` | 对有群号的消息、通知和请求生效。填原始群号，黑名单优先。全局白名单仍然有效 |
| `ignoreSelf` | `false` | 本连接忽略 Bot 自己发送的消息。全局开关也可开启 |
| `role` | `Universal` | 反向 WS 可选 `Universal`、`API`、`Event`。正向 WS 由客户端访问路径决定 |
| `pingInterval` | `0` | WS 控制帧探活间隔，0 至 86400 秒，0 关闭。下次发送 ping 前仍未收到 pong 时断开该对端，反向 WS 进入正常重连流程。独立于 OneBot 心跳，也适用于仅 API 的连接 |
| `reconnectInterval` | `5` | 反向 WS 断线后重连间隔，1 至 86400 秒 |
| `maxReconnectAttempts` | `0` | 反向 WS 重试次数，0 不限。首次连接不计入，成功后重置，主动停止会取消后续重连 |
| `secret` | 空 | 反向 HTTP 的签名密钥。与 `accessToken` 独立 |
| `quickOperation` | `false` | 反向 HTTP 是否执行成功响应中的快速操作。只对信任的接收方启用，若已设置 API 白名单还需允许 `.handle_quick_operation` |
| `reportMeta` | `false` | 反向 HTTP 上报启用、停用和心跳事件。进程异常退出时无法保证停用事件送达 |
| `requestTimeout` | `15` | 1 至 86400 秒。用于反向 HTTP 请求、反向 WS 握手、正向请求接收和启动等待。宿主已在执行的操作无法强制取消 |
| `maxHeaderSize` | `8192` | 正向 HTTP 和 WS 握手的请求头字节上限，1024 至 1048576 |
| `maxPayload` | `52428800` | HTTP 请求正文和 WS 入站消息字节上限。快速操作的响应另有 1 MiB 上限 |
| `maxBufferedBytes` | `8388608` | WS 发送前检查已有积压，超过上限断开慢客户端 |
| `maxPending` | `128` | 每条连接最多 1 至 100000 个排队或执行中的 API 调用。反向 HTTP 独立限制等待发送的事件数，满时跳过新事件并记录警告 |
| `rateLimitInterval` | `500` | 限速调用的启动间隔，0 至 3600000 毫秒 |

**权限边界**　群过滤只约束上报。调用方在所选 Bot 的权限范围内仍可使用已开放的 API。需要隔离不同调用方时，用不同端口、令牌、`uin` 和 `allowedActions`。`.handle_quick_operation` 可以触发发送、撤回、禁言、踢人和审批，不能把它当作只读操作。媒体、文件和凭据接口也只适合受信任的应用。

# HTTP 与 WebSocket

本插件把应用的调用转交给云崽已登录的 Bot。接口是否可执行取决于对应适配器、平台权限、账号在线状态和上下文。标准行为参考 [OneBot 11 通信规范](https://github.com/botuniverse/onebot-11/tree/master/communication) 和 [公开 API](https://github.com/botuniverse/onebot-11/blob/master/api/public.md)。下文列出本插件的约定与扩展。


::: info 适用版本
严格模式、单连接覆盖和多 Bot 共享端口等功能面向新版 dev。请先[确认本机模板](../guide/start.md#确认版本)。
:::

## HTTP 调用

[正向 HTTP](https://github.com/botuniverse/onebot-11/blob/master/communication/http.md) 支持 `GET /动作名`、`POST /动作名`。POST 可用 JSON 或 URL 编码表单，消息段数组请用 JSON。扩展路径 `POST /` 接受[包含 action 的完整对象](./routing.md#账号路由)，也兼容把参数平铺在 `action` 旁边。路径形式直接提交参数，根路径形式可以回传 `echo`。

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
- 通知、请求、群过滤、只上报未处理消息等选项见[配置指南](../config/index.md)。临时消息拦截和忽略自身默认关闭。审批缓存按原始账号、请求类型和 `flag` 隔离。
- [通知事件](https://github.com/botuniverse/onebot-11/blob/master/event/notice.md) 支持群文件上传、管理员与成员变更、群禁言、好友添加、群和好友撤回、戳一戳、红包运气王及群成员荣誉。需要上游适配器发出相应事件。文件通知仅提取标识、名称、大小和 `busid`，不透传下载地址。
- 反向 WS 异常断开后按配置重连。担心网络中断后长时间未发现断线时，可设置 `pingInterval`，例如 30 秒。对端需支持 pong 控制帧。主动关闭或重配会取消旧计时器和等待队列。已执行的宿主操作可能继续完成，客户端超时后请先检查结果再重试发送或审批。

## 返回值

| `status` | `retcode` | 含义 |
| --- | --- | --- |
| `ok` | 0 | 同步调用成功，无数据时 `data` 为 `null` |
| `async` | 1 | `_async` 或 `_rate_limited` 调用已受理。后者按 `rateLimitInterval` 限制启动间隔，最终失败记录在服务日志 |
| `failed` | 100 / 101 | 当前适配器不支持，或指定 Bot 不可用、超出范围、账号有歧义 |
| `failed` | 1400 / 1403 / 1404 | 参数或路由错误、动作未授权、未知动作 |
| `failed` | -1 | 操作失败、队列已满或其他执行异常 |

参数中的布尔值接受 `true`、`false`、`1`、`0` 及其字符串形式。整数参数拒绝小数和不安全整数。`_async` 与 `_rate_limited` 都按去除后缀的动作名校验权限。队列仅存在于内存，详细配置见[单条连接](../config/servers.md#单条连接)。

## 更多参考

- [HTTP 与 WebSocket 本机联调](../guide/verify.md)
- [账号路由与 ID 转换](./routing.md)
- [API 动作索引](./actions.md)
- [适配器差异](./adapters.md)

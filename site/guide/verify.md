# HTTP 与 WebSocket 联调

用同一个 `get_login_info` 动作分别检查 HTTP 响应、WebSocket 连接事件和多 Bot 账号选择。只查询登录信息，全程无需发送聊天消息。请先[确认使用新版 dev](./start.md#确认版本)，旧版可能没有共享端口和动作白名单。

也可以用[API 调试台](./console.md)直接选择账号、发送请求和查看事件。下方正向 WS 示例可在调试台的「正向 WS 直连」中使用。

## 准备两个本机端口

只在云崽所在机器上执行。以下配置适合两个账号已经在线的 TRSS-Yunzai。单账号 Miao-Yunzai 将两处 `uin` 改为同一个原始账号，例如 `uin: "123456789"`。

```yaml
servers:
  - name: inspect-http
    type: 3
    address: "127.0.0.1:5700"
    uin: ["123456789", "987654321"]
    strictMode: true
    accessKey: Bearer
    accessToken: "replace-with-check-token"
    allowedActions: [get_login_info, get_status]
    closed: false

  - name: inspect-ws
    type: 2
    address: "127.0.0.1:6700"
    uin: ["123456789", "987654321"]
    strictMode: true
    accessKey: Bearer
    accessToken: "replace-with-check-token"
    allowedActions: [get_login_info, get_status]
    closed: false
```

1. 在 `config/config/ws-config.yaml` 中填入实际账号，并将两处占位令牌换为本次联调专用的随机值。已有 `servers` 时只追加两个条目。若前面的快速开始已占用端口，请先停用对应示例，或同时修改下方代码和这里的端口。
2. 保存后检查 `#ws状态` 和控制台，确认两个端口都已监听。下面用 `123456789` 查询第一个 Bot，请替换为你填写的账号。
3. 进入 **ws-plugin 插件目录**，在临时终端逐行执行以下命令。按提示输入令牌，再启动 Node.js 交互终端。下方两段 JavaScript 可在同一个交互终端中分别运行。WebSocket 使用插件已安装的 `ws` 依赖。

::: code-group

```bash [Bash]
read -rs -p '联调令牌 ' WS_PLUGIN_TOKEN
export WS_PLUGIN_TOKEN
node
```

```powershell [PowerShell]
$token = Read-Host '联调令牌' -AsSecureString
$env:WS_PLUGIN_TOKEN = [System.Net.NetworkCredential]::new('', $token).Password
node
```

:::

::: tip 在哪一侧执行
在云崽所在的主机或容器中打开终端。下面的代码访问 `127.0.0.1`，文档网页本身不会替你访问这些端口。令牌不要放入 URL、截图或问题反馈。
:::

## 用 HTTP 指定账号

向 `POST /` 发送包含动作名的完整对象。在请求头的 `X-Self-ID` 中指定 Bot。响应的 `echo` 用来和本次调用配对。

```js
(async () => {
  const token = process.env.WS_PLUGIN_TOKEN
  if (!token) throw new Error('请先设置 WS_PLUGIN_TOKEN')
  const response = await fetch('http://127.0.0.1:5700/', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + token,
      'X-Self-ID': '123456789'
    },
    body: JSON.stringify({ action: 'get_login_info', params: {}, echo: 'check-http' }),
    signal: AbortSignal.timeout(5000)
  })
  console.log(response.status, await response.text())
})().catch(error => console.error(error.message))
```

预期 HTTP 状态为 `200`，正文结构如下。实际昵称由宿主提供。

```json
{
  "status": "ok",
  "retcode": 0,
  "data": { "user_id": 123456789, "nickname": "示例账号" },
  "echo": "check-http"
}
```

将请求头换成第二个在线账号再运行一次。若两个账号都采用数字 QQ 号，返回的 `data.user_id` 应随之改变。非数字账号在严格模式下会返回本地映射号，详见[原始 ID 与映射 ID](../onebot/routing.md#严格模式与原始值)。

## 用 WebSocket 订阅同一账号

连接 `/` 时，插件可在同一个连接上传递事件和调用结果。按 `post_type` 识别元事件，按 `echo` 识别本次响应。示例不会打印聊天内容，收到对应结果后会主动断开。

```js
(() => {
  const token = process.env.WS_PLUGIN_TOKEN
  if (!token) return console.error('请先设置 WS_PLUGIN_TOKEN')
  const WS = require('ws')
  const socket = new WS('ws://127.0.0.1:6700/', {
    headers: { Authorization: 'Bearer ' + token, 'X-Self-ID': '123456789' },
    handshakeTimeout: 5000
  })
  const timer = setTimeout(() => {
    console.error('等待调用结果超时')
    socket.terminate()
  }, 10000)
  socket.once('close', () => clearTimeout(timer))
  socket.once('error', error => console.error(error.message))
  socket.once('open', () => {
    socket.send(JSON.stringify({ action: 'get_login_info', params: {}, echo: 'check-ws' }))
  })
  socket.on('message', raw => {
    const data = JSON.parse(raw.toString())
    if (data.post_type === 'meta_event' && data.meta_event_type === 'lifecycle') {
      console.log('连接事件', data.sub_type, data.self_id)
    }
    if (data.echo === 'check-ws') {
      console.log('调用结果', data)
      socket.close()
    }
  })
})()
```

正常情况下，先看到 `连接事件 connect 123456789`，随后看到 `echo` 为 `check-ws` 的查询结果。相同严格模式下，连接事件的 `self_id`、HTTP 和 WS 返回的 `data.user_id` 应一致。换账号时要重新握手。

## 根据现象排查

| 现象 | 检查项 |
| --- | --- |
| 没有监听或连接被拒绝 | 在云崽所在环境核对端口、`closed` 和重复名称。正向 HTTP 与正向 WS 不共用监听端口。 |
| HTTP 401 或 403 | 核对令牌、鉴权前缀、环境变量是否在启动 Node 之前设置。 |
| WS 握手 403 | 除了鉴权，还要核对 Bot 是否在线、是否在 `uin` 范围内、是否同时传了冲突的 `self_id`。 |
| HTTP 成功但 `retcode` 非零 | 检查动作白名单、选择的账号和[业务返回值](../onebot/index.md#返回值)。 |
| WS 只有结果或只有事件 | 检查路径。`/api` 只调用，`/event` 只订阅，两项都需要时使用 `/`。 |
| 两次查询指向同一个账号 | 检查第二次请求是否真的换了 `X-Self-ID`，以及代理有没有转发请求头。不要单凭昵称判断。 |

验证完成后在 Node 交互终端输入 `.exit` 退出，关闭临时终端，停用两条联调连接并移除临时令牌。接入实际应用时按需要选择[连接方向与动作权限](../config/servers.md)。

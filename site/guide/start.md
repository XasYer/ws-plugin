# 快速开始

ws-plugin 把云崽中已登录的账号接入 OneBot v11 应用。应用可以订阅消息和通知，也能请求云崽发消息或查询群资料。你只需要选好连接方向，双方不必各装一份插件。

## 确认版本

本指南面向 **dev 分支**，适用于 Miao-Yunzai 和 TRSS-Yunzai。先看插件目录下的 `config/default_config/ws-config.yaml`，再选用示例。

| 你看到的模板 | 应该怎么做 |
| --- | --- |
| 包含 `strictMode` 和 `messageRetentionDays` | 支持新版配置、每条连接独立设置及下文介绍的多 Bot 路由。 |
| 包含 `connectionTypeVersion: 2` | 保留这个已有的顶层字段。使用本页基础配置，不要直接覆盖整份文件。严格模式开关、消息保留策略和部分扩展 API 需要新版。 |
| HTTP 对应类型 5、6，或配置含 `wsPort` | 属于更早的连接格式。先[备份数据](../storage.md#升级与回滚)，再按所用分支的模板迁移。不要直接套用下方的 HTTP 编号。 |

::: tip 先核对插件，再核对文档
本网站也收录了 dev 开发中的功能。如果安装包里没有对应的选项或接口，请按本机模板和实际返回结果操作。[查看 dev 代码](https://github.com/XasYer/ws-plugin/tree/dev)
:::

## 安装插件

准备好能正常登录的云崽、Git 和 pnpm。新版运行环境使用 Node.js 20.19 或更高版本，复用宿主的 Sequelize 6 和兼容 `sqlite3` 的驱动。进入**云崽根目录**执行以下命令。

```bash
git clone --depth=1 --branch dev https://github.com/XasYer/ws-plugin.git ./plugins/ws-plugin
pnpm install --filter ws-plugin
```

重启云崽，确认插件载入成功，并生成 `plugins/ws-plugin/config/config/`。如果插件已安装，请先[备份并升级](../storage.md#升级与回滚)，跳过克隆步骤。`docs` 分支只放文档站，运行插件请使用 `dev`。

## 选一种连接

| 你的应用怎么工作 | 选择 | 谁发起连接 |
| --- | --- | --- |
| 应用已经提供 WebSocket 地址，例如 NoneBot2 | 1 · 反向 WebSocket | 云崽连接应用 |
| 应用需要连接云崽，接收事件并调用 API | 2 · 正向 WebSocket | 应用连接云崽 |
| 只想用 curl 或脚本查询、调用 API | 3 · 正向 HTTP | 应用请求云崽 |
| 已有能接收 POST 的服务 | 4 · 反向 HTTP | 云崽向应用上报 |

正向和反向都从云崽的角度判断。要用 HTTP 同时收事件和调用接口，请分别配置 3 和 4，使用不同的地址。也可打开[连接配置生成器](./connections.md)选择对应模式。

## 跑通第一次调用

在同一台机器上，最简单的检查方式是先开一个只监听本机的正向 HTTP 端口。

1. 打开 `plugins/ws-plugin/config/config/ws-config.yaml`。
2. 新版初次生成的文件里，把 `servers: []` 换成下面的片段。如果已有 `servers:` 和若干条目（包括 `closed: true` 的示例），只追加从 `  - name` 开始的内容，与已有条目对齐。整个文件只保留一个 `servers`，每个 `name` 都要唯一。
3. 将账号改成真实 Bot 的原始账号，把示例令牌换成私有随机值。多个应用使用不同令牌。保存后查看控制台或发送 `#ws状态`。

```yaml
servers:
  - name: check-http
    type: 3
    address: "127.0.0.1:5700"
    uin: "123456789"
    accessKey: Bearer
    accessToken: "replace-with-your-token"
    allowedActions: [get_status, get_login_info]
    closed: false
```

`allowedActions` 只在支持该选项的新版中限制动作。无论版本，首次验证都请使用本机回环地址，避免向公网暴露管理接口。

::: code-group

```bash [macOS / Linux]
curl -H "Authorization: Bearer replace-with-your-token" http://127.0.0.1:5700/get_status
```

```powershell [Windows PowerShell]
$headers = @{ Authorization = 'Bearer replace-with-your-token' }
Invoke-RestMethod -Uri 'http://127.0.0.1:5700/get_status' -Headers $headers
```

:::

请求时使用刚配置的令牌。成功返回时检查 `status` 为 `ok`、`retcode` 为 `0`。把路径换成 `/get_login_info` 可进一步检查选中的账号。端口无法访问或出现 401、403 时，按[常见问题](./faq.md)逐项排查。

## 接收第一条消息

以已启动的 OneBot v11 应用为例。先在应用端确认反向 WebSocket 的监听端口、路径和鉴权前缀。将以下条目追加到原有 `servers` 下。

```yaml
  - name: app-events
    type: 1
    address: "ws://127.0.0.1:8080/onebot/v11/ws"
    uin: "123456789"
    accessKey: Bearer
    accessToken: "replace-with-app-token"
    closed: false
```

看到应用端收到连接事件后，从另一个账号向 Bot 发送一条普通私聊。在应用的事件日志里核对 `self_id`、`message_type` 和 `raw_message`。群聊还会受到云崽仅艾特、群黑白名单和插件前缀的影响。

## 接下来

- [本机联调 HTTP 和 WebSocket](./verify.md)　核对登录账号、握手和调用结果，全程只发查询请求。
- [同时连接多个 Bot](../onebot/routing.md)　确认共享端口、账号选择和消息所属会话。
- [覆盖单条连接的配置](../config/index.md#每条连接如何继承)　分别控制心跳、上报格式和严格模式。
- [按名称查找 API](../onebot/actions.md)　从 `get_status`、`get_msg` 等常用操作开始。

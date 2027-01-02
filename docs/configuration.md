# 配置指南

使用云崽插件目录下的 `config/config/`。修改 `config/default_config/` 会影响以后新建的配置，日常使用请编辑前者。配置可用文本编辑器、锅巴或主人命令维护。

| 文件 | 用途 |
| --- | --- |
| [ws-config.yaml](../config/default_config/ws-config.yaml) | 连接、严格模式、心跳、前缀、事件格式、消息 ID 保留天数 |
| [msg-config.yaml](../config/default_config/msg-config.yaml) | 全局过滤、主人通知、转图片 |
| [notice-config.yaml](../config/default_config/notice-config.yaml) | 群和好友通知 |
| [request-config.yaml](../config/default_config/request-config.yaml) | 好友申请、加群申请和邀请 |

## 每条连接如何继承

打开 `config/config/ws-config.yaml`。顶层设默认值，连接中只写想改的项。初次安装时列表是 `servers: []`，删去 `[]`，再选中下方一个示例块，去掉每行最前面的 `#` 和紧跟的一个空格，保留其余缩进和行尾说明。确认地址、账号和令牌后把 `closed` 改成 `false`。已有列表直接追加 `- name: ...`，保留一个 `servers` 即可。

下面两个应用连接同一个 Bot。`chat` 使用全局 5 秒心跳，收到 `/你好` 时上报“你好”。`archive` 关闭心跳，保留原始 ID 和完整消息。示例假设云崽允许这条消息通过。

```yaml
heartbeatInterval: 5
strictMode: true
onlyReplyAt:
  enable: true
  prefix: ["/"]

servers:
  - name: chat
    type: 1
    address: "ws://127.0.0.1:8080/ws"
    uin: "123456789"

  - name: archive
    type: 2
    address: "127.0.0.1:6700"
    uin: "123456789"
    accessToken: "replace-with-your-token"
    heartbeatInterval: 0
    strictMode: false
    onlyReplyAt:
      enable: false
```

- **省略即继承**。删除 `archive` 下的 `heartbeatInterval` 就会恢复 5 秒心跳。`0`、`false`、`[]` 有各自的含义。修改全局值只影响继承该项的连接。
- **开关和前缀分别继承**。只写 `onlyReplyAt.prefix` 时仍会沿用上层的开关。`prefix: []` 会清空继承的前缀，开关开启时只接受 @Bot。两个连接的裁剪都从同一条原始消息开始。
- **旧配置继续可用**。依次采用 `servers[].onlyReplyAt` 的对应字段、顶层 `onlyReplyAt.连接名` 的旧独立规则、全局规则。旧独立规则缺少前缀时按空列表处理。连接名按 YAML 中的 `name` 匹配，TRSS 展开的账号后缀不参与匹配。旧格式的保留键 `enable`、`prefix` 也可以作为新格式的连接名。
- **适用范围**。所有连接都能写下面六项。仅调用 API 的端口不主动上报消息和心跳。反向 HTTP 还需 `reportMeta: true` 才会发送心跳。拆分上报端口和 API 端口时，建议让同一应用的两条连接保持相同的严格模式和映射保留天数。

## 四种连接示例

以下示例覆盖四种连接。复制需要的条目，替换端口、路径、Bot 账号、群号和密钥。多个应用接收同一来源的事件时，应确认它们不会重复回复。以 `#` 开头的前缀、带前导零的值和超过 JavaScript 安全整数范围的 ID 都要加引号。

```yaml
strictMode: true
heartbeatInterval: 5
messagePostFormat: 2
messageRetentionDays: 0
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
    messageRetentionDays: 7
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

## 严格模式

`strictMode` 控制数值转换和字段过滤。开启后，标准 API 的请求、返回值、事件和消息段只保留 OneBot v11 为相应场景定义的字段。关闭后，上报保留平台原值、公开的扩展字段和自定义消息段。要保留参数的原始类型，配合 `messagePostFormat: array` 使用。

四种传输都支持。全局默认开启，旧文件缺少该项时同样开启。上例只有 `event-sink` 使用原始模式。YAML 请使用布尔值 `true` 和 `false`，带引号的字符串、`0`、`1` 或空值都会被拒绝。

| 顶层 `strictMode` | 连接省略该字段 | 连接填 `true` | 连接填 `false` |
| --- | --- | --- | --- |
| 省略或 `true` | 严格模式 | 严格模式 | 原始值 |
| `false` | 原始值 | 严格模式 | 原始值 |

- 在锅巴设置全局开关，每个连接单独选择“继承全局”“开启”或“关闭”。直接编辑 YAML 时删除连接上的 `strictMode` 即可恢复继承。
- 主人发送 `#ws设置严格模式 关闭` 切换全局，发送 `#ws设置严格模式 assistant 开启` 只改 `assistant`，发送 `#ws设置严格模式 assistant 继承` 清除该连接的覆盖值。`#ws设置全部` 不改变严格模式。
- 单独修改全局开关时，只有实际模式改变的连接会重建。客户端应等待重连后再发起操作，避免把切换前的消息 ID 用于新模式。正在执行的宿主操作仍有可能完成。
- `uin`、`excludeUin`、群过滤名单始终填写原始 ID。`messagePostFormat` 独立控制消息格式。需要保留消息段参数类型时，用 `array` 或 `2`。应用使用不同端口收事件、发请求时，两个端口应设为相同模式。详见[字段对照与消息回查](onebot.md#严格模式与原始值)。

## 全局默认值与连接覆盖

连接类型直接写 `1` 至 `4`，无需填写版本号。旧文件中的版本号只用于迁移，校验通过后移除。旧版 `5`、`6` 分别转换为正向和反向 HTTP。版本 2 的 `3`、`4` 继续表示 HTTP。版本 0、1 的 `3`、`4` 对应已停用的 GsCore 和 Red，迁移为 `legacy-3`、`legacy-4` 并关闭。未知版本会保留原文件并提示错误。

没有版本号的老文件会结合旧配置项、连接类型和地址判断。旧 Red 和省略协议的反向 HTTP 都可能只填 `主机:端口`。无法区分时会按旧 Red 停用。反向 HTTP 请写完整的 `http://` 或 `https://` 地址。

| 字段 | 默认值 | 行为 |
| --- | --- | --- |
| `strictMode` | `true` | 开启时按 v11 转换数值并过滤扩展字段，关闭时保留平台原值、扩展字段和自定义消息段 |
| `heartbeatInterval` | `5` | 0 至 86400 秒，0 关闭。心跳事件的 `interval` 使用毫秒。修改只重置心跳计时器 |
| `messagePostFormat` | `2` | `1` 或 `string` 输出 CQ 字符串，`2` 或 `array` 输出消息段数组。`raw_message` 始终为字符串 |
| `messageRetentionDays` | `7` | 0 永久保留，1 至 36500 按最后更新时间限制本连接的消息回查。实测每条映射约占 170～460 字节磁盘，10 万条约 17～46 MB。共享数据按 Bot 的最长需求清理，详见[容量估算](storage.md#消息映射占多少空间) |
| `ignoreOnlyReplyAt` | `false` | 常规上报时允许跳过宿主的仅 @ 限制。匹配到宿主别名时仍会去掉一次别名 |
| `onlyReplyAt.enable` | `false` | 要求消息 @ 当前 Bot 或以指定前缀开头。这里也会影响私聊 |
| `onlyReplyAt.prefix` | `[]` | 字符串或非空字符串数组。按配置顺序匹配第一段文字，精确移除一次，空列表只接受 @ |

### 主人命令和锅巴

主人私聊发送 `#ws查看连接` 可查看合并后的值。下表的 `assistant` 替换成实际连接名。省略连接名修改全局值，保留连接名并把最后的值换成 `继承` 可以删除这一项覆盖。

| 命令 | 效果 |
| --- | --- |
| `#ws设置严格模式 assistant 关闭` | 保留平台原值 |
| `#ws设置心跳 assistant 0` | 关闭 OneBot 心跳 |
| `#ws设置上报 assistant 1` | 上报 CQ 码字符串 |
| `#ws设置保留天数 assistant 7` | 本连接只回查最近 7 天更新的消息映射 |
| `#ws设置忽略艾特 assistant 开启` | 跳过云崽的仅艾特限制 |
| `#ws设置仅艾特 assistant 开启` | 启用插件的艾特或前缀判断 |
| `#ws设置前缀 assistant /,助手` | 使用两个前缀，用 `清空` 表示仅允许艾特，用 `继承` 恢复上层前缀 |

含空格或逗号的前缀请用 YAML 或锅巴填写。锅巴的连接子表单中，心跳和保留天数留空即继承，填写 0 有单独含义。前缀来源选择“本连接指定”并清空标签可保存 `prefix: []`。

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

## 消息过滤和通知

`msg-config.yaml` 的过滤条件与云崽自身黑白名单同时生效。`yesGroup` 非空时要求群号出现在名单中，`noGroup` 命中时一律跳过。私聊通常没有群号，来自群临时会话的私聊可另开 `tempMsgReport`。

| 字段 | 默认值 | 用途 |
| --- | --- | --- |
| `noMsgStart` | `[]` | 首段文字以其中任一字符串开头时跳过 |
| `noMsgInclude` | `[]` | 任一文本段含有其中任一字符串时跳过 |
| `yesGroup`、`noGroup` | `[]` | 全局群白名单和黑名单，使用原始群号 |
| `ignoreSelf` | `false` | 丢弃发送人和当前 Bot 账号相同的消息 |
| `tempMsgReport` | `false` | **设为 true 才拦截** `private/group` 临时消息，拦截时不保存被动回复上下文 |
| `muteStop` | `false` | 宿主提供禁言状态时，跳过被禁言或全体禁言群的事件 |
| `reportUnhandledOnly` | `false` | 开启后通过优先级 999999 的云崽消息规则上报。若之前的规则消费了消息，就不会到达本插件。更晚的规则、返回 false 的规则或独立事件监听器仍可处理同一消息 |
| `disconnectToMaster`、`reconnectToMaster`、`firstconnectToMaster` | `false` | 反向 WS 的断线、重连成功和初次连接结果通知 |
| `howToMaster` | `1` | 从 1 开始选择主人，0 向全部主人发送。TRSS 使用当前 Bot 所属的主人列表 |
| `renderScale` | `100` | 渲染比例，50 至 200，单位为百分比 |
| `toImgID` | `0` | 0 隐藏，1 显示编号，2 同时显示查看提示。仅缓存可重发、大小不超过 512 KiB 的文本或图片，限同 Bot 同会话，最多 128 条、10 分钟 |
| `toImgNoTitle` | `0` | 0 显示发送者昵称，1 隐藏 |

默认直接监听云崽消息。开启 `reportUnhandledOnly` 后，云崽可能先按黑白名单、仅 @、插件开关等过滤消息，`ignoreOnlyReplyAt` 无法恢复已被宿主丢弃的事件。通知和请求继续通过独立监听器上报。

通知和请求开关默认全部关闭。按需要在各自的文件内开启。

| 文件 | 类别 | 字段 |
| --- | --- | --- |
| `notice-config.yaml` | 群成员变化、管理员、禁言 | `groupIncrease`、`groupDecrease`、`groupAdmin`、`groupBan` |
| `notice-config.yaml` | 群文件上传、红包运气王、群荣誉变更。原始模式的文件信息可能带有链接 | `groupUpload`、`groupLuckyKing`、`groupHonor` |
| `notice-config.yaml` | 撤回、戳一戳。好友戳一戳仅发往原始模式连接 | `groupRecall`、`friendRecall`、`groupPoke`、`friendPoke` |
| `notice-config.yaml` | 新好友 | `friendIncrease` |
| `request-config.yaml` | 好友申请、申请入群、邀请 Bot 入群 | `friendAdd`、`groupAdd`、`groupInvite` |

## 保存和故障恢复

- 主人可用 `#ws设置` 查看指令。命令中的开关接受“开启”“关闭”“启用”“禁用”“开”“关”以及 `true`、`false`、`1`、`0`。数字设置必须输入非负整数。值缺失、越界或无法识别时保留原配置。`#ws设置全部 开启` 只修改允许批量切换的开关，严格模式和保留天数等数字项不会改变。
- 插件保存前先校验本次修改涉及的所有配置。每个文件通过同目录临时文件和重命名替换，多文件之间没有文件系统事务。
- 手动编辑会在写入稳定后重读。调整心跳、消息格式、保留天数和两项触发规则时原地更新，已有 WS 会话保持在线。改变实际严格模式、地址等需要重建的选项时，先释放对应旧端口。
- 首次启动遇到个别连接无效时会跳过对应条目并保留原文件。修复原文件前，面板不会用缺失条目的列表覆盖它。若消息过滤文件首次加载失败，会暂停事件上报。
- 运行中解析或校验失败时继续使用上一次有效配置。检查控制台提示，修复 YAML 并重新保存。端口占用、连接被拒绝等运行时问题要单独排查，可用 `#ws重新连接 名称` 重试。
- 启动时检查缺失项，运行中监听 `config/default_config/`。只有模板增删字段时才同步对应 YAML 的说明，嵌套配置也按字段名比较。只改说明、默认值、字段顺序或列表内容不会重写用户文件。旧配置写了 `messageRetentionDays: 0`，即使新模板填 7，仍永久保留。
- 新字段使用模板默认值，已有字段保留原值，包括 `0`、`false` 和 `[]`。模板删掉的已知字段会移除，用户扩展和 `onlyReplyAt.连接名` 规则保留。重启后无法确定来源的旧字段和注释也会保留。
- 备注直接用普通 `#`，可以写在字段上方或行尾。行尾已有个人备注时，模板说明放在字段上方。插件仅在内存中保留上次同步的模板，不生成记录文件或版本字段。
- `servers` 保留原有顺序、账号和各连接的独立设置。连接示例按类型比较字段，不会用示例新增连接或覆盖已有连接。手动取消部分示例注释后，保留你拆开的内容。
- 兼容历史 `close`、数字开关、十进制字符串选项、锅巴留空的连接参数。旧配置中 `maxHeaderSize: 0` 使用 8192，单连接 `messagePostFormat: 0` 继承全局，负数重试次数表示不限次数，零秒重连间隔按 5 秒处理。示例地址 `ws_address` 始终停用。
- 迁移或保存会保留未知字段，尽量保留注释和原有引号，避免超长数字和带前导零的账号被舍入。保存连接时若发现磁盘上的列表与当前快照不一致，会拒绝覆盖。先检查外部编辑并等配置重新加载后再修改。

# 开发与验证

代码按[新版 dev](./guide/start.md#确认版本)的目录结构说明。路径从插件根目录起算。已发布代码可在 [GitHub 仓库](https://github.com/XasYer/ws-plugin/tree/dev)中查看。

## 模块边界

| 入口 | 负责的事情 |
| --- | --- |
| `index.js`、`apps/service.js` | 导出云崽插件，等待宿主就绪，注册与移除监听器、定时任务和配置监听 |
| `components/configStore.js`、`components/settings.js`、`components/configComments.js`、`components/configMigration.js`、`components/YamlReader.js` | 读取默认配置、迁移、校验、保留注释写回、发布变化。配置层不依赖连接管理器 |
| `components/WebSocket.js`、`components/Client.js` | 展开账号，串行应用变更，按名称和配置复用连接。一个实例管理一条反向连接或一个正向端口 |
| `components/transport/` | HTTP 和 WS 负责握手、编码、队列和关闭。共用 `components/transport/actions.js`，避免不同传输各写一套调用逻辑 |
| `model/api/index.js`、`model/api/params.js`、`model/api/routing.js` | 解析后缀、规范参数、选择账号、调用领域模块，保留原 `getApiData` 入口 |
| `model/bots.js`、`model/targets.js` | 处理 TRSS、Miao、适配器类型与原生 ID。按本账号的好友、群和成员缓存反查 |
| `model/onebotValues.js`、`model/eventReport.js` | 按连接确定严格模式。事件按模式分组，同一模式下复用转换结果，API 使用请求所属连接的规则 |
| `apps/message/message.js`、`apps/notice/notice.js`、`apps/request/request.js` | 采集宿主字段、过滤、构造事件。消息先分组再序列化，同一条消息只保存一次 |
| `model/message/`、`model/CQCode.js` | 区分入站上报、出站发送、原生消息读取与引用。`makeMsg.js` 仅保留兼容入口 |
| `model/DataBase.js`、`model/db/`、`model/context.js` | 持久化 ID 映射，按账号、会话保留有限数量的回复、申请和操作上下文 |
| `components/retention.js` | 根据启用的连接及其账号范围，生成互不重叠的清理条件。单连接回查时限由事件或调用上下文提供 |
| `apps/admin.js`、`components/adminSettings.js`、`guoba.support.js` | 解析用户输入，复用配置存储校验与写入。修改连接时保留面板未展示的扩展项 |
| `model/render/`、`model/net.js`、`model/temp.js` | 处理图片、下载大小与超时、临时文件生命周期 |

### 生命周期

宿主导入插件后，在 `WsService.init` 中启动实际事件监听。TRSS 已上线时立即启动连接，否则等待 `online`。Miao 已登录或 `skip_login` 时直接启动，未登录时等待 `system.online` 并设定兜底启动时间。单账号加载顺序和消息规则可参考 [Miao 插件加载器](https://github.com/yoimiya-kokomi/Miao-Yunzai/blob/master/lib/plugins/loader.js)。

连接管理器将配置变更、账号变化、手动重连排入同一队列。反向连接按配置名和账号确定实例，正向端口按配置名确定实例。先关闭失效实例，再创建新实例。每 15 秒核对账号列表，补偿部分适配器下线时没有发送事件的情况。宿主卸载或退出时移除监听、停止排队和重连、释放端口、刷新已排队的消息写入。进程强制终止不保证运行清理钩子。

`resolveServerSettings` 按原始连接名合并配置，之后才展开多 Bot。存储和面板保留显式值，连接管理器比较合并后的值。心跳、上报格式、保留天数和消息触发规则可原地更新，只有心跳间隔变化时才重置计时器。切换严格模式需要重建该实例及其握手。新增可继承项时，同步检查校验、热更新、面板和命令是否保留了“省略”和“显式关闭”的差别。

### 新增接口或适配器

1. 在 `model/api/` 对应模块添加动作。必要时在 `params.js` 或 `index.js` 中声明整数、布尔值、必填字段与是否需要消息映射。只在需要新增模块时调整注册表。
2. 需要账号选择时通过 `routeAction` 的结果访问 `ctx.bot` 和 `ctx.uin`。不要从全局代理随机选一个 Bot，也不要将消息的虚拟 ID 传给平台的原生方法。
3. 优先使用宿主方法，缺少方法时才调用有明确适配器范围的替代实现。发送、审批和群管理可能没有返回值，不能因为返回 `undefined` 重复执行。失败时抛出 `ApiError`，不要吞掉错误并返回成功。
4. 出站和入站分别在 `model/message/` 转换，避免直接修改云崽事件、好友列表、群和成员对象。查原消息必须校验所属 Bot，回复还应校验目标会话。按场景处理数组回执、无回执、OpenID 和超长字符串。
5. 新增配置时同步默认 YAML、校验规则、管理入口和[配置指南](./config/index.md)。新增动作同步[动作清单](./onebot/actions.md)。至少覆盖成功、参数错误、缺少能力和两个账号目标相同的情况。
6. 先确认协议字段的类型。API 使用 `ctx.values`，事件使用分组提供的 `values`，批量列表使用 `values.users` 或 `values.groups`。路由、缓存和数据库关联使用原始账号和会话。转换时避免改写宿主对象，也不要在异步操作中重新读取全局模式。

## 发布前检查

建议在隔离环境中使用测试账号、测试群和数据库副本，逐项核对以下行为。

- 分别在 Miao 和 TRSS 冷启动、重载一次，确认没有重复上报。切换 `reportUnhandledOnly`，验证已被其他插件消费的指令。
- 同账号的正反向连接同时启用，一条继承全局，另一条关闭严格模式。检查 `self_id`、`message_id`、心跳时间、数组与 CQ 格式。再测试另一个账号加入相同的群，分别发送、引用和撤回。
- 检查 QQBot 群聊和私聊的被动回复限制，检查 Milky 和 OneBotv11 的群权限、消息历史和媒体格式。
- 用测试副本升级，按[数据库指南](./storage.md)核对旧身份、新 ID、过期清理和回滚。

## 性能数据怎么读

以下为同一台 Windows 机器上的一次对比记录，使用 Node.js 26.13.1、Sequelize 6.37.8 和本地 TRSS 的 SQLite 兼容层（SQLite 3.54.1）。每轮用新库，基线为 `a8a7586`。每组取三轮耗时中位数，统计操作期间执行的 SQL，不计建库、安装和启动。用户批量接口与基线逐条并发解析相同的 100 个非数字 ID，消息使用同时提交的 100 个不同平台 ID，重复组重新提交同一批。

| 操作 | 基线 SQL | 当前 SQL | 基线耗时 | 当前耗时 |
| --- | ---: | ---: | ---: | ---: |
| 100 个新用户 | 300 | 3 | 7357.84 ms | 22.34 ms |
| 同一批用户再次解析 | 100 | 0 | 23.43 ms | 0.05 ms |
| 100 条新消息 | 300 | 1 | 7763.43 ms | 25.47 ms |
| 同一批消息再次写入 | 300 | 1 | 7405.32 ms | 37.37 ms |

耗时受磁盘同步、驱动、并发和操作系统影响。合并写入主要改善同一时段突发的写请求。逐条等待后再提交下一条时无法合并，不能用上表估算线上单条消息延迟。

冷缓存下，150 个单向好友、150 个转发节点各执行 3 条 SQL。150 条群申请需要解析用户和群两组 ID，共 6 条。100 条群历史消息在数字群号、无引用或额外提及的情况下执行 4 条，其中 1 条是消息写入。


## 故障定位

按症状定位连接、账号、消息和数据库问题，请参阅[常见问题](./guide/faq.md)。

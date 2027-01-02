# ws-plugin

将 [Miao-Yunzai](https://github.com/yoimiya-kokomi/Miao-Yunzai) 或 [TRSS-Yunzai](https://gitee.com/TimeRainStarSky/Yunzai) 的消息、通知和请求转为 OneBot v11 事件，供 [NoneBot2](https://github.com/nonebot/nonebot2)、[zhenxun_bot](https://github.com/HibiKier/zhenxun_bot)、[ZeroBot-Plugin](https://github.com/FloatTech/ZeroBot-Plugin) 等应用使用。应用也可以通过 HTTP 或 WebSocket 调用云崽当前账号的能力。

| 使用场景 | 文档 |
| --- | --- |
| 第一次接入，修改 YAML 或锅巴配置 | [四种连接、过滤条件和全部配置项](docs/configuration.md) |
| 一个端口接多个 Bot，指定消息由谁发送 | [账号路由、接口与事件](docs/onebot.md) |
| 升级、回滚、核对旧消息或控制数据库大小 | [SQLite 存储与迁移](docs/storage.md) |
| 改代码、定位问题、核对性能数据 | [模块结构与验证方法](docs/development.md) |

## 安装 dev 分支

使用支持 Node.js 20.19 或更高版本的云崽，在云崽根目录运行以下命令。已安装的用户先阅读[升级与回滚](docs/storage.md#升级与回滚)，保留当前配置和数据库备份。

```bash
git clone --depth=1 --branch dev https://github.com/XasYer/ws-plugin.git ./plugins/ws-plugin
pnpm install --filter ws-plugin
```

国内镜像见 [Gitee 仓库](https://gitee.com/xiaoye12123/ws-plugin)。插件复用宿主的 Sequelize 6 和 SQLite 驱动，TRSS 自带的 `sqlite3` 兼容层也可以使用。确认依赖安装完成后重启云崽。

## 第一次接入

首次启动会创建 `plugins/ws-plugin/config/config/`。连接列表初始为 `servers: []`，下方保留四种连接的注释示例。默认配置增删字段时才同步说明，个人备注直接使用普通 `#`。下面以同机 OneBot 应用监听反向 WebSocket 为例。

1. 先在应用端确认监听地址、路径和访问令牌。
2. 编辑 `config/config/ws-config.yaml`，将下方示例中的端口、路径、账号和令牌替换为实际值。已有配置请把条目追加到现有 `servers` 数组。
3. 保存后查看连接日志，或向云崽发送 `#ws状态`。正向服务的“正常”表示监听已启动，反向 HTTP 的“正常”表示上报队列已启用。

```yaml
strictMode: true
servers:
  - name: local-app
    type: 1
    address: "ws://127.0.0.1:8080/onebot/v11/ws"
    uin: "123456789"
    accessKey: Bearer
    accessToken: "replace-with-your-token"
```

也可以在锅巴面板编辑，或者由主人私聊发送 `#ws添加连接`，按提示分两次输入名称与类型、地址与参数。不要在群聊发送令牌、签名密钥或带凭据的地址。对正向服务，优先绑定环回地址并配置 `accessToken`。跨主机使用受信任的网络或 TLS 代理。

| 类型 | 连接方向 | 能力 |
| --- | --- | --- |
| 1 反向 WS | 云崽连接应用 | 调用与事件，可按角色分离 |
| 2 正向 WS | 应用连接云崽 | `/` 双向，`/api` 仅调用，`/event` 仅事件 |
| 3 正向 HTTP | 应用请求云崽 | GET、表单、JSON 调用 |
| 4 反向 HTTP | 云崽向应用 POST | 事件、可选签名和快速操作 |

多账号可以填写 `uin: all` 或账号数组。正向服务共享一个端口，反向连接每个账号独立建立。多个 Bot 在同一群时，请通过 `X-Self-ID` 或 `params.self_id` 指定发送账号。字符串平台 ID、频道和消息引用见[账号路由](docs/onebot.md#账号路由)。

默认开启[严格模式](docs/configuration.md#严格模式)，按 OneBot v11 转换数值，过滤标准 API 请求、返回值和事件中的扩展字段。要保留平台原始 ID、时间、公开扩展字段和自定义消息段，在对应的 `servers` 条目下设置 `strictMode: false` 和 `messagePostFormat: array`。详见[原始模式的范围](docs/onebot.md#原始模式能保留什么)。同一 Bot 可以同时服务两种应用。拆分事件和调用端口时，请让同一个应用的两个端口使用相同模式。

心跳、上报格式、严格模式、消息映射保留天数、忽略云崽仅艾特、插件的艾特和前缀规则都能按连接设置。写在 `servers` 条目中，与 `address` 同级，删掉对应项即可恢复继承。参见[同一 Bot 接两个应用的示例](docs/configuration.md#每条连接如何继承)。

## 常用命令

| 指令 | 说明 | 权限 |
| --- | --- | --- |
| `#ws帮助`、`#ws连接说明`、`#ws设置` | 查看帮助、输入格式和设置面板 | 主人 |
| `#ws添加连接`、`#ws删除连接 名称` | 新增连接或删除指定配置 | 主人 |
| `#ws打开连接 名称`、`#ws关闭连接 名称`、`#ws重新连接 名称` | 启用、停用、重建连接 | 主人 |
| `#ws查看连接`、`#ws状态` | 显示连接状态，只有主人私聊显示地址与账号 | 前者主人，后者公开 |
| `#ws设置临时拦截 开启`、`#ws设置忽略自身 开启`、`#ws设置仅未处理 开启` | 将“开启”换成“关闭”可恢复 | 主人 |
| `#ws设置严格模式 开启`、`#ws设置严格模式 local-app 关闭` | 前者修改全局默认值。后者仅修改指定连接，改用“继承”可恢复跟随全局 | 主人 |
| `#ws设置心跳 local-app 0`、`#ws设置心跳 local-app 继承` | 单独关闭心跳或恢复全局设置，其他选项见[连接命令](docs/configuration.md#主人命令和锅巴) | 主人 |
| `#ws设置保留天数 0` | 0 永久保留。正数限制消息映射回查时间，午夜按每个 Bot 的最长需求清理 | 主人 |
| `#ws禁用群 123`、`#ws启用群 123` | 更新全局群过滤，省略群号时使用当前群 | 主人 |
| `#ws查看禁用群`、`#ws添加启用群 123`、`#ws删除启用群 123` | 分别管理黑名单和白名单 | 主人 |
| `#ws查询 m id=1`、`#ws查询 u user_id=tg_123` | 查消息或身份映射，群表用 `g` | 主人 |
| `#ws清除缓存` | 清除插件临时文件与转图片消息缓存，保留数据库 | 主人 |
| `#wsid`、`#ws绑定 123`、`#ws绑定群 456` | 查看原始及虚拟 ID，发起跨平台绑定 | 公开，普通用户须在目标端确认 |
| `#ws转图片 内容`、`#ws查看 1` | 渲染文字和图片，查看本会话内未过期的编号 | 公开 |
| `#ws版本`、`#ws更新日志` | 查看版本与提交日志 | 公开 |
| `#ws更新`、`#ws强制更新` | 普通更新只快进，强制更新先保存已跟踪修改到 Git stash 再变基。版本变化后尝试重启云崽 | 主人 |

## 鸣谢

- [miao-plugin](https://gitee.com/yoimiya-kokomi/miao-plugin) 提供 UI 代码和实现参考。
- [xiaofei-plugin](https://gitee.com/xfdown/xiaofei-plugin) 授权使用音乐自定义分享实现。
- [yenai-plugin](https://www.yenai.ren/) 提供部分组件代码。
- [OneBot](https://github.com/botuniverse/onebot) 制定统一的聊天机器人应用接口标准。
- [Miao-Yunzai](https://gitee.com/yoimiya-kokomi/Miao-Yunzai) 和 [TRSS-Yunzai](https://gitee.com/TimeRainStarSky/Yunzai) 提供宿主运行环境。

<details>
<summary>圣经</summary>

不使用，那开发的用处何在?不提交bug，那 issue的意义在哪里?解决问题是开发者应有的义务，有问题，那就要去解决完善，你的话我甚至觉得你没参与过开发，你如何论证我发视频是错误的?请问你有什么办法解决目前的协议问题?B站不引人注目，那请问QQ群是谁的地盘?我做视频为了引导开发者解决问题，请问你做了什么?如果你真想为bot做贡献，应该去提交is和pr，而不是在这里当鸵鸟以为不用就没人管了，我希望你作为一个开发者面对问题应该去解决它而不是把头埋进沙子假装看不见它,你不让我们用bot的居心何在?

</details>

## 免责声明

1. 功能仅限内部交流与小范围使用，请勿将云崽及 ws-plugin 用于营利场景
2. 图片与其他素材均来自于网络，仅供交流学习使用，如有侵权请联系，会立即删除

## 其他

如果觉得此插件对你有帮助的话,可以点一个star,你的支持就是不断更新的动力~

## 访问量

[![访问量](https://profile-counter.glitch.me/xiaoye12123-ws-plugin/count.svg)](https://gitee.com/xiaoye12123/ws-plugin)

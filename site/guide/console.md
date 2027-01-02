# 使用 API 调试台

<a href="/ws-plugin/console/" target="_blank" rel="noopener noreferrer">打开 API 调试台</a>，选一个 Bot 发送 OneBot v11 请求并查看响应、耗时和实时事件。页面打开时不会连接任何服务。可以先浏览接口，确定需要的参数。

| 你已经有的连接 | 接入方式 |
| --- | --- |
| 正向 WS，`type: 2`，插件监听端口 | 直接在网页中填写插件地址。无需另装服务。 |
| 反向 WS，`type: 1`，插件主动连接 | 在云崽同一台电脑上启动独立调试服务。可用本机 WebUI，或配对网页版。 |

## 正向 WS 直连

1. 在插件中启用[正向 WS](../config/servers.md)。如果插件监听 `127.0.0.1:6700`，请在同一台电脑打开调试台。
2. 点击「连接服务 → 正向 WS 直连」。地址填 `ws://127.0.0.1:6700/`，在令牌栏填该连接的 `accessToken`。地址栏不需要查询参数。
3. 多账号可以填写指定的 Bot ID，或留空后在右上角选择由生命周期事件识别的账号。使用 `/api` 时不会收到账号事件，建议明确指定 Bot。使用 `/event` 时只能接收事件。

::: warning 只连接可信的地址
浏览器通过查询参数 `access_token` 向目标服务提交令牌。代理日志可能记录它。远程地址请使用 `wss://` 和独立调试令牌，限制 `allowedActions`。不要将未鉴权端口暴露到公网。
:::

## 反向 WS 本机服务

GitHub Pages 提供静态 WebUI。接收云崽主动发起的连接需要运行 [Node.js 服务端](https://github.com/XasYer/ws-plugin/tree/docs/console)。服务仅监听本机回环地址，不需要开放公网端口。

### 首次启动

先让插件运行一次，确认已有 `config/config/ws-config.yaml`。使用 Node.js 20.19 或更新版本，在 **Yunzai 的上一级目录**执行以下命令，安装独立的调试台。

```sh
git clone --depth 1 --single-branch --branch docs https://github.com/XasYer/ws-plugin.git ws-plugin-docs
cd ws-plugin-docs/console
npm ci
npm start -- --link
```

也可以只将 [console 目录](https://github.com/XasYer/ws-plugin/tree/docs/console) 放在 `Yunzai` 旁边，命名为 `ws-plugin-console`。在这个独立目录里执行上面的两条 npm 命令即可。目录结构如下。

```text
工作目录/
├── Yunzai/
│   └── plugins/ws-plugin/config/config/ws-config.yaml
└── ws-plugin-console/
    ├── server.js
    ├── package.json
    └── public/
```

`--link` 在 `servers` 中追加一条名为 `ws-console` 的反向 WS，地址是 `ws://127.0.0.1:17811/onebot/v11/ws`，自动生成随机令牌。默认使用 `uin: all` 和 `role: Universal`。重复执行会复用匹配的连接。需要限制账号或权限时，编辑该条连接的 `uin`、`excludeUin` 或 `allowedActions`。

如果云崽目录名不同，用 `--config` 指定实际的插件用户配置文件。例子中的相对路径从调试台目录开始计算。

```sh
npm start -- --config "../MyBot/plugins/ws-plugin/config/config/ws-config.yaml" --link
```

### 选择本机页面或网页版

**直接使用本机页面**　打开 [本机调试台](http://127.0.0.1:17811/)，云崽账号上线后就能操作。无需配对。

**配对网页版**　请在同一台电脑操作。

1. 在本机页面右上角点击「网页配对」，复制配对码。
2. 在<a href="/ws-plugin/console/" target="_blank" rel="noopener noreferrer">网页版调试台</a>点击「连接服务 → 本机服务」，填入端口和配对码。浏览器询问时允许访问本地网络。
3. 配对码两分钟内有效，只能用一次。生成新码会作废旧码。刷新或断开后重新配对。要撤销已授权的网页连接，在本机页面点击「网页配对 → 全部断开并作废」。

配对码允许网页查看事件和调用真实 Bot，请勿分享。网页版不需要知道插件的反向 WS 令牌。浏览器禁止从 HTTPS 网页访问本机端口时，直接使用本机页面即可。

## 发出第一个请求

选中目标账号，点击「获取登录信息 → 发送请求」。也可以切到 JSON 模式，填写以下内容后按 `Ctrl + Enter`。

```json
{
  "action": "get_login_info",
  "params": {}
}
```

- `retcode` 为 `0` 时，核对 `data.user_id` 和 `data.nickname`。调试台自动生成唯一的 `echo`，响应会按 `echo` 匹配到对应的调用历史。
- 「实时事件」默认隐藏心跳。点开消息事件可以查看完整报文，或把消息 ID 填入 `get_msg`。回填不会自动发送请求。
- 表单和 JSON 可切换。用左上角的 `+` 自定义请求。异步或限速调用的 `retcode: 1` 表示已受理，最终效果需要另行核对。[查看动作索引](../onebot/actions.md)
- 请求会在真实账号上执行。断开或等待 30 秒超时后不会自动重发。查看响应或复制截图时留意 Cookie、口令和聊天内容。页面只保存主题和收藏，刷新会清空调用记录和事件。

## 关闭和排查

| 情况 | 处理方式 |
| --- | --- |
| 页面显示服务在线，但看不到 Bot | 检查云崽是否已登录，确认 `ws-console` 已启用。用 `#ws状态` 检查，必要时执行 `#ws重新连接 ws-console`。 |
| 端口被占用 | 首次启动时用 `npm start -- --port 17812 --link`。已有同名连接时先核对原地址。 |
| 服务重启 | 已有配置时执行 `npm start`。使用过自定义端口或配置路径时，保持相同参数。 |
| 结束调试 | 终端按 `Ctrl + C`。插件仍会按原策略重连，长期不用请停用该连接，或执行 `npm start -- --unlink` 移除同名同地址的反向 WS。 |

更多手动配置和安全说明见[服务端使用说明](https://github.com/XasYer/ws-plugin/blob/docs/console/README.md)。

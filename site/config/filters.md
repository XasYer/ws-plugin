# 消息过滤与通知

## 消息过滤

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

## 通知和请求

通知和请求开关默认全部关闭。按需要在各自的文件内开启。

| 文件 | 类别 | 字段 |
| --- | --- | --- |
| `notice-config.yaml` | 群成员变化、管理员、禁言 | `groupIncrease`、`groupDecrease`、`groupAdmin`、`groupBan` |
| `notice-config.yaml` | 群文件上传、红包运气王、群荣誉变更 | `groupUpload`、`groupLuckyKing`、`groupHonor` |
| `notice-config.yaml` | 撤回、戳一戳 | `groupRecall`、`friendRecall`、`groupPoke`、`friendPoke` |
| `notice-config.yaml` | 新好友 | `friendIncrease` |
| `request-config.yaml` | 好友申请、申请入群、邀请 Bot 入群 | `friendAdd`、`groupAdd`、`groupInvite` |

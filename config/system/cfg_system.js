function integerInput (value) {
  const text = String(value).trim()
  if (!/^\d+$/.test(text) || !Number.isSafeInteger(Number(text))) throw new TypeError('请输入非负整数')
  return Number(text)
}

function reportSwitch (title, key = title, fileName = 'notice-config', desc = title + '是否上报') {
  return { title, key, def: false, desc, fileName }
}

export const cfgSchema = {
  ws: {
    title: '连接设置',
    cfg: {
      strictMode: {
        title: 'OneBot v11 严格模式',
        key: '严格模式',
        def: true,
        bulk: false,
        desc: '开启后按 v11 转换数值，过滤标准 API 和事件中的扩展字段。关闭后保留平台原值、扩展字段和自定义消息段。可按连接覆盖',
        fileName: 'ws-config'
      },
      heartbeatInterval: {
        title: '心跳频率',
        key: '心跳',
        type: 'num',
        def: 5,
        input: integerInput,
        desc: '单位为秒，0 关闭心跳',
        fileName: 'ws-config'
      },
      messageRetentionDays: {
        title: '消息映射保留天数',
        key: '保留天数',
        type: 'num',
        def: 0,
        input: integerInput,
        desc: '0 永久保留。实测每条映射约占 170～460 字节磁盘，10 万条约 17～46 MB，按需读取。超期后本连接无法通过映射撤回或引用，同一 Bot 按最长需求清理。',
        fileName: 'ws-config'
      },
      messagePostFormat: {
        title: '上报数据类型',
        key: '上报',
        type: 'num',
        def: 2,
        input: value => {
          if (['string', 'array'].includes(value)) return value
          const format = integerInput(value)
          if (format !== 1 && format !== 2) throw new TypeError('上报格式应为 1 或 2')
          return format
        },
        desc: '1 上报 CQ 字符串，2 上报消息段数组',
        fileName: 'ws-config'
      },
      ignoreOnlyReplyAt: {
        title: '忽略仅艾特',
        key: '忽略艾特',
        def: false,
        desc: '直接监听消息时忽略宿主的仅艾特限制，插件自己的前缀条件仍然有效',
        fileName: 'ws-config'
      }
    }
  },
  msg: {
    title: '发送消息相关设置',
    cfg: {
      disconnectToMaster: {
        title: '断连通知',
        key: '断连通知',
        def: false,
        desc: '断开连接时是否通知主人',
        fileName: 'msg-config'
      },
      reconnectToMaster: {
        title: '重连通知',
        key: '重连通知',
        def: false,
        desc: '重新连接成功时是否通知主人',
        fileName: 'msg-config'
      },
      firstconnectToMaster: {
        title: '首连通知',
        key: '首连通知',
        def: false,
        desc: '首次连接时是否通知主人成功还是失败',
        fileName: 'msg-config'
      },
      howToMaster: {
        title: '通知哪个主人',
        key: '主人',
        type: 'num',
        input: integerInput,
        def: 1,
        desc: '选择第几个主人，0 通知全部主人',
        fileName: 'msg-config'
      },
      muteStop: {
        title: '禁言拦截',
        key: '禁言拦截',
        def: false,
        desc: '被禁言或者全体禁言时是否拦截消息不上报',
        fileName: 'msg-config'
      },
      tempMsgReport: {
        title: '拦截临时消息',
        key: '临时拦截',
        def: false,
        desc: '是否拦截临时消息上报',
        fileName: 'msg-config'
      },
      ignoreSelf: {
        title: '忽略自身消息',
        key: '忽略自身',
        def: false,
        desc: '不上报当前 Bot 自己发出的消息',
        fileName: 'msg-config'
      },
      reportUnhandledOnly: {
        title: '仅上报未处理消息',
        key: '仅未处理',
        def: false,
        desc: '仅上报进入云崽低优先级规则的消息，遵循宿主过滤和插件优先级',
        fileName: 'msg-config'
      },
      toImgID: {
        title: '转图片ID',
        key: '图片id',
        type: 'num',
        def: 0,
        desc: '0 隐藏，1 仅显示编号，2 同时显示查看提示',
        input: integerInput,
        fileName: 'msg-config'
      },
      toImgNoTitle: {
        title: '转图片时隐藏昵称',
        key: '隐藏昵称',
        type: 'num',
        def: 0,
        input: integerInput,
        desc: '0 显示发送者昵称，1 隐藏',
        fileName: 'msg-config'
      },
      renderScale: {
        title: '渲染精度',
        key: '渲染',
        type: 'num',
        def: 100,
        input: integerInput,
        desc: '可选值50~200，建议100。设置高精度会提高图片的精细度，但因图片较大可能会影响渲染与发送速度',
        fileName: 'msg-config'
      }
    }
  },
  notice: {
    title: '通知相关设置',
    cfg: {
      groupAdmin: reportSwitch('管理员变动', '管理'),
      groupDecrease: reportSwitch('群成员减少', '群员减少'),
      groupIncrease: reportSwitch('群成员增加', '群员增加'),
      groupBan: reportSwitch('群禁言', '禁言'),
      groupUpload: reportSwitch('群文件上传', '群文件上传', 'notice-config', '原始模式会保留上游文件信息，可能包含文件链接'),
      groupLuckyKing: reportSwitch('群红包运气王', '运气王'),
      groupHonor: reportSwitch('群成员荣誉变更', '群荣誉'),
      friendIncrease: reportSwitch('好友添加'),
      groupRecall: reportSwitch('群消息撤回', '群撤回'),
      friendRecall: reportSwitch('好友消息撤回', '好友撤回'),
      groupPoke: reportSwitch('群内戳一戳', '戳一戳'),
      friendPoke: reportSwitch('好友戳一戳', '好友戳一戳', 'notice-config', '仅对关闭严格模式的连接生效')
    }
  },
  request: {
    title: '请求相关设置',
    cfg: {
      friendAdd: reportSwitch('好友申请', '好友申请', 'request-config'),
      groupInvite: reportSwitch('群聊邀请', '群邀请', 'request-config', '是否上报邀请机器人入群的请求'),
      groupAdd: reportSwitch('群聊申请', '群申请', 'request-config', '是否上报申请加入群聊的请求')
    }
  },
  setAll: {
    title: '一键操作',
    cfg: {
      setAll: {
        title: '全部设置',
        key: '全部',
        def: false,
        desc: '统一切换消息、通知和请求开关，不改变严格模式'
      }
    }
  }
}

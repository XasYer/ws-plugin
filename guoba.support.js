import { isDeepStrictEqual } from 'node:util'
import Config from './components/Config.js'
import { getUnsupportedConnectionLabel, normalizeConnectionType } from './components/connectionType.js'
import { sections } from './components/configStore.js'

const input = (field, label, extra = {}) => ({ field, label, component: 'Input', ...extra })
const toggle = (field, label, bottomHelpMessage) => ({ field, label, component: 'Switch', bottomHelpMessage })
const number = (field, label, min, max, unit, bottomHelpMessage) => ({
  field, label, component: 'InputNumber', componentProps: { min, max, addonAfter: unit }, bottomHelpMessage
})
const radio = (field, label, choices, extra = {}) => ({
  field, label, component: 'RadioGroup', componentProps: { options: choices.map(([value, label, disabled]) => ({ value, label, disabled })) }, ...extra
})
const divider = label => ({ component: 'Divider', label })
const tags = (field, label) => ({ field, label, component: 'GTags', componentProps: { allowAdd: true, allowDel: true } })
const formatChoices = [[1, 'CQ 字符串'], [2, '消息段数组']]
const formatChoice = value => value === 'array' ? 2 : value === 'string' ? 1 : Number(value ?? 0)
const switchChoices = [['inherit', '继承'], ['on', '开启'], ['off', '关闭']]
const switchMode = value => value == null ? 'inherit' : value ? 'on' : 'off'
const accountList = value => (Array.isArray(value) ? value : String(value ?? '').split(/[,，]/))
  .map(id => String(id).trim()).filter(Boolean)

function retentionInput (field, prefix = '') {
  const { title, desc } = Config.getCfgSchema().ws.cfg.messageRetentionDays
  return number(field, title, 0, 36500, '天', prefix + desc)
}

function connectionForm () {
  const legacy = [...new Set(Config.servers.map(item => item.type))]
    .filter(getUnsupportedConnectionLabel).map(type => [type, getUnsupportedConnectionLabel(type), true])
  return {
    field: 'ws.servers', label: '连接列表', component: 'GSubForm',
    componentProps: {
      multiple: true,
      schemas: [
        input('name', '连接名称', { required: true, bottomHelpMessage: '名称必须唯一' }),
        radio('type', '类型', [[1, '反向 WS'], [2, '正向 WS'], [3, '正向 HTTP'], [4, '反向 HTTP'], ...legacy], { required: true }),
        toggle('closed', '停用连接'),
        input('address', '地址', { required: true, bottomHelpMessage: '正向填主机和端口，反向填完整 URL' }),
        input('uin', 'Bot 账号', { bottomHelpMessage: '多个账号用逗号分隔。all 自动排除 stdin' }),
        tags('excludeUin', 'all 模式排除的账号'),
        tags('yesGroup', '仅上报这些群（原始 ID）'),
        tags('noGroup', '排除这些群（原始 ID）'),
        tags('allowedActions', '允许的 API，留空表示不限制'),
        toggle('ignoreSelf', '本连接忽略自身消息', '与全局过滤同时生效'),
        input('accessToken', '访问令牌', { componentProps: { type: 'password' } }),
        input('accessKey', '认证前缀', { bottomHelpMessage: '兼容旧版 Token，标准 OneBot 使用 Bearer' }),
        divider('本连接的设置'),
        radio('strictMode', '严格模式', [['inherit', '继承全局'], ['strict', '开启'], ['native', '关闭']]),
        radio('messagePostFormat', '上报格式', [[0, '继承全局'], ...formatChoices]),
        number('heartbeatInterval', '心跳间隔，0 为关闭', 0, 86400, '秒', '留空继承全局值，填写 0 会单独生效'),
        retentionInput('messageRetentionDays', '留空继承全局值。'),
        radio('ignoreOnlyReplyAt', '忽略云崽的仅艾特限制', switchChoices),
        radio('onlyReplyAtEnable', '仅上报艾特或指定前缀的消息', switchChoices),
        radio('onlyReplyAtPrefixMode', '前缀来源', [['inherit', '继承'], ['custom', '本连接指定']], {
          bottomHelpMessage: '指定后留空表示仅允许艾特。开关和前缀可分别继承，兼容旧版同名规则'
        }),
        tags('onlyReplyAtPrefix', '本连接的前缀，命中后移除一次'),
        divider('传输与请求限制'),
        radio('role', '反向 WS 角色', [['Universal', '双向'], ['API', '只收调用'], ['Event', '只发事件']]),
        number('pingInterval', 'WS 探活间隔，0 为关闭', 0, 86400, '秒'),
        number('reconnectInterval', '反向 WS 重连间隔', 1, 86400, '秒'),
        number('maxReconnectAttempts', '最大重连次数，0 为无限', 0, 2147483647, '次'),
        input('secret', '反向 HTTP 签名密钥', { componentProps: { type: 'password' } }),
        toggle('quickOperation', '反向 HTTP 快速操作', '仅对可信地址开启，响应可直接触发回复、群管理或审批'),
        toggle('reportMeta', '反向 HTTP 生命周期与心跳'),
        number('requestTimeout', 'HTTP 请求和 WS 握手超时', 1, 86400, '秒'),
        number('maxHeaderSize', '请求头上限', 1024, 1048576, '字节'),
        number('maxPayload', '消息体上限', 1, 2147483647, '字节'),
        number('maxBufferedBytes', 'WS 发送积压上限', 1, 2147483647, '字节'),
        number('maxPending', '队列上限', 1, 100000, '条'),
        number('rateLimitInterval', '限速调用间隔', 0, 3600000, '毫秒')
      ]
    }
  }
}

function toForm ({ onlyReplyAt, ...server }) {
  return {
    ...server, type: normalizeConnectionType(server.type),
    closed: server.closed ?? server.close ?? false,
    strictMode: server.strictMode == null ? 'inherit' : server.strictMode ? 'strict' : 'native',
    ignoreOnlyReplyAt: switchMode(server.ignoreOnlyReplyAt),
    onlyReplyAtEnable: switchMode(onlyReplyAt?.enable),
    onlyReplyAtPrefixMode: onlyReplyAt?.prefix == null ? 'inherit' : 'custom',
    onlyReplyAtPrefix: [].concat(onlyReplyAt?.prefix ?? []),
    uin: accountList(server.uin).join(','),
    excludeUin: accountList(server.excludeUin),
    messagePostFormat: formatChoice(server.messagePostFormat)
  }
}

function setSwitch (object, key, value) {
  if (value === 'inherit' || value == null || value === '') delete object[key]
  else if (value === 'on' || value === 'off') object[key] = value === 'on'
  else object[key] = value
}

function fromForm ({ onlyReplyAtEnable, onlyReplyAtPrefixMode, onlyReplyAtPrefix, ...input }) {
  const current = Config.servers.find(server => server.name === input.name)
  const previous = current && toForm(current)
  const item = { ...current }
  // 按实际编辑过的字段写回。切换严格模式不应把原有的数字账号、单元素数组或 close 改成其他形式。
  for (const [key, value] of Object.entries(input)) {
    if (key === '__proto__' || value === undefined || (previous && isDeepStrictEqual(previous[key], value))) continue
    if (value === '' || value == null) {
      delete item[key]
    } else if (key === 'strictMode') {
      if (value === 'inherit') delete item.strictMode
      else if (value === 'native' || value === 'strict') item.strictMode = value === 'strict'
      else item.strictMode = value
    } else if (key === 'ignoreOnlyReplyAt') {
      setSwitch(item, key, value)
    } else if (key === 'uin') {
      const ids = accountList(value)
      if (ids.length) item.uin = ids.length === 1 ? ids[0] : ids
      else delete item.uin
    } else if (['yesGroup', 'noGroup', 'excludeUin'].includes(key)) {
      item[key] = accountList(value)
    } else if (key === 'messagePostFormat' && Number(value) === 0) {
      delete item.messagePostFormat
    } else {
      item[key] = value
    }
  }
  // 子表单使用平铺字段。保留只改开关、只改前缀、显式清空前缀三种情况。
  const filter = { ...item.onlyReplyAt }
  if (onlyReplyAtEnable !== undefined && onlyReplyAtEnable !== previous?.onlyReplyAtEnable) {
    setSwitch(filter, 'enable', onlyReplyAtEnable)
  }
  const changed = onlyReplyAtPrefix !== undefined && !isDeepStrictEqual(onlyReplyAtPrefix, previous?.onlyReplyAtPrefix ?? [])
  if (onlyReplyAtPrefixMode === 'inherit') {
    delete filter.prefix
  } else if (changed || (onlyReplyAtPrefixMode === 'custom' && filter.prefix == null)) {
    filter.prefix = onlyReplyAtPrefix ?? []
  }
  if (Object.keys(filter).length) item.onlyReplyAt = filter
  else delete item.onlyReplyAt
  if (item.closed != null) delete item.close
  return item
}

function formData () {
  const data = {}
  for (const name of sections) data[name.split('-')[0]] = structuredClone(Config.getDefOrConfig(name))
  data.ws.servers = data.ws.servers.map(toForm)
  data.ws.messagePostFormat = formatChoice(data.ws.messagePostFormat)
  data.ws.onlyReplyAt.prefix = [].concat(data.ws.onlyReplyAt.prefix ?? [])
  return data
}

function saveForm (data, { Result }) {
  const updated = new Map()
  try {
    for (const [field, value] of Object.entries(data)) {
      const [section, key, ...extra] = field.split('.')
      const name = section + '-config'
      if (field === 'ws.onlyReplyAt.enable' || field === 'ws.onlyReplyAt.prefix') {
        const current = Config.onlyReplyAt
        const option = extra[0]
        const previous = option === 'prefix' ? [].concat(current.prefix ?? []) : current.enable
        if (isDeepStrictEqual(previous, value)) continue
        if (!updated.has(name)) updated.set(name, {})
        const changes = updated.get(name)
        changes.onlyReplyAt ??= { ...Config.getConfig('ws-config').onlyReplyAt }
        changes.onlyReplyAt[option] = value
        continue
      }
      if (!sections.includes(name) || !Object.hasOwn(Config.getdefSet(name), key) || extra.length) continue
      const next = field === 'ws.servers' ? value.map(fromForm) : value
      const current = Config.getDefOrConfig(name)[key]
      if (isDeepStrictEqual(field === 'ws.messagePostFormat' ? formatChoice(current) : current, next)) continue
      if (!updated.has(name)) updated.set(name, {})
      updated.get(name)[key] = next
    }
    Config.modifySections(updated)
    return Result.ok({}, '设置已保存')
  } catch (error) {
    return Result.error(`配置未能保存：${error.message}`)
  }
}

export function supportGuoba () {
  const groups = [...(Bot.gl?.values?.() ?? [])].map(item => ({
    label: `${item.group_name} - ${item.group_id}`, value: item.group_id
  }))
  const schema = Config.getCfgSchema()
  const switches = section => Object.entries(schema[section].cfg)
    .filter(([, setting]) => typeof setting.def === 'boolean')
    .map(([key, setting]) => toggle(section + '.' + key, setting.title, setting.desc))
  return {
    pluginInfo: {
      name: 'ws-plugin', title: 'ws-plugin', author: '@小叶',
      authorLink: 'https://gitee.com/xiaoye12123', link: 'https://gitee.com/xiaoye12123/ws-plugin',
      isV3: true, isV2: false, description: '为 Miao-Yunzai 和 TRSS-Yunzai 提供 OneBot v11 协议适配',
      icon: 'bx:atom', iconColor: 'rgb(241,212,152)'
    },
    configInfo: {
      schemas: [
        divider('连接列表'), connectionForm(),
        divider('所有连接的默认值'),
        number('ws.heartbeatInterval', '心跳间隔，0 为关闭', 0, 86400, '秒'),
        retentionInput('ws.messageRetentionDays'),
        radio('ws.messagePostFormat', '默认上报格式', formatChoices),
        toggle('ws.onlyReplyAt.enable', '仅上报艾特或指定前缀的消息', '连接的单独设置优先，私聊也受此项影响'),
        tags('ws.onlyReplyAt.prefix', '上报前缀，命中后移除一次'),
        ...switches('ws'),
        divider('消息过滤与通知'),
        tags('msg.noMsgStart', '不接受的开头'), tags('msg.noMsgInclude', '不接受的内容'),
        ...[['noGroup', '禁用群'], ['yesGroup', '仅启用群']].map(([key, label]) => ({
          field: 'msg.' + key, label, component: 'GSelectGroup',
          componentProps: { allowAdd: true, allowDel: true, mode: 'multiple', options: groups }
        })),
        number('msg.howToMaster', '通知第几个主人，0 为全部', 0, 2147483647, ''),
        ...switches('msg'),
        number('msg.renderScale', '图片渲染精度', 50, 200, '%'),
        radio('msg.toImgID', '文字转图片 ID', [[0, '隐藏'], [1, '仅 ID'], [2, '提示和 ID']]),
        radio('msg.toImgNoTitle', '转图片时的昵称', [[0, '显示'], [1, '隐藏']]),
        divider('通知事件'), ...switches('notice'), divider('请求事件'), ...switches('request')
      ],
      getConfigData: formData,
      setConfigData: saveForm
    }
  }
}

export const connections = [
  {
    type: 1, name: 'app-ws', label: '反向 WebSocket', protocol: 'WS',
    address: 'ws://127.0.0.1:8080/onebot/v11/ws',
    detail: '云崽主动连接应用，双向收发',
    tip: '应用先监听，再让云崽连接。地址要包含应用实际使用的路径，例如 /onebot/v11/ws。'
  },
  {
    type: 2, name: 'local-ws', label: '正向 WebSocket', protocol: 'WS',
    address: '127.0.0.1:6700',
    detail: '应用连接云崽，双向收发',
    tip: '云崽监听本机端口。应用通过 ws://主机:端口/ 接入。新版也可使用 /api 或 /event。'
  },
  {
    type: 3, name: 'local-api', label: '正向 HTTP', protocol: 'HTTP',
    address: '127.0.0.1:5700',
    detail: '应用请求云崽，调用 API',
    tip: '用 GET /get_status 测试。此端口只接收请求，收取事件还需反向 HTTP 或 WebSocket。'
  },
  {
    type: 4, name: 'app-events', label: '反向 HTTP', protocol: 'HTTP',
    address: 'http://127.0.0.1:5701/onebot/event',
    detail: '云崽向应用推送事件',
    tip: '填写接收 POST 的 URL。新版可配置 secret 校验签名，旧版本请核对是否支持上报鉴权。'
  }
]

function validateAddress (address, type) {
  if (type === 2 || type === 3) {
    const match = /^(?:\[[\da-f:.]+\]|[\w.-]+):(\d{1,5})$/i.exec(address)
    if (!match || +match[1] > 65535) return '监听地址请用 主机:端口 格式，端口范围为 0 到 65535。'
    try {
      new URL('http://' + address)
    } catch {
      return '请检查监听地址，IPv6 地址需要方括号。'
    }
    return ''
  }
  const valid = type === 1 ? /^wss?:\/\/[^\s]+$/i : /^https?:\/\/[^\s]+$/i
  const error = type === 1 ? '请输入完整的 ws:// 或 wss:// 地址。' : '请输入完整的 http:// 或 https:// 地址。'
  if (!valid.test(address) || /[\\\0]/.test(address)) return error
  try {
    const url = new URL(address)
    if (url.username || url.password || url.hash) return '地址中不能包含用户名、密码或 # 片段。'
  } catch {
    return error
  }
  return ''
}

const quote = JSON.stringify
const list = values => '[' + values.map(value => quote(value)).join(', ') + ']'
const split = text => [...new Set(text.split(/[,，]/).map(item => item.trim()))]

// 不输出选择“继承”的字段。显式的 0、false 和空前缀列表都要保留。
function overrides (options) {
  const rows = []
  const { strict = 'inherit', format, ignoreAt, onlyAt, ownPrefixes } = options
  if (strict !== 'inherit') rows.push(['    strictMode', strict === 'strict' ? 'true' : 'false'])
  if (format) rows.push(['    messagePostFormat', format])
  for (const [field, label, limit] of [
    ['heartbeatInterval', '心跳间隔', 86400],
    ['messageRetentionDays', '保留天数', 36500]
  ]) {
    const value = String(options[field] ?? '').trim()
    if (!value) continue
    if (!/^\d+$/.test(value) || Number(value) > limit) {
      return { error: label + '请填写 0 到 ' + limit + ' 的整数，或留空继承。' }
    }
    rows.push(['    ' + field, String(Number(value))])
  }
  if (ignoreAt) rows.push(['    ignoreOnlyReplyAt', ignoreAt])
  if (onlyAt || ownPrefixes) {
    rows.push(['    onlyReplyAt', ''])
    if (onlyAt) rows.push(['      enable', onlyAt])
    if (ownPrefixes) {
      const text = (options.prefixes ?? '').trim()
      const prefixes = text ? split(text) : []
      if (prefixes.includes('')) return { error: '请去掉多余的逗号，或清空整个前缀输入框。' }
      rows.push(['      prefix', list(prefixes)])
    }
  }
  return { rows }
}

export function buildConfig (connection, options = {}) {
  const { type } = connection
  const name = (options.name ?? connection.name).trim()
  const address = (options.address ?? connection.address).trim()
  const accounts = split(options.accounts ?? '123456789')
  if (!name || /[\r\n\0]/.test(name)) return { error: '请填写连接名称。' }
  const error = validateAddress(address, type)
  if (error) return { error }
  if (accounts.some(id => !id || /[\r\n\0]/.test(id))) return { error: '请填写账号，多个账号之间用逗号分隔。' }
  const all = accounts.some(id => id.toLowerCase() === 'all')
  if (all && accounts.length > 1) return { error: 'all 表示全部账号，不能与指定账号混用。' }
  const custom = overrides(options)
  if (custom.error) return custom
  const uin = all ? 'all' : accounts.length === 1 ? quote(accounts[0]) : list(accounts)
  const rows = [
    ['  - name', quote(name)],
    ['    type', String(type)],
    ['    address', quote(address)],
    ['    uin', uin],
    ['    accessKey', options.accessKey === 'Token' ? 'Token' : 'Bearer'],
    ['    accessToken', '"replace-with-your-token"']
  ]
  if (type === 3 && options.readOnly !== false) rows.push(['    allowedActions', '[get_status, get_login_info]'])
  rows.push(...custom.rows, ['    closed', String(!!options.closed)])
  if (!options.append) rows.unshift(['servers', ''])
  const yaml = rows.map(([key, value]) => key + (value ? ': ' + value : ':')).join('\n')
  return { rows, yaml }
}

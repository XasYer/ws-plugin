import { isIP } from 'node:net'
import { validId } from '../model/ids.js'
import { getUnsupportedConnectionLabel, normalizeConnectionType, isSupportedConnectionType, isReverse } from './connectionType.js'

export const defaults = {
  reconnectInterval: 5,
  maxReconnectAttempts: 0,
  pingInterval: 0,
  maxHeaderSize: 8192,
  maxPayload: 50 * 1024 * 1024,
  maxBufferedBytes: 8 * 1024 * 1024,
  requestTimeout: 15,
  maxPending: 128,
  rateLimitInterval: 500,
  role: 'Universal'
}

function check (valid, message) {
  if (!valid) throw new TypeError(message)
}

function integer (number, name, min = 0, max = 2147483647) {
  check(Number.isSafeInteger(number) && number >= min && number <= max, `${name} 必须是 ${min} 到 ${max} 之间的整数`)
}

function validObject (value) {
  return value && typeof value === 'object' && !Array.isArray(value)
}

function checkFormat (value) {
  check([1, 2, '1', '2', 'string', 'array'].includes(value), 'messagePostFormat 应为 1 / string 或 2 / array')
}

export function legacySwitch (value) {
  return value === 0 || value === 1 ? Boolean(value) : value
}

function checkFilter (filter, label, partial = false) {
  check(validObject(filter), `${label} 应为包含 enable 和 prefix 的对象`)
  if (!partial || Object.hasOwn(filter, 'enable')) {
    check(typeof legacySwitch(filter.enable) === 'boolean', `${label}.enable 应为布尔值`)
  }
  if (filter.prefix != null || (partial && Object.hasOwn(filter, 'prefix'))) {
    check([].concat(filter.prefix).every(prefix => typeof prefix === 'string' && prefix.length),
      `${label}.prefix 应为非空字符串或字符串列表`)
  }
}

function serverInteger (value, field, max) {
  const number = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value
  integer(number, field, 0, max)
  return number
}

/** 仅在运行时合并。显式 false、0、[] 都有独立含义，不能用逻辑或回退。 */
export function resolveServerSettings (server, global = {}) {
  const { name } = server
  const inherit = (key, fallback) => server[key] === undefined ? global[key] ?? fallback : server[key]
  const strictMode = inherit('strictMode', true)
  const ignoreOnlyReplyAt = legacySwitch(inherit('ignoreOnlyReplyAt', false))
  check(typeof strictMode === 'boolean', `${name} 的 strictMode 应为布尔值`)
  check(typeof ignoreOnlyReplyAt === 'boolean', `${name} 的 ignoreOnlyReplyAt 应为布尔值`)

  // 旧版 onlyReplyAt.<连接名> 是完整的独立规则。新版写在服务器中，可分别覆盖开关和前缀。
  const filters = global.onlyReplyAt ?? {}
  const legacy = name !== 'prefix' && name !== 'enable' && Object.hasOwn(filters, name)
  const base = legacy ? filters[name] : filters
  const local = server.onlyReplyAt
  if (local !== undefined) checkFilter(local, `${name} 的 onlyReplyAt`, true)
  const onlyReplyAt = {
    enable: legacySwitch(local?.enable ?? base.enable ?? false),
    prefix: [].concat(local?.prefix ?? base.prefix ?? [])
  }
  const format = server.messagePostFormat
  const messagePostFormat = format == null || format === '' || format === 0 || format === '0' ? global.messagePostFormat ?? 2 : format
  checkFormat(messagePostFormat)
  return {
    strictMode, ignoreOnlyReplyAt, onlyReplyAt, messagePostFormat,
    heartbeatInterval: serverInteger(inherit('heartbeatInterval', 5), `${name} 的 heartbeatInterval`, 86400),
    messageRetentionDays: serverInteger(inherit('messageRetentionDays', 0), `${name} 的 messageRetentionDays`, 36500)
  }
}

export function parseListenAddress (address) {
  const match = /^(?:\[([^\]]+)\]|([^:/\s?#@]+)):(\d{1,5})$/.exec(address)
  check(match && (!match[1] || isIP(match[1]) === 6), '监听地址应为 host:port 或 [IPv6]:port')
  const port = Number(match[3])
  integer(port, '端口', 0, 65535)
  return { host: match[1] ?? match[2], port }
}

function reverseUrl (type, address) {
  if (type === 4 && !address.includes('://')) address = 'http://' + address
  let url
  try {
    url = new URL(address)
  } catch {
    throw new TypeError('反向连接 URL 无效')
  }
  const schemes = type === 1 ? ['ws:', 'wss:'] : ['http:', 'https:']
  check(schemes.includes(url.protocol) && !url.hash, `地址应使用 ${schemes.join(' 或 ')} 协议且不含片段`)
  return url.href
}

/** 校验时仅规范运行时副本，避免把默认令牌、默认账号等写回用户 YAML。 */
export function normalizeServer (input, hostId = globalThis.Bot?.uin, global = {}) {
  check(validObject(input) && typeof input.name === 'string' && !!input.name.trim(), '缺少连接名称')
  const name = input.name.trim()
  check(validId(input.name), '连接名称不能包含换行或首尾空白')
  const type = normalizeConnectionType(input.type)
  const disabled = input.closed ?? input.close ?? false
  const closed = legacySwitch(disabled)
  if (getUnsupportedConnectionLabel(type)) return { ...input, name, type, closed: true }
  check(isSupportedConnectionType(type), `${name} 的连接类型无效`)
  check(typeof closed === 'boolean', `${name} 的 closed 应为布尔值`)
  const settings = resolveServerSettings(input, typeof global === 'boolean' ? { strictMode: global } : global)
  const data = { ...defaults, ...input, ...settings, name, type, closed }
  delete data.close
  delete data.rawName
  if (input.address === 'ws_address') data.closed = true
  if (data.closed) return data

  // 早期锅巴面板会给不适用的数字字段写空值。历史 HTTP 配置用 0 表示默认请求头大小。
  for (const [field, value] of Object.entries(defaults)) {
    if (data[field] == null || data[field] === '') data[field] = value
  }
  if (data.maxHeaderSize === 0 || data.maxHeaderSize === '0') data.maxHeaderSize = defaults.maxHeaderSize
  if (type === 1) {
    // 旧版把负重试次数视为不限次数。零间隔改用默认值，防止断线时持续空转。
    const raw = data.maxReconnectAttempts
    const attempts = typeof raw === 'string' && /^-\d+$/.test(raw) ? Number(raw) : raw
    if (Number.isSafeInteger(attempts) && attempts < 0) data.maxReconnectAttempts = 0
    if (data.reconnectInterval === 0 || data.reconnectInterval === '0') data.reconnectInterval = defaults.reconnectInterval
  }

  let uin = input.uin
  if (uin == null && !Array.isArray(hostId) && String(hostId) !== '88888') uin = hostId
  if (Array.isArray(uin)) {
    check(uin.length > 0 && uin.every(id => validId(id) && String(id).toLowerCase() !== 'all'), `${name} 的账号列表无效`)
    uin = [...new Map(uin.map(id => [String(id), id])).values()]
  } else {
    check(validId(uin), `${name} 需要指定 uin，长整数请加引号`)
    if (String(uin).toLowerCase() === 'all') uin = 'all'
  }
  data.uin = uin
  if (data.excludeUin != null) {
    check([].concat(data.excludeUin).every(validId), `${name} 的 excludeUin 无效`)
  }
  for (const field of ['noGroup', 'yesGroup']) {
    if (data[field] != null) check(Array.isArray(data[field]) && data[field].every(validId), `${name} 的 ${field} 应为群号数组`)
  }
  if (data.allowedActions != null) {
    check(Array.isArray(data.allowedActions) && data.allowedActions.every(action =>
      typeof action === 'string' && /^\.?[a-z_][a-z0-9_]*$/.test(action) && !/_(async|rate_limited)$/.test(action)),
    `${name} 的 allowedActions 应为不带异步或限速后缀的 API 名称数组`)
  }
  check(typeof data.address === 'string' && data.address.trim() && !/[\r\n\0]/.test(data.address), `${name} 的连接地址为空或包含无效字符`)
  data.address = data.address.trim()
  if (isReverse(type)) data.address = reverseUrl(type, data.address)
  else parseListenAddress(data.address)
  for (const field of ['accessKey', 'accessToken', 'secret']) {
    const value = data[field]
    if (value == null) continue
    check((typeof value === 'string' || Number.isSafeInteger(value)) && !/[\r\n]/.test(value), `${name} 的 ${field} 无效`)
    data[field] = String(value)
  }
  data.accessKey = data.accessKey?.trim() || 'Token'
  check(/^[a-zA-Z0-9_-]+$/.test(data.accessKey), `${name} 的 accessKey 无效`)
  if (isReverse(type) && data.accessToken) {
    check(/^[\x20-\x7e]+$/.test(data.accessToken), `${name} 的令牌必须能够写入 HTTP 请求头`)
  }
  for (const field of ['quickOperation', 'reportMeta', 'ignoreSelf']) {
    if (data[field] != null) check(typeof data[field] === 'boolean', `${field} 应为布尔值`)
  }
  for (const [field, min, max] of [
    ['reconnectInterval', 1, 86400], ['maxReconnectAttempts', 0], ['pingInterval', 0, 86400],
    ['maxHeaderSize', 1024, 1048576], ['maxPayload', 1], ['maxBufferedBytes', 1],
    ['requestTimeout', 1, 86400], ['maxPending', 1, 100000], ['rateLimitInterval', 0, 3600000]
  ]) {
    if (type !== 1 && ['reconnectInterval', 'maxReconnectAttempts'].includes(field)) continue
    if (typeof data[field] === 'string' && /^\d+$/.test(data[field])) data[field] = Number(data[field])
    integer(data[field], field, min, max)
  }
  if (type === 1) check(['Universal', 'API', 'Event'].includes(data.role), `${name} 的反向 WS role 无效`)
  return data
}

export function validateSettings (name, data, base, onInvalidServer) {
  check(validObject(data), `${name} 应为 YAML 对象`)
  for (const [key, defaultValue] of Object.entries(base)) {
    const value = data[key]
    if (typeof defaultValue === 'boolean') check(typeof value === 'boolean', `${key} 应为布尔值`)
    if (Array.isArray(defaultValue)) check(Array.isArray(value), `${key} 应为数组`)
  }
  if (name === 'ws-config') {
    integer(data.heartbeatInterval, 'heartbeatInterval', 0, 86400)
    integer(data.messageRetentionDays, 'messageRetentionDays', 0, 36500)
    checkFormat(data.messagePostFormat)
    checkFilter(data.onlyReplyAt, 'onlyReplyAt')
    for (const [key, filter] of Object.entries(data.onlyReplyAt)) {
      if (key !== 'prefix' && key !== 'enable') checkFilter(filter, `onlyReplyAt.${key}`)
    }
    const names = new Set()
    const servers = data.servers.filter((server, index) => {
      try {
        const normalized = normalizeServer(server, undefined, data)
        check(!names.has(normalized.name), `连接名称重复：${normalized.name}`)
        names.add(normalized.name)
        return true
      } catch (error) {
        if (!onInvalidServer) throw error
        onInvalidServer(index, error)
        return false
      }
    })
    return { ...data, servers }
  }
  if (name === 'msg-config') {
    integer(data.renderScale, 'renderScale', 50, 200)
    integer(data.howToMaster, 'howToMaster')
    integer(data.toImgID, 'toImgID', 0, 2)
    check([0, 1, false, true].includes(data.toImgNoTitle), 'toImgNoTitle 应为 0 或 1')
    for (const field of ['noMsgStart', 'noMsgInclude']) {
      check(data[field].every(item => typeof item === 'string' && item.length), `${field} 应由非空字符串组成`)
    }
    for (const field of ['noGroup', 'yesGroup']) check(data[field].every(validId), `${field} 含有无效群号`)
  }
  return data
}

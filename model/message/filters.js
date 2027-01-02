function textOf (item) {
  return item.type === 'text' ? item.data?.text ?? item.text : undefined
}

export function blockedMessage (event, segments, config) {
  if (config.tempMsgReport && event.message_type === 'private' && event.sub_type === 'group') return true
  const first = textOf(segments[0])
  if (typeof first === 'string' && config.noMsgStart.some(word => first.startsWith(word))) return true
  return segments.some(item => {
    const text = textOf(item)
    return typeof text === 'string' && config.noMsgInclude.some(word => text.includes(word))
  })
}

function stripPrefix (segments, prefixes, optional) {
  const index = optional ? segments.findIndex(item => item.type === 'text') : 0
  const text = index >= 0 ? textOf(segments[index]) : null
  const prefix = typeof text === 'string' && [].concat(prefixes ?? [])
    .find(value => typeof value === 'string' && value.length && text.startsWith(value))
  if (!prefix) return optional ? segments : null
  // 按完整前缀精确移除一次，不使用 trimStart(text, chars) 的字符集语义。
  const trimmed = text.slice(prefix.length).trim()
  const result = [...segments]
  const item = result[index]
  result[index] = item.data?.text != null
    ? { ...item, data: { ...item.data, text: trimmed } }
    : { ...item, text: trimmed }
  return result
}

export function filterForHost (segments, event, group, ignore, isMaster) {
  if (event.message_type === 'private' || !Number(group.onlyReplyAt) || !group.botAlias) return segments
  if (Number(group.onlyReplyAt) === 2 && isMaster) return segments
  if (ignore) return stripPrefix(segments, group.botAlias, true)
  if (event.atBot) return segments
  return stripPrefix(segments, group.botAlias, false)
}

/** 同一规则只裁剪一次。不同连接从原文分别判断云崽限制和本插件的前缀，互不消费。 */
export function groupReports (connections, segments, event, group, isMaster) {
  const hosted = new Map()
  const groups = new Map()
  // 只有缺少原始 ID 的引用才需要按连接的保留时间去数据库反查。
  const source = event.source
  const lookup = source?.message_id == null && (source?.seq != null || source?.rand != null)
  for (const connection of connections) {
    const { ignoreOnlyReplyAt: ignore, onlyReplyAt, messagePostFormat, messageRetentionDays } = connection.other
    if (!hosted.has(ignore)) hosted.set(ignore, filterForHost(segments, event, group, ignore, isMaster))
    const original = hosted.get(ignore)
    if (!original) continue
    const prefixes = onlyReplyAt.enable && !event.atBot ? onlyReplyAt.prefix : null
    const days = lookup ? messageRetentionDays : 0
    const key = JSON.stringify([ignore, prefixes, days])
    if (!groups.has(key)) {
      const message = prefixes ? stripPrefix(original, prefixes, false) : original
      groups.set(key, { message, formats: new Map(), messageRetentionDays: days })
    }
    const { message, formats } = groups.get(key)
    if (!message) continue
    const format = messagePostFormat === 'string' || Number(messagePostFormat) === 1 ? 'string' : 'array'
    if (!formats.has(format)) formats.set(format, [])
    formats.get(format).push(connection)
  }
  return [...groups.values()].filter(group => group.message)
}

import { mapKey } from '../ids.js'

const internalFields = new Set(['bot', 'group', 'member', 'friend', 'channel', 'guild', 'adapter', 'ws', 'socket', 'client'])

/** 仅复制协议需要的数据，避免修改宿主缓存，也避免展开 TRSS 的 bot / ws 引用。 */
export function publicFields (value) {
  if (value == null || typeof value !== 'object') return {}
  const result = {}
  for (const key of Object.keys(value)) {
    if (internalFields.has(key) || key === '__proto__') continue
    const item = value[key]
    if (item == null || ['number', 'string', 'boolean', 'bigint'].includes(typeof item)) result[key] = item
  }
  return result
}

export function asRecords (value, idField, cache) {
  if (value instanceof Map) return Array.from(value, ([id, row]) => ({ [idField]: id, ...publicFields(row) }))
  if (!Array.isArray(value)) return []
  return value.filter(row => row != null).map(row => {
    if (typeof row === 'object') return publicFields(row)
    return { [idField]: row, ...publicFields(cache?.get?.(mapKey(cache, row))) }
  })
}

export async function contactList (ctx, kind) {
  const isGroup = kind === 'Group'
  const field = isGroup ? 'group_id' : 'user_id'
  const rows = []
  for (const { bot, uin } of ctx.accounts) {
    const cache = isGroup ? bot.gl : bot.fl
    // all 模式下优先使用各账号独立缓存，避免触发全局代理和全量请求。
    const list = (ctx.accounts.length > 1 && cache instanceof Map ? cache : undefined) ??
      await bot[`get${kind}Array`]?.() ?? await bot[`get${kind}Map`]?.() ?? await bot[`get${kind}List`]?.() ?? cache
    for (const row of asRecords(list, field, cache)) {
      if (row[field] == null) continue
      if (!ctx.values.strict && ctx.accounts.length > 1) row.bot_id = uin
      rows.push(row)
    }
  }
  const ids = await (isGroup ? ctx.values.groups : ctx.values.users)(rows.map(row => row[field]))
  // asRecords 已复制每一行，不会改动宿主的通讯录。
  rows.forEach((row, index) => { row[field] = ids[index] })
  return rows
}

export async function contactInfo (contact, refresh) {
  if (!contact) return
  if (refresh && typeof contact.getInfo === 'function') return contact.getInfo(true)
  const info = typeof contact.info === 'function' ? await contact.info() : await contact.info
  return info ?? await contact.getInfo?.()
}

/** 只处理已知的身份字段，不递归修改消息正文、文件 ID 或适配器原对象。 */
export async function mapUserFields (rows, fields, values) {
  if (!values.strict || !Array.isArray(rows)) return rows
  const ids = await values.users(rows.flatMap(row => fields.map(key => row?.[key])))
  return rows.map((row, index) => {
    if (!row || typeof row !== 'object') return row
    const result = { ...row }
    fields.forEach((key, offset) => {
      if (row[key] != null) result[key] = ids[index * fields.length + offset]
    })
    return result
  })
}

import { findGroupId, findUserId, findMessageId } from '../model/db/index.js'
import plugin from '../../../lib/plugins/plugin.js'

const reg = /^#ws查询\s*(.+)$/
const formatTime = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit'
})
const groupQuery = { find: findGroupId, integers: ['id', 'custom', 'custom_id'], ids: ['group_id'] }
const userQuery = { find: findUserId, integers: ['id', 'custom', 'custom_id'], ids: ['user_id'] }
const messageQuery = {
  find: findMessageId,
  integers: ['id', 'time'],
  ids: ['self_id', 'message_id', 'user_id', 'group_id'],
  sequences: ['seq', 'rand']
}
const queries = new Map([
  ...['g', '-g', 'group'].map(type => [type, groupQuery]),
  ...['u', '-u', 'user'].map(type => [type, userQuery]),
  ...['m', '-m', 'msg', 'msg_id'].map(type => [type, messageQuery])
])

function parseInteger (value) {
  const number = Number(value)
  if (!/^-?\d+$/.test(value) || !Number.isSafeInteger(number)) throw new Error('参数必须为安全整数')
  return number
}

function stringId (value) {
  // 从含中文的命令截出的 Latin-1 字符串可能仍采用双字节存储，V8 序列化会保留这个差异。
  return /^[\x00-\xff]*$/.test(value) ? Buffer.from(value, 'latin1').toString('latin1') : value
}

function parseWhere (args, query) {
  let variants = [{}]
  for (const arg of args) {
    const separator = arg.indexOf('=')
    const key = arg.slice(0, separator)
    const value = arg.slice(separator + 1)
    if (separator <= 0 || !value || Object.hasOwn(variants[0], key)) throw new Error(`无效或重复的查询参数 ${arg}`)

    let values
    if (query.integers.includes(key)) {
      values = [parseInteger(value)]
    } else if (query.sequences?.includes(key)) {
      // 新表的序号可以是含前导零、平台前缀或超过安全整数范围的文本。
      values = [value]
    } else if (query.ids.includes(key)) {
      if (value.startsWith('string:')) values = [stringId(value.slice(7))]
      else if (value.startsWith('number:')) values = [parseInteger(value.slice(7))]
      else if (/^-?(0|[1-9]\d*)$/.test(value) && Number.isSafeInteger(Number(value))) values = [stringId(value), Number(value)]
      else values = [stringId(value)]
    } else {
      throw new Error(`不支持查询字段 ${key}`)
    }
    variants = variants.flatMap(where => values.map(id => ({ ...where, [key]: id })))
  }
  return variants
}

export class findDB extends plugin {
  constructor () {
    super({
      name: '[ws-plugin] 查询数据库',
      dsc: '[ws-plugin] 查询数据库',
      event: 'message',
      priority: 1,
      rule: [{ reg, fnc: 'findDB' }]
    })
  }

  async findDB (e) {
    if (!e.isMaster) return false
    const match = reg.exec(e.msg)
    if (!match) return false
    const [type, ...args] = match[1].trim().split(/\s+/)
    const query = queries.get(type)
    if (!query || !args.length) {
      await e.reply('用法：#ws查询 <u|g|m> 字段=值，例如 #ws查询 m id=1。原始 ID 可加 number: 或 string: 前缀指定类型。', true)
      return true
    }

    let variants
    try {
      variants = parseWhere(args, query)
    } catch (error) {
      await e.reply(error.message, true)
      return true
    }

    try {
      let result
      for (const where of variants) {
        result = await query.find(where)
        if (result) break
      }
      if (!result) {
        await e.reply('未找到匹配记录', true)
        return true
      }
      for (const field of ['createdAt', 'updatedAt']) {
        if (result[field] != null) result[field] = formatTime.format(new Date(result[field]))
      }
      await e.reply(Object.entries(result).map(([key, value]) => `${key}: ${value}`).join('\n'), true)
    } catch (error) {
      logger.error('[ws-plugin] 数据库查询失败', error.name)
      await e.reply('查询执行失败，请检查参数和数据库状态', true)
    }
    return true
  }
}

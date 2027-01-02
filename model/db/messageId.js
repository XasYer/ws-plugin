import { deserialize, serialize } from 'node:v8'
import { setImmediate as nextTurn } from 'node:timers/promises'
import { QueryTypes } from 'sequelize'
import { sequelize, DataTypes, Op } from './base.js'
import { numericId, wireJson } from '../ids.js'

const encodedFields = ['message_id', 'user_id', 'group_id']
const sequenceFields = ['seq', 'rand']
const defaultOrder = [['updatedAt', 'DESC'], ['id', 'DESC']]
const table = 'message_mappings'
export const messageIdTable = sequelize.define('message_mapping', {
  id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  self_id: { type: DataTypes.TEXT, allowNull: false },
  conversation: { type: DataTypes.TEXT, allowNull: false },
  message_id: { type: DataTypes.TEXT, allowNull: false },
  // TRSS 有的适配器直接用字符串 message_id 充当 seq。避免 SQLite 数值亲和性改变原始值。
  seq: DataTypes.TEXT,
  rand: DataTypes.TEXT,
  time: DataTypes.BIGINT,
  user_id: DataTypes.TEXT,
  group_id: DataTypes.TEXT,
  createdAt: DataTypes.BIGINT,
  updatedAt: DataTypes.BIGINT
}, {
  tableName: table,
  timestamps: false,
  indexes: [
    { unique: true, fields: ['self_id', 'message_id', 'conversation'] },
    { fields: ['self_id', 'conversation', 'seq', 'rand'] },
    { fields: ['updatedAt'] }
  ]
})

let legacyMaxId = 0

/** 旧表没有账号标识。保留原表和旧 ID，只允许显式的历史查询，不猜测所属 Bot。 */
export async function reserveLegacyMessageIds () {
  const select = sql => sequelize.query(sql, { type: QueryTypes.SELECT })
  const legacy = await select("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'message_ids'")
  if (!legacy.length) return
  const [row] = await select(`SELECT max(coalesce(max(id), 0),
    coalesce((SELECT seq FROM sqlite_sequence WHERE name = 'message_ids'), 0)) AS lastId FROM message_ids`)
  legacyMaxId = row.lastId
  if (!legacyMaxId) return
  await sequelize.transaction(async transaction => {
    const options = { transaction, replacements: [legacyMaxId] }
    await sequelize.query(`INSERT INTO sqlite_sequence(name, seq) SELECT '${table}', ?
      WHERE NOT EXISTS (SELECT 1 FROM sqlite_sequence WHERE name = '${table}')`, options)
    await sequelize.query(`UPDATE sqlite_sequence SET seq = max(seq, ?) WHERE name = '${table}'`, options)
  })
}

function conversation ({ group_id: group, user_id: user }) {
  if (group != null) return 'g:' + group
  if (user != null) return 'p:' + user
}

function encode (value) {
  if (value == null) return null
  return wireJson(value)
}

function encodeValues (values) {
  const result = { ...values }
  if (values.self_id != null) result.self_id = String(values.self_id)
  for (const field of sequenceFields) {
    if (values[field] != null) result[field] = String(values[field])
  }
  for (const field of encodedFields) {
    if (Object.hasOwn(values, field)) result[field] = encode(values[field])
  }
  return result
}

function unpack (row, legacy = false) {
  if (!row) return null
  delete row.conversation
  for (const field of sequenceFields) row[field] = numericId(row[field])
  for (const field of encodedFields) {
    if (row[field] != null) row[field] = legacy ? deserialize(Buffer.from(row[field], 'base64')) : JSON.parse(row[field])
  }
  return row
}

const pending = new Map()
const batchSize = 100
let writer

function keyOf (row) {
  return JSON.stringify([row.self_id, row.conversation, row.message_id])
}

// 一批最多 801 个绑定参数，兼容 SQLite 999 变量限制。复用主键，不消耗重复上报的自增序列。
// Sequelize 6 对 WITH 语句使用 sqlite3.all，能够取得 RETURNING 返回的全部映射。
async function writeBatch (batch) {
  const bind = { now: Date.now() }
  const fields = ['self_id', 'conversation', 'message_id', 'user_id', 'group_id', 'seq', 'rand', 'time']
  const tuples = batch.map(({ row }, i) => {
    const parameters = fields.map(field => {
      const key = field + i
      bind[key] = row[field] ?? null
      return '$' + key
    })
    return '(' + parameters.join(', ') + ')'
  })
  const rows = await sequelize.query(`WITH input(${fields.join(', ')}) AS (VALUES ${tuples.join(', ')})
    INSERT INTO "${table}" (id, ${fields.join(', ')}, createdAt, updatedAt)
    SELECT existing.id, input.*, $now, $now FROM input
      LEFT JOIN "${table}" existing USING (self_id, message_id, conversation)
      WHERE true
    ON CONFLICT DO UPDATE SET
      user_id = coalesce(excluded.user_id, user_id),
      seq = coalesce(excluded.seq, seq), rand = coalesce(excluded.rand, rand),
      time = coalesce(excluded.time, time), updatedAt = excluded.updatedAt
    RETURNING *`, { type: QueryTypes.SELECT, bind })
  // RETURNING 未保证顺序，不能用数组下标匹配调用者。
  const results = new Map(rows.map(row => [keyOf(row), unpack(row)]))
  for (const entry of batch) {
    const result = results.get(keyOf(entry.row))
    if (result) entry.resolve(result)
    else entry.reject(new Error('消息映射写入后未返回 ID'))
  }
}

async function flush () {
  while (pending.size) {
    const batch = []
    for (const [key, entry] of pending) {
      pending.delete(key)
      batch.push(entry)
      if (batch.length === batchSize) break
    }
    try {
      await writeBatch(batch)
    } catch (error) {
      for (const entry of batch) entry.reject(error)
    }
  }
  writer = undefined
}

export async function saveMessageId (values) {
  const chat = conversation(values)
  if (values.message_id == null || values.self_id == null || !chat) {
    throw new TypeError('保存消息需要 self_id、message_id 和会话 ID')
  }
  const row = { ...encodeValues(values), conversation: chat }
  const key = keyOf(row)
  const existing = pending.get(key)
  if (existing) {
    for (const field of ['user_id', 'seq', 'rand', 'time']) {
      if (row[field] != null) existing.row[field] = row[field]
    }
    return existing.promise
  }
  if (pending.size >= 8192) throw new Error('消息映射写入队列已满')
  const entry = { row }
  entry.promise = new Promise((resolve, reject) => {
    entry.resolve = resolve
    entry.reject = reject
  })
  pending.set(key, entry)
  writer ??= nextTurn().then(flush)
  return entry.promise
}

export function flushMessages () {
  return writer ?? Promise.resolve()
}

const readLegacy = async (where, order) => {
  const values = { ...where }
  for (const field of encodedFields) {
    if (values[field] != null) values[field] = serialize(values[field]).toString('base64')
  }
  const rows = await sequelize.getQueryInterface().select(null, 'message_ids', { where: values, order, limit: 1, raw: true })
  return unpack(rows[0], true)
}

function cutoff (days, now = Date.now()) {
  return now - days * 86400000
}

export async function findMessageId (where, order = defaultOrder, days = 0) {
  if (!where || !Object.keys(where).length || Object.values(where).includes(undefined)) return null
  const filters = encodeValues(where)
  if (days > 0) filters.updatedAt = { [Op.gte]: cutoff(days) }
  if (where.self_id != null && (where.group_id != null || where.user_id != null)) {
    filters.conversation = conversation(where)
    // 不同协议可能将同一个群号表示成字符串或数字。会话键已包含群号或私聊对象。
    if (where.group_id != null) delete filters.group_id
    else delete filters.user_id
  }
  const row = await messageIdTable.findOne({ where: filters, order, raw: true })
  if (!row && legacyMaxId && where.self_id == null && (where.id == null || where.id <= legacyMaxId)) {
    return readLegacy(where, order)
  }
  return unpack(row)
}

/** 原生 ID 只在 Bot 和会话内唯一。只取两行就能判定歧义，绝不退回按本地主键查找。 */
export async function findNativeMessages (accounts, id, target = {}, days = 0) {
  if (!accounts.length || id == null) return []
  const where = { self_id: accounts.map(String) }
  const chat = conversation(target)
  if (chat != null) where.conversation = chat
  const search = message_id => messageIdTable.findAll({
    where: { ...where, message_id: encode(message_id) }, limit: 2, raw: true
  })
  let rows = await search(id)
  // HTTP 查询串、表单和 CQ 码不携带数字类型。仅在没有精确命中时尝试等价的十进制类型。
  if (!rows.length && (typeof id === 'number' || typeof id === 'string')) {
    const alternate = typeof id === 'number' ? String(id) : numericId(id)
    if (alternate !== id) rows = await search(alternate)
  }
  // 先判定类型和账号是否唯一，再判断过期，避免误选另一账号或会话中的同号消息。
  if (days > 0 && rows.length === 1 && rows[0].updatedAt < cutoff(days)) return []
  return rows.map(row => unpack(row))
}

export async function updateMessageId (where, values) {
  if (['self_id', 'group_id', 'user_id', 'id', 'conversation'].some(key => Object.hasOwn(values, key))) {
    throw new TypeError('消息所属账号和会话不可修改')
  }
  return messageIdTable.update({ ...encodeValues(values), updatedAt: Date.now() }, { where: encodeValues(where) })
}

export function deleteMessageId (where) {
  return messageIdTable.destroy({ where: encodeValues(where) })
}

export async function pruneMessageIds (days, now = Date.now(), { include, exclude, isCurrent } = {}) {
  if (!Number.isSafeInteger(days) || days <= 0) return 0
  const where = { updatedAt: { [Op.lt]: cutoff(days, now) } }
  if (include) where.self_id = { [Op.in]: include }
  else if (exclude?.length) where.self_id = { [Op.notIn]: exclude }
  let count = 0
  while (true) {
    const rows = await messageIdTable.findAll({
      where, attributes: ['id'], limit: 500, raw: true
    })
    // 分批查询期间可能把某个账号改成永久保留，不能继续执行旧策略。
    if (!rows.length || (isCurrent && !isCurrent())) return count
    count += await messageIdTable.destroy({ where: { ...where, id: rows.map(row => row.id) } })
    if (rows.length < 500) return count
  }
}

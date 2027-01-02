import { sequelize, DataTypes, Op } from './base.js'
import { numericId, serializableId } from '../ids.js'

const cacheLimit = 8192
const batchSize = 250

// v3 可能直接复制了 data.db 的 Unix 秒或毫秒。Sequelize 的默认 SQLite 日期解析只接受文本。
function identityDate (value) {
  const timestamp = numericId(value)
  if (Number.isFinite(timestamp)) return new Date(Math.abs(timestamp) < 1e12 ? timestamp * 1000 : timestamp)
  if (typeof value === 'string' && /^\d{4}-\d\d-\d\d[ T]\d\d:\d\d:\d\d(?:\.\d+)?$/.test(value)) {
    return new Date(value.replace(' ', 'T') + 'Z')
  }
  return new Date(value)
}

export function createIdentityStore (name) {
  const field = `${name}_id`
  const model = sequelize.define(field, {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    [field]: { type: DataTypes.TEXT, allowNull: false },
    id_type: { type: DataTypes.STRING, allowNull: false },
    custom_id: { type: DataTypes.INTEGER, allowNull: true }
  }, { indexes: [{ unique: true, fields: [field, 'id_type'] }, { fields: ['custom_id'] }] })
  const table = model.getTableName()
  const cache = new Map()
  const pending = new Map()
  const reverse = new Map()
  let revision = 0

  function clearCache () {
    revision++
    cache.clear()
    pending.clear()
    reverse.clear()
  }

  // 用户绑定会改变已有映射。不能把并发中的旧查询结果写回新缓存。
  model.afterCreate(clearCache)
  model.afterBulkCreate(clearCache)
  model.afterUpsert(clearCache)
  model.afterBulkUpdate(clearCache)
  model.afterBulkDestroy(clearCache)
  model.afterUpdate(clearCache)
  model.afterDestroy(clearCache)

  function idValues (value) {
    value = serializableId(value)
    if (typeof value !== 'string' && typeof value !== 'number') throw new TypeError(`${field} must be a string or number`)
    if (typeof value === 'number' && !Number.isSafeInteger(value)) throw new RangeError(`${field} must be a safe integer`)
    return { [field]: String(value), id_type: typeof value }
  }

  function whereValues (where) {
    const result = { ...where }
    if (Object.hasOwn(result, field)) Object.assign(result, idValues(result[field]))
    if (Object.hasOwn(result, 'custom')) {
      const custom = result.custom
      delete result.custom
      // 已改绑的记录不能继续用旧自增号路由。按主键查询仍可显式传 id。
      result[Op.or] = [{ id: custom, custom_id: null }, { custom_id: custom }]
      if (result.like) {
        result[field] = Array.isArray(result.like)
          ? { [Op.or]: result.like.map(value => ({ [Op.like]: value })) }
          : { [Op.like]: result.like }
      }
      delete result.like
    }
    return result
  }

  function unpack (result) {
    if (!result) return null
    if (result.id_type === 'number') result[field] = Number(result[field])
    delete result.id_type
    if (result.createdAt != null) result.createdAt = identityDate(result.createdAt)
    if (result.updatedAt != null) result.updatedAt = identityDate(result.updatedAt)
    return result
  }

  async function save (value) {
    const values = idValues(value)
    await sequelize.query(
      `INSERT INTO "${table}" ("${field}", "id_type", "createdAt", "updatedAt") SELECT ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM "${table}" WHERE "${field}" = ? AND "id_type" = ?)`,
      { replacements: [values[field], values.id_type, new Date().toISOString(), new Date().toISOString(), values[field], values.id_type] }
    )
    const saved = await find({ [field]: value })
    if (saved) reverse.delete(saved.id)
    return saved
  }

  async function loadBatch (keys) {
    const read = () => model.findAll({
      attributes: [field, 'id', 'custom_id'],
      where: { [field]: keys, id_type: 'string' }, raw: true
    })
    let rows = await read()
    if (rows.length !== keys.length) {
      const existing = new Set(rows.map(row => row[field]))
      const missing = keys.filter(key => !existing.has(key))
      const now = new Date().toISOString()
      await sequelize.query(`WITH input(value) AS (VALUES ${missing.map(() => '(?)').join(',')})
        INSERT INTO "${table}" ("${field}", id_type, createdAt, updatedAt)
        SELECT value, 'string', ?, ? FROM input
        WHERE NOT EXISTS (SELECT 1 FROM "${table}" WHERE "${field}" = value AND id_type = 'string')`,
      { replacements: [...missing, now, now] })
      rows = await read()
      for (const row of rows) reverse.delete(row.id)
    }
    return new Map(rows.map(row => [row[field], row.custom_id ?? row.id]))
  }

  async function resolveMany (values) {
    const ids = values.map(value => {
      const id = numericId(value)
      // 列表里的可选字段沿用单条接口的空值语义，保持下标且不为缺失的 ID 分配主键。
      if (id == null || Number.isSafeInteger(id)) return id
      if (typeof id !== 'string' || !id.length) throw new TypeError(`无效的 ${field}，长整数请传入字符串`)
      return id
    })
    const result = new Map()
    const missing = []
    const waits = new Set()
    const currentRevision = revision
    for (const key of new Set(ids)) {
      if (typeof key !== 'string') continue
      if (cache.has(key)) result.set(key, cache.get(key))
      else if (pending.has(key)) waits.add(pending.get(key))
      else missing.push(key)
    }
    for (let i = 0; i < missing.length; i += batchSize) {
      const chunk = missing.slice(i, i + batchSize)
      const batch = loadBatch(chunk).finally(() => {
        for (const key of chunk) if (pending.get(key) === batch) pending.delete(key)
      })
      for (const key of chunk) pending.set(key, batch)
      waits.add(batch)
    }
    for (const batch of await Promise.all(waits)) {
      for (const [key, value] of batch) {
        result.set(key, value)
        if (currentRevision !== revision) continue
        cache.set(key, value)
        if (cache.size > cacheLimit) cache.delete(cache.keys().next().value)
      }
    }
    return ids.map(id => typeof id === 'string' ? result.get(id) : id)
  }

  // 显式绑定优先于碰巧相同的自增主键。
  function lookupOrder (custom) {
    return custom == null ? [['createdAt', 'DESC'], ['id', 'DESC']]
      : [[sequelize.literal(`custom_id = ${sequelize.escape(custom)}`), 'DESC'], ['updatedAt', 'DESC'], ['id', 'DESC']]
  }

  // 同号候选由调用方按 Bot 和群消歧。普通 QQ 号通常查不到映射，空结果也复用。
  // save 和 loadBatch 的 SQL 插入会按新 id 清除旧结果，ORM 写入通过上面的钩子失效。
  function lookupCandidates (custom) {
    if (reverse.has(custom)) return reverse.get(custom)
    const query = model.findAll({
      attributes: [field, 'id_type', 'custom_id'], where: whereValues({ custom }), order: lookupOrder(custom), raw: true
    }).then(rows => {
      // 同一个数字可能既是自动编号又是手动绑定。保留绑定信息，避免消歧时重复查库。
      const ids = Object.freeze(rows.map(row => unpack(row)[field]))
      const bindings = Object.freeze(rows.filter(row => row.custom_id != null).map(row => row[field]))
      return Object.freeze({ ids, bindings })
    })
    reverse.set(custom, query)
    if (reverse.size > cacheLimit) reverse.delete(reverse.keys().next().value)
    query.catch(() => {
      if (reverse.get(custom) === query) reverse.delete(custom)
    })
    return query
  }

  async function candidates (custom, { withBindings = false } = {}) {
    const result = await lookupCandidates(numericId(custom))
    return withBindings ? result : result.ids
  }

  async function find (where, order = lookupOrder(where.custom)) {
    return unpack(await model.findOne({ where: whereValues(where), order, raw: true }))
  }

  async function update (where, values) {
    if (typeof values !== 'object' || values === null) values = { custom_id: values }
    const changes = { ...values }
    if (Object.hasOwn(changes, 'custom')) {
      changes.custom_id = changes.custom
      delete changes.custom
    }
    // OneBot v11 用户号和群号为 int64，只有消息号受 int32 限制。SQLite INTEGER 可存下安全整数。
    if (changes.custom_id != null && !Number.isSafeInteger(changes.custom_id)) {
      throw new RangeError('custom_id must be a safe integer')
    }
    if (Object.hasOwn(changes, field)) Object.assign(changes, idValues(changes[field]))
    return model.update(changes, { where: whereValues(where) })
  }

  async function remove (where) {
    return model.destroy({ where: whereValues(where) })
  }

  return { model, save, find, update, remove, resolveMany, candidates }
}

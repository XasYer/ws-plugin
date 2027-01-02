import { existsSync } from 'node:fs'
import { QueryTypes, Sequelize, Transaction } from 'sequelize'
import { sequelize } from './base.js'
import { numericId } from '../ids.js'

const migrationVersion = 4
const sqliteOpenReadOnly = 1
const batchSize = 100
const maxInt32 = 2147483647
const minInt32 = -2147483648
const schemas = [
  { table: 'user_ids', key: 'user_id' },
  { table: 'group_ids', key: 'group_id' }
]

function int32 (value) {
  return Number.isInteger(value) && value >= minInt32 && value <= maxInt32 ? value : null
}

function binding (value) {
  const number = numericId(value)
  return Number.isSafeInteger(number) ? number : null
}

// Sequelize 的 SQLite DATETIME 解析器要求文本。部分旧库使用 Unix 秒或毫秒，直接插入会在反查时出错。
function timestamp (value) {
  const number = numericId(value)
  if (typeof number === 'string' && number.trim()) return number
  const ms = Number.isFinite(number) ? (Math.abs(number) < 1e12 ? number * 1000 : number) : 0
  const date = new Date(ms)
  return (Number.isFinite(date.getTime()) ? date : new Date(0)).toISOString().replace('T', ' ').replace('Z', ' +00:00')
}

async function migrateTable (legacy, sourceTransaction, transaction, schema, repairOnly) {
  const { table, key } = schema
  const columns = [key, 'id_type', 'custom_id', 'createdAt', 'updatedAt']
  const select = (sql, options = {}) => legacy.query(sql, {
    type: QueryTypes.SELECT, transaction: sourceTransaction, ...options
  })
  const write = (sql, options = {}) => sequelize.query(sql, { transaction, ...options })
  const stage = 'legacyMigrationRows'

  await write(`CREATE TEMP TABLE "${stage}" AS
    SELECT CAST(id AS INTEGER) AS sourceId, id AS preferredId, ${columns.join(', ')}
    FROM "${table}" WHERE 0`)
  let cursor = null
  // SQLite 整数超出 JavaScript 安全范围时，按原十进制字符串读取。
  const nativeIdSql = `CASE WHEN typeof(${key}) = 'integer' AND ${key} NOT BETWEEN -9007199254740991 AND 9007199254740991
    THEN CAST(${key} AS TEXT) ELSE ${key} END`
  const placeholders = '(' + Array(columns.length + 2).fill('?').join(', ') + ')'
  while (true) {
    const afterCursor = cursor == null ? '' : 'WHERE id > CAST($cursor AS INTEGER)'
    const rows = await select(`SELECT id, CAST(id AS TEXT) AS rowId, ${nativeIdSql} AS nativeId, custom, createdAt, updatedAt
      FROM "${table}" ${afterCursor} ORDER BY id LIMIT ${batchSize}`, cursor == null ? {} : { bind: { cursor } })
    if (!rows.length) break
    const values = rows.filter(row => row.nativeId != null).map(row => [
      row.rowId, int32(row.id), String(row.nativeId),
      typeof row.nativeId === 'number' && Number.isSafeInteger(row.nativeId) ? 'number' : 'string',
      binding(row.custom),
      // v3 保存了源库时间的原始值。修复时保持相同的排序及匹配规则，不能先格式化再比较。
      repairOnly ? row.createdAt : timestamp(row.createdAt ?? row.updatedAt),
      repairOnly ? row.updatedAt : timestamp(row.updatedAt ?? row.createdAt)
    ])
    if (values.length) {
      await write(`INSERT INTO temp."${stage}" VALUES ${values.map(() => placeholders).join(', ')}`,
        { replacements: values.flat() })
    }
    cursor = rows.at(-1).rowId
  }

  const candidates = `WITH candidates AS (
    SELECT *, ROW_NUMBER() OVER (PARTITION BY ${key}, id_type ORDER BY createdAt DESC, sourceId DESC) AS rank
    FROM temp."${stage}"
  )`
  if (repairOnly) {
    // v3 误把超过 int32 的旧账号绑定丢弃。只补回同一条未改动记录，不能复活已删除的身份或覆盖新绑定。
    await write(`${candidates}
      UPDATE "${table}" AS active SET custom_id = candidate.custom_id
      FROM candidates AS candidate
      WHERE candidate.rank = 1 AND candidate.custom_id NOT BETWEEN ${minInt32} AND ${maxInt32}
        AND active.${key} = candidate.${key} AND active.id_type = candidate.id_type
        AND active.custom_id IS NULL AND active.createdAt = candidate.createdAt AND active.updatedAt = candidate.updatedAt`)
    await write(`DROP TABLE temp."${stage}"`)
    return
  }
  const missing = `candidate.rank = 1 AND NOT EXISTS (
    SELECT 1 FROM "${table}" existing WHERE existing.${key} = candidate.${key} AND existing.id_type = candidate.id_type
  )`
  const values = columns.map(field => `candidate.${field}`).join(', ')
  // 先保留可用的旧主键，再为冲突或超出 int32 的记录分配新主键。
  await write(`${candidates}
    INSERT INTO "${table}" (id, ${columns.join(', ')})
    SELECT candidate.preferredId, ${values} FROM candidates candidate
    WHERE ${missing} AND candidate.preferredId IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM "${table}" existing WHERE existing.id = candidate.preferredId
    )`)
  await write(`${candidates}
    INSERT INTO "${table}" (${columns.join(', ')})
    SELECT ${values} FROM candidates candidate WHERE ${missing} ORDER BY candidate.sourceId`)
  await write(`DROP TABLE temp."${stage}"`)
}

export async function migrateLegacyDatabase (path) {
  if (!existsSync(path)) return
  const version = transaction => sequelize.query('PRAGMA user_version', { type: QueryTypes.SELECT, transaction })
  const [state] = await version()
  if (state.user_version >= migrationVersion) return

  try {
    await sequelize.transaction({ type: Transaction.TYPES.IMMEDIATE }, async transaction => {
      const [current] = await version(transaction)
      if (current.user_version >= migrationVersion) return
      const legacy = new Sequelize({
        dialect: 'sqlite',
        storage: path,
        dialectOptions: { mode: sqliteOpenReadOnly },
        logging: false
      })
      try {
        await legacy.transaction(async sourceTransaction => {
          const tables = await legacy.query("SELECT name FROM sqlite_schema WHERE type = 'table'", {
            type: QueryTypes.SELECT, transaction: sourceTransaction
          })
          const available = schemas.filter(schema => tables.some(table => table.name === schema.table))
          if (!available.length) return
          for (const schema of available) await migrateTable(legacy, sourceTransaction, transaction, schema, current.user_version === 3)
          await sequelize.query(`PRAGMA user_version = ${migrationVersion}`, { transaction })
        })
      } finally {
        await legacy.close()
      }
    })
  } catch (error) {
    // 已经成功导入过的库可以独立运行。残留的 data.db 损坏或不可读时，保留标记供下次修复。
    if (state.user_version === 3) {
      logger.warn('[ws-plugin] 无法从 data.db 补回旧版的大号绑定，已保留当前库。请检查旧库的可读性和结构，重启后会重试', error.name)
      return
    }
    throw new Error(`旧数据库 data.db 迁移失败，已回滚导入：${error.message}`, { cause: error })
  }
}

import { existsSync } from 'node:fs'
import { QueryTypes, Sequelize, Transaction } from 'sequelize'
import { sequelize } from './base.js'

const migrationVersion = 3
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

async function migrateTable (legacy, sourceTransaction, transaction, schema) {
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
      int32(row.custom), row.createdAt, row.updatedAt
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
          for (const schema of available) await migrateTable(legacy, sourceTransaction, transaction, schema)
          await sequelize.query(`PRAGMA user_version = ${migrationVersion}`, { transaction })
        })
      } finally {
        await legacy.close()
      }
    })
  } catch (error) {
    throw new Error(`旧数据库 data.db 迁移失败，已回滚导入：${error.message}`, { cause: error })
  }
}

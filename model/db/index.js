import { fileURLToPath } from 'node:url'
import { sequelize } from './base.js'
import { migrateLegacyDatabase } from './migrateLegacy.js'
import { saveMessageId, findMessageId, updateMessageId, deleteMessageId, messageIdTable, reserveLegacyMessageIds, pruneMessageIds } from './messageId.js'
import { saveUserId, findUserId, updateUserId, deleteUserId, userIdTable } from './userId.js'
import { saveGroupId, findGroupId, updateGroupId, deleteGroupId, groupIdTable } from './groupId.js'

// 首次查询同时建立连接并确认批量写入依赖的 RETURNING 可用，在修改表结构之前提示旧驱动。
const { version } = await sequelize.query('SELECT sqlite_version() AS version', { plain: true })
const [major, minor] = version.split('.').map(Number)
if (major < 3 || (major === 3 && minor < 35)) {
  throw new Error(`ws-plugin 需要 SQLite 3.35.0 或更高版本，当前为 ${version}。请升级宿主 SQLite 驱动`)
}
await sequelize.query('PRAGMA busy_timeout = 5000')
await sequelize.query('PRAGMA journal_mode = WAL')
await sequelize.sync()
await reserveLegacyMessageIds()
for (const model of [userIdTable, groupIdTable, messageIdTable]) {
  const table = model.getTableName()
  await sequelize.query(`CREATE TRIGGER IF NOT EXISTS "${table}_int32_limit" AFTER INSERT ON "${table}" WHEN NEW.id > 2147483647 BEGIN SELECT RAISE(ABORT, 'int32 id limit reached'); END`)
}
await migrateLegacyDatabase(fileURLToPath(new URL('./data.db', import.meta.url)))

export { getUserIds, userCandidates } from './userId.js'
export { getGroupIds, groupCandidates } from './groupId.js'
export {
  saveMessageId, findMessageId, updateMessageId, deleteMessageId, pruneMessageIds,
  saveUserId, findUserId, updateUserId, deleteUserId,
  saveGroupId, findGroupId, updateGroupId, deleteGroupId,
  messageIdTable, userIdTable, groupIdTable
}

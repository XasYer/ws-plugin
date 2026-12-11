import { fileURLToPath } from 'node:url'
import { sequelize } from './base.js'
import { migrateLegacyDatabase } from './migrateLegacy.js'
import { saveMessageId, findMessageId, updateMessageId, deleteMessageId, messageIdTable } from './messageId.js'
import { saveUserId, findUserId, updateUserId, deleteUserId, userIdTable } from './userId.js'
import { saveGroupId, findGroupId, updateGroupId, deleteGroupId, groupIdTable } from './groupId.js'

await sequelize.authenticate()
await sequelize.sync()
for (const model of [userIdTable, groupIdTable, messageIdTable]) {
  const table = model.getTableName()
  await sequelize.query(`CREATE TRIGGER IF NOT EXISTS "${table}_int32_limit" AFTER INSERT ON "${table}" WHEN NEW.id > 2147483647 BEGIN SELECT RAISE(ABORT, 'int32 id limit reached'); END`)
}
await migrateLegacyDatabase(fileURLToPath(new URL('./data.db', import.meta.url)))

export {
  saveMessageId, findMessageId, updateMessageId, deleteMessageId,
  saveUserId, findUserId, updateUserId, deleteUserId,
  saveGroupId, findGroupId, updateGroupId, deleteGroupId,
  messageIdTable, userIdTable, groupIdTable
}

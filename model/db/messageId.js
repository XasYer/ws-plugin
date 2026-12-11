import { sequelize, DataTypes, encode, decode } from './base.js'

const encodedFields = ['message_id', 'user_id', 'group_id']
const messageIdTable = sequelize.define('message_id', {
  id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  message_id: { type: DataTypes.TEXT, unique: true, allowNull: false },
  seq: DataTypes.BIGINT,
  rand: DataTypes.BIGINT,
  time: DataTypes.BIGINT,
  user_id: DataTypes.TEXT,
  group_id: DataTypes.TEXT
})

function encodeValues (values) {
  const result = { ...values }
  for (const field of encodedFields) {
    if (Object.hasOwn(result, field) && result[field] !== undefined) result[field] = encode(result[field])
  }
  return result
}

function unpack (row) {
  if (!row) return null
  const result = row.get({ plain: true })
  for (const field of encodedFields) result[field] = decode(result[field])
  return result
}

async function saveMessageId (values) {
  if (values.message_id == null) throw new TypeError('message_id is required')
  const encoded = encodeValues(values)
  const existing = await messageIdTable.findOne({ where: { message_id: encoded.message_id }, attributes: ['id'] })
  if (existing) {
    await messageIdTable.update(encoded, { where: { id: existing.id } })
  } else {
    await messageIdTable.upsert(encoded)
  }
  return findMessageId({ message_id: values.message_id })
}

async function findMessageId (where, order = [['updatedAt', 'DESC'], ['id', 'DESC']]) {
  return unpack(await messageIdTable.findOne({ where: encodeValues(where), order }))
}

async function updateMessageId (where, values) {
  return messageIdTable.update(encodeValues(values), { where: encodeValues(where) })
}

async function deleteMessageId (where) {
  return messageIdTable.destroy({ where: encodeValues(where) })
}

export { messageIdTable, saveMessageId, findMessageId, updateMessageId, deleteMessageId }

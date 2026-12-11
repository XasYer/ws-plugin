import { sequelize, DataTypes, Op, checkInt32 } from './base.js'

export function createIdentityStore (name) {
  const field = `${name}_id`
  const model = sequelize.define(field, {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    [field]: { type: DataTypes.TEXT, allowNull: false },
    id_type: { type: DataTypes.STRING, allowNull: false },
    custom_id: { type: DataTypes.INTEGER, allowNull: true }
  }, { indexes: [{ unique: true, fields: [field, 'id_type'] }, { fields: ['custom_id'] }] })

  function idValues (value) {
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
      result[Op.or] = [{ id: custom }, { custom_id: custom }]
      if (result.like) {
        result[field] = Array.isArray(result.like)
          ? { [Op.or]: result.like.map(value => ({ [Op.like]: value })) }
          : { [Op.like]: result.like }
      }
      delete result.like
    }
    return result
  }

  function unpack (row) {
    if (!row) return null
    const result = row.get({ plain: true })
    if (result.id_type === 'number') result[field] = Number(result[field])
    delete result.id_type
    return result
  }

  async function save (value) {
    const values = idValues(value)
    const table = model.getTableName()
    await sequelize.query(
      `INSERT INTO "${table}" ("${field}", "id_type", "createdAt", "updatedAt") SELECT ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM "${table}" WHERE "${field}" = ? AND "id_type" = ?)`,
      { replacements: [values[field], values.id_type, new Date().toISOString(), new Date().toISOString(), values[field], values.id_type] }
    )
    return find({ [field]: value })
  }

  async function find (where, order = [['createdAt', 'DESC'], ['id', 'DESC']]) {
    return unpack(await model.findOne({ where: whereValues(where), order }))
  }

  async function update (where, values) {
    if (typeof values !== 'object' || values === null) values = { custom_id: values }
    const changes = { ...values }
    if (Object.hasOwn(changes, 'custom')) {
      changes.custom_id = changes.custom
      delete changes.custom
    }
    checkInt32(changes.custom_id, 'custom_id')
    if (Object.hasOwn(changes, field)) Object.assign(changes, idValues(changes[field]))
    return model.update(changes, { where: whereValues(where) })
  }

  async function remove (where) {
    return model.destroy({ where: whereValues(where) })
  }

  return { model, save, find, update, remove }
}

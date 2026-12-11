import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { serialize, deserialize } from 'node:v8'
import { Sequelize, DataTypes, Op } from 'sequelize'

const directory = dirname(fileURLToPath(import.meta.url))
const sequelize = new Sequelize({
  dialect: 'sqlite',
  storage: resolve(directory, 'data-v3.db'),
  logging: false
})

function encode (value) {
  return value == null ? null : serialize(value).toString('base64')
}

function decode (value) {
  return value == null ? null : deserialize(Buffer.from(value, 'base64'))
}

function checkInt32 (value, name) {
  if (value != null && (!Number.isInteger(value) || value < -2147483648 || value > 2147483647)) {
    throw new RangeError(`${name} must be a signed int32`)
  }
}

export { sequelize, DataTypes, Op, encode, decode, checkInt32 }

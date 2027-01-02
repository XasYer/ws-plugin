import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Sequelize, DataTypes, Op } from 'sequelize'

const directory = dirname(fileURLToPath(import.meta.url))
const sequelize = new Sequelize({
  dialect: 'sqlite',
  storage: resolve(directory, 'data-v3.db'),
  logging: false
})

export { sequelize, DataTypes, Op }

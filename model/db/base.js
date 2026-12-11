import { dirname, resolve } from 'path'
import { fileURLToPath } from 'url'
import TaskQueue from './TaskQueue.js'
import fs from 'fs'
import YAML from 'yaml'
import { Sequelize, DataTypes, Op } from 'sequelize'

const dbDirectory = dirname(fileURLToPath(import.meta.url))
const sequelize = new Sequelize({
  dialect: 'sqlite',
  storage: resolve(dbDirectory, 'data.db'),
  logging: false
})

await sequelize.authenticate()

// ReferenceError: Cannot access 'Config' before initialization 呜呜
function getConfig (key) {
  let defConfig, config
  try {
    defConfig = YAML.parse(
      fs.readFileSync('./plugins/ws-plugin/config/default_config/msg-config.yaml', 'utf8')
    )[key]
    config = YAML.parse(
      fs.readFileSync('./plugins/ws-plugin/config/config/msg-config.yaml', 'utf8')
    )[key]
    config = Number(config)
  } catch (error) { }
  return typeof config === 'number' ? config : defConfig
}
const taskQueueConfig = getConfig('taskQueue')
let shouldCancel = false
let executeSync

if (taskQueueConfig > 0) {
  const taskQueue = new TaskQueue(taskQueueConfig)
  executeSync = (callback) => {
    if (shouldCancel) {
      // eslint-disable-next-line prefer-promise-reject-errors
      return Promise.reject('Cancelled')
    }
    return taskQueue.runTask(callback)
  }
} else {
  executeSync = (callback) => {
    return callback()
  }
}

export {
  sequelize,
  DataTypes,
  Op,
  executeSync
}

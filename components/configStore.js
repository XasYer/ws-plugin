import { EventEmitter } from 'node:events'
import { existsSync, mkdirSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import chokidar from 'chokidar'
import { readDocument, replaceServers, setOption, writeDocument } from './YamlReader.js'
import { commentServerExamples, syncTemplate } from './configComments.js'
import { migrateCommentStyle, migrateConnectionTypes } from './configMigration.js'
import { legacySwitch, validateSettings } from './settings.js'
import { cfgSchema } from '../config/system/cfg_system.js'

export const sections = ['ws-config', 'msg-config', 'notice-config', 'request-config']

const legacySwitches = new Set([
  'ignoreOnlyReplyAt', 'disconnectToMaster', 'reconnectToMaster', 'firstconnectToMaster', 'muteStop', 'tempMsgReport',
  'groupAdmin', 'groupDecrease', 'groupIncrease', 'groupBan', 'friendIncrease', 'groupRecall', 'friendRecall',
  'groupPoke', 'friendAdd', 'groupInvite', 'groupAdd'
])

const registered = new Map(sections.map(name => [name, new Map()]))
for (const { cfg } of Object.values(cfgSchema)) {
  for (const [key, option] of Object.entries(cfg)) registered.get(option.fileName)?.set(key, option)
}
registered.get('ws-config').set('onlyReplyAt', { def: { enable: false, prefix: [] } })
for (const key of ['noMsgStart', 'noMsgInclude', 'noGroup', 'yesGroup']) registered.get('msg-config').set(key, { def: [] })

// 冷启动没有上次的模板，只认对应文件中登记过的选项。未知字段留给用户。
function retiredOptions (name, document, template) {
  const result = new Map()
  for (const [key, option] of registered.get(name)) {
    if (document.has(key) && !template.document.has(key)) result.set(key, option.desc)
  }
  return result
}

function snapshot (name, base, values, onInvalidServer) {
  const result = { ...base, ...values }
  // 模板删项后，旧运行代码依赖的数值、列表和前缀规则仍有安全回退。只补运行时副本。
  for (const [key, { def }] of registered.get(name)) {
    if (!Object.hasOwn(result, key) && (typeof def !== 'boolean' || key === 'strictMode')) result[key] = structuredClone(def)
  }
  // 旧版命令和手工 YAML 可能将数字选项保存成十进制字符串。仅校正运行时类型。
  for (const [key, fallback] of Object.entries(base)) {
    const value = result[key]
    if (typeof fallback === 'number' && typeof value === 'string' && /^\d+$/.test(value)) result[key] = Number(value)
    if (typeof fallback === 'boolean' && legacySwitches.has(key)) result[key] = legacySwitch(value)
  }
  if (name === 'ws-config') {
    // 默认文件里的 servers 仅是示例，永远不作为缺失配置的回退值。
    result.servers = Object.hasOwn(values, 'servers') ? values.servers : []
    if (result.onlyReplyAt && typeof result.onlyReplyAt === 'object' && !Array.isArray(result.onlyReplyAt)) {
      result.onlyReplyAt = { enable: false, prefix: [], ...result.onlyReplyAt }
      result.onlyReplyAt.enable = legacySwitch(result.onlyReplyAt.enable)
      for (const [key, filter] of Object.entries(result.onlyReplyAt)) {
        if (key !== 'prefix' && filter && (filter.enable === 0 || filter.enable === 1)) {
          result.onlyReplyAt[key] = { ...filter, enable: legacySwitch(filter.enable) }
        }
      }
    }
  }
  return validateSettings(name, result, base, onInvalidServer)
}

/** 所有写入口先校验，再原子替换并发布同一份快照。监听器只负责外部编辑。 */
export class ConfigStore extends EventEmitter {
  constructor (directory) {
    super()
    this.directory = directory
    this.defaults = new Map()
    this.syncedTemplates = new Map()
    this.values = new Map()
    this.current = new Map()
    this.invalid = new Set()
    mkdirSync(join(directory, 'config'), { recursive: true })
    for (const name of sections) {
      const template = this.readTemplate(name)
      this.defaults.set(name, template.values)
      try {
        this.reload(name, true, template)
      } catch (error) {
        this.invalid.add(name)
        const fallback = name === 'msg-config' ? '暂停事件上报' : '暂用默认配置'
        logger.error(`[ws-plugin] ${name}.yaml 配置无效，保留原文件并${fallback}：${error.message}`)
        this.publish(name, {}, snapshot(name, this.defaults.get(name), {}))
      }
    }
  }

  file (name, type = 'config') {
    if (!sections.includes(name) || !['config', 'default_config'].includes(type)) throw new Error('未知配置文件')
    return join(this.directory, type, name + '.yaml')
  }

  readTemplate (name) {
    const document = readDocument(this.file(name, 'default_config'))
    if (name === 'ws-config') migrateConnectionTypes(document)
    const values = document.toJS()
    let examples
    if (name === 'ws-config') {
      if (document.has('servers') && !Array.isArray(values.servers)) throw new TypeError('默认配置的 servers 应为数组')
      examples = commentServerExamples(document)
    }
    // 模板可能正在被外部编辑。校验全局默认值后再尝试与用户文件合并。
    snapshot(name, values, {})
    return { document, values, examples }
  }

  publish (name, values, next) {
    const previous = this.current.get(name)
    this.values.set(name, values)
    if (isDeepStrictEqual(previous, next)) return
    this.current.set(name, next)
    this.emit('change', name, next, previous)
  }

  reload (name, initial = false, template = this.readTemplate(name)) {
    const file = this.file(name)
    const create = initial && !existsSync(file)
    const document = create ? template.document.clone() : readDocument(file)
    const migrated = name === 'ws-config' && migrateConnectionTypes(document)
    if (migrated && !template) template = this.readTemplate(name)
    const defaults = template?.values ?? this.defaults.get(name)
    const previous = this.syncedTemplates.get(name)
    const restored = initial && !create && migrateCommentStyle(document, template.document)
    const synced = !create && template && syncTemplate(document, template, previous, {
      retired: previous ? undefined : retiredOptions(name, document, template),
      checkMissing: initial || migrated || this.invalid.has(name)
    })
    const values = document.toJS()
    // 冷启动时只跳过出错的连接。已有可用快照时，热更新必须整份校验通过。
    let partial = false
    const recover = (index, error) => {
      partial = true
      logger.error(`[ws-plugin] 已跳过第 ${index + 1} 条连接，原文件未改动：${error.message}`)
    }
    const next = snapshot(name, defaults, values, initial ? recover : undefined)
    if (partial) this.invalid.add(name)
    else {
      let saved = true
      if (create || migrated || restored || synced) {
        try {
          writeDocument(file, document)
        } catch (error) {
          // 只读部署也应能加载校验通过的配置。
          if (!['EACCES', 'EPERM', 'EROFS', 'ENOSPC', 'EBUSY'].includes(error.code)) throw error
          saved = false
          logger.warn(`[ws-plugin] ${name}.yaml 无法写回，已在内存中应用配置：${error.code}`)
        }
      }
      if (template) {
        this.defaults.set(name, defaults)
        // 只改说明时保留上次实际写入的模板，下一次增删字段仍能识别旧说明。
        if (saved && (!previous || create || synced)) this.syncedTemplates.set(name, template)
      }
      this.invalid.delete(name)
    }
    this.publish(name, values, next)
  }

  startWatching () {
    if (this.watcher) return this.watcher
    const pending = new Map()
    const reload = file => {
      const name = basename(file, '.yaml')
      const update = basename(dirname(file)) === 'default_config'
      try {
        // 如果模板更新时用户文件尚未写完，等用户文件恢复有效后重试本次合并。
        if (update) {
          pending.delete(name)
          pending.set(name, this.readTemplate(name))
        }
        const template = pending.get(name) ?? (this.invalid.has(name) ? this.readTemplate(name) : null)
        this.reload(name, false, template)
        pending.delete(name)
      } catch (error) {
        const folder = update ? 'default_config' : 'config'
        logger.error(`[ws-plugin] ${folder}/${name}.yaml 更新失败，继续使用上次有效配置：${error.message}`)
      }
    }
    const templates = sections.map(name => this.file(name, 'default_config'))
    const files = [...sections.map(name => this.file(name)), ...templates]
    // 重新加载服务前，配置可能在监听暂停期间被修改。先同步快照再启动端口。
    if (this.hasWatched) templates.forEach(reload)
    this.hasWatched = true
    this.watcher = chokidar.watch(files, {
      ignoreInitial: true, awaitWriteFinish: { stabilityThreshold: 150, pollInterval: 50 }
    }).on('add', reload).on('change', reload).on('error', error => logger.error('[ws-plugin] 配置监听异常', error.message))
    return this.watcher
  }

  async stopWatching () {
    const watcher = this.watcher
    this.watcher = null
    await watcher?.close()
  }

  getDefOrConfig (name) { return this.current.get(name) }
  get reportingEnabled () { return !this.invalid.has('msg-config') }
  getdefSet (name) { return this.defaults.get(name) }
  getConfig (name) { return this.values.get(name) }
  getCfg () { return Object.assign({}, ...this.current.values()) }

  prepareChanges (name, changes) {
    const file = this.file(name)
    const document = readDocument(file)
    const defaults = this.defaults.get(name)
    if (name === 'ws-config' && migrateConnectionTypes(document)) {
      // 文件被外部替换后，命令可能比监听器先执行。与启动迁移使用同一份完整模板。
      const template = this.readTemplate(name)
      syncTemplate(document, template, this.syncedTemplates.get(name), { checkMissing: true })
    }
    for (const [key, value] of Object.entries(changes)) {
      if (!Object.hasOwn(defaults, key)) throw new Error(`未知配置项：${key}`)
      if (key === 'servers') {
        if (this.invalid.has(name)) throw new Error('请先修复 ws-config.yaml 中的无效连接，避免覆盖被跳过的配置')
        if (!isDeepStrictEqual(document.toJS().servers, this.values.get(name)?.servers)) {
          throw new Error('连接列表在外部被修改，请检查配置文件并等待重新加载后再试')
        }
        replaceServers(document, value)
      } else setOption(document, key, value)
    }
    const values = document.toJS()
    const next = snapshot(name, defaults, values)
    return { name, file, document, values, next }
  }

  modifySections (updates) {
    const prepared = Array.from(updates, ([name, changes]) => this.prepareChanges(name, changes))
    for (const { name, file, document, values, next } of prepared) {
      writeDocument(file, document)
      this.invalid.delete(name)
      this.publish(name, values, next)
    }
  }

  modifyMany (name, changes) {
    this.modifySections([[name, changes]])
  }

  modify (name, key, value) { this.modifyMany(name, { [key]: value }) }

  modifyarr (name, key, value, category = 'add') {
    const array = this.getDefOrConfig(name)[key]
    const next = category === 'add' ? [...array, value] : array.filter(item => !isDeepStrictEqual(item, value))
    this.modify(name, key, next)
  }

  setArr (name, key, index, value) {
    const array = [...this.getDefOrConfig(name)[key]]
    array[index] = value
    this.modify(name, key, array)
  }

  saveAppliedServer (server) {
    const servers = [...this.getDefOrConfig('ws-config').servers]
    const index = servers.findIndex(item => item.name === server.name)
    servers[index < 0 ? servers.length : index] = server
    this.modify('ws-config', 'servers', servers)
  }

  delServersArr (name) {
    const servers = this.getDefOrConfig('ws-config').servers
    if (servers.some(server => server.name === name)) {
      this.modify('ws-config', 'servers', servers.filter(server => server.name !== name))
    }
  }
}

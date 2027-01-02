import plugin from '../../../lib/plugins/plugin.js'
import Config from '../components/Config.js'
import Version from '../components/Version.js'
import { retentionPlan } from '../components/retention.js'
import { initWebSocket, clearWebSocket } from '../components/WebSocket.js'
import { clearContexts, pruneContexts } from '../model/context.js'
import { pruneMessageIds } from '../model/db/index.js'
import { flushMessages } from '../model/db/messageId.js'
import { clearTemp } from '../model/temp.js'
import { onMessage } from './message/message.js'
import { onNotice } from './notice/notice.js'
import { onRequest } from './request/request.js'

const reportedDirectly = new WeakSet()
const handlers = {
  async message (event) {
    if (Config.reportUnhandledOnly) return
    reportedDirectly.add(event)
    await onMessage(event)
  },
  notice: onNotice,
  request: onRequest
}
let owner
let transition = Promise.resolve()

// 热重载时前后两次 init 和旧实例的清理回调可能交错。所有实例共享一次生命周期切换。
function serialize (operation) {
  const result = transition.then(operation)
  transition = result.catch(() => {})
  return result
}

/** 由云崽加载器管理连接、监听器和定时任务，重复加载时不重复上报。 */
export class WsService extends plugin {
  constructor () {
    super({
      name: '[ws-plugin] OneBot 服务',
      event: 'message',
      priority: 999999,
      rule: [{
        // 由加载器在匹配时读取，热切换开关无需重新注册规则或改写宿主的 deal。
        get reg () { return Config.reportUnhandledOnly ? /.*/ : /(?!)/ },
        fnc: 'reportUnhandled',
        log: false
      }]
    })
    // Miao 的基类构造器会丢弃 task.name，加载器又要求 name 非空，因此在 super 后登记。
    this.task = {
      name: '[ws-plugin] 清理过期缓存',
      cron: '0 0 0 * * *',
      fnc: async () => {
        // Windows 可能仍有媒体文件被占用，临时文件和数据库各自清理。
        try {
          await clearTemp()
        } catch (error) {
          logger.warn('[ws-plugin] 清理临时文件失败', error.message)
        }
        try {
          // 冷启动跳过的连接可能需要更长的保留时间，配置修复前暂停删除。
          if (Config.invalid.has('ws-config')) return
          const settings = Config.getDefOrConfig('ws-config')
          const isCurrent = () => settings === Config.getDefOrConfig('ws-config') && !Config.invalid.has('ws-config')
          const now = Date.now()
          let removed = 0
          for (const scope of retentionPlan(settings)) {
            if (!isCurrent()) break
            removed += await pruneMessageIds(scope.days, now, { ...scope, isCurrent })
          }
          if (removed) logger.info(`[ws-plugin] 清理了 ${removed} 条过期消息映射`)
        } catch (error) {
          logger.error('[ws-plugin] 清理过期消息映射失败', error.message)
        }
      }
    }
  }

  async init () {
    await this.start()
    this.addCleanup?.(() => this.stop(), () => this.start())
  }

  async reportUnhandled (event) {
    if (owner && Config.reportUnhandledOnly && !reportedDirectly.has(event)) await onMessage(event)
    return false
  }

  start () {
    return serialize(async () => {
      if (owner === this) return
      await owner?.deactivate()
      owner = this
      try {
        await this.activate()
      } catch (error) {
        await this.deactivate()
        throw error
      }
    })
  }

  stop () {
    return serialize(() => this.deactivate())
  }

  async activate () {
    this.listeners = new Map()
    for (const [event, handle] of Object.entries(handlers)) {
      const listener = data => handle(data).catch(error => {
        logger.error(`[ws-plugin] ${event} 上报失败：${error.message}`)
      })
      this.listeners.set(event, listener)
      Bot.on(event, listener)
    }
    this.exit = () => this.stop()
    Bot.once('exit', this.exit)
    this.pruneTimer = setInterval(pruneContexts, 60_000)
    this.pruneTimer.unref()
    this.connect = () => {
      if (owner !== this) return
      clearTimeout(this.startTimer)
      Bot.off('system.online', this.connect)
      return initWebSocket().catch(error => logger.error('[ws-plugin] 初始化连接失败', error.message))
    }
    Config.startWatching()
    if (Version.isTrss) {
      if (Bot.stat?.online === 2) await this.connect()
      else Bot.once('online', this.connect)
    } else if (String(Bot.uin) === '88888' || (typeof Bot.isOnline === 'function' && await Bot.isOnline())) {
      await this.connect()
    } else {
      Bot.once('system.online', this.connect)
      this.startTimer = setTimeout(this.connect, 10000)
      this.startTimer.unref()
    }
  }

  async deactivate () {
    if (owner !== this) return
    owner = null
    clearTimeout(this.startTimer)
    clearInterval(this.pruneTimer)
    if (this.connect) {
      Bot.off('online', this.connect)
      Bot.off('system.online', this.connect)
    }
    if (this.exit) Bot.off('exit', this.exit)
    for (const [event, listener] of this.listeners) Bot.off(event, listener)
    this.listeners.clear()
    clearContexts()
    await Promise.all([clearWebSocket(), Config.stopWatching()])
    await flushMessages()
  }
}

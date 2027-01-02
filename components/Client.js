import { once } from 'node:events'
import { oneBotValues } from '../model/onebotValues.js'
import { accountIdFor, allowedBots, botFor, botStatus, disconnected, isAllUin, nativeBotId } from '../model/bots.js'
import { sameId } from '../model/ids.js'
import { lifecycle, heartbeat } from '../model/meta.js'
import Config from './Config.js'
import Version from './Version.js'
import { isReverse } from './connectionType.js'
import { normalizeServer } from './settings.js'
import { ActionDispatcher } from './transport/actions.js'
import { startHttp } from './transport/http.js'
import { HttpPost } from './transport/httpPost.js'
import { closeServer } from './transport/common.js'
import { connectReverse, sendFrame, startWebSocketServer } from './transport/ws.js'

/** 一条实际连接或一个监听端口。账号展开、配置差异和重建由连接管理器负责。 */
export default class Client {
  constructor (options) {
    const config = normalizeServer(options, undefined, Config.getDefOrConfig('ws-config'))
    const { name, address, type, uin, accessKey, accessToken, reconnectInterval, maxReconnectAttempts, closed, ...other } = config
    this.options = config
    this.strictMode = config.strictMode
    this.name = name
    this.address = address
    this.type = type
    this.uin = uin
    this.accessKey = accessKey
    this.accessToken = accessToken
    this.reconnectInterval = reconnectInterval
    this.maxReconnectAttempts = maxReconnectAttempts
    this.closed = closed
    this.other = { ...other, rawName: options.rawName ?? name }
    this.status = 0
    this.reconnectCount = 0
    this.stopped = false
    this.stopController = new AbortController()
    this.subscribers = new Map()
    this.wireIds = new Map()
    this.selectors = new Map()
    this.dispatcher = new ActionDispatcher(this)
  }

  get acceptsEvents () {
    if (this.status !== 1 || this.stopped) return false
    if (this.type === 1) return this.other.role !== 'API'
    if (this.type === 2) return this.subscribers.size > 0
    return this.type === 4
  }

  canReportFor (selfId) {
    if (!this.acceptsEvents) return false
    if (this.type !== 2) return true
    for (const socket of this.subscribers.keys()) if (this.subscribed(socket, selfId)) return true
    return false
  }

  async start () {
    if (this.closed || this.stopped) return
    await this.refreshAccounts()
    if (this.stopped) return
    switch (this.type) {
      case 1:
        this.createWs()
        break
      case 2:
        startWebSocketServer(this)
        this.ws = { send: data => this.send(data), close: () => this.close() }
        this.resetHeartbeat()
        break
      case 3:
        startHttp(this)
        this.ws = { close: () => this.close() }
        break
      case 4:
        this.ws = new HttpPost(this)
        this.status = 1
        if (this.other.reportMeta) this.ws.send(lifecycle(this.self_id, 'enable'))
        this.resetHeartbeat()
        break
    }
  }

  /** 反向连接的握手账号不可原地更换，返回 false 交给管理器重建。 */
  async refreshAccounts () {
    const shared = isAllUin(this.uin) || Array.isArray(this.uin)
    const accounts = shared ? allowedBots(this.uin, this.other.excludeUin, globalThis.Bot, true)
      : [{ uin: nativeBotId(this.uin, botFor(this.uin)) }]
    const mapped = await oneBotValues(this.strictMode).users(accounts.map(item => item.uin))
    if (isReverse(this.type) && this.self_id != null && this.self_id !== mapped[0]) return false
    const entries = accounts.map(({ uin }, index) => [String(uin), mapped[index]])
    // 不向离线账号发心跳，但仍参与握手消歧，避免映射 ID 碰撞导致订阅其他账号。
    this.selectors = new Map(entries)
    const previous = this.wireIds
    this.wireIds = shared ? new Map(entries.filter((_, i) => !disconnected(accounts[i].bot))) : this.selectors
    this.self_id = this.wireIds.values().next().value ?? 0
    if (this.type === 2 && this.status === 1) {
      for (const [id, wire] of this.wireIds) {
        if (previous.get(id) !== wire) this.send(lifecycle(wire), id)
      }
    }
    return true
  }

  accountFor (selfId) {
    const id = accountIdFor(this.selectors, selfId)
    if (this.wireIds.has(id)) return id
  }

  subscribed (socket, id) {
    const filter = this.subscribers.get(socket)
    return filter == null || sameId(filter, id)
  }

  sendLifecycle (socket) {
    for (const [id, wire] of this.wireIds) {
      if (this.subscribed(socket, id)) sendFrame(socket, lifecycle(wire), this)
    }
  }

  send (payload, selfId) {
    if (!this.acceptsEvents) return false
    if (this.type === 4) return this.ws.send(payload)
    if (this.type === 1) return sendFrame(this.ws, payload, this)
    for (const socket of this.subscribers.keys()) {
      if (this.subscribed(socket, selfId)) sendFrame(socket, payload, this)
    }
    return true
  }

  updateSettings (settings) {
    const reset = this.other.heartbeatInterval !== settings.heartbeatInterval
    Object.assign(this.options, settings)
    Object.assign(this.other, settings)
    if (reset && !this.closed) this.resetHeartbeat()
  }

  resetHeartbeat () {
    clearInterval(this.timer)
    this.timer = undefined
    const interval = this.other.heartbeatInterval * 1000
    if (!interval || this.stopped || this.type === 3 || (this.type === 4 && !this.other.reportMeta)) return
    if (this.type === 1 && (this.other.role === 'API' || this.status !== 1)) return
    this.timer = setInterval(() => {
      if (!this.acceptsEvents || this.ticking) return
      this.ticking = true
      this.sendHeartbeats(interval)
        .catch(error => logger.warn(`[ws-plugin] ${this.name} 心跳失败：${error.name}`))
        .finally(() => { this.ticking = false })
    }, interval)
    this.timer.unref()
  }

  async sendHeartbeats (interval) {
    const timer = this.timer
    for (const [id, wire] of this.wireIds) {
      const status = await botStatus(botFor(id))
      if (timer !== this.timer || !this.acceptsEvents) return
      this.send(heartbeat(wire, interval, status), id)
    }
  }

  createWs () {
    this.startError = null
    connectReverse(this)
  }

  onOpen () {
    const reconnect = this.reconnectCount > 0
    this.status = 1
    this.reconnectCount = 0
    this.send(lifecycle(this.self_id), this.uin)
    this.resetHeartbeat()
    logger.mark(`[ws-plugin] ${this.name} 已连接`)
    if (reconnect ? Config.reconnectToMaster : Config.firstconnectToMaster) {
      this.notify(reconnect ? '重连成功' : '连接成功')
    }
  }

  onDisconnect () {
    clearInterval(this.timer)
    if (this.status === 1 && Config.disconnectToMaster) this.notify('已断开连接')
    if (this.status === 0 && Config.firstconnectToMaster) this.notify('连接失败')
    if (this.maxReconnectAttempts > 0 && this.reconnectCount >= this.maxReconnectAttempts) {
      this.status = 0
      logger.warn(`[ws-plugin] ${this.name} 已达到重连上限`)
      return
    }
    this.status = 3
    this.reconnectCount++
    logger.warn(`[ws-plugin] ${this.name} 即将第 ${this.reconnectCount} 次重连`)
    this.reconnectTimer = setTimeout(() => {
      if (!this.stopped) this.createWs()
    }, this.reconnectInterval * 1000)
    this.reconnectTimer.unref()
  }

  notify (message) {
    const bot = botFor(this.uin)
    const masters = Version.isTrss ? Config.master?.[this.uin] : Config.masterQQ
    if (!bot || !Array.isArray(masters)) return
    const recipients = Config.howToMaster > 0 ? [masters[Config.howToMaster - 1]] : masters
    for (const id of recipients) {
      if (id == null) continue
      Promise.resolve().then(() => bot.pickFriend(id).sendMsg(`${this.name} ${message}`))
        .catch(() => logger.warn(`[ws-plugin] ${this.name} 主人通知失败`))
    }
  }

  getData (action, params, echo) {
    return this.dispatcher.handle({ action, params, echo })
  }

  async ready () {
    if (this.status === 1) return
    if (this.startError) throw this.startError
    if (this.stopped || this.closed || !this.ws) throw new Error('连接未启动或已关闭')
    const signal = AbortSignal.any([this.stopController.signal, AbortSignal.timeout(this.other.requestTimeout * 1000)])
    try {
      if (this.server) await once(this.server, 'listening', { signal })
      else if (this.type === 1) await once(this.ws, 'open', { signal })
    } catch (error) {
      if (error.name === 'AbortError') throw new Error(this.stopped ? '连接已关闭' : '等待连接启动超时')
      throw error
    }
  }

  close () {
    if (this.stopped) return this.closing
    this.stopped = true
    this.stopController.abort()
    this.status = 0
    clearInterval(this.timer)
    clearTimeout(this.reconnectTimer)
    this.dispatcher.close()
    if (this.type === 1) this.ws?.terminate()
    if (this.wss) {
      for (const connection of this.wss.clients) connection.terminate()
      this.wss.close()
      this.subscribers.clear()
    }
    this.closing = this.type === 4 ? this.ws?.close() : closeServer(this.server)
    return this.closing
  }
}

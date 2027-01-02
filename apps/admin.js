import plugin from '../../../lib/plugins/plugin.js'
import Config from '../components/Config.js'
import Render from '../components/Render.js'
import { allSocketList, createWebSocket, waitForConnection, restartWebSocket, modifyWebSocket } from '../components/WebSocket.js'
import { getUnsupportedConnectionLabel, isSupportedConnectionType, normalizeConnectionType } from '../components/connectionType.js'
import {
  connectionCommand, connectionFromInput, filterSettings, groupChange, groupCommand, promptKey, publicAddress, settingChange, switchValue
} from '../components/adminSettings.js'
import { resolveServerSettings } from '../components/settings.js'
import { adminPrompts as prompts } from '../model/context.js'
import { eventBotId, isAllUin, matchUin } from '../model/bots.js'
import { serializableId } from '../model/ids.js'
import { htmlCache, toImg } from '../model/render/chat.js'
import { clearTemp } from '../model/temp.js'

const schema = { ...Config.getCfgSchemaMap(), ...filterSettings }
const keys = Object.keys(schema).sort((a, b) => b.length - a.length)
const settingsCommand = new RegExp(`^#ws设置\\s*(${keys.join('|')})?\\s*(.*)$`, 'i')
const actions = { 删除: 'delete', 打开: 'open', 关闭: 'close', 重新: 'restart' }
const typeNames = { 1: '反向 WebSocket', 2: '正向 WebSocket', 3: '正向 HTTP', 4: '反向 HTTP' }
const descriptions = {
  1: '连接地址,重连间隔秒数（默认 5）,最大重连次数（默认 0）,访问令牌（可选）\n例如 ws://127.0.0.1:8080/onebot/v11/ws,5,0',
  2: '监听地址,访问令牌（可选）\n例如 127.0.0.1:6700',
  3: '监听地址,访问令牌（可选）\n例如 127.0.0.1:5700',
  4: '上报地址,签名密钥（可选）\n例如 http://127.0.0.1:5701/event'
}

export class setting extends plugin {
  constructor () {
    super({
      name: '[ws-plugin] 设置', event: 'message', priority: 1,
      rule: [
        { reg: connectionCommand, fnc: 'modifyWs', permission: 'master' },
        { reg: settingsCommand, fnc: 'setting', permission: 'master' },
        { reg: groupCommand, fnc: 'modifyGroup', permission: 'master' },
        { reg: '^#ws连接说明$', fnc: 'instructions', permission: 'master' },
        { reg: '^#ws状态$', fnc: 'view' },
        { reg: '^#ws清除缓存$', fnc: 'clearCache', permission: 'master' }
      ]
    })
  }

  async modifyGroup () {
    const { changes, text } = groupChange(Config, this.e)
    if (changes) Config.modifyMany('msg-config', changes)
    await this.reply(text)
    return true
  }

  async instructions () {
    const lines = Object.entries(typeNames).map(([id, label]) => `${id} ${label}\n${descriptions[id]}`)
    await this.reply([
      '#ws添加连接 后发送 名称,类型，接着填写参数。请在私聊中设置令牌。',
      '可单独设置严格模式、上报、心跳、保留天数、忽略艾特、仅艾特和前缀。\n#ws设置心跳 连接名 15\n#ws设置前缀 连接名 /,助手\n#ws设置严格模式 连接名 关闭\n将最后的值换成“继承”即可撤销该项覆盖。',
      ...lines
    ].join('\n\n'))
    return true
  }

  async modifyWs () {
    const [, verb, raw] = connectionCommand.exec(this.e.msg)
    const name = raw.trim()
    if (verb === '查看') return this.view()
    if (verb === '添加') {
      prompts.set(promptKey(this.e), [])
      this.setContext('checkAddWs')
      await this.reply('请发送 连接名称,连接类型\n1 反向 WS，2 正向 WS，3 正向 HTTP，4 反向 HTTP\n使用 #ws连接说明 查看参数。请在私聊中设置令牌。')
    } else if (name) {
      await this.changeServer(actions[verb], name)
    } else {
      prompts.set(promptKey(this.e), actions[verb])
      this.setContext('checkServer')
      await this.reply(`请发送需要${verb}的连接名称`)
    }
    return true
  }

  async checkServer () {
    if (!this.e.msg || !this.e.isMaster) return false
    const key = promptKey(this.e)
    const action = prompts.get(key)
    prompts.delete(key)
    this.finish('checkServer')
    if (typeof action === 'string') await this.changeServer(action, this.e.msg.trim())
    return true
  }

  async checkAddWs () {
    if (!this.e.msg || !this.e.isMaster) return false
    const key = promptKey(this.e)
    const previous = prompts.get(key)
    prompts.delete(key)
    this.finish('checkAddWs')
    const values = this.e.msg.split(/[,，]/).map(value => value.trim())
    const input = Array.isArray(previous) ? [...previous, ...values] : values
    const [name, typeValue] = input
    const type = normalizeConnectionType(typeValue)
    const selfId = serializableId(eventBotId(this.e))
    if (!name || !isSupportedConnectionType(type)) return this.reply('格式有误，请重新发送 #ws添加连接')
    const existing = Config.servers.find(server => server.name === name)
    if (existing) return this.addConnectionAccount(existing, selfId, type)
    if (input.length === 2) {
      prompts.set(key, input)
      this.setContext('checkAddWs')
      await this.reply(descriptions[type])
      return true
    }
    try {
      await this.saveAndStartConnection(connectionFromInput(input, selfId))
    } catch (error) {
      await this.reply(error.message)
    }
    return true
  }

  async addConnectionAccount (server, selfId, type) {
    if (getUnsupportedConnectionLabel(server.type)) return this.reply(getUnsupportedConnectionLabel(server.type))
    if (selfId == null || selfId === '') return this.reply('无法识别当前 Bot 账号')
    if (normalizeConnectionType(server.type) !== type) return this.reply('同名连接的类型不一致')
    if (matchUin(server.uin, selfId, server.excludeUin)) return this.reply('该连接已包含当前 Bot 账号')
    if (isAllUin(server.uin)) return this.reply('该账号已被排除，请先修改 excludeUin')
    const accounts = [].concat(server.uin ?? [])
    return this.saveAndStartConnection({ ...server, type, uin: accounts.length ? [...accounts, selfId] : selfId })
  }

  async saveAndStartConnection (server) {
    try {
      Config.saveAppliedServer(server)
    } catch (error) {
      await this.reply(`连接「${server.name}」保存失败：${error.message}`)
      return false
    }
    if (server.closed ?? server.close) {
      await this.reply(`连接「${server.name}」已保存，当前为关闭状态`)
      return true
    }
    try {
      const result = await createWebSocket(server)
      const clients = [].concat(result ?? [])
      if (!clients.length) return this.reply(`连接「${server.name}」已保存，等待 Bot 上线`)
      const outcomes = await Promise.allSettled(clients.map(waitForConnection))
      const failures = outcomes.flatMap((outcome, index) => outcome.status === 'rejected'
        ? [`${clients[index].name}　${outcome.reason.code ?? outcome.reason.message}`] : [])
      if (failures.length) {
        await this.reply([`连接已保存，启动成功 ${clients.length - failures.length}/${clients.length}`, ...failures].join('\n'))
        return false
      }
      const status = { 1: '已连接', 2: 'WebSocket 已监听', 3: 'HTTP 已监听', 4: 'HTTP 上报已启用' }[server.type]
      const port = clients[0].port
      await this.reply(`连接「${server.name}」${status}${port ? '，端口 ' + port : ''}`)
      return true
    } catch (error) {
      await this.reply(`连接「${server.name}」已保存，启动失败：${error.code ?? error.name}`)
      return false
    }
  }

  async changeServer (action, name) {
    if (action === 'restart') return this.resetWs(name)
    const server = Config.servers.find(item => item.name === name)
    if (!server) return this.reply(`没有名为「${name}」的连接`)
    if (action === 'open') {
      const unsupported = getUnsupportedConnectionLabel(server.type)
      if (unsupported) return this.reply(unsupported)
      const { close, ...rest } = server
      return this.saveAndStartConnection({ ...rest, closed: false })
    }
    if (action === 'delete') Config.delServersArr(name)
    else Config.saveAppliedServer({ ...server, closed: true })
    await modifyWebSocket({ type: action === 'delete' ? 'del' : 'close', data: server })
    return this.reply(`已${action === 'delete' ? '删除' : '关闭'}连接「${name}」`)
  }

  async resetWs (name) {
    const clients = allSocketList.filter(client => !client.closed && (client.name === name || client.other.rawName === name))
    if (!clients.length) return this.reply(`连接「${name}」不存在、已关闭或正在等待账号上线`)
    const results = await Promise.allSettled(clients.map(restartWebSocket))
    const failures = results.flatMap((result, index) => result.status === 'rejected'
      ? [`${clients[index].name}　${result.reason.code ?? result.reason.message}`] : [])
    await this.reply([`已重建 ${clients.length - failures.length}/${clients.length} 个连接`, ...failures].join('\n'))
    return true
  }

  async setting (e) {
    const [, input, value] = settingsCommand.exec(e.msg)
    const key = input?.toLowerCase()
    const switches = Object.values(schema).filter(item => item.fileName && item.bulk !== false && typeof item.def === 'boolean')
    try {
      if (!key && value.trim()) return this.reply('找不到该设置，请发送 #ws设置 查看可用选项')
      const item = schema[key]
      const override = item?.fileName === 'ws-config' && /^(.+?)\s+(\S+)$/.exec(value.trim())
      if (override) {
        const [, name, mode] = override
        const server = Config.servers.find(item => item.name === name)
        if (!server) return this.reply(`没有名为「${name}」的连接`)
        const unsupported = getUnsupportedConnectionLabel(server.type)
        if (unsupported) return this.reply(unsupported)
        Config.saveAppliedServer(settingChange(server, item, mode, true))
        return this.reply(`连接「${name}」的${key}已${mode === '继承' ? '恢复继承' : '设为 ' + mode}`)
      } else if (key === '全部') {
        const enabled = switchValue(value)
        const updates = new Map()
        for (const item of switches) {
          if (!updates.has(item.fileName)) updates.set(item.fileName, {})
          updates.get(item.fileName)[item.cfgKey] = enabled
        }
        Config.modifySections(updates)
      } else if (key) {
        const next = settingChange(Config.getConfig(item.fileName), item, value.trim())
        Config.modify(item.fileName, item.cfgKey, next[item.cfgKey])
      }
    } catch (error) {
      return this.reply(`保存失败：${error.message}`)
    }
    const cfg = Config.getCfg()
    cfg.setAll = switches.every(item => cfg[item.cfgKey])
    return Render.render('admin/index', { schema: Config.getCfgSchema(), cfg }, { e, scale: 1.4 })
  }

  async view () {
    const entries = []
    for (const server of Config.servers) {
      const clients = allSocketList.filter(client => client.other.rawName === server.name)
      for (const client of clients.length ? clients : [server]) {
        const type = getUnsupportedConnectionLabel(client.type) ?? typeNames[normalizeConnectionType(client.type)]
        const status = getUnsupportedConnectionLabel(client.type) || (client.closed ?? client.close) === true
          ? '已关闭' : ({ 0: '未连接', 1: '正常', 3: '重连中' }[client.status] ?? '等待上线')
        const lines = [`连接名称　${client.name}`, `类型　${type}`, `状态　${status}`]
        lines.push(`严格模式　${(client.strictMode ?? Config.strictMode) ? '开启' : '关闭'}`)
        if (!this.e.isGroup && this.e.isMaster) {
          lines.push(`地址　${publicAddress(client.address)}`, `账号　${client.uin}`)
          if (isSupportedConnectionType(client.type)) {
            const options = client.other ?? resolveServerSettings(server, Config.getDefOrConfig('ws-config'))
            const { messagePostFormat, heartbeatInterval, messageRetentionDays, ignoreOnlyReplyAt, onlyReplyAt } = options
            lines.push(
              `上报格式　${messagePostFormat === 'string' || Number(messagePostFormat) === 1 ? 'CQ 字符串' : '消息段数组'}`,
              `心跳间隔　${heartbeatInterval ? heartbeatInterval + ' 秒' : '关闭'}`,
              `映射保留　${messageRetentionDays ? messageRetentionDays + ' 天' : '永久'}`,
              `忽略云崽仅艾特　${ignoreOnlyReplyAt ? '开启' : '关闭'}`,
              `插件仅艾特　${onlyReplyAt.enable ? '开启' : '关闭'}`,
              `前缀　${onlyReplyAt.prefix.join('、') || '无'}`
            )
          }
        }
        entries.push(lines.join('\n'))
      }
    }
    if (!entries.length) await this.reply('暂无连接')
    else if (this.e.isGroup) await toImg(entries, this.e)
    else await this.reply(entries.join('\n---------------\n'))
    return true
  }

  async clearCache () {
    await clearTemp()
    htmlCache.clear()
    await this.reply('已清除插件临时文件和转图片消息缓存')
    return true
  }
}

import plugin from '../../../lib/plugins/plugin.js'
import { getGroupId, getUserId, setGroupId, setUserId } from '../model/DataBase.js'
import { bindings, contextKey } from '../model/context.js'
import { isNumericId } from '../model/ids.js'

const bindCommand = /^#ws(?:修改|绑定|bind)(群)?(?:id)?\s*(\S+)(?:\s+(\S+))?$/i
const acceptCommand = /^#ws接受(群)?绑定\s*(\S+)$/
const user = { field: 'user_id', get: getUserId, set: setUserId, label: '用户' }
const group = { field: 'group_id', get: getGroupId, set: setGroupId, label: '群' }

function bindingKey (identity, target, source) {
  // 跨平台绑定需要能由另一个 Bot 确认。双方原始 ID 和用户/群类型共同标识申请。
  return contextKey(target, identity.field, source)
}

export class info extends plugin {
  constructor () {
    super({
      name: '[ws-plugin] 用户信息',
      event: 'message',
      priority: 1,
      rule: [
        { reg: /^#ws[_-]?(me|id)$/i, fnc: 'getId' },
        { reg: bindCommand, fnc: 'setId' },
        { reg: acceptCommand, fnc: 'acceptId' }
      ]
    })
  }

  async getId (event) {
    const lines = []
    for (const identity of [user, group]) {
      const raw = event[identity.field]
      if (raw == null) continue
      const mapped = await identity.get({ [identity.field]: raw })
      lines.push(`${identity.label}原始 ID　${raw}\n${identity.label}虚拟 ID　${mapped}`)
    }
    await event.reply(lines.join('\n\n'), true)
    return true
  }

  async setId (event) {
    const [, isGroup, value, supplied] = bindCommand.exec(event.msg)
    const identity = isGroup ? group : user
    const source = event.isMaster && supplied ? supplied : event[identity.field]
    const custom = Number(value)
    if (!/^-?\d+$/.test(value) || !Number.isSafeInteger(custom)) {
      await event.reply('绑定 ID 应为 JavaScript 安全整数')
    } else if (source == null) {
      await event.reply(`请在目标${identity.label}会话中使用此命令`)
    } else if (isNumericId(source)) {
      await event.reply('该原始 ID 已直接用于 OneBot，无需建立虚拟映射')
    } else {
      const where = { [identity.field]: source }
      await identity.get(where)
      if (event.isMaster) {
        await event.reply(await identity.set(where, custom))
      } else {
        bindings.set(bindingKey(identity, custom, source), true)
        const who = isGroup ? `在群 ${custom} 中` : `使用账号 ${custom}`
        await event.reply(`请在 5 分钟内${who}发送\n#ws接受${isGroup ?? ''}绑定 ${source}`)
      }
    }
    return true
  }

  async acceptId (event) {
    const [, isGroup, source] = acceptCommand.exec(event.msg)
    const identity = isGroup ? group : user
    const target = event[identity.field]
    const key = bindingKey(identity, target, source)
    if (target == null || !bindings.get(key)) {
      await event.reply('没有匹配的绑定申请，或申请已过期')
      return true
    }
    bindings.delete(key)
    const result = await identity.set({ [identity.field]: source }, target)
    await event.reply([segment.at(event.user_id), result])
    return true
  }
}

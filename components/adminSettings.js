import { sameId, serializableId } from '../model/ids.js'
import { eventBotId } from '../model/bots.js'
import { adminPrompts, contextKey } from '../model/context.js'
import { normalizeConnectionType, isSupportedConnectionType } from './connectionType.js'

export const groupCommand = /^#ws(查看|删除|添加|增加)?(禁用|启用)群\s*(\S*)$/
export const connectionCommand = /^#ws(添加|删除|打开|关闭|重新|查看)[连链]接\s*(.*)$/

export function switchValue (input) {
  const value = input.trim().toLowerCase()
  if (['开启', '启用', '开', 'true', '1'].includes(value)) return true
  if (['关闭', '禁用', '关', 'false', '0'].includes(value)) return false
  throw new TypeError('请明确输入“开启”或“关闭”')
}

function prefixList (input) {
  if (input === '清空') return []
  const words = input.split(/[,，]/).map(word => word.trim())
  if (words.some(word => !word)) throw new TypeError('请用逗号分隔前缀，或输入“清空”')
  return words
}

export const filterSettings = {
  仅艾特: { fileName: 'ws-config', cfgKey: 'onlyReplyAt', field: 'enable' },
  前缀: { fileName: 'ws-config', cfgKey: 'onlyReplyAt', field: 'prefix', input: prefixList }
}

/** 用原始配置做增量修改。删除单个覆盖项时，不复制其他全局默认值。 */
export function settingChange (current, item, input, local = false) {
  const { cfgKey, field } = item
  const inherit = local && input === '继承'
  const value = inherit ? undefined : (item.input ?? switchValue)(input)
  const result = { ...current }
  if (field) {
    const filter = { ...current[cfgKey] }
    if (inherit) delete filter[field]
    else filter[field] = value
    if (Object.keys(filter).length) result[cfgKey] = filter
    else delete result[cfgKey]
  } else if (inherit) delete result[cfgKey]
  else result[cfgKey] = value
  return result
}

export function promptKey (event) {
  return contextKey(eventBotId(event), 'admin', event.user_id)
}

// 主人可以一次粘贴完整连接信息，首条输入也可能包含访问令牌或签名密钥。
export function isConnectionInput (event) {
  return Array.isArray(adminPrompts.get(promptKey(event)))
}

export function groupChange (config, event) {
  const [, verb, mode, supplied] = groupCommand.exec(event.msg)
  const field = mode === '禁用' ? 'noGroup' : 'yesGroup'
  const opposite = field === 'noGroup' ? 'yesGroup' : 'noGroup'
  const id = supplied || serializableId(event.group_id)
  const matches = item => sameId(item, id)
  if (verb === '查看') {
    const values = config[field]
    return { text: values.length ? `${mode}群聊\n${values.join('\n')}` : `暂无${mode}群聊` }
  }
  if (id == null) return { text: '请指定群号，或在目标群内使用此命令' }
  const changes = {}
  if (verb === '删除') {
    if (!config[field].some(matches)) return { text: `${mode}列表中没有该群` }
    changes[field] = config[field].filter(item => !matches(item))
  } else if (verb) {
    if (config[field].some(matches)) return { text: `该群已在${mode}列表中` }
    changes[field] = [...config[field], id]
  } else {
    if (config[opposite].some(matches)) changes[opposite] = config[opposite].filter(item => !matches(item))
    // 禁用必须落入黑名单。启用时仅在已有白名单的情况下追加，避免意外屏蔽其他群。
    if ((field === 'noGroup' || config.yesGroup.length) && !config[field].some(matches)) changes[field] = [...config[field], id]
    if (!Object.keys(changes).length) return { text: `群 ${id} 已${mode}` }
  }
  return { changes, text: `已更新群 ${id}\n` + Object.entries(changes)
    .map(([key, values]) => `${key === 'noGroup' ? '禁用' : '启用'}列表　${values.join('、') || '空'}`).join('\n') }
}

export function connectionFromInput (input, uin) {
  const [name, typeValue, address, first, second, last] = input
  const type = normalizeConnectionType(typeValue)
  if (!name || !address || address === 'ws_address' || !isSupportedConnectionType(type)) throw new Error('请检查连接名称、地址和类型')
  if (input.length > (type === 1 ? 6 : 4)) throw new Error('连接参数过多，请使用逗号分隔')
  const server = { name, type, address, uin }
  if (type === 1) {
    server.reconnectInterval = first ? Number(first) : 5
    server.maxReconnectAttempts = second ? Number(second) : 0
    if (last) server.accessToken = last
  } else if (first) {
    if (type === 4) server.secret = first
    else server.accessToken = first
  }
  return server
}

export function publicAddress (value) {
  if (typeof value !== 'string') return ''
  if (!value.includes('://')) return value.split(/[?#]/)[0]
  try {
    const url = new URL(value)
    return url.origin + url.pathname
  } catch {
    return '地址无效'
  }
}

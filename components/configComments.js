import YAML from 'yaml'
import { isSupportedConnectionType, normalizeConnectionType } from './connectionType.js'
import { preserveReferences } from './configMigration.js'

const joinComments = (...parts) => parts.filter(Boolean).join('\n') || undefined
const exampleHint = ' 首次添加时删去 servers: 后的 []，选中一个示例块，每行去掉最前面的「# 」。'

// 旧 dev 模板中已改写的说明。按键和完整原文匹配，其他字段上同名的用户备注不受影响。
const legacyHeaders = new Map([
  ['heartbeatInterval', ' 心跳频率, 单位秒\n 0 为关闭心跳'],
  ['messagePostFormat', ' 上报数据类型\n 可选: 1:string, 2:array'],
  ['ignoreOnlyReplyAt', ' 是否忽略云崽配置文件的仅艾特'],
  ['onlyReplyAt', ' 是否单独添加仅艾特或前缀\n 可以为每个连接单独添加'],
  ['servers', [
    ' 每项的 name 必须唯一。示例默认关闭，填写实际地址和账号后将对应项的 closed 改为 false。',
    ' uin 为 Bot 账号，TRSS-Yunzai 需要显式填写。支持单个账号、账号列表或 all。',
    ' all 不区分大小写，自动排除 stdin。仅在 uin 为 all 时使用 excludeUin。',
    ' 反向连接使用 all 时按在线账号分别上报。正向服务若按账号分别监听，每个服务需使用不同端口。',
    ' accessToken 为空表示不配置 Token。accessKey 是 Authorization 的前缀，默认 Token，也可填写 Bearer。',
    ' messagePostFormat 为单连接上报格式，1 为 CQ 字符串，2 为消息段数组。省略时继承顶层配置。'
  ].join('\n')],
  ['noMsgStart', '以数组内开头的消息不上传'],
  ['noMsgInclude', '包含了数组内的消息不上传'],
  ['howToMaster', ' 通知哪个主人 '],
  ['disconnectToMaster', '断开连接时否通知主人'],
  ['reconnectToMaster', '重新连接成功时是否通知主人'],
  ['firstconnectToMaster', '首次连接时是否通知主人成功还是失败'],
  ['noGroup', '黑名单群'],
  ['yesGroup', '白名单群'],
  ['muteStop', '被禁言或者全体禁言时候拦截消息不再上报'],
  ['toImgNoTitle', ' 转图片是否不包含标题 0:包含 1:不包含(标题+图混合)']
])

function hasReferences (document) {
  let found = false
  YAML.visit(document, (_, node) => {
    if (YAML.isNode(node) && (node.anchor || YAML.isAlias(node))) {
      found = true
      return YAML.visit.BREAK
    }
  })
  return found
}

// yaml 可能把首键的前置说明解析到文档或父映射上。先统一归到首键，再匹配路径及排序。
function prepareMap (document, map, header) {
  for (const pair of map.items) {
    // Document.set 补入新字段时，键和值可能仍是普通 JS 值。
    if (!YAML.isNode(pair.key)) pair.key = document.createNode(pair.key)
    if (!YAML.isNode(pair.value)) pair.value = document.createNode(pair.value)
    if (YAML.isMap(pair.value)) prepareMap(document, pair.value)
  }
  if (map.items.length && (header || map.commentBefore)) {
    const first = map.items[0].key
    first.commentBefore = joinComments(header, map.commentBefore, first.commentBefore)
    delete map.commentBefore
    if (header) document.commentBefore = null
  }
}

// 数组是配置值。只比较映射中的键名，不比较值、注释、键顺序或列表长度。
function missingKeys (source, target) {
  for (const field of source.items) {
    const key = field.key.value
    if (!target.has(key)) return true
    const other = target.get(key, true)
    if (YAML.isMap(field.value) && YAML.isMap(other) && missingKeys(field.value, other)) return true
  }
  return false
}

function differentKeys (a, b) {
  return missingKeys(a, b) || missingKeys(b, a)
}

function changedExamples (current, previous) {
  if (!current || !previous) return current !== previous
  if (current.size !== previous.size) return true
  for (const [type, example] of current) {
    const before = previous.get(type)
    if (!before || differentKeys(example, before)) return true
  }
  return false
}

/** 只把示例写成普通注释，实际连接永远由用户提供。 */
export function commentServerExamples (document) {
  const servers = document.get('servers', true)
  const byType = new Map()
  if (YAML.isSeq(servers) && servers.items.length) {
    const lines = YAML.stringify(servers, { lineWidth: 0 }).trimEnd().split('\n')
    const sample = [exampleHint, ...lines.map(line => line ? '   ' + line : '')].join('\n')
    document.comment = joinComments(document.comment, sample)
    for (const item of servers.items) {
      if (!YAML.isMap(item)) continue
      const type = normalizeConnectionType(item.get('type'))
      if (isSupportedConnectionType(type)) byType.set(type, item)
    }
  }
  document.set('servers', document.createNode([]))
  return byType
}

// 只剔除已知的模板原文。用户在两行说明之间或末尾追加的备注单独保留。
function userComments (text, ...defaults) {
  if (!text) return
  const lines = text.split('\n')
  // 示例必须整块匹配，避免把用户编辑过的半段示例和新版示例拼在一起。
  const blocks = defaults.filter(Boolean).flatMap(note => note.includes(exampleHint) ? [note] : note.split(/\n{2,}/))
  for (const block of new Set(blocks)) {
    const expectedLines = block.split('\n')
    let start = 0
    const matches = []
    for (const expected of expectedLines) {
      const index = lines.findIndex((line, i) => i >= start && (line === expected || line.startsWith(expected + ' # ')))
      if (index === -1) break
      matches.push([index, expected.length])
      start = index + 1
    }
    if (matches.length !== expectedLines.length) continue
    for (const [index, length] of matches.reverse()) {
      const suffix = lines[index].slice(length + 2)
      if (suffix) lines[index] = suffix
      else lines.splice(index, 1)
    }
  }
  return lines.join('\n').replace(/^\n+|\n+$/g, '') || undefined
}

function syncNotes (pair, field, previous, legacy) {
  const node = pair.value
  const before = field?.key.commentBefore
  const inside = field?.value?.commentBefore
  const inline = field?.value?.comment
  const notes = userComments(pair.key.commentBefore, previous?.key.commentBefore, previous?.value?.commentBefore,
    previous?.value?.comment, before, inside, inline, legacy)
  // 部分示例启用后，未启用的代码可能被解析到列表的首尾。
  if (pair.key.value === 'servers' && YAML.isSeq(node) && node.items.length) {
    pair.key.commentBefore = joinComments(before, notes)
    return
  }
  const local = userComments(node?.comment, previous?.value?.comment, inline)
  const nested = userComments(node?.commentBefore, previous?.value?.commentBefore, inside)
  // 用户已占用行尾或字段是块集合时，模板的行尾说明放在键前。
  const block = (YAML.isCollection(node) && !node.flow && node.items.length > 0) ||
    (YAML.isMap(node) && YAML.isMap(field?.value) && !field.value.flow)
  pair.key.commentBefore = joinComments(before, !block && inside, (!node || block || local) && inline, notes, block && local)
  if (node) {
    node.comment = block ? undefined : local || inline
    node.commentBefore = joinComments(block && inside, nested)
  }
}

const pairsByKey = map => new Map(map.items.map(pair => [pair.key.value, pair]))

function allNotes (pair) {
  const notes = []
  if (pair) YAML.visit(pair, (_, node) => {
    if (YAML.isNode(node)) notes.push(node.commentBefore, node.comment)
  })
  return notes.filter(Boolean)
}

function hasNamedFilters (node) {
  return YAML.isMap(node) && node.items.some(item => !['enable', 'prefix'].includes(item.key.value))
}

function mergeMap (target, source, previous, options) {
  const { reorder, existingOnly, removed, root, retired } = options
  const current = pairsByKey(target)
  const old = YAML.isMap(previous) ? pairsByKey(previous) : new Map()
  const extra = new Set(target.items)
  const pairs = []
  if (!existingOnly && target.flow && !source.flow) target.flow = false
  for (const field of source.items) {
    const key = field.key.value
    let pair = current.get(key)
    if (!pair) {
      if (existingOnly) continue
      pair = field.clone(target.schema)
      target.items.push(pair)
    }
    pairs.push(pair)
    extra.delete(pair)
    if (reorder) pair.key.spaceBefore = field.key.spaceBefore
    syncNotes(pair, field, old.get(key), root ? legacyHeaders.get(key) : undefined)
    if (YAML.isMap(pair.value) && YAML.isMap(field.value)) {
      mergeMap(pair.value, field.value, old.get(key)?.value, { ...options, root: false, filters: key === 'onlyReplyAt' })
    }
  }
  for (const pair of extra) {
    const key = pair.key.value
    const previousField = old.get(key)
    if (!previousField && !(root && retired?.has(key))) continue
    // 删除示例中的字段只移除那条说明，不影响实际连接上的独立设置。
    if (existingOnly) {
      syncNotes(pair, undefined, previousField)
      continue
    }
    if (key === 'servers' || (key === 'onlyReplyAt' && hasNamedFilters(pair.value))) continue
    if (options.filters && !['enable', 'prefix'].includes(key)) continue
    if (YAML.isMap(pair.value) && YAML.isMap(previousField?.value) && missingKeys(pair.value, previousField.value)) continue
    // 字段已移除，其手写说明仍留在文件中。
    const label = root && retired?.get(key)
    removed.push(userComments(joinComments(...allNotes(pair)), ...allNotes(previousField), label && ' ' + label))
    preserveReferences(options.document, pair)
    extra.delete(pair)
    target.delete(key)
  }
  // 锚点必须出现在别名之前，遇到引用时保留文件顺序。
  if (reorder) target.items = [...pairs, ...extra]
}

/** 只在字段增删时合并。上次同步的模板仅存在内存，用于识别删除和区分手写说明。 */
export function syncTemplate (document, template, previous, { retired, checkMissing } = {}) {
  const target = document.contents
  const source = template.document.contents
  const prior = previous?.document.contents
  if (retired?.has('onlyReplyAt') && hasNamedFilters(target.get('onlyReplyAt', true))) retired.delete('onlyReplyAt')
  const changed = retired?.size || ((!previous || checkMissing) && missingKeys(source, target)) ||
    (previous && (differentKeys(source, prior) || changedExamples(template.examples, previous.examples)))
  if (!changed) return false

  prepareMap(template.document, source, template.document.commentBefore)
  if (previous) prepareMap(previous.document, prior, previous.document.commentBefore)
  prepareMap(document, target, document.commentBefore)
  const removed = []
  mergeMap(target, source, prior, { document, root: true, reorder: !hasReferences(document), retired, removed })
  document.comment = joinComments(target.comment, document.comment, ...removed)
  delete target.comment

  const servers = document.get('servers', true)
  if (template.examples && YAML.isSeq(servers) && servers.items.length) {
    for (const server of servers.items) {
      if (!YAML.isMap(server)) continue
      const type = normalizeConnectionType(server.get('type'))
      const example = template.examples.get(type)
      const old = previous?.examples?.get(type)
      if (example || old) mergeMap(server, example ?? new YAML.YAMLMap(), old, { existingOnly: true })
    }
    if (!document.comment?.includes(exampleHint)) return true
  }
  // 手动拆开或修改过的示例保留原样，避免重复追加整套连接。
  const local = userComments(document.comment, previous?.document.comment, template.document.comment)
  if (!local?.includes(exampleHint)) document.comment = joinComments(local, template.document.comment)
  return true
}

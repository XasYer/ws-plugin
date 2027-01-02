import { isAlias, isNode, visit } from 'yaml'

const oldCommentGuide = '> 用户配置中的「#>」说明随模板更新，自己的备注请用普通「#」另写一行。'

/** 一次性还原旧版注释。只处理 YAML 的注释节点，字符串、令牌和多行正文都不参与替换。 */
export function migrateCommentStyle (document, template) {
  // 普通用户也可能用大于号写备注。只有旧版自动生成的字段说明匹配时才迁移。
  const oldStyle = document.contents.items.some(({ key }) => {
    const note = key.commentBefore
    if (!note || !/^> /m.test(note)) return false
    if (note.includes(oldCommentGuide)) return true
    const field = template.contents.items.find(item => item.key.value === key.value)
    return field?.key.commentBefore?.split('\n').some(line => line && note.split('\n').includes('>' + line))
  })
  if (!oldStyle) return false
  const nodes = [document]
  visit(document, (_, node) => {
    if (isNode(node) && (node.comment || node.commentBefore)) nodes.push(node)
  })
  let changed = false
  for (const node of nodes) {
    for (const key of ['commentBefore', 'comment']) {
      const text = node[key]
      if (!text || !/^> /m.test(text)) continue
      const lines = text.split('\n').map(line => {
        if (line === oldCommentGuide) return ''
        if (!line.startsWith('> ')) return line
        if (line.startsWith('>   ')) return line.slice(1).replaceAll(' #> ', ' # ')
        return line.slice(1).replace('每行去掉最前面的「#> 」。', '每行去掉最前面的「# 」。')
      })
      node[key] = lines.join('\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+|\n+$/g, '') || undefined
      changed = true
    }
  }
  return changed
}

const versionKey = 'connectionTypeVersion'
const versionNotes = new Set([
  '文件格式版本，保留此行',
  '连接类型配置版本。2 使用 3 表示正向 HTTP，4 表示反向 HTTP。'
])

// 别名有自己的行尾备注。展开时只复制被引用的值，不重复锚点处的说明。
function expandAlias (document, alias) {
  const node = document.createNode(alias.toJS(document))
  node.commentBefore = alias.commentBefore
  node.comment = alias.comment
  node.spaceBefore = alias.spaceBefore
  return node
}

// 移除整个配置项之前也要检查其子节点中的锚点，避免文件中其他别名失效。
export function preserveReferences (document, subtree) {
  const anchors = new Set()
  visit(subtree, (_, node) => {
    if (isNode(node) && node.anchor) anchors.add(node)
  })
  if (!anchors.size) return
  visit(document, {
    Alias (_, alias) {
      if (anchors.has(alias.resolve(document))) return expandAlias(document, alias)
    }
  })
}

function detach (document, path) {
  const node = document.getIn(path, true)
  if (isAlias(node)) {
    document.setIn(path, expandAlias(document, node))
  } else if (node?.anchor) preserveReferences(document, node)
}

// 删除旧版本字段时，把用户写在该字段附近的备注留在文档中。
function removeVersion (document) {
  detach(document, [versionKey])
  const pair = document.contents.items.find(item => item.key.value === versionKey)
  const notes = [pair.key.commentBefore, pair.key.comment, pair.value?.commentBefore, pair.value?.comment]
    .filter(Boolean).join('\n').split('\n').filter(line => !versionNotes.has(line.trim())).join('\n')
  document.delete(versionKey)
  if (notes) document.commentBefore = [document.commentBefore, notes].filter(Boolean).join('\n')
}

function legacyProtocol (type, server, oldLayout) {
  const address = String(server.address ?? '').trim()
  if (/^wss?:\/\//i.test(address)) return true
  // 只在单条连接中配置新版选项的用户也可以省略全局设置。
  if (Object.hasOwn(server, 'strictMode') || Object.hasOwn(server, 'messageRetentionDays')) return false
  if (type === 3) return oldLayout && !Object.hasOwn(server, 'allowedActions')
  if (/^https?:\/\//i.test(address)) return false
  if (['reportMeta', 'quickOperation', 'secret'].some(key => Object.hasOwn(server, key))) return false
  // 旧 Red 只接受 host:port。缺少新配置特征时，不能把其凭据发往猜测的 HTTP 地址。
  return oldLayout || /^[^:/\s]+:\d+$/.test(address)
}

/** 版本号仅用于读取历史文件。新配置直接使用 1～4，不写入任何格式标记。 */
export function migrateConnectionTypes (document) {
  const values = document.toJS()
  const version = values[versionKey]
  if (version != null && ![0, 1, 2, '0', '1', '2'].includes(version)) {
    throw new TypeError('无法识别旧连接配置版本，未改动配置')
  }
  let changed = document.has(versionKey)
  if (changed) removeVersion(document)
  const { servers } = values
  if (!Array.isArray(servers)) return changed

  const oldVersion = version != null && Number(version) < 2
  const ambiguous = version == null && !document.has('strictMode') && !document.has('messageRetentionDays')
  const oldLayout = ambiguous && (document.has('wsPort') || document.has('gsuidBotPrefix') ||
    servers.some(server => [5, 6].includes(Number(server?.type))))

  for (const [index, server] of servers.entries()) {
    const type = Number(server?.type)
    if (![3, 4, 5, 6].includes(type)) continue
    const retired = type <= 4 && (oldVersion || (ambiguous && legacyProtocol(type, server, oldLayout)))
    if (type <= 4 && !retired) continue
    detach(document, ['servers'])
    detach(document, ['servers', index])
    detach(document, ['servers', index, 'type'])
    if (retired) {
      detach(document, ['servers', index, 'closed'])
      document.setIn(['servers', index, 'type'], `legacy-${type}`)
      document.setIn(['servers', index, 'closed'], true)
    } else document.setIn(['servers', index, 'type'], type - 2)
    changed = true
  }
  return changed
}

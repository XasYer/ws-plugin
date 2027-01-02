import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { isMap, isPair, isSeq, parseDocument, visit } from 'yaml'

const connectionName = 'ws-console'
export const wsPath = '/onebot/v11/ws'

function pluginConfig (override) {
  if (override) return resolve(override)
  // 独立目录与 Yunzai 并列，或在 docs 分支的 console 子目录中运行。
  const root = fileURLToPath(new URL('.', import.meta.url))
  const path = 'Yunzai/plugins/ws-plugin/config/config/ws-config.yaml'
  const sibling = resolve(root, '..', path)
  if (basename(root) === 'console' && !existsSync(sibling)) return resolve(root, '../..', path)
  return sibling
}

function parse (source) {
  const doc = parseDocument(source.replaceAll('\r\n', '\n'), { prettyErrors: false, intAsBigInt: true })
  if (doc.errors.length || !isMap(doc.contents)) throw new Error('ws-config.yaml 不是有效的 YAML 配置')
  // 与插件的 YAML 读取规则一致。重写时不能舍入长账号或丢失令牌、账号的前导零。
  const literal = new Set(['uin', 'excludeUin', 'yesGroup', 'noGroup', 'accessToken', 'secret'])
  visit(doc, {
    Scalar (key, node, path) {
      if (typeof node.value !== 'bigint') return
      const field = path.findLast(isPair)?.key?.value
      if (field === 'name' || (literal.has(field) && /^0\d+$/.test(node.source))) node.value = node.source
    }
  })
  return doc
}

function save (file, source, doc, expected) {
  let next = doc.toString({ lineWidth: 0 })
  if (source.includes('\r\n')) next = next.replaceAll('\n', '\r\n')
  if (source.startsWith('\uFEFF')) next = '\uFEFF' + next
  if (!isDeepStrictEqual(parse(next).toJS(), expected)) {
    throw new Error('其他设置或 YAML 引用会发生变化，已取消写入')
  }
  const temp = file + '.' + randomUUID() + '.tmp'
  try {
    writeFileSync(temp, next, { flag: 'wx', mode: 0o600 })
    if (readFileSync(file, 'utf8') !== source) throw new Error('配置已被修改，请重试')
    renameSync(temp, file)
  } finally {
    rmSync(temp, { force: true })
  }
}

// 不导入云崽或插件代码。只有显式指定 --link 或 --unlink 才会写入用户配置。
export function consoleConfig (port, { link, unlink, token, config }) {
  const file = pluginConfig(config)
  const address = `ws://127.0.0.1:${port}${wsPath}`
  if (!existsSync(file)) {
    if (config || link || unlink) throw new Error('未找到 ws-config.yaml，请先运行插件生成配置，或用 --config 指定文件路径')
    return { address, token }
  }

  const source = readFileSync(file, 'utf8')
  const doc = parse(source)
  const settings = doc.toJS()
  const servers = settings.servers ?? []
  if (!Array.isArray(servers) || servers.some(item => typeof item?.name !== 'string' || !item.name.trim()) ||
    new Set(servers.map(item => item.name.trim())).size !== servers.length) {
    throw new Error('请先检查 ws-config.yaml 中的连接名称和 servers 列表')
  }
  const index = servers.findIndex(item => item.name.trim() === connectionName)
  const named = servers[index]
  const match = named && Number(named.type) === 1 && named.address === address
  if ((link || unlink) && named && !match) throw new Error('存在不同地址或类型的同名连接 ws-console，已保留原配置')
  if (unlink && !match) return { removed: false }

  if (unlink || (link && !match)) {
    if (settings.servers == null) {
      const previous = doc.get('servers', true)
      const empty = doc.createNode([])
      for (const key of ['comment', 'commentBefore', 'spaceBefore']) {
        if (previous?.[key]) empty[key] = previous[key]
      }
      doc.set('servers', empty)
    }
    const seq = doc.get('servers', true)
    if (!isSeq(seq)) throw new Error('servers 使用了引用，请手动管理调试台连接')
    if (unlink) {
      seq.delete(index)
      settings.servers = servers.filter(item => item !== named)
      save(file, source, doc, settings)
      return { removed: true }
    }
    if (servers.some(item => Number(item.type) === 1 && item.address === address)) {
      throw new Error('同一地址已有其他反向 WS 连接，请先检查该连接')
    }
    token ||= randomBytes(24).toString('base64url')
    const connection = { name: connectionName, type: 1n, address, uin: 'all', role: 'Universal', accessToken: token }
    seq.flow = false
    seq.add(doc.createNode(connection))
    settings.servers = [...servers, connection]
    save(file, source, doc, settings)
    return { address, token, linked: true }
  }
  if (!match) return { address, token }

  const configured = String(named.accessToken ?? '')
  if (token && token !== configured) throw new Error('WS_CONSOLE_TOKEN 与 ws-console 连接的令牌不一致')
  return {
    address, token: configured, accessKey: String(named.accessKey ?? '').trim() || 'Token',
    linked: true, disabled: ['true', '1'].includes(String(named.closed ?? named.close))
  }
}

import fs from 'node:fs'
import { randomUUID } from 'node:crypto'
import YAML from 'yaml'
import chokidar from 'chokidar'
import { isDeepStrictEqual } from 'node:util'
import { preserveReferences } from './configMigration.js'

const literalFields = new Set(['name', 'uin', 'excludeUin', 'yesGroup', 'noGroup', 'accessToken', 'secret'])
const originals = new WeakMap()

export function readDocument (file) {
  // 如果先解析成 Number，补写默认项就可能把旧文件中的长账号或令牌永久舍入。
  const source = fs.readFileSync(file, 'utf8')
  // yaml 会保留多行注释里的 CR。内部统一换行，避免每次同步都把 CRLF 当成内容变化。
  const document = YAML.parseDocument(source.replace(/\r\n/g, '\n'), { prettyErrors: false, intAsBigInt: true })
  if (document.errors.length) throw document.errors[0]
  if (!YAML.isMap(document.contents)) throw new TypeError('配置文件应为非空 YAML 对象')
  YAML.visit(document, {
    Scalar (key, node, path) {
      if (typeof node.value !== 'bigint') return
      const field = path.findLast(YAML.isPair)?.key?.value
      const number = Number(node.value)
      const keepText = field === 'name' || (literalFields.has(field) && /^0\d+$/.test(node.source))
      node.value = keepText ? node.source : Number.isSafeInteger(number) ? number : String(node.value)
    }
  })
  originals.set(document, { file, source })
  return document
}

export function writeDocument (file, document) {
  const temp = `${file}.${randomUUID()}.tmp`
  const original = originals.get(document)
  const previous = original?.file === file ? original.source : undefined
  let source = document.toString({ lineWidth: 0 })
  if (previous?.includes('\r\n')) source = source.replaceAll('\n', '\r\n')
  if (previous?.startsWith('\uFEFF')) source = '\uFEFF' + source
  if (source === previous && fs.readFileSync(file, 'utf8') === previous) return
  try {
    fs.writeFileSync(temp, source, { flag: 'wx', mode: 0o600 })
    if (!isDeepStrictEqual(readDocument(temp).toJS(), document.toJS())) {
      throw new Error('YAML 重新读取的内容不一致，已保留原文件')
    }
    // 模板和用户文件可能同时被编辑，不能用较早读到的内容覆盖用户刚保存的修改。
    if (previous !== undefined && fs.readFileSync(file, 'utf8') !== previous) {
      throw new Error('配置文件已被外部修改，已取消本次写入')
    }
    fs.renameSync(temp, file)
    originals.set(document, { file, source })
  } finally {
    fs.rmSync(temp, { force: true })
  }
}

function replacementNode (document, existing, value) {
  const next = document.createNode(value)
  if (existing?.comment) next.comment = existing.comment
  if (existing?.commentBefore) next.commentBefore = existing.commentBefore
  if (existing?.spaceBefore) next.spaceBefore = true
  return next
}

function updateMapping (document, node, values) {
  // toJSON() 单独读取节点时只返回别名的名字，必须在原文档中解析后再比较。
  const previous = node.toJS(document)
  for (const key of Object.keys(previous)) {
    if (Object.hasOwn(values, key)) continue
    preserveReferences(document, node.get(key, true))
    node.delete(key)
  }
  for (const [key, value] of Object.entries(values)) {
    if (!isDeepStrictEqual(previous[key], value)) setOption(document, key, value, node)
  }
}

/** 更新前缀时保留同一规则下的注释、旧连接名和未改动的字段。 */
export function setOption (document, key, value, node = document.contents) {
  const existing = node.get(key, true)
  if (key === 'onlyReplyAt' && YAML.isMap(existing) && value && typeof value === 'object' && !Array.isArray(value)) {
    if (existing.anchor) preserveReferences(document, existing)
    updateMapping(document, existing, value)
    return
  }
  if (existing) preserveReferences(document, existing)
  const next = replacementNode(document, existing, value)
  if (YAML.isSeq(next) && (existing?.flow || key === 'prefix')) next.flow = true
  node.set(key, next)
}

/** 连接增删和重排时按名称复用 YAML 节点，保留原有的行内说明、扩展字段和引号。 */
export function replaceServers (document, servers) {
  const sequence = document.get('servers', true)
  if (!YAML.isSeq(sequence) || !Array.isArray(servers)) return setOption(document, 'servers', servers)
  const previous = sequence.toJS(document)
  const old = new Map(previous.map((server, index) => [server.name, index]))
  const positions = new Map(servers.map((server, index) => [server?.name, index]))
  // 先处理会被删除或移到引用之后的锚点。引用展开会替换原节点，后续要按下标读取。
  if (sequence.anchor) preserveReferences(document, sequence)
  let firstFollowing = servers.length
  for (let index = previous.length - 1; index >= 0; index--) {
    const position = positions.get(previous[index].name)
    if (position == null || position > firstFollowing) preserveReferences(document, sequence.items[index])
    if (position != null) firstFollowing = Math.min(firstFollowing, position)
  }
  sequence.items = servers.map(server => {
    const index = old.get(server?.name)
    if (index == null) return document.createNode(server)
    old.delete(server.name)
    const node = sequence.items[index]
    if (isDeepStrictEqual(previous[index], server)) return node
    if (YAML.isAlias(node)) return replacementNode(document, node, server)
    if (node.anchor) preserveReferences(document, node)
    updateMapping(document, node, server)
    return node
  })
  if (servers.length) sequence.flow = false
}

export default class YamlReader {
  constructor (yamlPath, isWatch = false) {
    this.yamlPath = yamlPath
    this.document = readDocument(yamlPath)
    if (isWatch) {
      this.watcher = chokidar.watch(yamlPath, { ignoreInitial: true })
        .on('change', () => {
          try {
            this.document = readDocument(yamlPath)
          } catch (error) {
            logger.warn('[ws-plugin] YAML 读取失败', error.message)
          }
        })
    }
  }

  get jsonData () { return this.document.toJS() }
  has (key) { return this.document.hasIn(key.split('.')) }
  get (key) { return key.split('.').reduce((object, name) => object?.[name], this.jsonData) }

  set (key, value) {
    this.document.setIn(key.split('.'), value)
    this.save()
  }

  delete (key) {
    if (this.document.deleteIn(key.split('.'))) this.save()
  }

  addIn (key, value) {
    this.document.addIn(key.split('.'), value)
    this.save()
  }

  deleteKey (key) { this.delete(key) }
  save () { writeDocument(this.yamlPath, this.document) }
  close () { return this.watcher?.close() }
}

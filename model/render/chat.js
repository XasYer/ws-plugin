import { existsSync, readdirSync } from 'node:fs'
import Config from '../../components/Config.js'
import Render from '../../components/Render.js'
import { eventBotId } from '../bots.js'
import { contextKey, rendered } from '../context.js'
import { escapeText, imageHtml, textHtml } from './media.js'

const resources = new URL('../../resources/chatHistory/', import.meta.url)
let nextId = 1

async function selectTheme () {
  const custom = new URL('config.js', resources)
  const { theme } = await import(existsSync(custom) ? custom : new URL('config_default.js', resources))
  const available = readdirSync(resources, { withFileTypes: true })
    .filter(dir => dir.isDirectory() && existsSync(new URL(dir.name + '/index.html', resources)))
    .map(dir => dir.name)
  const options = theme === 'all' ? available : [].concat(theme).filter(name => available.includes(name))
  return options[Math.floor(Math.random() * options.length)] ?? 'default'
}

function cacheKey (event, id) {
  const group = event.group_id != null && event.message_type !== 'private'
  const target = group ? event.group_id : event.user_id
  return contextKey(eventBotId(event), group ? 'group' : 'private', target) + ':' + id
}

export const htmlCache = {
  get: (event, id) => rendered.get(cacheKey(event, id)),
  clear: () => rendered.clear()
}

function * rows (input, depth = 0) {
  if (depth >= 8) throw new RangeError('转发层级过深')
  for (const row of [].concat(input ?? [])) {
    if (!row) continue
    let items = []
    for (const item of [].concat(row.message ?? row.content ?? row)) {
      if (!item || item.type === 'button') continue
      if (item.type !== 'node') {
        items.push(typeof item === 'string' ? { type: 'text', text: item } : item)
        continue
      }
      if (items.length) yield { row, items }
      items = []
      yield * rows(item.data, depth + 1)
    }
    if (items.length) yield { row, items }
  }
}

async function renderItem (item, options) {
  const value = typeof item.data === 'object' && item.data != null ? item.data : item
  if (item.type === 'text') return textHtml(String(value.text ?? ''), options.toQRCode)
  if (item.type === 'image') {
    const source = options.allowLocal ? value.file ?? value.url : value.url ?? value.file
    return await imageHtml(source, options.allowLocal) || '[图片不可用]'
  }
  if (!options.defToText) return ''
  try {
    return escapeText(JSON.stringify(item))
  } catch {
    return '[暂不支持的消息]'
  }
}

function avatarFor (row, event, avatars) {
  const id = row.uin ?? row.user_id
  const uin = id != null && !Array.isArray(id) && String(id) !== '88888' ? id : eventBotId(event)
  const source = row.avatar ?? (id == null ? event.bot?.avatar : null) ??
    (/^\d+$/.test(uin) ? `https://q1.qlogo.cn/g?b=qq&s=0&nk=${uin}` : '')
  if (!avatars.has(source)) avatars.set(source, imageHtml(source))
  return avatars.get(source)
}

/** 只存可重发的小消息，避免在主进程保留大量图片、流或整个事件对象。 */
function cacheMessage (items, event, allowLocal) {
  if (!Config.toImgID || eventBotId(event) == null || event.user_id == null) return
  if (items.some(item => !['text', 'image'].includes(item.type))) return
  const message = []
  let size = 0
  for (const item of items) {
    const value = item.data ?? item
    const content = item.type === 'text' ? value.text : value.url ?? value.file
    if (typeof content !== 'string' && !Buffer.isBuffer(content)) return
    if (!allowLocal && item.type === 'image' && typeof content === 'string' &&
      !/^(?:https?:\/\/|base64:\/\/|[a-f0-9]{32}\.image$)/i.test(content)) return
    size += Buffer.byteLength(content)
    if (size > 512 * 1024) return
    message.push(item.type === 'text' ? { type: 'text', text: content } : { type: 'image', file: content })
  }
  const id = nextId++
  rendered.set(cacheKey(event, id), message)
  return id
}

export async function toImg (input, event, cfg = {}) {
  const options = { retType: 'msgId', scale: 1.2, toQRCode: true, defToText: true, allowLocal: true, ...cfg }
  const data = []
  const avatars = new Map()
  const wsids = []
  for (const { row, items } of rows(input)) {
    const parts = []
    for (const item of items) {
      const content = await renderItem(item, options)
      if (content) parts.push(`<div>${content}</div>`)
    }
    if (!parts.length) continue
    const id = cacheMessage(items, event, options.allowLocal)
    if (id != null) wsids.push(id)
    const author = {
      avatar: await avatarFor(row, event, avatars),
      nickname: Config.toImgNoTitle ? '' : row.nickname ?? event.bot?.nickname ?? event.nickname ?? '^_^'
    }
    const label = id == null ? '' : `<span class="id">ID: ${id}</span>`
    const style = items.length === 1 && items[0].type === 'image' ? 'img' : 'text'
    data.push({ ...author, message: `<div class="${style}">${label}${parts.join('')}</div>` })
  }
  if (!data.length) return false
  if (wsids.length && Config.toImgID === 2) {
    data.unshift({ ...data[0], message: '<div class="text"><div>输入 #ws查看 加编号可查看原消息</div></div>' })
  }
  const target = await selectTheme()
  const render = await Render.render(`chatHistory/${target}/index`, { data, target }, { ...options, e: event })
  return cfg.returnID ? { render, wsids } : render
}

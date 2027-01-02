import { Readable } from 'node:stream'
import { checkedFetch, readBody, readLocalMedia } from '../net.js'

const imageLimit = 10 * 1024 * 1024
const link = /https?:\/\/[a-z0-9_.-]+(?::\d+)?[a-z0-9._~:/?#[\]@!$&'()*+,;=%-]*/gi
const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
let qrCode

export function escapeText (value) {
  return String(value).replace(/[&<>"']/g, char => entities[char]).replace(/\r?\n/g, '<br />')
}

/** 模板使用原样插入，只输出转义后的文字和本地生成的二维码。 */
export async function textHtml (text, withQrCode) {
  if (!withQrCode) return escapeText(text)
  let html = ''
  let start = 0
  let count = 0
  for (const match of String(text).matchAll(link)) {
    if (++count > 8) break
    const url = match[0]
    const end = match.index + url.length
    html += escapeText(text.slice(start, end))
    start = end
    if (url.length > 2048) continue
    try {
      qrCode ??= import('qrcode').then(mod => mod.default).catch(() => null)
      const qr = await qrCode
      if (qr) html += `<br /><img src="${await qr.toDataURL(url)}" /><br />`
    } catch {
      // 二维码容量不足时仍显示原始链接。
    }
  }
  return html + escapeText(text.slice(start))
}

async function imageBytes (source, allowLocal) {
  if (Buffer.isBuffer(source)) return source
  if (source instanceof Readable) return readBody({ body: source }, imageLimit)
  if (typeof source !== 'string') return
  if (source.startsWith('base64://')) {
    if (source.length > imageLimit * 1.4) return
    return Buffer.from(source.slice(9), 'base64')
  }
  if (/^[a-f0-9]{32}\.image$/i.test(source)) {
    source = `https://gchat.qpic.cn/gchatpic_new/0/0-0-${source.slice(0, 32).toUpperCase()}/0`
  }
  if (/^https?:\/\//i.test(source)) {
    const response = await checkedFetch(source, { signal: AbortSignal.timeout(5000) })
    return readBody(response, imageLimit)
  }
  if (!allowLocal) return
  const file = source.startsWith('file://') ? new URL(source) : source
  return readLocalMedia(file, imageLimit)
}

function imageType (bytes) {
  if (bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'png'
  if (bytes.subarray(0, 3).toString('hex') === 'ffd8ff') return 'jpeg'
  if (/^GIF8[79]a/.test(bytes.subarray(0, 6).toString())) return 'gif'
  if (bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP') return 'webp'
}

/** 把图像转为内嵌数据，避免以用户 ID 拼接路径、缓存不同账号的同名头像，或把外部 HTML 交给浏览器。 */
export async function imageHtml (source, allowLocal = false) {
  if (!source) return ''
  try {
    const bytes = await imageBytes(source, allowLocal)
    if (!bytes?.length || bytes.length > imageLimit) return ''
    const type = imageType(bytes)
    return type ? `<img src="data:image/${type};base64,${bytes.toString('base64')}" />` : ''
  } catch {
    return ''
  }
}

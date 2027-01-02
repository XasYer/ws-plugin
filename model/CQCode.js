import { wireJson } from './ids.js'

const escapeCharacters = {
  '&': '&amp;',
  '[': '&#91;',
  ']': '&#93;',
  ',': '&#44;'
}

const unescapeCharacters = {
  '&amp;': '&',
  '&#91;': '[',
  '&#93;': ']',
  '&#44;': ','
}

function escapeCQ (value, isParameter = false) {
  return String(value).replace(isParameter ? /[&\[\],]/g : /[&\[\]]/g, char => escapeCharacters[char])
}

function unescapeCQ (value, isParameter = false) {
  const pattern = isParameter ? /&amp;|&#91;|&#93;|&#44;/g : /&amp;|&#91;|&#93;/g
  return value.replace(pattern, entity => unescapeCharacters[entity])
}

function CQToMsg (cq) {
  const msg = []
  const pattern = /\[CQ:([^,\[\]]+)((?:,[^\[\]]*)?)\]/g
  let textStart = 0
  let match

  while ((match = pattern.exec(cq)) !== null) {
    const pairs = match[2] ? match[2].slice(1).split(',') : []
    if (pairs.some(pair => pair.indexOf('=') <= 0)) continue

    if (match.index > textStart) {
      msg.push({ type: 'text', data: { text: unescapeCQ(cq.slice(textStart, match.index)) } })
    }

    const data = {}
    for (const pair of pairs) {
      const separator = pair.indexOf('=')
      const key = pair.slice(0, separator)
      Object.defineProperty(data, key, {
        value: unescapeCQ(pair.slice(separator + 1), true),
        enumerable: true,
        writable: true,
        configurable: true
      })
    }
    msg.push({ type: match[1], data })
    textStart = pattern.lastIndex
  }

  if (textStart < cq.length) {
    msg.push({ type: 'text', data: { text: unescapeCQ(cq.slice(textStart)) } })
  }
  return msg
}

function MsgToCQ (msg) {
  let cq = ''
  for (const item of msg) {
    if (item.type === 'text') {
      cq += escapeCQ(item.data?.text ?? '')
    } else {
      const params = Object.entries(item.data ?? {})
        .filter(([, value]) => value != null)
        .map(([key, value]) => `${key}=${escapeCQ(typeof value === 'object' ? wireJson(value) : value, true)}`)
      cq += `[CQ:${item.type}${params.length ? `,${params.join(',')}` : ''}]`
    }
  }
  return cq
}

export { CQToMsg, MsgToCQ }

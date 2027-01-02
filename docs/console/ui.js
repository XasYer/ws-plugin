export const $ = id => document.getElementById(id)

export function element (tag, className = '', text) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text != null) node.textContent = text
  return node
}

export function icon (name) {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('class', 'icon')
  svg.setAttribute('aria-hidden', 'true')
  const use = document.createElementNS(ns, 'use')
  use.setAttribute('href', './icons.svg#' + name)
  svg.append(use)
  return svg
}

export function button (label, className, handler, symbol) {
  const node = element('button', className, label)
  node.type = 'button'
  node.onclick = handler
  if (symbol) node.prepend(icon(symbol))
  return node
}

export function iconButton (symbol, label, handler) {
  const node = button('', 'icon-button small', handler, symbol)
  node.title = label
  node.setAttribute('aria-label', label)
  return node
}

export function storage (key, fallback, value) {
  try {
    if (value !== undefined) localStorage.setItem('ws-console:' + key, JSON.stringify(value))
    return JSON.parse(localStorage.getItem('ws-console:' + key)) ?? fallback
  } catch {
    return fallback
  }
}

export const pretty = value => JSON.stringify(value, null, 2)

// 消息和接口返回值都可能包含 HTML。只创建文本节点，较大的响应直接按纯文本显示。
export function codeView (value) {
  const text = pretty(value)
  if (text.length > 80000) return element('pre', '', text)
  const pre = element('pre', 'numbered')
  const pattern = /"(?:\\.|[^"\\])*"(?=:)|"(?:\\.|[^"\\])*"|-?\d+(?:\.\d+)?(?:e[+-]?\d+)?|true|false|null/g
  for (const line of text.split('\n')) {
    const row = element('span')
    let end = 0
    for (const match of line.matchAll(pattern)) {
      const token = match[0]
      const next = match.index + token.length
      const kind = token[0] === '"' ? (line[next] === ':' ? 'key' : 'string')
        : /^[-0-9]/.test(token) ? 'num' : 'literal'
      row.append(line.slice(end, match.index), element('span', kind, token))
      end = next
    }
    row.append(line.slice(end))
    pre.append(row)
  }
  return pre
}

let toastTimer
export function toast (text) {
  clearTimeout(toastTimer)
  $('toast').textContent = text
  $('toast').hidden = false
  toastTimer = setTimeout(() => { $('toast').hidden = true }, 2200)
}

export async function copy (text, source, onUnavailable) {
  try {
    await navigator.clipboard.writeText(text)
    if (source && $('dialog').open) {
      const children = Array.from(source.childNodes)
      source.disabled = true
      source.replaceChildren(source.classList.contains('icon-button') ? icon('check-circle') : '已复制')
      setTimeout(() => {
        source.replaceChildren(...children)
        source.disabled = false
      }, 1400)
    } else toast('已复制到剪贴板')
  } catch {
    if (onUnavailable) return onUnavailable()
    if ($('dialog').open) $('detail').prepend(element('p', '', '剪贴板不可用，请手动选中内容复制。'))
    else toast('剪贴板不可用，请手动复制')
  }
}

export function modal (title, content, actions = [], kind = '') {
  $('dialog-title').textContent = title
  $('dialog').className = kind
  $('detail').replaceChildren(...content)
  $('dialog-actions').replaceChildren(...actions)
  if (!$('dialog').open) $('dialog').showModal()
  $('detail').scrollTop = 0
}

export function initUI () {
  for (const node of document.querySelectorAll('[data-icon]')) node.prepend(icon(node.dataset.icon))
  const theme = dark => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    $('theme').replaceChildren(icon(dark ? 'sun' : 'moon'))
    $('theme').setAttribute('aria-label', dark ? '切换浅色模式' : '切换深色模式')
  }
  theme(storage('dark', false))
  $('theme').onclick = () => {
    const dark = document.documentElement.dataset.theme !== 'dark'
    storage('dark', false, dark)
    theme(dark)
  }
  $('close').onclick = () => $('dialog').close()
  $('dialog').onclick = event => {
    if (event.target === $('dialog')) {
      const box = $('dialog').getBoundingClientRect()
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) $('dialog').close()
    }
  }
  $('dialog').onclose = () => {
    $('detail').replaceChildren()
    $('dialog-actions').replaceChildren()
  }
}

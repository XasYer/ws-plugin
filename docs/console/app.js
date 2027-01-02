import { actions, groups, confirmActions } from './catalog.js'
import { $, element, button, icon, storage, copy, modal, toast, initUI, codeView } from './ui.js'
import { createEditor, baseAction, showIssue } from './editor.js'
import { createActivity } from './activity.js'
import { openTransport } from './transport.js'
import { local, pairDialog, connectDialog, disconnectDialog, connectionGuide } from './connection.js'

initUI()

let socket
let peers = []
let selected
let config
let reconnectDelay = 600
let active = ''
let lastPeer
const initial = ['get_login_info', 'get_status', 'send_private_msg', 'send_group_msg', 'get_group_list']
const saved = storage('favorites', initial)
const favorites = new Set((Array.isArray(saved) ? saved : initial).filter(name => actions.has(name)))
const opened = new Set(['我的收藏'])
const editor = createEditor(selectAction)
const activity = createActivity(refill)

function toggleMenu (open) {
  $('sidebar').classList.toggle('open', open)
  $('shade').hidden = !open || !matchMedia('(max-width:945px)').matches
  $('menu').setAttribute('aria-expanded', open)
  if (open) $('search').focus()
}

function selectAction (action) {
  if (action !== active) activity.reset()
  active = action
  $('favorite').setAttribute('aria-pressed', favorites.has(active))
  $('favorite').title = favorites.has(active) ? '取消收藏' : '收藏接口'
  $('favorite').setAttribute('aria-label', $('favorite').title)
  for (const node of $('list').querySelectorAll('[data-action]')) {
    node.setAttribute('aria-current', node.dataset.action === active)
  }
}

function loadAction (action) {
  editor.show({ action, params: {} })
  activity.reset()
  toggleMenu(false)
  if (matchMedia('(max-width:945px)').matches) window.scrollTo(0, 0)
  if (!action) $('raw').focus()
}

function renderCatalog () {
  const query = $('search').value.trim().toLowerCase()
  const pinned = { title: '我的收藏', icon: 'star', entries: [...favorites].map(key => actions.get(key)) }
  const root = $('list')
  const children = []
  for (const group of query ? groups : [pinned, ...groups]) {
    const entries = group.entries.filter(item => [item.action, item.title, group.title].some(s => s.toLowerCase().includes(query)))
    if (!entries.length && group !== pinned) continue
    const section = element('details', group === pinned ? 'pinned' : '')
    const title = element('summary')
    title.append(icon(group.icon), group.title, element('span', 'number', entries.length), icon('chevron'))
    section.append(title)
    section.open = !!query || opened.has(group.title)
    section.ontoggle = () => {
      if (!query && section.isConnected) {
        if (section.open) opened.add(group.title)
        else opened.delete(group.title)
      }
    }
    if (!entries.length) section.append(element('p', 'nav-hint', '点击接口旁的星标收藏'))
    for (const item of entries) {
      const row = button(item.title, 'endpoint-link', () => loadAction(item.action))
      row.dataset.action = item.action
      row.setAttribute('aria-current', item.action === active)
      row.append(element('code', '', item.action))
      section.append(row)
    }
    children.push(section)
  }
  root.replaceChildren(...children)
  if (!children.length) {
    root.append(element('p', 'nav-hint', '未找到匹配接口'), button('新建自定义请求', 'link', () => loadAction(''), 'plus'))
  }
}

function emptyState () {
  const connected = socket?.open && !!config
  const needsConnection = !local && !connected
  $('service').classList.toggle('online', !!connected)
  $('service').textContent = connected ? (config.direct ? '已直连' : '服务在线') : local ? '重连中' : socket ? '连接中' : '未连接'
  $('connect-label').textContent = local ? '网页配对' : connected ? '管理连接' : '连接服务'
  $('connect').disabled = !local && !!socket && !connected
  $('connect-guide-label').textContent = needsConnection ? '开始连接' : '查看接入指南'
  $('wire').textContent = needsConnection ? 'WebSocket' : config?.direct ? '正向 WS' : '反向 WS'
  const eventsOnly = selected?.role === 'Event'
  $('send').disabled = !connected || !selected || eventsOnly
  $('send').title = eventsOnly ? '当前连接仅上报事件' : !selected ? '请先连接并选择 Bot' : '发送请求 (Ctrl + Enter)'
  $('peer-status').classList.toggle('online', !!selected)
  $('connect-guide').hidden = !!selected && !eventsOnly
  if (!connected) {
    $('empty-title').textContent = local ? '正在连接调试台' : '连接后即可调用 API'
    $('empty-hint').textContent = local ? '请检查本机服务是否正在运行' : '配对本机服务，或直连插件正向 WS'
  } else if (!selected) {
    $('empty-title').textContent = peers.length ? '请选择目标 Bot' : '等待 Bot 接入'
    $('empty-hint').textContent = peers.length ? '原连接已断开，请重新选择账号' : '连接 ws-plugin 后即可发送请求'
  } else if (eventsOnly) {
    $('empty-title').textContent = '此连接仅上报事件'
    $('empty-hint').textContent = '调用接口请选择 Universal 或 API 连接'
  } else {
    $('empty-title').textContent = '等待发送请求'
    $('empty-hint').textContent = '发送请求后，响应数据将显示在这里'
  }
}

function updatePeers (items) {
  if (lastPeer?.defaultRoute && items.length && !items[0].defaultRoute) lastPeer = undefined
  const sameAccount = peer => peer.selfId === lastPeer.selfId && peer.role === lastPeer.role
  // 同号同角色可能是两条配置不同的连接，其中一条断开时不能自动切换到另一条。
  const ambiguous = lastPeer && peers.filter(sameAccount).length > 1
  peers = items
  selected = peers.find(peer => peer.id === lastPeer?.id)
  if (lastPeer && !selected) {
    const matches = peers.filter(sameAccount)
    if (ambiguous || matches.length > 1) lastPeer = { ...lastPeer, manual: true }
    if (!lastPeer.manual && matches.length === 1) selected = matches[0]
  }
  if (!lastPeer) selected = peers.find(peer => peer.role !== 'Event') ?? peers[0]
  if (selected) lastPeer = selected
  const picker = $('peer')
  picker.replaceChildren()
  if (!selected) picker.add(new Option(peers.length ? '选择目标 Bot' : '未连接 Bot', ''))
  for (const peer of peers) {
    const duplicate = peers.some(other => other !== peer && peer.selfId === other.selfId && peer.role === other.role)
    const label = peer.selfId + ' · ' + peer.role + (duplicate ? ' · ' + peer.id.slice(0, 5) : '')
    picker.add(new Option(label, peer.id))
  }
  picker.value = selected?.id ?? ''
  picker.title = picker.selectedOptions[0]?.text ?? ''
  emptyState()
}

function refill (request, peer) {
  const target = peers.find(item => item.id === peer.id)
  const matches = peers.filter(item => item.selfId === peer.selfId && item.role !== 'Event')
  // 仅事件连接可关联同号唯一的 API 连接。历史调用的原连接若已离线，必须重新选择。
  lastPeer = peer.role === 'Event' && matches.length === 1 ? matches[0] : target ?? { ...peer, manual: true }
  updatePeers(peers)
  activity.reset()
  editor.show(request)
  window.scrollTo({ top: 0, behavior: 'smooth' })
  if (!selected || selected.role === 'Event') showIssue('原账号没有唯一可用的 API 连接，请核对目标 Bot')
}

function send () {
  if ($('send').disabled || $('dialog').open) return
  try {
    showIssue()
    const request = editor.read()
    const peer = selected
    const channel = socket
    request.echo = crypto.randomUUID()
    const submit = () => {
      if (channel !== socket || !channel.open || selected?.id !== peer.id) {
        return showIssue('连接已变化，请重新核对目标 Bot')
      }
      try {
        channel.send(peer, request)
        activity.start(peer, request)
      } catch (error) { showIssue(error.message) }
    }
    const action = baseAction(request.action)
    if (confirmActions.has(action)) {
      const detail = [
        element('p', '', '即将在 Bot ' + peer.selfId + ' 上执行「' + actions.get(action).title + '」，请核对账号和参数。'),
        codeView(request.params)
      ]
      modal('确认调用', detail, [
        button('取消', 'secondary', () => $('dialog').close()),
        button('确认发送', 'primary danger', () => { $('dialog').close(); submit() }, 'send')
      ], 'confirm')
    } else submit()
  } catch (error) {
    showIssue(error.message)
  }
}

function connect (options) {
  if (socket) throw new Error('请先断开当前连接')
  const channel = openTransport(options, {
    snapshot (frame) {
      if (!local && !config) {
        activity.reset()
        showIssue()
      }
      reconnectDelay = 600
      config = frame
      updatePeers(frame.peers)
    },
    finish: activity.finish,
    receive: activity.receive,
    closed (connected) {
      if (channel !== socket) return
      socket = config = undefined
      activity.disconnect()
      updatePeers([])
      if (local) {
        setTimeout(connectLocal, reconnectDelay)
        reconnectDelay = Math.min(8000, reconnectDelay * 2)
      } else {
        lastPeer = undefined
        if (connected) toast('连接已断开')
      }
    }
  })
  socket = channel
  emptyState()
  return channel
}

function connectLocal () {
  connect({ mode: 'local' }).ready.catch(() => {}) // 本机服务断开后由 closed 安排重连。
}

$('total').textContent = actions.size
$('guide').onclick = () => connectionGuide(config)
$('connect').onclick = () => {
  if (local) pairDialog()
  else if (config) disconnectDialog(config, socket)
  else connectDialog(connect)
}
$('connect-guide').onclick = () => {
  if (local || config) connectionGuide(config)
  else $('connect').click()
}
$('menu').onclick = () => toggleMenu(true)
$('shade').onclick = $('close-menu').onclick = () => toggleMenu(false)
matchMedia('(max-width:945px)').onchange = () => toggleMenu(false)
$('custom').onclick = () => loadAction('')
$('favorite').onclick = () => {
  if (favorites.has(active)) favorites.delete(active)
  else favorites.add(active)
  storage('favorites', [], [...favorites])
  const top = $('list').scrollTop
  renderCatalog()
  $('list').scrollTop = top
  selectAction(active)
  toast(favorites.has(active) ? '已加入收藏' : '已取消收藏')
}
$('search').oninput = () => { renderCatalog(); $('list').scrollTop = 0 }
$('peer').onchange = () => {
  lastPeer = peers.find(item => item.id === $('peer').value)
  updatePeers(peers)
  activity.reset()
  showIssue()
}
$('send').onclick = send
document.addEventListener('keydown', event => {
  if ($('dialog').open || event.isComposing || event.repeat) return
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
    event.preventDefault()
    send()
  } else if (event.key === '/' && !event.target.matches('input, textarea, select')) {
    event.preventDefault()
    toggleMenu(true)
  } else if (event.key === 'Enter' && event.target === $('search')) {
    $('list').querySelector('details[open] .endpoint-link')?.click()
  } else if (event.key === 'Escape') toggleMenu(false)
})
renderCatalog()
loadAction('get_login_info')
updatePeers([])
if (local) connectLocal()

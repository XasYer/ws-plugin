import { $, element, icon, button, iconButton, pretty, codeView, copy, modal } from './ui.js'
import { actions } from './catalog.js'
import { baseAction } from './editor.js'

const eventTypes = { message: '消息', message_sent: '已发送', notice: '通知', request: '请求', meta_event: '元事件' }
const size = text => new TextEncoder().encode(text).length
const clock = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })

// 页面内有界缓存。大响应保留最近一条以便复制，不将正文和凭据写入浏览器存储。
function trim (list) {
  let bytes = 0
  for (let i = 0; i < list.length; i++) {
    bytes += list[i].bytes
    if (i >= 150 || (bytes > 8 * 1024 * 1024 && i > 0)) {
      list.length = i
      break
    }
  }
}

function outcome (call) {
  if (call.pending) return ['等待中', '']
  if (call.error) return ['异常', 'bad']
  if (call.data.status === 'async' || call.data.retcode === 1) return ['已受理', '']
  if (call.data.status === 'ok' || call.data.retcode === 0) return ['成功', 'good']
  return ['失败', 'bad']
}

function eventSummary (data) {
  const kind = data.post_type
  const name = data[kind + '_type'] ?? data.meta_event_type ?? data.message_type ?? kind
  if (kind === 'message' || kind === 'message_sent') {
    const target = data.group_id == null ? '私聊' : '群 ' + data.group_id
    return target + ' · ' + (data.user_id ?? '') + '  ' + (data.raw_message ?? '')
  }
  return [name, data.sub_type, data.user_id].filter(v => v != null).join(' · ')
}

function detailSection (label, value) {
  const header = element('div', 'sub-bar', label)
  header.append(iconButton('copy', '复制' + label, event => copy(pretty(value), event.currentTarget)))
  return [header, codeView(value)]
}

function eventRequest (data) {
  if (data.post_type === 'message' && data.message_id != null) {
    const params = { message_id: data.message_id }
    if (data.message_type === 'group') params.group_id = data.group_id
    else if (String(data.user_id) !== String(data.self_id)) params.user_id = data.user_id
    return { action: 'get_msg', params }
  }
  if (data.post_type === 'request' && data.flag != null) {
    const params = { flag: data.flag }
    if (data.request_type === 'group') params.sub_type = data.sub_type ?? 'add'
    return { action: 'set_' + data.request_type + '_add_request', params }
  }
}

export function createActivity (refill) {
  const history = []
  const events = []
  const pending = new Map()
  let tab = 'events'
  let paused = false
  let current
  let frame
  let viewing

  $('dialog').addEventListener('close', () => { viewing = null })

  function details (record) {
    viewing = record
    const { data, request, peer, time } = record
    const title = request ? '调用详情' : '事件详情'
    const lines = [element('p', '', 'Bot ' + peer.selfId + ' · ' + peer.role + ' · ' + clock.format(time))]
    if (request) lines.push(...detailSection('请求', request))
    if (record.error) lines.push(element('p', '', record.error))
    else if (record.pending) lines.push(element('p', '', '等待响应中…'))
    else lines.push(...detailSection(request ? '响应' : '上报事件', data))
    const prefill = request ?? eventRequest(data)
    const controls = []
    if (prefill) {
      controls.push(button(request ? '填入请求' : '填入' + (actions.get(prefill.action)?.title ?? '请求'), 'primary', () => {
        $('dialog').close()
        refill(prefill, peer)
      }, 'code'))
    }
    modal(title, lines, controls, 'wide')
  }

  function row (record) {
    if (record.node) return record.node
    const call = !!record.request
    const [label, style] = call ? outcome(record) : [eventTypes[record.data.post_type] ?? '事件', record.data.post_type === 'meta_event' ? 'dim' : '']
    const node = button('', 'row', () => details(record))
    const text = call ? record.request.action : eventSummary(record.data)
    node.append(
      element('time', '', clock.format(record.time)),
      element('span', 'status ' + style, label),
      element('code', '', record.peer.selfId),
      element(call ? 'code' : 'span', 'summary', text.slice(0, 280)),
      element('span', 'elapsed', call && !record.pending ? record.elapsed + ' ms' : ''),
      icon('chevron')
    )
    record.node = node
    return node
  }

  function renderLog () {
    frame = null
    const visible = $('hide-heartbeat').checked ? events.filter(e => e.data.meta_event_type !== 'heartbeat') : events
    const items = tab === 'events' ? visible : history
    $('history-count').textContent = history.length
    $('events-count').textContent = visible.length
    const root = $('records')
    if (!items.length) {
      const text = tab === 'history' ? '暂无调用记录' : paused ? '已暂停接收事件' : '暂无事件，等待 Bot 上报'
      const blank = element('div', 'blank-log', text)
      blank.prepend(icon(tab === 'history' ? 'history' : 'inbox'))
      root.replaceChildren(blank)
      return
    }
    const top = root.scrollTop
    const previous = root.scrollHeight
    // 复用仍在列表中的节点。密集上报时保持正在点击的记录和键盘焦点稳定。
    const rows = items.map(row)
    const retained = new Set(rows)
    for (const child of Array.from(root.children)) {
      if (!retained.has(child)) child.remove()
    }
    rows.forEach((node, index) => {
      if (node !== root.children[index]) root.insertBefore(node, root.children[index] ?? null)
    })
    if (top > 0) root.scrollTop = Math.max(0, top + root.scrollHeight - previous)
  }

  function refresh () {
    if (!frame) frame = requestAnimationFrame(renderLog)
  }

  function refreshNow () {
    if (frame) cancelAnimationFrame(frame)
    renderLog()
  }

  function result (call) {
    current = call
    $('empty').hidden = !!call
    $('result').hidden = !call
    $('copy-response').disabled = !call || call.pending
    $('expand-response').disabled = !call
    const out = $('output')
    out.replaceChildren()
    if (!call) return
    const [text, style] = outcome(call)
    const bar = $('summary')
    bar.replaceChildren(element('span', 'status ' + style, text))
    if (call.data?.retcode != null) bar.append(element('span', '', 'retcode ' + call.data.retcode))
    if (!call.pending) bar.append(element('span', '', call.elapsed + ' ms'))
    if (call.raw) bar.append(element('span', '', call.length < 1024 ? call.length + ' B' : (call.length / 1024).toFixed(1) + ' KB'))
    const info = call.error || (call.pending && '等待 Bot 返回结果…')
    out.append(info ? element('pre', '', info) : codeView(call.data))
    out.scrollTop = 0
  }

  function start (peer, request) {
    const call = { request, peer, time: Date.now(), start: performance.now(), pending: true, bytes: size(JSON.stringify(request)) }
    pending.set(request.echo, call)
    history.unshift(call)
    trim(history)
    result(call)
    refresh()
  }

  function finish ({ echo, raw, error }) {
    const call = pending.get(echo)
    if (!call) return
    pending.delete(echo)
    call.pending = false
    call.node = null
    call.elapsed = Math.max(0, Math.round(performance.now() - call.start))
    call.error = error
    if (!error) {
      call.raw = raw
      call.length = size(raw)
      call.bytes += call.length
      call.data = JSON.parse(raw)
    }
    trim(history)
    if (current === call) result(call)
    if (viewing === call && $('dialog').open) details(call)
    refresh()
  }

  function receive (event) {
    if (paused) return
    event.bytes = size(JSON.stringify(event.data))
    events.unshift(event)
    trim(events)
    refresh()
  }

  $('expand-response').onclick = () => details(current)
  $('copy-response').onclick = () => copy(current.raw ?? current.error)
  for (const id of ['events', 'history']) {
    $(id).onclick = () => {
      tab = id
      for (const item of ['events', 'history']) $(item).setAttribute('aria-pressed', item === id)
      $('event-tools').hidden = id !== 'events'
      $('records').scrollTop = 0
      refreshNow()
    }
  }
  $('clear').onclick = () => {
    if (tab === 'events') events.length = 0
    else {
      history.length = 0
      result(null)
    }
    refreshNow()
  }
  $('pause').onclick = () => {
    paused = !paused
    $('pause').replaceChildren(icon(paused ? 'play' : 'pause'))
    $('pause').title = paused ? '继续接收事件' : '暂停事件'
    $('pause').setAttribute('aria-label', $('pause').title)
    $('pause').setAttribute('aria-pressed', paused)
    refresh()
  }
  $('hide-heartbeat').onchange = refreshNow
  refresh()
  return {
    start, finish, receive,
    reset: () => result(null),
    disconnect () {
      for (const echo of pending.keys()) finish({ echo, error: '与调试台的连接已断开，结果未知，未自动重发' })
    }
  }
}

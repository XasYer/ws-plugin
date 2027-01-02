import { $, element, button, copy, modal, toast } from './ui.js'

export const local = document.documentElement.hasAttribute('data-local')
const home = 'https://xasyer.github.io/ws-plugin/'
const guide = home + 'guide/console.html'

function link (text, url) {
  const node = element('a', 'link', text)
  node.href = url
  node.target = '_blank'
  node.rel = 'noopener noreferrer'
  return node
}

async function pairingRequest (action) {
  const response = await fetch('/' + action, { method: 'POST', headers: { 'X-WS-Console': '1' } })
  if (!response.ok) throw new Error('无法访问本机服务')
  if (action === 'pair') return response.json()
}

export async function pairDialog () {
  const trigger = $('connect')
  trigger.disabled = true
  try {
    const { code, expires, count } = await pairingRequest('pair')
    const info = element('p', '', '打开')
    info.append(link('网页版调试台', home + 'console/'), '，选择「连接服务」→「本机服务」，填写端口 ' + (location.port || 80) + ' 和下方配对码。')
    const ttl = element('p')
    const display = element('pre', 'pair-code', code)
    const copyCode = button('复制配对码', 'primary', event => copy(code, event.currentTarget), 'copy')
    const revoke = button('全部断开并作废', 'secondary', async () => {
      try {
        await pairingRequest('unpair')
        $('dialog').close()
        toast('已断开网页版并作废配对码')
      } catch { ttl.textContent = '操作失败，请检查本机服务' }
    })
    modal('网页配对', [
      info, display, ttl,
      element('p', '', '已连接 ' + count + ' 个网页。配对后可以查看事件并操作真实 Bot，请勿将配对码发给他人。')
    ], [revoke, copyCode], 'connect-dialog')
    const update = () => {
      const seconds = Math.ceil((expires - Date.now()) / 1000)
      if (seconds > 0) ttl.textContent = '单次有效，' + seconds + ' 秒后过期。再次生成会作废旧码。'
      else {
        display.textContent = '配对码已过期，请重新打开配对窗口'
        copyCode.disabled = true
        ttl.textContent = ''
        clearInterval(timer)
      }
    }
    const timer = setInterval(update, 1000)
    update()
    $('dialog').addEventListener('close', () => clearInterval(timer), { once: true })
  } catch { toast('无法生成配对码，请检查本机服务') } finally { trigger.disabled = false }
}

function field (id, title, placeholder, type = 'text') {
  const label = element('label', 'connect-field', title)
  const input = element('input')
  Object.assign(input, { id, type, placeholder, autocomplete: 'off', spellcheck: false })
  label.append(input)
  return { label, input }
}

export function connectDialog (connect) {
  const tabs = element('div', 'segmented')
  const pair = button('本机服务', '', () => select(false), 'plug')
  const direct = button('正向 WS 直连', '', () => select(true), 'pulse')
  tabs.append(pair, direct)

  const port = field('port', '本机服务端口', '17811')
  port.input.value = '17811'
  port.input.inputMode = 'numeric'
  const code = field('pair-code', '一次性配对码', '从本机页面复制', 'password')
  const localPage = link('本机调试台', 'http://127.0.0.1:17811/')
  port.input.oninput = () => {
    const value = port.input.value.trim()
    if (/^\d{1,5}$/.test(value) && Number(value) >= 1 && Number(value) <= 65535) localPage.href = 'http://127.0.0.1:' + value + '/'
    else localPage.removeAttribute('href')
  }
  const pairNote = element('p', '', '启动服务后，到')
  pairNote.append(localPage, '点击「网页配对」获取配对码。')
  const pairPanel = element('div')
  pairPanel.append(pairNote, port.label, code.label)

  const address = field('address', '正向 WebSocket 地址', 'ws://127.0.0.1:6700/')
  address.input.value = 'ws://127.0.0.1:6700/'
  const token = field('access-token', '访问令牌（可选）', '与插件 accessToken 一致', 'password')
  const self = field('self-id', '指定 Bot（可选）', '留空时从事件中识别账号')
  const directPanel = element('div')
  directPanel.append(
    element('p', '', '直连插件的正向 WS（type 2）。远程地址使用 wss://，只连接你信任的服务。'),
    address.label, token.label, self.label,
    element('p', 'privacy', '浏览器会把令牌作为 access_token 发给目标服务器，代理日志可能记录它。页面不保存令牌。')
  )
  const issue = element('div', 'connect-issue')
  issue.setAttribute('role', 'alert')
  const submit = button('连接', 'primary', start, 'plug')
  const panel = element('div', 'connect-panel')
  panel.append(tabs, pairPanel, directPanel, issue)
  panel.onkeydown = event => {
    if (event.key === 'Enter' && event.target.tagName === 'INPUT' && !event.isComposing) submit.click()
  }
  function select (isDirect) {
    pair.setAttribute('aria-pressed', !isDirect)
    direct.setAttribute('aria-pressed', isDirect)
    pairPanel.hidden = isDirect
    directPanel.hidden = !isDirect
    issue.textContent = ''
  }
  async function start () {
    const options = directPanel.hidden
      ? { mode: 'pair', port: port.input.value.trim(), code: code.input.value.trim() }
      : { mode: 'direct', address: address.input.value.trim(), token: token.input.value, selfId: self.input.value.trim() }
    let attempt
    const cancel = () => attempt?.close()
    const controls = [submit, ...panel.querySelectorAll('button,input')]
    try {
      issue.textContent = ''
      for (const control of controls) control.disabled = true
      submit.textContent = '连接中…'
      attempt = connect(options)
      $('dialog').addEventListener('close', cancel, { once: true })
      await attempt.ready
      $('dialog').removeEventListener('close', cancel)
      $('dialog').close()
      toast('已连接')
    } catch (error) {
      $('dialog').removeEventListener('close', cancel)
      issue.textContent = error.message
      for (const control of controls) control.disabled = false
      submit.textContent = '连接'
      issue.scrollIntoView({ block: 'nearest' })
    }
  }
  select(false)
  modal('连接服务', [panel], [link('查看接入说明 ↗', guide), submit], 'connect-dialog')
}

export function disconnectDialog (config, channel) {
  const title = config.direct ? '已直连正向 WS' : '已配对本机服务'
  modal(title, [
    element('p', '', config.direct ? '当前连接地址' : '当前服务的反向 WS 地址'),
    element('pre', '', config.address),
    element('p', '', '断开只影响当前标签页。正在处理的调用不会自动重发。')
  ], [
    button('取消', 'secondary', () => $('dialog').close()),
    button('断开连接', 'primary danger', () => {
      channel.close()
      $('dialog').close()
    })
  ], 'connect-dialog')
}

export function connectionGuide (config) {
  if (!local) return window.open(guide, '_blank', 'noopener,noreferrer')
  const address = config?.address ?? 'ws://' + location.host + '/onebot/v11/ws'
  const port = location.port || '80'
  const command = 'npm start --' + (port === '17811' ? '' : ' --port ' + port) + ' --link'
  const content = [
    element('p', '', 'ws-plugin 使用反向 WebSocket 主动接入调试台。服务只监听本机，每个 Bot 会建立独立连接。'),
    element('h3', '', '反向 WS 地址'),
    element('pre', '', address)
  ]
  const buttons = [button('复制地址', 'secondary', event => copy(address, event.currentTarget), 'copy')]
  if (config?.linked) {
    content.push(
      element('h3', '', config.disabled ? '本机 ws-console 已停用' : '本机 ws-console 已配置'),
      element('p', '', '连接保存在插件的 config/config/ws-config.yaml 中。' +
        (config.disabled ? '请将该连接的 closed 改为 false。' : '') +
        '启动云崽并登录 Bot 后，在页面右上方选择目标账号。' + (config.auth ? '调试台直接读取该连接的令牌，无需手动输入。' : '')),
      element('p', '', '如果没有收到连接，请检查云崽的连接状态和 uin。all 会忽略 stdin 占位账号。')
    )
  } else {
    const yaml = [
      '  - name: ws-console', '    type: 1', '    address: "' + address + '"', '    uin: all', '    role: Universal',
      ...(config?.auth ? ['    accessToken: "替换为 WS_CONSOLE_TOKEN 的值"'] : [])
    ].join('\n')
    content.push(
      element('h3', '', '自动接入'),
      element('p', '', '停止当前调试台，在独立的 ws-plugin-console 目录运行以下命令，自动写入连接并启动服务。'),
      element('pre', '', command),
      element('h3', '', '手动接入'),
      element('p', '', '也可在插件的 config/config/ws-config.yaml 的 servers 列表下追加以下内容。若原值为 servers: []，请先改为 servers:。'),
      element('pre', '', yaml)
    )
    buttons.push(button('复制 YAML', 'primary', event => copy(yaml, event.currentTarget), 'copy'))
  }
  content.push(element('h3', '', '选择连接角色'), element('p', '', 'Universal 支持调用和事件，API 只处理调用，Event 只上报事件。请求会在真实账号上执行，发送前请核对目标。'))
  modal('接入指南', content, buttons)
}

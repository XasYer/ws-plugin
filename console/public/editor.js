import { $, element, icon, iconButton, codeView, pretty, copy } from './ui.js'
import { actions } from './catalog.js'

const suffix = /_(?:async|rate_limited)$/
export const baseAction = action => action.replace(suffix, '')

function parseJSON (text) {
  return JSON.parse(text, (key, value) => {
    if (typeof value === 'number' && (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value)))) {
      throw new Error('数值超出安全范围，长 ID 请使用带引号的字符串')
    }
    return value
  })
}

function inputFor (field, value) {
  const { type, key, label, required, hint } = field
  const options = type === 'bool' ? [['true', '是 · true'], ['false', '否 · false']]
    : Array.isArray(type) ? type.map(item => [item, item]) : null
  const input = element(options ? 'select' : ['area', 'json'].includes(type) ? 'textarea' : 'input')
  input.name = key
  input.spellcheck = false
  input.autocomplete = 'off'
  input.setAttribute('aria-label', label)
  input.setAttribute('aria-required', required)
  if (options) {
    input.add(new Option(required ? '请选择' : '使用默认值', ''))
    for (const [key, text] of options) input.add(new Option(text, key))
  } else {
    input.placeholder = hint ?? ('请输入' + label + (required ? '' : '（可选）'))
    if (type === 'integer') input.inputMode = 'numeric'
    if (type === 'json') input.rows = 4
    if (type === 'area') input.rows = 2
  }
  if (value != null) input.value = type === 'json' ? pretty(value) : String(value)
  const wrapper = element('label', type === 'bool' ? 'boolean' : '')
  const name = element('span', 'field-label', label)
  if (required) name.append(element('span', 'required', '*'))
  name.append(element('code', '', key))
  wrapper.append(name, input)
  return wrapper
}

function formValue (field, raw) {
  switch (field.type) {
    case 'bool': return raw === 'true'
    case 'json': return parseJSON(raw)
    case 'integer': {
      if (!/^-?\d+$/.test(raw) || !Number.isSafeInteger(Number(raw))) throw new Error(field.label + ' 应为安全整数')
      return Number(raw)
    }
    case 'id': {
      const id = raw.trim()
      const value = Number(id)
      return Number.isSafeInteger(value) && String(value) === id ? value : id
    }
    default: return raw
  }
}

function canShowForm (entry, params) {
  if (!entry) return false
  return Object.entries(params).every(([key, value]) => {
    const field = entry.fields.find(item => item.key === key)
    if (!field || value == null || value === '') return false
    if (field.type === 'json') return true
    if (Array.isArray(field.type)) return field.type.includes(value)
    if (field.type === 'bool') return typeof value === 'boolean'
    if (field.type === 'integer') return Number.isSafeInteger(value)
    if (field.type === 'id') return typeof value === 'string' || Number.isSafeInteger(value)
    return typeof value === 'string'
  })
}

export function showIssue (message = '') {
  $('issue').textContent = message
  $('issue').hidden = !message
}

export function createEditor (onChange) {
  let entry
  let original = {}
  let json = false
  const form = $('fields')
  const raw = $('raw')
  const mode = $('mode')

  function renderFields () {
    form.replaceChildren()
    if (entry.fields.length) {
      for (const field of entry.fields) form.append(inputFor(field, original[field.key]))
      return
    }
    const info = element('p', 'no-fields', '此接口无需填写参数')
    info.prepend(icon('info'))
    const preview = element('div', 'preview')
    const header = element('div', 'sub-bar', '请求预览')
    const data = { action: entry.action + mode.value, params: {} }
    header.append(iconButton('copy', '复制请求', () => copy(pretty(data))))
    preview.append(header, codeView(data))
    form.append(info, preview)
  }

  function formParams (validate) {
    const params = {}
    for (const field of entry.fields) {
      const input = form.elements.namedItem(field.key)
      const { value } = input
      if (value === '' || (field.type === 'id' && !value.trim())) {
        if (!field.required) continue
        if (!validate) {
          params[field.key] = ''
          continue
        }
        input.focus()
        throw new Error('请填写' + field.label)
      }
      // 从 JSON 回到表单时保留未编辑过的 ID 类型，例如字符串 "123"。
      const previous = original[field.key]
      if (field.type === 'id' && previous != null && value === String(previous)) params[field.key] = previous
      else {
        try {
          params[field.key] = formValue(field, value)
        } catch (error) {
          input.focus()
          throw error
        }
      }
    }
    return params
  }

  function read (validate = true) {
    if (!json) return { action: entry.action + mode.value, params: formParams(validate) }
    const input = parseJSON(raw.value)
    if (!input || typeof input.action !== 'string' || !input.action.trim()) throw new Error('请求需要非空的 action 字段')
    const { params = {}, self_id } = input
    if (!params || typeof params !== 'object' || Array.isArray(params)) throw new Error('params 应为 JSON 对象')
    if (Object.keys(input).some(key => !['action', 'params', 'echo', 'self_id'].includes(key))) {
      throw new Error('请把接口参数放入 params 对象中')
    }
    const action = input.action.trim()
    const request = { action: suffix.test(action) ? action : action + mode.value, params }
    if (self_id != null) request.self_id = self_id
    return request
  }

  function show (request, asJSON = false) {
    const action = baseAction(request.action)
    entry = actions.get(action)
    original = request.params ?? {}
    mode.value = suffix.exec(request.action)?.[0] ?? ''
    json = asJSON || !canShowForm(entry, original) || request.self_id != null
    if (json) {
      const data = { action: request.action, params: original }
      if (request.self_id != null) data.self_id = request.self_id
      raw.value = pretty(data)
    } else renderFields()
    form.hidden = json
    $('editor').hidden = !json
    $('form-tab').setAttribute('aria-pressed', !json)
    $('json-tab').setAttribute('aria-pressed', json)
    $('request-body').scrollTop = 0
    $('title').textContent = entry?.title ?? '自定义请求'
    $('action').textContent = action || 'custom_action'
    $('favorite').hidden = !entry
    $('copy-action').hidden = !action
    showIssue()
    onChange(action)
  }

  function switchMode (next) {
    if (next === json) return
    try {
      const request = read(false)
      if (!next) {
        const known = actions.get(baseAction(request.action))
        if (!known) throw new Error('自定义动作请使用 JSON 模式')
        const params = { ...request.params }
        for (const f of known.fields) if (f.required && params[f.key] === '') delete params[f.key]
        if (request.self_id != null || !canShowForm(known, params)) {
          throw new Error('当前请求包含表单无法表示的字段或类型，请继续使用 JSON 模式')
        }
        request.params = params
      }
      show(request, next)
    } catch (error) {
      showIssue(error.message)
    }
  }

  $('json-tab').onclick = () => switchMode(true)
  $('form-tab').onclick = () => switchMode(false)
  $('reset').onclick = () => show({ action: entry?.action ?? '', params: {} }, json)
  $('copy-action').onclick = () => copy($('action').textContent)
  $('format').onclick = () => {
    try {
      raw.value = pretty(parseJSON(raw.value))
      showIssue()
    } catch (error) {
      showIssue(error.message)
    }
  }
  mode.onchange = () => {
    if (!json) {
      if (!entry.fields.length) renderFields()
      return
    }
    try {
      const data = parseJSON(raw.value)
      if (typeof data?.action === 'string') data.action = baseAction(data.action) + mode.value
      raw.value = pretty(data)
      showIssue()
    } catch (error) {
      showIssue(error.message)
    }
  }
  raw.oninput = () => {
    showIssue()
    try {
      const data = parseJSON(raw.value)
      if (typeof data?.action !== 'string') return
      const action = baseAction(data.action)
      mode.value = suffix.exec(data.action)?.[0] ?? ''
      if (action !== $('action').textContent) {
        entry = actions.get(action)
        $('title').textContent = entry?.title ?? '自定义请求'
        $('action').textContent = action || 'custom_action'
        $('favorite').hidden = !entry
        $('copy-action').hidden = !action
        onChange(action)
      }
    } catch { /* 编辑中的 JSON 可能尚未闭合，发送或格式化时再提示。 */ }
  }
  form.oninput = () => showIssue()
  form.onsubmit = event => event.preventDefault()
  return { show, read }
}

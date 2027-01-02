import { prepareAction, executeAction } from '../../model/api/index.js'
import { ApiError, asApiError, invalidParams } from '../../model/api/error.js'
import { parseEnvelope } from '../../model/api/params.js'
import { wireJson } from '../../model/ids.js'

export function failure (error, echo, strictMode = true) {
  const { retcode, message } = asApiError(error)
  const response = { status: 'failed', retcode, data: null, echo }
  if (!strictMode) {
    response.msg = message
    response.wording = message
  }
  return response
}

export function stringifyResponse (response, strictMode = true, name) {
  try {
    return wireJson(response)
  } catch {
    const error = new ApiError('适配器返回了不可序列化的数据')
    if (name) logger.error(`[ws-plugin] ${name} 序列化响应失败 ${error.message}`)
    return JSON.stringify(failure(error, response.echo, strictMode))
  }
}

// 请求内容和返回值可能包含消息、令牌或 Cookie，只输出单行摘要。
function callSummary (name, action, start, result) {
  const api = typeof action === 'string' && /^[\w.-]{1,64}$/.test(action) ? action : 'API'
  return `[ws-plugin] ${name} ${api} ${result} ${Math.round(performance.now() - start)}ms`
}

function failedCall (name, action, start, error, echo, strictMode) {
  const detail = asApiError(error)
  const line = callSummary(name, action, start, `失败(${detail.retcode})`)
  const level = error instanceof ApiError ? 'warn' : 'error'
  logger[level](`${line} ${detail.message}`)
  return failure(detail, echo, strictMode)
}

/** 每个连接独享调用队列。 */
export class ActionDispatcher {
  constructor (connection) {
    this.connection = connection
    this.pending = 0
    this.queue = []
    this.closed = false
    this.nextStart = 0
  }

  async handle (data, { selfId, boundId, bodyId } = {}) {
    const start = performance.now()
    try {
      if (this.closed) throw new ApiError('连接已关闭')
      if (this.pending + this.queue.length >= this.connection.other.maxPending) throw new ApiError('调用队列已满')
      const request = parseEnvelope(data, selfId, bodyId)
      const prepared = prepareAction(request.action, request.params, this.connection.strictMode)
      const allowed = this.connection.other.allowedActions
      if (allowed?.length && !allowed.includes(prepared.action)) throw new ApiError('当前连接未开放此 API', 1403)
      prepared.boundId = boundId
      prepared.start = start
      if (prepared.mode) {
        if (prepared.mode === '_rate_limited') {
          this.queue.push(prepared)
          this.schedule()
        } else this.run(prepared)
        return { status: 'async', retcode: 1, data: null, echo: request.echo }
      }
      return this.run(prepared, request.echo)
    } catch (error) {
      return failedCall(this.connection.name, data?.action, start, error, data?.echo, this.connection.strictMode)
    }
  }

  async run (prepared, echo) {
    const { name, uin, other } = this.connection
    const api = prepared.action + prepared.mode
    let source = name
    this.pending++
    try {
      const data = await executeAction(prepared, {
        name, uin: prepared.boundId ?? uin, excludeUin: other.excludeUin, messageRetentionDays: other.messageRetentionDays,
        onRoute (id) { source = `${other.rawName ?? name}(${id})` }
      })
      logger.info(callSummary(source, api, prepared.start, 'OK'))
      return { status: 'ok', retcode: 0, data, echo }
    } catch (error) {
      return failedCall(source, api, prepared.start, error, echo, this.connection.strictMode)
    } finally {
      this.pending--
    }
  }

  schedule () {
    if (this.timer || this.closed || !this.queue.length) return
    this.timer = setTimeout(() => {
      this.timer = null
      if (this.closed) return
      this.nextStart = Date.now() + this.connection.other.rateLimitInterval
      this.run(this.queue.shift())
      this.schedule()
    }, Math.max(0, this.nextStart - Date.now()))
  }

  close () {
    this.closed = true
    clearTimeout(this.timer)
    this.queue.length = 0
  }
}

export function badRequest (message, strictMode, name) {
  if (name) logger.warn(`[ws-plugin] ${name} API 失败(${invalidParams}) ${message}`)
  return failure(new ApiError(message, invalidParams), undefined, strictMode)
}

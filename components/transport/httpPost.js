import { createHmac } from 'node:crypto'
import { checkedFetch, readBody } from '../../model/net.js'
import { lifecycle } from '../../model/meta.js'
import { isObject } from '../../model/api/params.js'
import Version from '../Version.js'

/** 同一账号按序上报。失败时不自动重放，防止后端重复处理事件。 */
export class HttpPost {
  constructor (client) {
    this.client = client
    this.queue = []
    this.closed = false
    this.controller = null
  }

  send (body) {
    if (this.closed) return false
    if (this.queue.length >= this.client.other.maxPending) {
      logger.warn(`[ws-plugin] ${this.client.name} HTTP 上报队列已满，已跳过本次事件`)
      return false
    }
    this.queue.push(body)
    if (!this.running) this.running = this.drain()
    return true
  }

  async drain () {
    while (!this.closed && this.queue.length) {
      const body = this.queue.shift()
      try {
        await this.post(body, this.client.other.requestTimeout * 1000)
      } catch (error) {
        if (!this.closed) {
          const reason = error.name === 'ApiError' ? error.message : error.cause?.code ?? error.name
          logger.warn(`[ws-plugin] ${this.client.name} HTTP 上报失败：${reason}`)
        }
      }
    }
    this.running = null
  }

  async post (body, timeout) {
    const client = this.client
    const { secret, quickOperation } = client.other
    const headers = {
      'Content-Type': 'application/json',
      'X-Self-ID': String(client.self_id),
      'User-Agent': `ws-plugin/${Version.version}`
    }
    if (secret) headers['X-Signature'] = 'sha1=' + createHmac('sha1', secret).update(body).digest('hex')
    if (client.accessToken) headers.Authorization = `${client.accessKey} ${client.accessToken}`
    const controller = new AbortController()
    this.controller = controller
    const timer = setTimeout(() => controller.abort(), timeout)
    try {
      const response = await checkedFetch(client.address, {
        method: 'POST', headers, body, signal: controller.signal, redirect: 'error'
      })
      if (response.status === 204 || !quickOperation || this.closed) {
        await response.body?.cancel()
        return
      }
      const raw = (await readBody(response, Math.min(client.other.maxPayload, 1024 * 1024))).toString().trim()
      if (!raw || this.closed) return
      const operation = JSON.parse(raw)
      const context = JSON.parse(body)
      if (!isObject(operation) || !Object.keys(operation).length || !['message', 'request'].includes(context.post_type)) return
      await client.dispatcher.handle({ action: '.handle_quick_operation', params: { context, operation } })
    } finally {
      clearTimeout(timer)
      this.controller = null
    }
  }

  async close () {
    this.closed = true
    this.queue.length = 0
    this.controller?.abort()
    // 正在执行的适配器操作不可中断。关闭连接时不再等待它或触发下一次操作。
    if (this.client.other.reportMeta) {
      await this.post(lifecycle(this.client.self_id, 'disable'), 1500).catch(() => {})
    }
  }
}

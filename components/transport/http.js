import express from 'express'
import { unknownAction } from '../../model/api/error.js'
import { isObject } from '../../model/api/params.js'
import { listen, authorization } from './common.js'
import { badRequest, stringifyResponse } from './actions.js'

function envelope (request) {
  const { access_token: ignored, self_id, ...query } = request.query
  if (request.params.action) {
    return { action: request.params.action, self_id, params: { ...query, ...request.body } }
  }
  const { action, params, echo, ...flat } = request.body ?? {}
  return {
    action, echo, self_id,
    params: params !== undefined && !isObject(params) ? params : { ...query, ...flat, ...params }
  }
}

export function startHttp (client) {
  const app = express()
  const send = (response, status, data) => {
    response.status(status).type('json').send(stringifyResponse(data, client.strictMode, client.name))
  }
  const invalid = (response, status, reason) => send(response, status, badRequest(reason, client.strictMode, client.name))
  app.disable('x-powered-by')
  app.disable('etag')
  app.use((req, res, next) => {
    res.set('Cache-Control', 'no-store')
    const status = authorization(client, req.headers.authorization, req.query.access_token)
    if (status !== 200) return res.status(status).end()
    if (!['POST', 'GET'].includes(req.method)) return res.set('Allow', 'GET, POST').status(405).end()
    if (req.method === 'POST' && (Number(req.headers['content-length']) || req.headers['transfer-encoding']) &&
      !req.is('application/json', 'application/x-www-form-urlencoded')) {
      return invalid(res, 406, '不支持的 Content-Type')
    }
    next()
  })
  app.use(express.json({ limit: client.other.maxPayload }))
  app.use(express.urlencoded({ extended: false, limit: client.other.maxPayload }))

  const handle = async (req, res) => {
    if (req.body !== undefined && !isObject(req.body)) return invalid(res, 400, '请求体应为 JSON 对象')
    // 根路径兼容扁平参数和 params，两种写法的账号声明都必须参与校验。
    const data = await client.dispatcher.handle(envelope(req), {
      selfId: req.headers['x-self-id'], bodyId: req.body?.self_id
    })
    send(res, data.retcode === unknownAction ? 404 : 200, data)
  }
  app.get('/:action', handle)
  app.post('/:action', handle)
  app.post('/', handle)
  app.use((req, res) => res.status(404).end())
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error)
    const status = error.status === 413 ? 413 : 400
    invalid(res, status, status === 413 ? '请求体过大' : '请求正文或路径格式错误')
  })
  return listen(client, app)
}

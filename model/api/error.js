export const invalidParams = 1400
export const unknownAction = 1404
export const unsupportedAction = 100
export const unavailableBot = 101

export class ApiError extends Error {
  constructor (message, retcode = -1) {
    super(message)
    this.name = 'ApiError'
    this.retcode = retcode
  }
}

export function requireFields (params, ...keys) {
  for (const key of keys) {
    if (params[key] == null || params[key] === '') throw new ApiError(`缺少 ${key}`, invalidParams)
  }
}

// 适配器抛出的异常可能附带完整请求、凭证、群 OpenID 和 trace_id。
// 只提取可公开的错误码和简短诊断，不能把异常对象、堆栈或原始响应发给客户端。
const networkErrors = new Map([
  ['ETIMEDOUT', '连接超时'], ['UND_ERR_CONNECT_TIMEOUT', '连接超时'],
  ['ECONNREFUSED', '连接被拒绝'], ['ECONNRESET', '连接已重置'],
  ['ENOTFOUND', '域名解析失败'], ['EAI_AGAIN', '域名解析失败']
])

function briefReason (text) {
  if (typeof text !== 'string' || !text || text.length > 96) return
  if (/permission denied|forbidden|access denied|insufficient permissions/i.test(text)) return '适配器权限不足'
  if (/timed? ?out/i.test(text)) return '请求超时'
  if (!/^[\p{Script=Han}A-Za-z0-9_ ，。！、（）()\-]+$/u.test(text)) return
  if (/token|secret|cookie|password|bearer|authorization|session|密钥|令牌|密码|正文|[\w-]{24}|\d{7}/i.test(text)) return
  if (/失败|错误|无效|权限|超时|拒绝|不支持|不可用|不存在|未找到|未登录|未连接|未加入|受限|频繁|已移除|未返回/.test(text)) return text
}

export function asApiError (error, fallback = '适配器执行失败') {
  if (error instanceof ApiError) return error
  // TRSS OneBotv11 把失败帧放在 error.error，QQBot 则在 Error 上设置 code 和 status。
  const detail = error?.error?.retcode != null ? error.error : error
  const code = detail?.code ?? detail?.cause?.code
  const qq = [code, detail?.retcode].find(value =>
    (typeof value === 'number' || typeof value === 'string') && /^[45]\d{7}$/.test(value))
  if (qq != null) {
    const reason = Number(qq) === 40012010 ? 'QQ 应用无接口访问权限' : 'QQ 接口调用失败'
    return new ApiError(reason, Number(qq))
  }
  if (networkErrors.has(code)) return new ApiError(`${networkErrors.get(code)}（${code}）`)
  if (error?.name === 'TimeoutError') return new ApiError('请求超时')
  if (error?.name === 'AbortError') return new ApiError('请求已取消')
  const reason = briefReason(detail?.wording) ?? briefReason(detail?.msg) ?? briefReason(detail?.message)
  const status = detail?.status ?? detail?.response?.status
  if (Number.isInteger(status) && status >= 400 && status <= 599) {
    return new ApiError(`HTTP ${status} ${reason ?? '上游请求失败'}`)
  }
  const retcode = detail?.retcode
  if (Number.isSafeInteger(retcode) && ![0, 1].includes(retcode)) {
    return new ApiError(`上游返回码 ${retcode} ${reason ?? fallback}`)
  }
  return new ApiError(reason ?? fallback)
}

/** 有的宿主抛出异常，有的直接返回 Error 或失败响应。查询时也要先检查，再提取数据。 */
export function checkResult (result, method) {
  if (result instanceof Error) throw result
  if (result?.error instanceof Error) throw result.error
  if (result === false || result === null || result?.status === 'failed' ||
    (Array.isArray(result?.error) && result.error.length) ||
    (result?.retcode != null && ![0, 1].includes(result.retcode))) {
    throw asApiError(result, `${method} 执行失败`)
  }
  return result
}

/** 优先使用宿主原生方法，仅在方法不存在时降级。void 表示已调用，不能再次执行有副作用的操作。 */
export async function invoke (target, method, ...args) {
  if (typeof target?.[method] !== 'function') throw new ApiError(`当前适配器不支持 ${method}`, unsupportedAction)
  return checkResult(await target[method](...args), method)
}

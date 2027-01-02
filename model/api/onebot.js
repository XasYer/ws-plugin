import { isOneBot } from '../bots.js'
import { ApiError, invoke, unsupportedAction } from './error.js'

/**
 * TRSS OneBotv11 的部分扩展只有 sendApi，返回带 data 的响应或 Proxy。
 * 调用方显式指定 action 和参数，外部请求不能直接透传任意操作。
 */
export async function callOneBot (bot, action, params = {}) {
  if (!isOneBot(bot)) throw new ApiError(`当前适配器不支持 ${action}`, unsupportedAction)
  const response = await invoke(bot, 'sendApi', action, params)
  return response && Object.hasOwn(response, 'data') ? response.data : response
}

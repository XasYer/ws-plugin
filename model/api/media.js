import { randomUUID } from 'node:crypto'
import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import { isOneBot } from '../bots.js'
import { downloadFile } from '../net.js'
import { TMP_DIR } from '../temp.js'
import { ApiError, invalidParams, invoke, requireFields } from './error.js'
import { callOneBot } from './onebot.js'

const formats = new Set(['mp3', 'amr', 'wma', 'm4a', 'spx', 'ogg', 'wav', 'flac'])

export const mediaApi = {
  async get_record ({ bot, values }, params) {
    requireFields(params, 'file', 'out_format')
    const { file, out_format: format } = params
    if (!formats.has(format)) throw new ApiError('无效的语音输出格式', invalidParams)
    const result = typeof bot.getRecord === 'function'
      ? await invoke(bot, 'getRecord', file, format)
      : await callOneBot(bot, 'get_record', { file, out_format: format })
    if (typeof result === 'string') return { file: result }
    if (!result?.file) throw new ApiError('适配器未返回语音文件')
    return values.strict ? { file: result.file } : result
  },

  async get_image ({ bot, values }, params) {
    requireFields(params, 'file')
    const file = String(params.file)
    if (isOneBot(bot)) {
      const result = await callOneBot(bot, 'get_image', { file })
      if (!values.strict) return result
      const path = typeof result === 'string' ? result : result?.file
      if (!path) throw new ApiError('适配器未返回图片文件')
      return { file: path }
    }
    const hash = file.match(/^[a-f0-9]{32}/i)?.[0]
    const url = hash ? `https://gchat.qpic.cn/gchatpic_new/0/0-0-${hash.toUpperCase()}/0?term=2&is_origin=0` : file
    if (!url.startsWith('https://gchat.qpic.cn/gchatpic_new/')) throw new ApiError('无效图片标识', invalidParams)
    const path = await downloadFile(url, join(TMP_DIR, randomUUID() + '.image'))
    if (values.strict) return { file: path }
    return { file: path, filename: 'image', url, size: (await stat(path)).size }
  },

  can_send_image: () => ({ yes: typeof globalThis.segment?.image === 'function' }),
  can_send_record: () => ({ yes: typeof globalThis.segment?.record === 'function' })
}

import plugin from '../../../lib/plugins/plugin.js'
import { htmlCache, toImg } from '../model/render/chat.js'
import { findUserId } from '../model/db/index.js'

const viewCommand = /^#ws查看\s*(\d+)$/

export class HandlerTools extends plugin {
  constructor () {
    super({
      name: '[ws-plugin] 转图片',
      event: 'message',
      priority: 1,
      namespace: 'ws-plugin-tool',
      rule: [
        { reg: /^#ws转图片/, fnc: 'wsToImg' },
        { reg: viewCommand, fnc: 'getMsg' }
      ],
      handler: [
        { key: 'ws.tool.toImg', fn: 'wsToolToImg' },
        { key: 'ws.tool.findUserId', fn: 'wsFindUserId' }
      ]
    })
  }

  wsToolToImg (event, data) {
    if (!data) return false
    const cfg = data.cfg ?? { retType: event?.retType ?? 'default' }
    return toImg(data.wsdata ?? data.wsData ?? data, event, cfg)
  }

  wsFindUserId (where, order) { return findUserId(where, order) }

  async wsToImg (event) {
    if (event.user_id == null) return false
    const message = []
    for (const item of event.message ?? []) {
      if (item.type === 'text') {
        const text = (item.text ?? item.data?.text ?? '').replace(/^#ws转图片\s*/, '')
        if (text) message.push(text)
      } else if (item.type === 'image') message.push(item)
    }
    if (!message.length) {
      await event.reply('请附上需要转换的文字或图片')
      return true
    }
    const handler = event.runtime?.handler
    const cfg = { retType: 'base64', saveId: Date.now(), allowLocal: false }
    const rendered = handler?.has?.('ws.tool.toImg')
      ? await handler.call('ws.tool.toImg', event, { wsData: message, cfg })
      : await toImg(message, event, cfg)
    await event.reply(rendered || '转换图片失败', true, { at: true })
    return true
  }

  async getMsg (event) {
    const [, id] = viewCommand.exec(event.msg)
    const message = htmlCache.get(event, id)
    await event.reply(message ?? '当前会话没有此编号的消息，或消息已过期')
    return true
  }
}

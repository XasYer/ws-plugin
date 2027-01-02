import { invoke } from '../api/error.js'

const providers = {
  bilibili: [100951776, 'tv.danmaku.bili', '7194d531cbe7960a22007b9f6bdaa38b'],
  netease: [100495085, 'com.netease.cloudmusic', 'da6b069da1e2982db3e386233f68d76d'],
  kuwo: [100243533, 'cn.kuwo.player', 'bf9ff4ffb4c558a34ee3fd52c223ebf5'],
  kugou: [205141, 'com.kugou.android', 'fe4a24d80fcf253a00676a808f62c2c6'],
  migu: [1101053067, 'cmccwm.mobilemusic', '6cdc72a439cef99a3418d2a78aa28c73'],
  qq: [100497308, 'com.tencent.qqmusic', 'cbd27cd7c861227d013a25b2d10f0799']
}

function sharePayload (data) {
  const [appId, appName, appSign] = providers[data.subType] ?? providers.qq
  const group = data.message_type === 'group'
  const guild = data.message_type === 'guild'
  return {
    1: appId, 2: 1, 3: 4,
    5: { 1: 1, 2: '0.0.0', 3: appName, 4: appSign },
    6: '',
    10: guild ? 3 : group ? 1 : 0,
    11: guild ? Number(data.channel_id) : group ? data.group_id : data.user_id,
    12: {
      10: data.title, 11: data.content, 12: '[分享]' + data.title + '-' + data.content,
      13: data.url, 14: data.image, 16: data.voice ?? data.audio
    },
    19: guild ? BigInt(data.guild_id) : 0
  }
}

export async function sendMusicShare (bot, contact, data) {
  let core = bot.core
  if (!core && typeof bot.sendOidb === 'function') {
    try {
      core = (await import('icqq')).core
    } catch {
      core = (await import('oicq').catch(() => ({}))).core
    }
  }
  if (core?.pb && typeof bot.sendOidb === 'function') {
    const response = await bot.sendOidb('OidbSvc.0xb77_9', core.pb.encode(sharePayload(data)))
    if (Number(core.pb.decode(response)[3]) === 0) return
  }
  return invoke(contact, 'sendMsg', [data.url])
}

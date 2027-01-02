export { TMP_DIR, clearTemp } from './temp.js'
export { isAllUin, isExcludedUin, matchUin, resolveAllBotId } from './bots.js'
export { htmlCache, toImg } from './render/chat.js'

const entities = { '&amp;': '&', '&#91;': '[', '&#93;': ']', '&#44;': ',' }

export function decodeHtml (html) {
  return html.replace(/&(?:amp|#91|#93|#44);/g, entity => entities[entity])
}

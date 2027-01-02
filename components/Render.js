import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import Version from './Version.js'
import Config from './Config.js'

const layoutPath = fileURLToPath(new URL('../resources/common/layout/', import.meta.url))
const templatePath = fileURLToPath(new URL('../resources/common/tpl/', import.meta.url))

function copyright (data) {
  const name = Version.isTrss ? 'TRSS-Yunzai' : 'Miao-Yunzai'
  let text = `Created By ${name}<span class="version">${Version.yunzai}</span>`
  if (data.pluginName === false) return text
  text += ` & ${data.pluginName || 'ws-plugin'}`
  if (data.pluginVersion !== false) text += `<span class="version">${data.pluginVersion || Version.version}</span>`
  return text
}

async function render (path, params, { e, retType = 'default', saveId, scale = 1 } = {}) {
  if (typeof e?.runtime?.render !== 'function') throw new Error('当前云崽未提供运行时渲染接口')
  const ratio = Config.renderScale / 100 * (Number.isFinite(scale) && scale > 0 ? scale : 1)
  return e.runtime.render('ws-plugin', path, params, {
    retType,
    beforeRender ({ data }) {
      const id = String(saveId ?? e.user_id ?? data.saveId ?? 'ws').replace(/[^\w-]/g, '_').slice(0, 80)
      return {
        ...data,
        saveId: id + '_' + randomUUID(),
        _res_path: data.pluResPath,
        _ws_path: data.pluResPath,
        _layout_path: layoutPath,
        _tpl_path: templatePath,
        defaultLayout: layoutPath + 'default.html',
        elemLayout: layoutPath + 'elem.html',
        sys: { scale: `style=transform:scale(${ratio})` },
        copyright: copyright(data),
        pageGotoParams: { waitUntil: 'networkidle2' }
      }
    }
  })
}

export default { render }

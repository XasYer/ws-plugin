import plugin from '../../../lib/plugins/plugin.js'
import Render from '../components/Render.js'
import Version from '../components/Version.js'
import { helpCfg, helpList } from '../config/system/help_system.js'
import { style } from '../resources/help/imgs/config.js'

function iconStyle (icon) {
  if (!Number(icon)) return 'display:none'
  const x = (icon - 1) % 10
  const y = Math.floor((icon - 1) / 10)
  return `background-position:-${x * 50}px -${y * 50}px`
}

function themeData () {
  const colCount = Math.min(5, Math.max(2, Number.parseInt(helpCfg.colCount) || 3))
  const colWidth = Math.min(500, Math.max(100, Number.parseInt(helpCfg.colWidth) || 265))
  const width = Math.min(2500, Math.max(800, colCount * colWidth + 30))
  const theme = { ...helpCfg, ...style }
  const images = '{{_res_path}}/help/imgs'
  const blur = helpCfg.bgBlur === false ? 'none' : `blur(${theme.contBgBlur ?? 3}px)`
  return {
    colCount,
    style: `<style>
      body{background-image:url(${images}/bg.jpg);width:${width}px}
      .container{background-image:url(${images}/main.png);width:${width}px}
      .help-table .td,.help-table .th{width:${100 / colCount}%}
      .help-title,.help-group{color:${theme.fontColor ?? '#ceb78b'};text-shadow:${theme.fontShadow ?? 'none'}}
      .help-desc{color:${theme.descColor ?? '#eee'}}
      .cont-box{background:${theme.contBgColor ?? 'rgba(43,52,61,.8)'};backdrop-filter:${blur}}
      .help-group{background:${theme.headerBgColor ?? 'rgba(34,41,51,.4)'}}
      .help-table .tr:nth-child(odd){background:${theme.rowBgColor1 ?? 'rgba(34,41,51,.2)'}}
      .help-table .tr:nth-child(even){background:${theme.rowBgColor2 ?? 'rgba(34,41,51,.4)'}}
    </style>`
  }
}

export class setting extends plugin {
  constructor () {
    super({
      name: '[ws-plugin] 帮助', event: 'message', priority: 1,
      rule: [
        { reg: /^#ws版本$/, fnc: 'version' },
        { reg: /^#ws帮助$/, fnc: 'help', permission: 'master' }
      ]
    })
  }

  version (e) {
    return Render.render('help/version-info', {
      currentVersion: Version.version, changelogs: Version.changelogs, elem: 'cryo'
    }, { e, scale: 1.2 })
  }

  help (e) {
    const helpGroup = helpList.map(group => ({
      ...group,
      list: group.list.map(item => ({ ...item, css: iconStyle(item.icon) }))
    }))
    return Render.render('help/index', { helpCfg, helpGroup, ...themeData(), element: 'default' }, { e, scale: 1.6 })
  }
}

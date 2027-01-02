import { readdirSync } from 'node:fs'
import Version from './components/Version.js'

logger.info(`[ws-plugin] 加载 ${Version.version}，当前宿主 ${Version.isTrss ? 'TRSS-Yunzai' : 'Miao-Yunzai'} ${Version.yunzai}`)

const files = readdirSync(new URL('./apps/', import.meta.url)).filter(name => name.endsWith('.js'))
const modules = await Promise.allSettled(files.map(file => import(`./apps/${file}`)))

export const apps = {}
for (const [index, result] of modules.entries()) {
  const file = files[index]
  if (result.status === 'rejected') {
    logger.error(`[ws-plugin] 加载 ${file} 失败`, result.reason)
    continue
  }
  const app = Object.values(result.value).find(value => typeof value === 'function' && value.prototype)
  if (app) apps[file.slice(0, -3)] = app
}

import { copyFile, mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { assets } from '../../console/assets.js'

const source = file => new URL('../../console/public/' + file, import.meta.url)

// VitePress 仅负责静态页面。开发与发布都只读取清单内的 WebUI 文件。
export function serveConsole (base) {
  return {
    name: 'ws-plugin-console',
    configureServer (server) {
      const prefix = base + 'console/'
      server.middlewares.use(async (req, res, next) => {
        const path = req.url.split('?')[0]
        if (!path.startsWith(prefix)) return next()
        const file = path.slice(prefix.length) || 'index.html'
        if (!Object.hasOwn(assets, file)) return res.writeHead(404).end()
        try {
          const body = await readFile(source(file))
          res.writeHead(200, { 'Content-Type': assets[file] + '; charset=utf-8' }).end(body)
        } catch (error) {
          next(error)
        }
      })
    }
  }
}

export async function buildConsole ({ outDir }) {
  const dest = join(outDir, 'console')
  await mkdir(dest, { recursive: true })
  await Promise.all(Object.keys(assets).map(file => copyFile(source(file), join(dest, file))))
}

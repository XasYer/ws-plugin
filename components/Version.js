import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const host = new URL('../../../package.json', import.meta.url)
const yunzai = existsSync(host) ? JSON.parse(readFileSync(host, 'utf8')).version : 'unknown'

function formatLine (line) {
  return line.trim().replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/`([^`]+)`/g, '<span class="cmd">$1</span>')
    .replace(/\*\*([^*]+)\*\*/g, '<span class="strong">$1</span>')
    .replace(/ⁿᵉʷ/g, '<span class="new"></span>')
}

function readLogFile (directory = root, versionCount = 4) {
  const path = join(directory, 'CHANGELOG.md')
  const changelogs = []
  const lines = existsSync(path) ? readFileSync(path, 'utf8').split(/\r?\n/) : []
  for (const line of lines) {
    const header = /^#\s+([\w.+~-]+)\s*$/.exec(line)
    if (header) {
      if (changelogs.length >= versionCount) break
      changelogs.push({ version: header[1], logs: [] })
      continue
    }
    const entry = /^(\s*)\*\s+(.*)$/.exec(line)
    const section = changelogs.at(-1)
    if (!entry || !section) continue
    const title = formatLine(entry[2])
    if (entry[1] && section.logs.length) section.logs.at(-1).logs.push(title)
    else section.logs.push({ title, logs: [] })
  }
  return { changelogs, currentVersion: changelogs[0]?.version ?? 'dev' }
}

const { changelogs, currentVersion } = readLogFile()

export default {
  get isTrss () { return Array.isArray(globalThis.Bot?.uin) },
  version: currentVersion,
  yunzai,
  changelogs,
  readLogFile
}

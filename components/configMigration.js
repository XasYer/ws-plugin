import { isSeq } from 'yaml'

export const connectionTypeVersion = 2

export function migrateConnectionTypes (document) {
  if (Number(document.get('connectionTypeVersion')) >= connectionTypeVersion) return false

  const servers = document.get('servers', true)
  if (isSeq(servers)) {
    for (const [index, server] of servers.items.entries()) {
      const type = Number(server?.get?.('type'))
      const typePath = ['servers', index, 'type']
      if (type === 5 || type === 6) {
        document.setIn(typePath, type - 2)
      } else if (type === 3 || type === 4) {
        document.setIn(typePath, `legacy-${type}`)
        document.setIn(['servers', index, 'closed'], true)
      }
    }
  } else if (!document.has('servers')) {
    document.set('servers', [])
  }
  document.set('connectionTypeVersion', connectionTypeVersion)
  return true
}

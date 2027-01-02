import { excludedAccounts, isAllUin } from '../model/bots.js'
import { normalizeServer } from './settings.js'

function longest (servers, fallback) {
  if (!servers.length) return fallback
  let days = 0
  for (const server of servers) {
    if (!server.messageRetentionDays) return 0
    days = Math.max(days, server.messageRetentionDays)
  }
  return days
}

/** 同一 Bot 的映射共用。仅展开显式账号和排除项，让离线账号也遵守配置中的保留策略。 */
export function retentionPlan (settings) {
  const fallback = settings.messageRetentionDays
  if (settings.servers.every(server => server.messageRetentionDays === undefined)) {
    return fallback ? [{ days: fallback }] : []
  }
  const wildcard = []
  const specific = new Map()
  function forAccount (id) {
    const key = String(id)
    if (!specific.has(key)) specific.set(key, [])
    return specific.get(key)
  }
  for (const input of settings.servers) {
    const server = normalizeServer(input, undefined, settings)
    if (server.closed) continue
    if (isAllUin(server.uin)) {
      const excluded = excludedAccounts(server.excludeUin)
      for (const id of excluded) forAccount(id)
      wildcard.push({ excluded, messageRetentionDays: server.messageRetentionDays })
    } else {
      for (const id of [].concat(server.uin)) forAccount(id).push(server)
    }
  }
  const common = longest(wildcard, fallback)
  const exceptions = []
  const byDays = new Map()
  for (const [id, servers] of specific) {
    const matches = wildcard.filter(server => !server.excluded.has(id))
    const days = longest([...servers, ...matches], fallback)
    if (days === common) continue
    exceptions.push(id)
    if (!days) continue
    if (!byDays.has(days)) byDays.set(days, [])
    byDays.get(days).push(id)
  }
  const plan = Array.from(byDays, ([days, include]) => ({ days, include }))
  if (common) plan.push({ days: common, exclude: exceptions })
  return plan
}

const unsupportedConnectionTypes = {
  'legacy-3': 'GsCore',
  'legacy-4': 'Red'
}

export function normalizeConnectionType (type) {
  if (!['number', 'string'].includes(typeof type)) return type
  const value = Number(type)
  if (value === 5 || value === 6) return value - 2
  return Number.isNaN(value) ? type : value
}

export function getUnsupportedConnectionLabel (type) {
  if (Object.hasOwn(unsupportedConnectionTypes, type)) {
    return `${unsupportedConnectionTypes[type]}（已不支持该连接）`
  }
}

export function isSupportedConnectionType (type) {
  return [1, 2, 3, 4].includes(normalizeConnectionType(type))
}

export function isReverse (type) {
  return type === 1 || type === 4
}

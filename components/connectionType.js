function normalizeConnectionType (type) {
  const value = Number(type)
  // 兼容旧配置中的 HTTP 类型编号。
  if (value === 5) return 3
  if (value === 6) return 4
  return Number.isNaN(value) ? type : value
}

const unsupportedConnectionTypes = {
  'legacy-3': 'GsCore',
  'legacy-4': 'Red'
}

function getUnsupportedConnectionLabel (type) {
  if (Object.hasOwn(unsupportedConnectionTypes, type)) {
    return `${unsupportedConnectionTypes[type]}（已不支持该连接）`
  }
}

export { normalizeConnectionType, getUnsupportedConnectionLabel }

/** 宿主可能直接给出 BigInt。已超出安全范围的 Number 则无法恢复，不能用作路由标识。 */
export function validId (value) {
  if (typeof value === 'string') return !!value && value.trim() === value && !/[\r\n\0]/.test(value)
  return typeof value === 'bigint' || Number.isSafeInteger(value)
}

export function serializableId (value) {
  return typeof value === 'bigint' ? String(value) : value
}

/** 只转换能逐字往返的十进制 ID。前导零、长整型和平台前缀均属于原始 ID。 */
export function numericId (value) {
  value = serializableId(value)
  if (typeof value !== 'string') return value
  const number = Number(value)
  return Number.isSafeInteger(number) && String(number) === value ? number : value
}

export function isNumericId (value) {
  return Number.isSafeInteger(numericId(value))
}

export function sameId (a, b) {
  return a != null && b != null && String(a) === String(b)
}

// JSON 无 BigInt 类型。超长原始标识按十进制文本传输，避免先经过 Number 造成精度丢失。
export function wireJson (data) {
  return JSON.stringify(data, (_, value) => serializableId(value))
}

export function mapKey (map, id) {
  if (id == null || !map?.has) return
  if (map.has(id)) return id
  const text = serializableId(id)
  if (text !== id && map.has(text)) return text
  const other = typeof text === 'number' ? String(text) : numericId(text)
  if (other !== id && map.has(other)) return other
  // 仅为可能的 64 位十进制键尝试 BigInt。必须在宿主通讯录精确命中，不能吞掉前导零。
  if (Number.isSafeInteger(id) || (typeof id === 'string' && /^(?:0|-?[1-9]\d{0,19})$/.test(id))) {
    const key = BigInt(id)
    if (map.has(key)) return key
  }
}

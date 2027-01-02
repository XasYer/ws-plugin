import { open, rm } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import { ApiError, invalidParams } from './api/error.js'

const mediaLimit = 50 * 1024 * 1024

export function httpUrl (input) {
  let url
  try {
    url = new URL(input)
  } catch {
    throw new ApiError('下载地址无效', invalidParams)
  }
  if (!['http:', 'https:'].includes(url.protocol)) throw new ApiError('只支持 HTTP 或 HTTPS 地址', invalidParams)
  return url
}

export async function checkedFetch (url, options = {}) {
  const response = await fetch(httpUrl(url), { signal: AbortSignal.timeout(15000), ...options })
  if (!response.ok) {
    await response.body?.cancel()
    throw new ApiError(`HTTP 请求失败 (${response.status})`)
  }
  return response
}

async function * limitedBody (response, limit) {
  if (!response.body) return
  // 先检查响应头，分块传输或解压后的实际大小仍按读取字节限制。
  if (!response.headers?.has('content-encoding') && Number(response.headers?.get('content-length')) > limit) {
    await response.body.cancel()
    throw new ApiError('HTTP 响应超过大小限制')
  }
  let size = 0
  for await (const chunk of response.body) {
    size += chunk.length
    if (size > limit) throw new ApiError('HTTP 响应超过大小限制')
    yield chunk
  }
}

export async function readBody (response, limit = 1024 * 1024) {
  const chunks = []
  for await (const chunk of limitedBody(response, limit)) chunks.push(chunk)
  return Buffer.concat(chunks)
}

export async function readLocalMedia (path, limit = mediaLimit) {
  const file = await open(path, 'r')
  try {
    const info = await file.stat()
    if (!info.isFile() || info.size > limit) throw new ApiError('媒体文件无效或超过大小限制', invalidParams)
    const body = file.createReadStream({ autoClose: false, end: limit })
    return await readBody({ body }, limit)
  } finally {
    await file.close()
  }
}

export async function downloadFile (url, path, limit = mediaLimit) {
  const response = await checkedFetch(url, { signal: AbortSignal.timeout(60000) })
  let file
  try {
    file = await open(path, 'wx', 0o600)
  } catch (error) {
    await response.body?.cancel()
    throw error
  }
  try {
    await pipeline(limitedBody(response, limit), file.createWriteStream())
  } catch (error) {
    // 只有独占创建成功后才清理本次下载产生的文件。
    await file.close()
    await rm(path, { force: true })
    throw error
  }
  return path
}

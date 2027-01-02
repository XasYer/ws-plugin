import { wireJson } from './ids.js'

function meta (self_id, meta_event_type, data) {
  return wireJson({ time: Math.floor(Date.now() / 1000), self_id, post_type: 'meta_event', meta_event_type, ...data })
}

export function lifecycle (selfId, subType = 'connect') {
  return meta(selfId, 'lifecycle', { sub_type: subType })
}

export function heartbeat (selfId, interval, status) {
  return meta(selfId, 'heartbeat', { status, interval })
}

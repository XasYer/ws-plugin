export function shouldBlockTempMessage (tempMsgReport, e) {
  return Boolean(
    tempMsgReport &&
    e?.post_type === 'message' &&
    e?.message_type === 'private' &&
    e?.sub_type === 'group'
  )
}

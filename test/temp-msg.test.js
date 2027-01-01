import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { shouldBlockTempMessage } from '../apps/message/temp-msg.js'

describe('tempMsgReport temp private message interception (#43)', () => {
  it('blocks group temporary private message when tempMsgReport is enabled', () => {
    const e = { post_type: 'message', message_type: 'private', sub_type: 'group' }
    assert.equal(shouldBlockTempMessage(true, e), true)
  })

  it('does not block when tempMsgReport is disabled', () => {
    const e = { post_type: 'message', message_type: 'private', sub_type: 'group' }
    assert.equal(shouldBlockTempMessage(false, e), false)
  })

  it('does not block normal friend private message or group message', () => {
    assert.equal(
      shouldBlockTempMessage(true, { post_type: 'message', message_type: 'private', sub_type: 'friend' }),
      false
    )
    assert.equal(
      shouldBlockTempMessage(true, { post_type: 'message', message_type: 'group', sub_type: 'normal' }),
      false
    )
  })
})

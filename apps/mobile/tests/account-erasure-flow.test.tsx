import React from 'react'
import TestRenderer, { act } from 'react-test-renderer'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { callTestHandler, enableTestRendererActEnvironment, findButtonByLabel, testProp, testTextContent } from './test-renderer-helpers'
import { nativeComponent } from './support/native-component'

const state = vi.hoisted(() => ({
  prepare: vi.fn(), confirm: vi.fn(), cancel: vi.fn(), reverify: vi.fn(),
}))
vi.mock('react-native', () => ({
  Modal: nativeComponent('Modal'), ScrollView: nativeComponent('ScrollView'), StyleSheet: { create: (value: unknown) => value },
  Text: nativeComponent('Text'), TextInput: nativeComponent('TextInput'), TouchableOpacity: nativeComponent('TouchableOpacity'), View: nativeComponent('View'),
}))
vi.mock('@clerk/expo', () => ({ useReverification: (callback: () => Promise<unknown>) => { state.reverify(callback); return callback } }))
vi.mock('../features/account/mobile-account-service', () => ({
  prepareMobileAccountErasureRequest: state.prepare,
  confirmMobileAccountErasureRequest: state.confirm,
  cancelMobileAccountErasureRequest: state.cancel,
}))

import { AccountErasureFlow } from '../features/account/account-erasure-flow'

enableTestRendererActEnvironment()

describe('mobile account erasure flow', () => {
  beforeEach(() => {
    state.prepare.mockReset().mockResolvedValue({ token: 'challenge-token', expiresAt: '2099-01-01T00:00:00.000Z', operation: 'account_erasure_request' })
    state.confirm.mockReset().mockResolvedValue({ status: 'queued', requestId: 'request-a', notificationStatus: 'sent', deletionProcessed: false, message: 'not deleted' })
    state.cancel.mockReset().mockResolvedValue({ cancelled: true, requestId: 'request-a', deletionProcessed: false })
    state.reverify.mockReset()
  })

  it('uses the localized English phrase and reports that deletion has not happened', async () => {
    let renderer!: TestRenderer.ReactTestRenderer
    await act(async () => { renderer = TestRenderer.create(<AccountErasureFlow locale="en" onSessionExpired={() => undefined} />) })
    expect(state.prepare).not.toHaveBeenCalled()
    await act(async () => { await callTestHandler(findButtonByLabel(renderer, 'Delete my account'), 'onPress') })
    expect(renderer.root.findAll((node) => String(node.type) === 'Modal' && testProp<boolean>(node, 'visible') === true)).toHaveLength(1)
    await act(async () => { await callTestHandler(findButtonByLabel(renderer, 'Continue'), 'onPress') })
    const field = renderer.root.findByProps({ accessibilityLabel: 'Confirmation phrase' })
    expect(testProp<boolean>(field, 'autoFocus') === true).toBe(false)
    await act(async () => { callTestHandler(field, 'onChangeText', 'DELETE MY ACCOUNT') })
    await act(async () => { await callTestHandler(findButtonByLabel(renderer, 'Submit request'), 'onPress') })
    expect(state.confirm).toHaveBeenCalledWith('DELETE MY ACCOUNT', 'challenge-token')
    expect(renderer.root.findAll((node) => testTextContent(node).includes('Deletion performed: no.'))).not.toHaveLength(0)
  })
})

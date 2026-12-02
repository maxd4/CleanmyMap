import React from 'react'
import TestRenderer, { act } from 'react-test-renderer'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { callTestHandler } from './test-renderer-helpers'
import { nativeComponent } from './support/native-component'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const state = vi.hoisted(() => ({
  useNotificationInbox: vi.fn(),
}))

vi.mock('react-native', () => ({
  ActivityIndicator: nativeComponent('ActivityIndicator'),
  StyleSheet: { create: (styles: unknown) => styles },
  Text: nativeComponent('Text'),
  TouchableOpacity: nativeComponent('TouchableOpacity'),
  View: nativeComponent('View'),
}))
vi.mock('../features/notifications/use-notification-inbox', () => ({ useNotificationInbox: state.useNotificationInbox }))

import { NotificationInboxScreen } from '../features/notifications/notification-inbox-screen'

function textContent(node: TestRenderer.ReactTestInstance): string {
  return node.children.map((child) => typeof child === 'string' ? child : textContent(child)).join('')
}

function button(renderer: TestRenderer.ReactTestRenderer, label: string) {
  return renderer.root.findAll((node) => String(node.type) === 'TouchableOpacity').find((node) => textContent(node).includes(label))
}

describe('notification inbox runtime', () => {
  beforeEach(() => {
    state.useNotificationInbox.mockReset().mockReturnValue({
      notifications: [{ id: '00000000-0000-4000-8000-000000000001', title: 'Action confirmée', content: 'Votre inscription est confirmée.', type: 'action_event', created_at: '2026-11-20T12:00:00Z', read_at: null, seen_at: null }],
      busy: false, error: null, hasMore: false, refresh: vi.fn(), loadMore: vi.fn(), markRead: vi.fn(),
    })
  })

  it('reveals only the notification projection after the user opens the inbox', async () => {
    let renderer!: TestRenderer.ReactTestRenderer
    await act(async () => { renderer = TestRenderer.create(<NotificationInboxScreen ownerId="user-a" />) })
    expect(textContent(renderer.root)).toContain('Ouvrir mes notifications')
    expect(textContent(renderer.root)).not.toContain('Action confirmée')
    await act(async () => { await callTestHandler(button(renderer, 'Ouvrir mes notifications'), 'onPress') })
    expect(state.useNotificationInbox).toHaveBeenCalledWith('user-a')
    expect(textContent(renderer.root)).toContain('Action confirmée')
    expect(textContent(renderer.root)).toContain('Votre inscription est confirmée.')
    expect(textContent(renderer.root)).not.toContain('payload')
  })
})

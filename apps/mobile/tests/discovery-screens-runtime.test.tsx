import React from 'react'
import TestRenderer, { act } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { callTestHandler } from './test-renderer-helpers'
import { commonNativeComponents, nativeComponent } from './support/native-component'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
const state = vi.hoisted(() => ({ share: vi.fn(async () => ({ action: 'sharedAction' })), calls: [] as string[] }))

vi.mock('react-native', () => ({ ...commonNativeComponents(), Alert: { alert: vi.fn() }, Share: { share: state.share } }))
vi.mock('react-native-maps', () => ({ default: nativeComponent('MapView'), Marker: nativeComponent('Marker') }))
vi.mock('../shared/ui/geometry-preview-map', () => ({ GeometryPreviewMap: nativeComponent('GeometryPreviewMap') }))

function textContent(node: TestRenderer.ReactTestInstance): string {
  return node.children.map(child => typeof child === 'string' ? child : textContent(child)).join(' ')
}
function button(renderer: TestRenderer.ReactTestRenderer, label: string) {
  return renderer.root.findAll(node => typeof node.props.onPress === 'function')
    .find(node => textContent(node).includes(label))
}
function response(body: unknown) { return new Response(JSON.stringify(body), { status: 200 }) }
function actionRow() {
  return { id: 'action-1', source: 'actions', status: 'pending', location_label: 'Paris', action_date: '2027-01-01',
    contract: { type: 'action', source: 'actions', publishedAt: '2026-11-30', metadata: { actionPhase: 'pre_action', preparationData: { actionTitle: 'Parc Nord' } } } }
}

describe('public discovery screens and request lifecycle', () => {
  beforeEach(() => {
    state.share.mockClear(); state.calls.length = 0
    vi.stubEnv('EXPO_PUBLIC_WEB_APP_URL', 'https://cleanmymap.test')
    vi.stubEnv('EXPO_PUBLIC_WEB_URL', 'https://cleanmymap.test')
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL | Request) => {
      const requestUrl = String(url)
      state.calls.push(requestUrl)
      if (requestUrl.includes('/api/actions/action-1/public')) return response({ reference: {
        id: 'action-1', shareKind: 'invitation', title: 'Parc Nord', actionDate: '2027-01-01', locationLabel: 'Paris', organizerLabel: 'Collectif',
      } })
      if (requestUrl.includes('/api/actions?')) return response({ status: 'ok', count: 1, partialSource: false, items: [actionRow()] })
      if (requestUrl.includes('/api/partners/published-directory')) return response({ status: 'ok', count: 1, items: [{ id: 'partner-1', name: 'Collectif Nord', location: 'Paris', description: 'Terrain', kind: 'association' }] })
      const secondPage = new URL(requestUrl).searchParams.has('cursor')
      return response({ status: 'ok', count: 1, items: [{ id: secondPage ? 'event-2' : 'event-1', title: secondPage ? 'Atelier 2' : 'Atelier 1', eventDate: '2026-12-30', locationLabel: 'Paris' }], hasMore: !secondPage, nextCursor: secondPage ? null : 'server/cursor' })
    }))
  })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

  it('loads exact public action detail and shares its canonical link', async () => {
    const { HomeScreen } = await import('../features/discovery/home-screen')
    let renderer!: TestRenderer.ReactTestRenderer
    await act(async () => {
      renderer = TestRenderer.create(React.createElement(HomeScreen, {
        active: true,
        onOpenWeb: vi.fn(),
        onJoin: vi.fn(),
        onStart: vi.fn(),
        onMap: vi.fn(),
      }))
      await new Promise(resolve => setTimeout(resolve, 0))
    })
    expect(renderer.root.findAll(node => textContent(node).includes('Parc Nord'))).not.toHaveLength(0)
    await act(async () => { callTestHandler(renderer.root.findByProps({ accessibilityLabel: 'Voir Parc Nord' }), 'onPress'); await new Promise(resolve => setTimeout(resolve, 0)) })
    expect(renderer.root.findAll(node => textContent(node).includes('Retour aux actions'))).not.toHaveLength(0)
    const openWeb = vi.fn()
    const { PublicActionDetailScreen } = await import('../features/discovery/public-action-detail')
    let detailRenderer!: TestRenderer.ReactTestRenderer
    await act(async () => {
      detailRenderer = TestRenderer.create(React.createElement(PublicActionDetailScreen, {
        id: 'action-1', active: true, onBack: vi.fn(), onOpenWeb: openWeb, onJoin: vi.fn(),
      }))
      await new Promise(resolve => setTimeout(resolve, 0))
    })
    expect(state.calls).toContain('https://cleanmymap.test/api/actions/action-1/public')
    await act(async () => { callTestHandler(button(detailRenderer, 'Ouvrir cette inscription sur le Web'), 'onPress') })
    expect(openWeb).toHaveBeenCalledWith('/sections/rejoindre-une-action?actionId=action-1')
    await act(async () => { callTestHandler(button(detailRenderer, 'Partager le lien public'), 'onPress'); await Promise.resolve() })
    expect(state.share).toHaveBeenCalledWith({ message: 'https://cleanmymap.test/sections/rejoindre-une-action?actionId=action-1' })
    act(() => { renderer.unmount(); detailRenderer.unmount() })
  })

  it('loads published partners and forwards the server cursor to the next event page', async () => {
    const { NetworkScreen } = await import('../features/discovery/network-screen')
    let renderer!: TestRenderer.ReactTestRenderer
    const openWeb = vi.fn()
    await act(async () => { renderer = TestRenderer.create(React.createElement(NetworkScreen, { active: true, onOpenWeb: openWeb })); await new Promise(resolve => setTimeout(resolve, 0)) })
    expect(renderer.root.findAll(node => textContent(node).includes('Collectif Nord'))).not.toHaveLength(0)
    await act(async () => { callTestHandler(button(renderer, 'Annuaire complet sur le Web'), 'onPress') })
    expect(openWeb).toHaveBeenCalledWith('/sections/annuaire')
    await act(async () => { callTestHandler(button(renderer, 'Messagerie sur le Web'), 'onPress') })
    expect(openWeb).toHaveBeenCalledWith('/sections/messagerie')
    await act(async () => { callTestHandler(button(renderer, 'Événements'), 'onPress'); await new Promise(resolve => setTimeout(resolve, 0)) })
    expect(renderer.root.findAll(node => textContent(node).includes('Atelier 1'))).not.toHaveLength(0)
    await act(async () => { callTestHandler(button(renderer, 'Atelier 1'), 'onPress') })
    expect(renderer.root.findAll(node => textContent(node).includes('Description indisponible.'))).not.toHaveLength(0)
    await act(async () => { callTestHandler(button(renderer, 'Charger la page suivante'), 'onPress'); await new Promise(resolve => setTimeout(resolve, 0)) })
    expect(renderer.root.findAll(node => textContent(node).includes('Atelier 2'))).not.toHaveLength(0)
    const eventRequests = state.calls.filter(url => url.includes('/api/community/events'))
    expect(new URL(eventRequests[1]).searchParams.get('cursor')).toBe('server/cursor')
    await act(async () => { callTestHandler(button(renderer, 'Événements passés'), 'onPress'); await new Promise(resolve => setTimeout(resolve, 0)) })
    expect(new URL(state.calls.filter(url => url.includes('/api/community/events')).at(-1)!).searchParams.get('phase')).toBe('past')
    act(() => renderer.unmount())
  })
})

import React from 'react'
import TestRenderer, { act } from 'react-test-renderer'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { callTestHandler } from './test-renderer-helpers'
import { commonNativeComponents, nativeComponent } from './support/native-component'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const state = vi.hoisted(() => ({
  search: vi.fn(),
  setRegion: vi.fn(),
  status: 'ready' as 'loading' | 'error' | 'ready',
  snapshot: { points: [
    { key: '["actions","future-1"]', label: 'Parc Nord', date: '2026-07-12', kind: 'future', latitude: 48.8, longitude: 2.3 },
    { key: '["spots","spot-1"]', label: 'Place Est', date: null, kind: 'spot', latitude: 48.9, longitude: 2.4 },
  ], partial: true, truncated: true },
}))

vi.mock('react-native', () => ({ ...commonNativeComponents() }))
vi.mock('react-native-maps', () => ({ default: nativeComponent('MapView'), Marker: nativeComponent('Marker') }))
vi.mock('../features/discovery/use-map-discovery', () => ({
  useMapDiscovery: () => ({ state: state.status === 'ready' ? { status: 'ready', snapshot: state.snapshot }
    : state.status === 'error' ? { status: 'error', message: 'Impossible de charger cette zone. Réessayez.' }
      : { status: 'loading' }, search: state.search, setRegion: state.setRegion }),
}))
import { MapDiscoveryScreen } from '../features/discovery/map-discovery-screen'

function textContent(node: TestRenderer.ReactTestInstance): string {
  return node.children.map(child => typeof child === 'string' ? child : textContent(child)).join(' ')
}
function expectTextAbsent(renderer: TestRenderer.ReactTestRenderer, text: string) {
  expect(renderer.root.findAll(node => textContent(node).includes(text))).toHaveLength(0)
}
async function renderMapScreen() {
  let renderer!: TestRenderer.ReactTestRenderer
  await act(async () => { renderer = TestRenderer.create(React.createElement(MapDiscoveryScreen)) })
  return renderer
}

describe('native public map discovery screen', () => {
  beforeEach(() => {
    state.status = 'ready'
    state.search.mockReset().mockResolvedValue(undefined)
    state.setRegion.mockClear()
    state.snapshot = { points: [
      { key: '["actions","future-1"]', label: 'Parc Nord', date: '2026-07-12', kind: 'future', latitude: 48.8, longitude: 2.3 },
      { key: '["spots","spot-1"]', label: 'Place Est', date: null, kind: 'spot', latitude: 48.9, longitude: 2.4 },
    ], partial: true, truncated: true }
  })

  it('shows an explicit bounded search, accessible results and partial/truncated status', async () => {
    const renderer = await renderMapScreen()
    expect(renderer.root.findByProps({ accessibilityLabel: 'Carte des actions et observations publiques' })).toBeDefined()
    expect(renderer.root.findAll((node) => textContent(node).includes('Rechercher dans cette zone'))).not.toHaveLength(0)
    expect(renderer.root.findAll((node) => textContent(node).includes('Certaines données sont indisponibles ou non affichables.'))).not.toHaveLength(0)
    expect(renderer.root.findAll((node) => textContent(node).includes('Résultats limités : rapprochez la carte.'))).not.toHaveLength(0)
    expect(renderer.root.findByProps({ accessibilityLabel: 'Action à venir : Parc Nord' })).toBeDefined()
    expect(renderer.root.findByProps({ accessibilityLabel: 'Déchet signalé : Place Est' })).toBeDefined()
    const tabs = renderer.root.findAllByProps({ accessibilityRole: 'tab' })
    await act(async () => { await callTestHandler(tabs.find(tab => textContent(tab).includes('Action à venir'))!, 'onPress') })
    expect(renderer.root.findByProps({ accessibilityLabel: 'Action à venir : Parc Nord' })).toBeDefined()
    expect(renderer.root.findAll((node) => textContent(node).includes('Place Est'))).toHaveLength(0)
    await act(async () => { await callTestHandler(renderer.root.findAllByProps({ accessibilityRole: 'button' }).find(button => textContent(button).includes('Rechercher dans cette zone'))!, 'onPress') })
    expect(state.search).toHaveBeenCalledTimes(1)
    act(() => renderer.unmount())
  })

  it('renders real loading and network error states', async () => {
    state.status = 'loading'
    let renderer!: TestRenderer.ReactTestRenderer
    await act(async () => { renderer = TestRenderer.create(React.createElement(MapDiscoveryScreen)) })
    expect(renderer.root.findAll(node => textContent(node).includes('Chargement de la zone…'))).not.toHaveLength(0)
    state.status = 'error'
    await act(async () => { renderer.update(React.createElement(MapDiscoveryScreen)) })
    expect(renderer.root.findAll(node => textContent(node).includes('Impossible de charger cette zone. Réessayez.'))).not.toHaveLength(0)
    act(() => renderer.unmount())
  })

  it('filters spot and future categories independently', async () => {
    const renderer = await renderMapScreen()
    await act(async () => { await callTestHandler(renderer.root.findAllByProps({ accessibilityRole: 'tab' }).find(tab => textContent(tab).includes('Déchet signalé'))!, 'onPress') })
    expect(renderer.root.findByProps({ accessibilityLabel: 'Déchet signalé : Place Est' })).toBeDefined()
    expect(renderer.root.findAll(node => textContent(node).includes('Parc Nord'))).toHaveLength(0)
    await act(async () => { await callTestHandler(renderer.root.findAllByProps({ accessibilityRole: 'tab' }).find(tab => textContent(tab).includes('Action à venir'))!, 'onPress') })
    expect(renderer.root.findByProps({ accessibilityLabel: 'Action à venir : Parc Nord' })).toBeDefined()
    expectTextAbsent(renderer, 'Place Est')
    act(() => renderer.unmount())
  })

  it('resets the selected result and pagination when a new zone is searched', async () => {
    state.snapshot = { points: Array.from({ length: 16 }, (_, index) => ({
      key: `["actions","future-${index + 1}"]`, label: `Action ${index + 1}`, date: null, kind: 'future', latitude: 48 + index / 100, longitude: 2,
    })), partial: false, truncated: false }
    const renderer = await renderMapScreen()
    await act(async () => { await callTestHandler(renderer.root.findAllByProps({ accessibilityRole: 'button' }).find(button => textContent(button).includes('Afficher plus de résultats'))!, 'onPress') })
    await act(async () => { await callTestHandler(renderer.root.findByProps({ accessibilityLabel: 'Action à venir : Action 16' }), 'onPress') })
    expect(renderer.root.findAll(node => textContent(node).includes('Fermer le détail'))).not.toHaveLength(0)
    expect(renderer.root.findAll(node => textContent(node).includes('Afficher plus de résultats'))).toHaveLength(0)
    await act(async () => { await callTestHandler(renderer.root.findAllByProps({ accessibilityRole: 'button' }).find(button => textContent(button).includes('Rechercher dans cette zone'))!, 'onPress') })
    expect(state.search).toHaveBeenCalledTimes(1)
    expect(renderer.root.findAll(node => textContent(node).includes('Fermer le détail'))).toHaveLength(0)
    expect(renderer.root.findAll(node => textContent(node).includes('Action 16'))).toHaveLength(0)
    expect(renderer.root.findAll(node => textContent(node).includes('Afficher plus de résultats'))).not.toHaveLength(0)
    act(() => renderer.unmount())
  })
})

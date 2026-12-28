import React from 'react'
import TestRenderer, { act } from 'react-test-renderer'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { callTestHandler } from './test-renderer-helpers'
import { commonNativeComponents, nativeComponent } from './support/native-component'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const state = vi.hoisted(() => ({
  search: vi.fn(),
  setRegion: vi.fn(),
  snapshot: { points: [
    { key: '["actions","future-1"]', label: 'Parc Nord', date: '2026-07-12', kind: 'future', latitude: 48.8, longitude: 2.3 },
    { key: '["spots","spot-1"]', label: 'Place Est', date: null, kind: 'spot', latitude: 48.9, longitude: 2.4 },
  ], partial: true, truncated: true },
}))

vi.mock('react-native', () => ({ ...commonNativeComponents() }))
vi.mock('react-native-maps', () => ({ default: nativeComponent('MapView'), Marker: nativeComponent('Marker') }))
vi.mock('../features/discovery/use-map-discovery', () => ({
  useMapDiscovery: () => ({ state: { status: 'ready', snapshot: state.snapshot }, search: state.search, setRegion: state.setRegion }),
}))

function textContent(node: TestRenderer.ReactTestInstance): string {
  return node.children.map(child => typeof child === 'string' ? child : textContent(child)).join(' ')
}

describe('native public map discovery screen', () => {
  beforeEach(() => { state.search.mockReset().mockResolvedValue(undefined); state.setRegion.mockClear() })

  it('shows an explicit bounded search, accessible results and partial/truncated status', async () => {
    let renderer!: TestRenderer.ReactTestRenderer
    await act(async () => { renderer = TestRenderer.create(React.createElement((await import('../features/discovery/map-discovery-screen')).MapDiscoveryScreen)) })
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
})

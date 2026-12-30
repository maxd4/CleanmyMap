import React from 'react'
import TestRenderer, { act } from 'react-test-renderer'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { callTestHandler } from './test-renderer-helpers'
import { nativeComponent } from './support/native-component'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
type TestPoint = {
  key: string
  label: string
  date: null
  kind: 'spot'
  latitude: number
  longitude: number
}
type TestSnapshot = {
  points: TestPoint[]
  partial: boolean
  truncated: boolean
}
const state = vi.hoisted(() => {
  const requests: Array<{ bounds: unknown; signal: AbortSignal }> = []
  return {
    requests,
    load: vi.fn(async (bounds: unknown, signal: AbortSignal): Promise<TestSnapshot> => {
      requests.push({ bounds, signal })
      return { points: [], partial: false, truncated: false }
    }),
  }
})

vi.mock('react-native', () => ({ Text: nativeComponent('Text'), TouchableOpacity: nativeComponent('TouchableOpacity'), View: nativeComponent('View') }))
vi.mock('../features/discovery/map-discovery-service', () => ({ loadDiscoveryMap: state.load }))

function HookView() {
  const { state: result, setRegion, search } = useDiscoveryState()
  return <>
    <TextView>{result.status === 'error' ? result.message : result.status === 'ready' ? result.snapshot.points.map(point => point.label).join(',') : result.status}</TextView>
    <TouchableView onPress={() => setRegion({ latitude: 0, longitude: 179, latitudeDelta: 2, longitudeDelta: 4 })} />
    <TouchableView onPress={() => { search().then(() => undefined, () => undefined) }} />
  </>
}
function useDiscoveryState() {
  return useMapDiscovery()
}
function TextView({ children }: { children: string }) { return React.createElement('TextView', null, children) }
function TouchableView({ onPress }: { onPress: () => void }) { return React.createElement('TouchableView', { onPress }) }
import { useMapDiscovery } from '../features/discovery/use-map-discovery'

describe('map discovery request lifecycle', () => {
  beforeEach(() => {
    state.requests.length = 0
    state.load.mockReset().mockResolvedValue({ points: [], partial: false, truncated: false })
  })
  it('passes an anti-meridian viewport to the map loader for split transport', async () => {
    let renderer!: TestRenderer.ReactTestRenderer
    await act(async () => { renderer = TestRenderer.create(React.createElement(HookView)); await Promise.resolve() })
    expect(state.load).toHaveBeenCalledTimes(1)
    const buttons = renderer.root.findAll(node => String(node.type) === 'TouchableView')
    await act(async () => { callTestHandler(buttons[0], 'onPress'); callTestHandler(buttons[1], 'onPress'); await Promise.resolve() })
    expect(state.load).toHaveBeenCalledTimes(2)
    expect(state.load).toHaveBeenLastCalledWith(
      { south: -1, west: 177, north: 1, east: -179 },
      expect.any(AbortSignal),
    )
    expect(renderer.root.findAll(node => node.children.includes('Recentrez ou rapprochez la carte pour rechercher cette zone.'))).toHaveLength(0)
    act(() => renderer.unmount())
  })

  it('aborts an older search and ignores its late response', async () => {
    const pending: Array<{ signal: AbortSignal; resolve: (value: TestSnapshot) => void }> = []
    state.load.mockImplementation((_bounds, signal) => new Promise(resolve => pending.push({ signal, resolve })))
    let renderer!: TestRenderer.ReactTestRenderer
    await act(async () => { renderer = TestRenderer.create(React.createElement(HookView)); await Promise.resolve() })
    expect(pending).toHaveLength(1)
    expect(pending[0]!.signal).toBeInstanceOf(AbortSignal)
    const buttons = renderer.root.findAll(node => String(node.type) === 'TouchableView')
    await act(async () => { callTestHandler(buttons[1]!, 'onPress'); await Promise.resolve() })
    expect(pending).toHaveLength(2)
    expect(pending[0]!.signal.aborted).toBe(true)
    expect(pending[1]!.signal.aborted).toBe(false)
    await act(async () => {
      pending[1]!.resolve({ points: [{ key: 'new', label: 'Réponse récente', date: null, kind: 'spot', latitude: 48, longitude: 2 }], partial: false, truncated: false })
      await Promise.resolve()
    })
    await act(async () => {
      pending[0]!.resolve({ points: [{ key: 'old', label: 'Réponse obsolète', date: null, kind: 'spot', latitude: 47, longitude: 1 }], partial: false, truncated: false })
      await Promise.resolve()
    })
    expect(renderer.root.findAll(node => node.children.includes('Réponse récente'))).not.toHaveLength(0)
    expect(renderer.root.findAll(node => node.children.includes('Réponse obsolète'))).toHaveLength(0)
    act(() => renderer.unmount())
  })

  it('exposes an actual network failure as an error state', async () => {
    state.load.mockRejectedValueOnce(new Error('offline'))
    let renderer!: TestRenderer.ReactTestRenderer
    await act(async () => { renderer = TestRenderer.create(React.createElement(HookView)); await Promise.resolve(); await Promise.resolve() })
    expect(renderer.root.findAll(node => node.children.includes('Impossible de charger cette zone. Réessayez.'))).not.toHaveLength(0)
    act(() => renderer.unmount())
  })
})

import React from 'react'
import TestRenderer, { act } from 'react-test-renderer'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { callTestHandler } from './test-renderer-helpers'
import { nativeComponent } from './support/native-component'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
const state = vi.hoisted(() => ({ load: vi.fn(async () => ({ points: [], partial: false, truncated: false })) }))

vi.mock('react-native', () => ({ Text: nativeComponent('Text'), TouchableOpacity: nativeComponent('TouchableOpacity'), View: nativeComponent('View') }))
vi.mock('../features/discovery/map-discovery-service', () => ({ loadDiscoveryMap: state.load }))

function HookView() {
  const { state: result, setRegion, search } = useDiscoveryState()
  return <>
    <TextView>{result.status === 'error' ? result.message : result.status}</TextView>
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
  beforeEach(() => { state.load.mockClear() })
  it('rejects an anti-meridian viewport before making another request', async () => {
    let renderer!: TestRenderer.ReactTestRenderer
    await act(async () => { renderer = TestRenderer.create(React.createElement(HookView)); await Promise.resolve() })
    expect(state.load).toHaveBeenCalledTimes(1)
    const buttons = renderer.root.findAll(node => String(node.type) === 'TouchableView')
    await act(async () => { callTestHandler(buttons[0], 'onPress'); callTestHandler(buttons[1], 'onPress'); await Promise.resolve() })
    expect(state.load).toHaveBeenCalledTimes(1)
    expect(renderer.root.findAll(node => node.children.includes('Recentrez ou rapprochez la carte pour rechercher cette zone.'))).not.toHaveLength(0)
    act(() => renderer.unmount())
  })
})

import React from 'react'
import TestRenderer, { act } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { nativeComponent } from './support/native-component'
import type { PreviewGeometry } from '../shared/lib/geometry-preview'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('react-native', () => ({ StyleSheet: { create: (styles: unknown) => styles }, Text: nativeComponent('Text'), View: nativeComponent('View') }))
vi.mock('react-native-maps', () => ({
  default: nativeComponent('MapView'),
  Marker: nativeComponent('Marker'),
  Polygon: nativeComponent('Polygon'),
  Polyline: nativeComponent('Polyline'),
}))

import { GeometryPreviewMap } from '../shared/ui/geometry-preview-map'

describe('geometry preview native component wiring', () => {
  it('renders each line segment separately and disables location access', () => {
    const geometry: PreviewGeometry = { kind: 'line', lines: [
      [{ latitude: 48, longitude: 2 }, { latitude: 48.1, longitude: 2.1 }],
      [{ latitude: 47, longitude: 3 }, { latitude: 47.1, longitude: 3.1 }],
    ] }
    let renderer!: TestRenderer.ReactTestRenderer
    act(() => { renderer = TestRenderer.create(<GeometryPreviewMap geometry={geometry} label="Tracé GPS privé" />) })
    expect(renderer.root.findAllByType('Polyline' as unknown as React.ElementType)).toHaveLength(2)
    const map = renderer.root.findByType('MapView' as unknown as React.ElementType)
    expect(map.props.accessibilityLabel).toBe('Tracé GPS privé')
    expect(map.props.showsUserLocation).toBe(false)
    expect(map.props.showsMyLocationButton).toBe(false)
  })

  it('passes interior polygon rings as holes without converting geometry', () => {
    const geometry: PreviewGeometry = { kind: 'polygon', rings: [
      [{ latitude: 48, longitude: 2 }, { latitude: 48, longitude: 3 }, { latitude: 49, longitude: 3 }, { latitude: 48, longitude: 2 }],
      [{ latitude: 48.2, longitude: 2.2 }, { latitude: 48.2, longitude: 2.4 }, { latitude: 48.4, longitude: 2.4 }, { latitude: 48.2, longitude: 2.2 }],
    ] }
    let renderer!: TestRenderer.ReactTestRenderer
    act(() => { renderer = TestRenderer.create(<GeometryPreviewMap geometry={geometry} label="Géométrie de test" />) })
    const polygon = renderer.root.findByType('Polygon' as unknown as React.ElementType)
    expect(polygon.props.holes).toEqual([geometry.rings[1]])
    expect(polygon.props.coordinates).toEqual(geometry.rings[0])
  })

  it('does not render a shape when its map extent crosses the unsupported anti-meridian', () => {
    const geometry: PreviewGeometry = { kind: 'line', lines: [[
      { latitude: 48, longitude: 179 }, { latitude: 48, longitude: -179 },
    ]] }
    let renderer!: TestRenderer.ReactTestRenderer
    act(() => { renderer = TestRenderer.create(<GeometryPreviewMap geometry={geometry} label="Tracé indisponible" />) })
    expect(renderer.root.findAll(node => node.props.accessibilityLabel === 'Tracé indisponible')).toHaveLength(0)
    expect(renderer.root.findAll(node => node.props.accessibilityRole === 'alert').length).toBeGreaterThan(0)
  })

  it('passes a selected map coordinate back to the clean-place form', () => {
    const onMapPress = vi.fn()
    let renderer!: TestRenderer.ReactTestRenderer
    act(() => { renderer = TestRenderer.create(<GeometryPreviewMap geometry={null} label="Choisir un point" onMapPress={onMapPress} />) })
    const map = renderer.root.findByType('MapView' as unknown as React.ElementType)
    act(() => { map.props.onPress({ nativeEvent: { coordinate: { latitude: 48.85, longitude: 2.35 } } }) })
    expect(onMapPress).toHaveBeenCalledWith({ latitude: 48.85, longitude: 2.35 })
  })
})

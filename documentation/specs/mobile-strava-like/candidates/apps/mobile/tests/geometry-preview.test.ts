import { describe, expect, it } from 'vitest'
import { decodePublicGeometry, previewRegion } from '../shared/lib/geometry-preview'

const route = (kind: string, type: string, coordinates: unknown) => ({ kind, geojson: JSON.stringify({ type, coordinates }) })

describe('read-only geometry presentation', () => {
  it('preserves GeoJSON longitude latitude order and a single point', () => {
    const point = decodePublicGeometry(route('point', 'Point', [2, 48]))
    expect(point).toEqual({ kind: 'point', point: { longitude: 2, latitude: 48 } })
    expect(point && previewRegion(point)).toMatchObject({ longitude: 2, latitude: 48 })
  })
  it('preserves separate line parts rather than connecting them', () => {
    expect(decodePublicGeometry(route('multiline', 'MultiLineString', [[[2,48],[3,48]],[[5,47],[6,47]]]))).toMatchObject({ kind: 'line', lines: [expect.any(Array), expect.any(Array)] })
  })
  it('preserves interior rings and refuses open polygons', () => {
    const outer = [[0,0],[2,0],[2,2],[0,0]], inner = [[0.5,0.5],[1,0.5],[1,1],[0.5,0.5]]
    const polygon = decodePublicGeometry(route('polygon', 'Polygon', [outer, inner]))
    expect(polygon?.kind === 'polygon' && polygon.rings).toHaveLength(2)
    expect(() => decodePublicGeometry(route('polygon','Polygon', [[[0,0],[2,0],[2,2],[1,1]]]))).toThrow()
  })
  it('does not invent a map when coordinates or geometry types are invalid', () => {
    expect(decodePublicGeometry(null)).toBeNull()
    expect(() => decodePublicGeometry(route('point','Point',[181,48]))).toThrow()
    expect(() => decodePublicGeometry(route('polyline','Point',[2,48]))).toThrow()
    const line = decodePublicGeometry(route('polyline','LineString', [[179,48],[-179,48]]))
    expect(() => line && previewRegion(line)).toThrow()
  })
})

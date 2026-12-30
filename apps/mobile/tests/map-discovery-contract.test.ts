import { describe, expect, it } from 'vitest'
import { decodeDiscoverySnapshot, regionToBounds, INITIAL_DISCOVERY_REGION, DISCOVERY_LIMIT } from '../features/discovery/map-discovery-contract'

const row = (id: string, type: string, phase?: string) => ({
  id, source: 'actions', status: 'approved', latitude: 48, longitude: 2, location_label: 'Paris',
  action_date: '2026-11-30', contract: { type, metadata: { actionPhase: phase } },
})
const payload = (items: unknown[], partialSource = false, isTruncated = false) => ({
  status: 'ok', count: items.length, items, partialSource, isTruncated,
})

describe('map discovery public projection', () => {
  it('keeps planned and completed actions distinct from observations', () => {
    const result = decodeDiscoverySnapshot(payload([
      row('a', 'action', 'pre_action'), row('b', 'action', 'post_action_complete'),
      row('c', 'spot'), row('d', 'clean_place'),
    ]))
    expect(result.points.map(point => point.kind)).toEqual(['future', 'completed', 'spot', 'clean_place'])
    expect(result.partial).toBe(false)
  })
  it('does not present pending or unqualified rows, invalid coordinates or duplicate markers as complete data', () => {
    const good = row('a', 'action', 'pre_action')
    const result = decodeDiscoverySnapshot(payload([good, good, { ...row('b', 'spot'), status: 'pending' },
      row('c', 'action', 'post_action_draft'), { ...row('d', 'spot'), latitude: 100 }], false, true))
    expect(result.points).toHaveLength(1)
    expect(result.partial).toBe(true)
    expect(result.truncated).toBe(true)
  })
  it('projects only the required public fields and preserves an explicit server warning', () => {
    const result = decodeDiscoverySnapshot(payload([{ ...row('a', 'spot'), created_by_clerk_id: 'foreign', waste_kg: 100 }], true))
    expect(result.points[0]).toEqual({ key: JSON.stringify(['actions', 'a']), label: 'Paris', date: '2026-11-30',
      kind: 'spot', latitude: 48, longitude: 2 })
    expect(result.partial).toBe(true)
  })
  it('rejects malformed and unbounded payloads instead of treating them as an empty result', () => {
    expect(() => decodeDiscoverySnapshot({ status: 'ok', items: [] })).toThrow()
    expect(() => decodeDiscoverySnapshot({ ...payload([]), count: 1 })).toThrow()
    expect(() => decodeDiscoverySnapshot(payload(Array.from({ length: DISCOVERY_LIMIT + 1 }, (_, i) => row(String(i), 'spot'))))).toThrow()
  })
  it('represents an antimeridian viewport as a bounded wrapped interval', () => {
    expect(regionToBounds(INITIAL_DISCOVERY_REGION)).not.toBeNull()
    const wrapped = regionToBounds({ latitude: 0, longitude: 179, latitudeDelta: 2, longitudeDelta: 4 })
    expect(wrapped?.west).toBeGreaterThan(170)
    expect(wrapped?.west).toBeLessThan(180)
    expect(wrapped?.east).toBeLessThanOrEqual(-179)
    expect(regionToBounds({ ...INITIAL_DISCOVERY_REGION, latitudeDelta: NaN })).toBeNull()
    expect(regionToBounds({ ...INITIAL_DISCOVERY_REGION, longitudeDelta: 0 })).toBeNull()
    expect(regionToBounds({ latitude: 89, longitude: 0, latitudeDelta: 4, longitudeDelta: 2 })?.north).toBe(90)
  })
})

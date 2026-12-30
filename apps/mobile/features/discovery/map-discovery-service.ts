import { mobilePublicRequest } from '../../shared/lib/mobile-public-api'
import { decodeDiscoverySnapshot, DISCOVERY_LIMIT, type MapBounds, type DiscoverySnapshot } from './map-discovery-contract'

export async function loadDiscoveryMap(bounds: MapBounds, signal: AbortSignal): Promise<DiscoverySnapshot> {
  const segments = bounds.west <= bounds.east
    ? [bounds]
    : [{ ...bounds, east: 180 }, { ...bounds, west: -180 }]
  const snapshots = await Promise.all(segments.map(async (segment) => {
    const query = new URLSearchParams({
      limit: String(DISCOVERY_LIMIT), floorDate: 'all',
      south: String(segment.south), west: String(segment.west),
      north: String(segment.north), east: String(segment.east),
    })
    // Public projection only: no account token, no location permission, no GPS table.
    return decodeDiscoverySnapshot(await mobilePublicRequest('/api/actions/map?' + query.toString(), signal))
  }))
  if (snapshots.length === 1) return snapshots[0]!
  const unique = new Map(snapshots.flatMap((snapshot) => snapshot.points).map((point) => [point.key, point]))
  const points = [...unique.values()]
    .sort((left, right) => (right.date ?? '').localeCompare(left.date ?? '') || left.key.localeCompare(right.key))
  return {
    points: points.slice(0, DISCOVERY_LIMIT),
    partial: snapshots.some((snapshot) => snapshot.partial),
    truncated: snapshots.some((snapshot) => snapshot.truncated) || points.length > DISCOVERY_LIMIT,
  }
}

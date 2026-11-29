import { mobilePublicRequest } from '../../shared/lib/mobile-public-api'
import { decodeDiscoverySnapshot, DISCOVERY_LIMIT, type MapBounds, type DiscoverySnapshot } from './map-discovery-contract'

export async function loadDiscoveryMap(bounds: MapBounds, signal: AbortSignal): Promise<DiscoverySnapshot> {
  const query = new URLSearchParams({
    limit: String(DISCOVERY_LIMIT), floorDate: 'all',
    south: String(bounds.south), west: String(bounds.west),
    north: String(bounds.north), east: String(bounds.east),
  })
  // Public projection only: no account token, no location permission, no GPS table.
  return decodeDiscoverySnapshot(await mobilePublicRequest('/api/actions/map?' + query.toString(), signal))
}

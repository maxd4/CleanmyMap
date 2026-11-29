import { getMobileApiBaseUrl } from '../../shared/lib/mobile-environment'
import { decodeDiscoverySnapshot, DISCOVERY_LIMIT, type MapBounds, type DiscoverySnapshot } from './map-discovery-contract'

export async function loadDiscoveryMap(bounds: MapBounds, signal: AbortSignal): Promise<DiscoverySnapshot> {
  const origin = getMobileApiBaseUrl()
  if (!origin) throw new Error('Adresse du service indisponible.')
  const query = new URLSearchParams({
    limit: String(DISCOVERY_LIMIT), floorDate: 'all',
    south: String(bounds.south), west: String(bounds.west),
    north: String(bounds.north), east: String(bounds.east),
  })
  // Public projection only: no account token, no location permission, no GPS table.
  const response = await fetch(origin + '/api/actions/map?' + query.toString(), {
    method: 'GET', signal, headers: { Accept: 'application/json' },
  })
  if (!response.ok) throw new Error('Carte indisponible. Réessayez.')
  const snapshot = decodeDiscoverySnapshot(await response.json())
  return snapshot
}

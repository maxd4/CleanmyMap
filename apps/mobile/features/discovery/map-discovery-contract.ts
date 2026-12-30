export type MapRegion = {
  latitude: number
  longitude: number
  latitudeDelta: number
  longitudeDelta: number
}

export type MapBounds = {
  south: number
  west: number
  north: number
  east: number
}
export type DiscoveryKind = 'future' | 'completed' | 'spot' | 'clean_place'
type DiscoveryPoint = {
  key: string
  label: string
  date: string | null
  kind: DiscoveryKind
  latitude: number
  longitude: number
}
export type DiscoverySnapshot = {
  points: DiscoveryPoint[]
  partial: boolean
  truncated: boolean
}

export const INITIAL_DISCOVERY_REGION: MapRegion = {
  latitude: 46.603354, longitude: 1.888334, latitudeDelta: 9, longitudeDelta: 12,
}
export const DISCOVERY_LIMIT = 80
export const DISCOVERY_LABELS: Record<DiscoveryKind, string> = {
  future: 'Action à venir',
  completed: 'Action achevée',
  spot: 'Déchet signalé',
  clean_place: 'Lieu signalé propre',
}

export function regionToBounds(region: MapRegion): MapBounds | null {
  const { latitude, longitude, latitudeDelta, longitudeDelta } = region
  if (![latitude, longitude, latitudeDelta, longitudeDelta].every(Number.isFinite)
    || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180
    || latitudeDelta <= 0 || latitudeDelta >= 180 || longitudeDelta <= 0 || longitudeDelta >= 360) return null
  const normalizeLongitude = (value: number) => ((value + 180) % 360 + 360) % 360 - 180
  const bounds = {
    south: Math.max(-90, latitude - latitudeDelta / 2),
    west: normalizeLongitude(longitude - longitudeDelta / 2),
    north: Math.min(90, latitude + latitudeDelta / 2),
    east: normalizeLongitude(longitude + longitudeDelta / 2),
  }
  return bounds.south >= bounds.north || bounds.west === bounds.east ? null : bounds
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : null
}
function nonempty(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}
function discoveryKind(type: unknown, phase: unknown): DiscoveryKind | null {
  if (type === 'spot' || type === 'other') return 'spot'
  if (type === 'clean_place') return 'clean_place'
  if (type !== 'action') return null
  if (phase === 'pre_action') return 'future'
  if (phase === 'post_action_complete') return 'completed'
  return null
}
function validCoordinate(value: unknown, max: number): number | null {
  return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= max ? value : null
}
function pointFrom(value: unknown): DiscoveryPoint | null {
  const item = record(value)
  if (!item || item.status !== 'approved') return null
  const contract = record(item.contract)
  const location = record(contract?.location)
  const metadata = record(contract?.metadata)
  const kind = discoveryKind(contract?.type ?? item.record_type, metadata?.actionPhase)
  const latitude = validCoordinate(location?.latitude ?? item.latitude, 90)
  const longitude = validCoordinate(location?.longitude ?? item.longitude, 180)
  const id = nonempty(item.id)
  const source = nonempty(contract?.source ?? item.source)
  const label = nonempty(location?.label ?? item.location_label)
  if (!kind || !id || !source || !label || latitude === null || longitude === null) return null
  return { key: JSON.stringify([source, id]), kind, label, latitude, longitude,
    date: nonempty(record(contract?.dates)?.observedAt ?? item.action_date) }
}

export function decodeDiscoverySnapshot(value: unknown): DiscoverySnapshot {
  const response = record(value)
  if (!response || response.status !== 'ok' || !Array.isArray(response.items)
    || response.items.length > DISCOVERY_LIMIT || typeof response.partialSource !== 'boolean'
    || typeof response.isTruncated !== 'boolean' || response.count !== response.items.length) {
    throw new Error('Réponse cartographique invalide.')
  }
  const points: DiscoveryPoint[] = []
  const keys = new Set<string>()
  let omitted = false
  for (const raw of response.items) {
    const point = pointFrom(raw)
    if (!point) { omitted = true; continue }
    if (keys.has(point.key)) { omitted = true; continue }
    keys.add(point.key)
    points.push(point)
  }
  return { points, partial: response.partialSource || omitted, truncated: response.isTruncated }
}

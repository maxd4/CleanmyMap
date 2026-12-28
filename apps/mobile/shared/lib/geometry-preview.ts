export type MapCoordinate = { latitude: number; longitude: number }
export type PreviewGeometry =
  | { kind: 'point'; point: MapCoordinate }
  | { kind: 'line'; lines: MapCoordinate[][] }
  | { kind: 'polygon'; rings: MapCoordinate[][] }

export const MAX_PREVIEW_VERTICES = 10000
const MAX_GEOJSON_CHARACTERS = 2000000

function validCoordinate(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

export function mapCoordinate(latitude: unknown, longitude: unknown): MapCoordinate {
  if (!validCoordinate(latitude) || !validCoordinate(longitude) ||
      Math.abs(latitude) > 90 || Math.abs(longitude) > 180) throw new Error('Coordonnées cartographiques invalides.')
  return { latitude, longitude }
}

function geoPosition(value: unknown): MapCoordinate {
  if (!Array.isArray(value) || value.length < 2) throw new Error('Position GeoJSON invalide.')
  return mapCoordinate(value[1], value[0])
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Géométrie invalide.')
  return value as Record<string, unknown>
}

export function decodePublicGeometry(value: unknown): PreviewGeometry | null {
  if (value === null || value === undefined) return null
  const route = record(value)
  if (typeof route.geojson !== 'string' || route.geojson.length > MAX_GEOJSON_CHARACTERS) throw new Error('Géométrie publique trop volumineuse ou invalide.')
  const root = record(JSON.parse(route.geojson) as unknown)
  const geometry = root.type === 'Feature' ? record(root.geometry) : root
  let count = 0
  function position(raw: unknown) {
    if (++count > MAX_PREVIEW_VERTICES) throw new Error('Géométrie publique trop volumineuse.')
    return geoPosition(raw)
  }
  function line(raw: unknown, minimum: number): MapCoordinate[] {
    if (!Array.isArray(raw) || raw.length < minimum) throw new Error('Tracé incomplet.')
    return raw.map(position)
  }
  function lines(raw: unknown, minimum: number): MapCoordinate[][] {
    if (!Array.isArray(raw) || raw.length === 0) throw new Error('Géométrie vide.')
    return raw.map(part => line(part, minimum))
  }
  let decoded: PreviewGeometry | null = null
  if (route.kind === 'point' && geometry.type === 'Point') decoded = { kind: 'point', point: position(geometry.coordinates) }
  else if (route.kind === 'polyline' && geometry.type === 'LineString') decoded = { kind: 'line', lines: [line(geometry.coordinates, 2)] }
  else if (route.kind === 'multiline' && geometry.type === 'MultiLineString') decoded = { kind: 'line', lines: lines(geometry.coordinates, 2) }
  if (route.kind === 'polygon' && geometry.type === 'Polygon') {
    const rings = lines(geometry.coordinates, 4)
    for (const ring of rings) {
      const first = ring[0], last = ring[ring.length - 1]
      if (first.latitude !== last.latitude || first.longitude !== last.longitude) throw new Error('Anneau non fermé.')
    }
    decoded = { kind: 'polygon', rings }
  }
  if (!decoded) throw new Error('Type de géométrie publique non pris en charge.')
  previewRegion(decoded)
  return decoded
}

function previewCoordinates(geometry: PreviewGeometry): MapCoordinate[] {
  return geometry.kind === 'point' ? [geometry.point]
    : geometry.kind === 'line' ? geometry.lines.flat() : geometry.rings.flat()
}

export function previewRegion(geometry: PreviewGeometry) {
  const coordinates = previewCoordinates(geometry)
  if (!coordinates.length || coordinates.length > MAX_PREVIEW_VERTICES) throw new Error('Aperçu cartographique indisponible.')
  let south = 90, north = -90, west = 180, east = -180
  for (const point of coordinates) {
    const { latitude, longitude } = mapCoordinate(point.latitude, point.longitude)
    south = Math.min(south, latitude); north = Math.max(north, latitude)
    west = Math.min(west, longitude); east = Math.max(east, longitude)
  }
  if (east - west > 180) throw new Error('Aperçu traversant l’antiméridien non pris en charge.')
  return { latitude: (north + south) / 2, longitude: (west + east) / 2,
    latitudeDelta: Math.min(180, Math.max(0.004, (north - south) * 1.2)),
    longitudeDelta: Math.min(360, Math.max(0.004, (east - west) * 1.2)) }
}

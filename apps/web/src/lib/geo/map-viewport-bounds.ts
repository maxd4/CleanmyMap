export type MapTerritoryReference = {
  latitude: number;
  longitude: number;
};

type LeafletViewportBounds = [[number, number], [number, number]];

const WORLD_BOUNDS: LeafletViewportBounds = [[-85, -180], [85, 180]];
/** Rectangular viewport envelope for Paris and the outer Île-de-France crown. */
const PARIS_GREATER_CROWN_BOUNDS: LeafletViewportBounds = [[48.1, 1.4], [49.25, 3.6]];
const TERRITORY_RADIUS_KM = 50;

/** Returns a local GPS-centered 50 km envelope, or the canonical Paris fallback. */
export function resolveMapViewportBounds(
  reference?: MapTerritoryReference | null,
  worldViewEnabled = false,
): LeafletViewportBounds {
  if (worldViewEnabled) return WORLD_BOUNDS;
  if (!reference || !Number.isFinite(reference.latitude) || !Number.isFinite(reference.longitude) ||
      reference.latitude < -85 || reference.latitude > 85 || reference.longitude < -180 || reference.longitude > 180) {
    return PARIS_GREATER_CROWN_BOUNDS;
  }

  const latitudeDelta = TERRITORY_RADIUS_KM / 111;
  const longitudeDelta = Math.min(180, TERRITORY_RADIUS_KM / (111 * Math.max(0.087, Math.cos(reference.latitude * Math.PI / 180))));
  return [
    [Math.max(-85, reference.latitude - latitudeDelta), Math.max(-180, reference.longitude - longitudeDelta)],
    [Math.min(85, reference.latitude + latitudeDelta), Math.min(180, reference.longitude + longitudeDelta)],
  ];
}

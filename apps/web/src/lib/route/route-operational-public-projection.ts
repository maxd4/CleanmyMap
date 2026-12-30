import type { OperationalRoute } from "./route-operational";

export type PublicOperationalRoute = {
  routes: Array<{
    routeId: string;
    groupIndex: number;
    coordinates: [number, number][];
  }>;
};

export function getPublicOperationalRouteSegments(
  operationalRoute: OperationalRoute | PublicOperationalRoute | null | undefined,
): Array<{ routeId: string; groupIndex: number; coordinates: [number, number][] }> {
  return (operationalRoute?.routes ?? [])
    .map((route) => {
      const candidate = route as {
        routeId?: unknown;
        groupIndex?: unknown;
        coordinates?: unknown;
        geometry?: { coordinates?: unknown };
      };
      const coordinates = Array.isArray(candidate.coordinates)
        ? candidate.coordinates
        : candidate.geometry?.coordinates;
      const groupIndex = candidate.groupIndex;
      if (
        typeof candidate.routeId !== "string" ||
        typeof groupIndex !== "number" ||
        !Number.isInteger(groupIndex) ||
        groupIndex < 1 ||
        groupIndex > 12 ||
        !Array.isArray(coordinates)
      ) {
        return null;
      }
      const normalized = coordinates.filter(
        (coordinate): coordinate is [number, number] =>
          Array.isArray(coordinate) &&
          coordinate.length >= 2 &&
          typeof coordinate[0] === "number" &&
          Number.isFinite(coordinate[0]) &&
          coordinate[0] >= -90 &&
          coordinate[0] <= 90 &&
          typeof coordinate[1] === "number" &&
          Number.isFinite(coordinate[1]) &&
          coordinate[1] >= -180 &&
          coordinate[1] <= 180,
      ).map(([latitude, longitude]) => [latitude, longitude] as [number, number]);
      return normalized.length >= 2
        ? { routeId: candidate.routeId, groupIndex, coordinates: normalized }
        : null;
    })
    .filter((segment): segment is { routeId: string; groupIndex: number; coordinates: [number, number][] } => segment !== null);
}

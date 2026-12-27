"use client";
import { useMemo } from "react";
import type { RouteRiskHeatmap } from "@/lib/route/route-risk-heatmap-contract";
import { RouteMapCanvas, resolveRouteMapCanvasProps, type RouteMapProps } from "./route-map-canvas";
export { buildRouteMapCoordinates, resolveRouteMapCanvasProps, uniqueRouteMapCoordinates } from "./route-map-canvas";


export type RouteMapViewportBounds = { south: number; west: number; north: number; east: number };

export function routeMapBoundsFromCoordinates(coordinates: [number, number][]): RouteMapViewportBounds | null {
  if (coordinates.length === 0) return null;
  return coordinates.reduce<RouteMapViewportBounds>((bounds, [latitude, longitude]) => ({
    south: Math.min(bounds.south, latitude),
    west: Math.min(bounds.west, longitude),
    north: Math.max(bounds.north, latitude),
    east: Math.max(bounds.east, longitude),
  }), { south: coordinates[0]![0], west: coordinates[0]![1], north: coordinates[0]![0], east: coordinates[0]![1] });
}

export function selectVisibleHeatmapSegments(
  segments: RouteRiskHeatmap["segments"],
  bounds: RouteMapViewportBounds | null,
): RouteRiskHeatmap["segments"] {
  if (!bounds) return [];
  return segments.filter((segment) => segment.coordinates.some(([latitude, longitude]) =>
    latitude >= bounds.south && latitude <= bounds.north && longitude >= bounds.west && longitude <= bounds.east,
  ));
}

export function RouteMap(props: RouteMapProps) {
  const canvasProps = useMemo(
    () => resolveRouteMapCanvasProps(props),
    [props],
  );
  return <RouteMapCanvas {...canvasProps} />;
}

"use client";
import { useMemo } from "react";
import { RouteMapCanvas, type RouteMapProps } from "./route-map-canvas";
import { resolveRouteMapCanvasProps } from "./route-map-canvas-model";
export { buildRouteMapCoordinates, resolveRouteMapCanvasProps, routeMapBoundsFromCoordinates, selectVisibleHeatmapSegments, uniqueRouteMapCoordinates } from "./route-map-canvas-model";
export type { RouteMapViewportBounds } from "./route-map-canvas-model";

export function RouteMap(props: RouteMapProps) {
  const canvasProps = useMemo(
    () => resolveRouteMapCanvasProps(props),
    [props],
  );
  return <RouteMapCanvas {...canvasProps} />;
}

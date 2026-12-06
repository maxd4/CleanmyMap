import type { MapOptions } from "leaflet";

/** Shared interaction settings for every interactive Leaflet map in the Web app. */
export const CMM_LEAFLET_MAP_OPTIONS = {
  zoomSnap: 0.25,
  zoomDelta: 0.5,
  wheelPxPerZoomLevel: 120,
  wheelDebounceTime: 40,
  zoomAnimation: true,
} satisfies Pick<
  MapOptions,
  "zoomSnap" | "zoomDelta" | "wheelPxPerZoomLevel" | "wheelDebounceTime" | "zoomAnimation"
>;

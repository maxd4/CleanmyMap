"use client";

import { useMapEvents } from "react-leaflet";

export function PointSelectionController({ enabled, onSelect }: { enabled: boolean; onSelect?: (coordinate: [number, number]) => void }) {
  useMapEvents({ click: (event) => {
    if (enabled && onSelect) onSelect([Number(event.latlng.lat.toFixed(6)), Number(event.latlng.lng.toFixed(6))]);
  } });
  return null;
}

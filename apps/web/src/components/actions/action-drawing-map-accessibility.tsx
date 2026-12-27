import { useEffect } from "react";
import { useMap } from "react-leaflet";

export function MapControlAccessibilityLabels() {
 const map = useMap();

 useEffect(() => {
  applyMapControlAccessibilityLabels(map.getContainer());
 }, [map]);

 return null;
}

export function applyMapControlAccessibilityLabels(container: HTMLElement): void {
 const labels: Array<[string, string]> = [
  [".leaflet-control-zoom-in", "Zoomer sur la carte"],
  [".leaflet-control-zoom-out", "Dézoomer sur la carte"],
  [".leaflet-draw-draw-polyline", "Dessiner un tracé"],
  [".leaflet-draw-draw-polygon", "Dessiner une zone"],
  [".leaflet-draw-edit-edit", "Modifier le tracé dessiné"],
  [".leaflet-draw-edit-remove", "Effacer un tracé dessiné"],
  [".leaflet-draw-actions a", "Action de dessin sur la carte"],
 ];

 for (const [selector, label] of labels) {
  container.querySelectorAll<HTMLElement>(selector).forEach((element) => {
   if (!element.getAttribute("aria-label")) {
    element.setAttribute("aria-label", label);
   }
   if (element.tagName === "A" && !element.getAttribute("role")) {
    element.setAttribute("role", "button");
   }
  });
 }
}

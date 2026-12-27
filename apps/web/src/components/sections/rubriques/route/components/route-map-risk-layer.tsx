import { useMemo, useState } from "react";
import { Polyline, Popup, Tooltip, useMap, useMapEvents } from "react-leaflet";
import type {
  RouteRiskHeatmap,
  RouteRiskHeatmapCategory,
} from "@/lib/route/route-risk-heatmap-contract";
import {
  routeMapBoundsFromCoordinates,
  selectVisibleHeatmapSegments,
} from "./route-map";
import type { RouteMapViewportBounds } from "./route-map";

function heatmapRiskValue(
  segment: RouteRiskHeatmap["segments"][number],
  category: RouteRiskHeatmapCategory,
): number | null {
  if (segment.riskStatus !== "predicted") return null;
  if (category === "waste") return segment.wasteRisk;
  if (category === "cigaretteButts") return segment.cigaretteButtRisk;
  return segment.mixedRisk;
}

function heatmapColor(value: number): string {
  if (value >= 75) return "#dc2626";
  if (value >= 50) return "#f59e0b";
  return "#16a34a";
}

function heatmapCategoryLabel(category: RouteRiskHeatmapCategory, fr: boolean): string {
  if (category === "waste") return fr ? "Déchets" : "Waste";
  if (category === "cigaretteButts") return fr ? "Mégots" : "Cigarette butts";
  return fr ? "Mixte" : "Mixed";
}

function formatHeatmapConfidence(
  confidence: RouteRiskHeatmap["segments"][number]["wasteConfidence"],
  fr: boolean,
): string {
  return confidence
    ? confidence.level + " (" + Math.round(confidence.score * 100) + " %)"
    : fr ? "inconnue" : "unknown";
}

export function RouteRiskHeatmapLayer({
  heatmap,
  category,
  fr,
  initialViewportCoordinates,
}: {
  heatmap: RouteRiskHeatmap;
  category: RouteRiskHeatmapCategory;
  fr: boolean;
  initialViewportCoordinates: [number, number][];
}) {
  const map = useMap();
  const initialBounds = useMemo(() => routeMapBoundsFromCoordinates(initialViewportCoordinates), [initialViewportCoordinates]);
  const [viewportBounds, setViewportBounds] = useState<RouteMapViewportBounds | null>(null);
  useMapEvents({
    moveend: () => {
      const bounds = map.getBounds?.();
      if (!bounds) return;
      setViewportBounds({ south: bounds.getSouth(), west: bounds.getWest(), north: bounds.getNorth(), east: bounds.getEast() });
    },
  });

  return <>{selectVisibleHeatmapSegments(heatmap.segments, viewportBounds ?? initialBounds).map((segment) => {
    const value = heatmapRiskValue(segment, category);
    if (value === null || segment.coordinates.length < 2) return null;
    const confidence = category === "waste"
      ? segment.wasteConfidence
      : category === "cigaretteButts"
        ? segment.cigaretteButtConfidence
        : null;
    const confidenceLabel = category === "mixed"
      ? (fr ? "Déchets" : "Waste") + ": " + formatHeatmapConfidence(segment.wasteConfidence, fr) + " · " + (fr ? "Mégots" : "Cigarette butts") + ": " + formatHeatmapConfidence(segment.cigaretteButtConfidence, fr)
      : formatHeatmapConfidence(confidence, fr);
    return <Polyline
      key={`risk-${segment.projectionSegmentId}`}
      positions={segment.coordinates}
      pathOptions={{
        color: heatmapColor(value),
        weight: 7,
        opacity: 0.3 + (Math.max(0, Math.min(100, value)) / 100) * 0.55,
        lineCap: "round",
      }}
    >
      <Tooltip sticky>{`${heatmapCategoryLabel(category, fr)} · ${Math.round(value)}/100 · ${confidenceLabel}`}</Tooltip>
      <Popup>
        <strong>{fr ? "Risque théorique du segment" : "Theoretical segment risk"}</strong>
        <br />
        {heatmapCategoryLabel(category, fr)} : {Math.round(value)}/100
        <br />
        {fr ? "Confiances" : "Confidence"} : {confidenceLabel}
        <br />
        {fr ? "Résolution" : "Resolution"} : {segment.effectiveResolution}
        <br />
        {"Source"} : {segment.sourceVersions.riskModelVersion}
        <br />
        {fr ? "Rafraîchi" : "Refreshed"} : {segment.sourceVersions.pressureRefreshedAt}
        {segment.provenance.length > 0 ? <><br />{"Provenance"} : {segment.provenance.join(", ")}</> : null}
      </Popup>
    </Polyline>;
  })}</>;
}

export function RouteRiskHeatmapControls({
  heatmap,
  category,
  onChange,
  visible,
  onToggleVisibility,
  fr,
}: {
  heatmap: RouteRiskHeatmap;
  category: RouteRiskHeatmapCategory;
  onChange?: (category: RouteRiskHeatmapCategory) => void;
  visible: boolean;
  onToggleVisibility: () => void;
  fr: boolean;
}) {
  const buttons: Array<[RouteRiskHeatmapCategory, string, string]> = [
    ["cigaretteButts", fr ? "Mégots" : "Cigarette butts", "#e2e8f0"],
    ["waste", fr ? "Déchets" : "Waste", "#e2e8f0"],
    ["mixed", fr ? "Mixte" : "Mixed", "#e2e8f0"],
  ];
  return (
    <div
      className="pointer-events-auto absolute bottom-3 left-3 right-3 z-[1000] rounded-2xl border border-white/15 bg-slate-950/90 p-3 text-white shadow-xl backdrop-blur-xl"
      data-route-risk-heatmap
    >
    <div className="flex flex-wrap items-center justify-between gap-3">
      <fieldset>
        <legend className="cmm-text-caption font-black uppercase tracking-[0.16em] text-emerald-100/75">{fr ? "Couche de risque théorique" : "Theoretical risk layer"}</legend>
        <button
          type="button"
          aria-pressed={visible}
          onClick={onToggleVisibility}
          className="mt-2 min-h-10 rounded-full border border-white/25 px-3 py-1.5 text-xs font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-300"
        >
          {visible
            ? fr ? "Masquer la projection" : "Hide projection"
            : fr ? "Afficher la projection" : "Show projection"}
        </button>
        <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label={fr ? "Filtrer la couche de risque" : "Filter risk layer"}>
          {buttons.map(([value, label, color]) => (
            <button
              key={value}
              type="button"
              aria-pressed={category === value}
              onClick={() => onChange?.(value)}
              className={`rounded-full border px-3 py-1.5 text-xs font-black transition ${category === value ? "border-white bg-white/15" : "border-white/15 bg-white/[0.04] hover:border-white/35"}`}
            >
              <span
                aria-hidden="true"
                className={`mr-1.5 inline-block h-2 w-2 rounded-full border border-slate-300 ${category === value ? "ring-2 ring-emerald-300 ring-offset-1 ring-offset-slate-950" : ""}`}
                style={{ backgroundColor: color }}
              />
              {label}
            </button>
          ))}
        </div>
      </fieldset>
      <div className="text-right text-xs font-semibold text-slate-200/80">
        <p>{heatmap.counts.predictedSegments} {fr ? "segments estimés" : "estimated segments"} · {heatmap.counts.unavailableSegments} {fr ? "indisponibles" : "unavailable"}</p>
        <p>{fr ? "Modèle" : "Model"} : {heatmap.sourceVersions.riskModelVersion} · {fr ? "rafraîchi" : "refreshed"} {heatmap.sourceVersions.pressureRefreshedAt}</p>
        <p className="text-emerald-100/70">{fr ? "Ce n’est pas une mesure de pollution observée." : "This is not a measurement of observed pollution."}</p>
      </div>
    </div>
    <p className="mt-2 text-xs font-semibold text-slate-200/75">
      {fr
        ? "La bordure indique la catégorie sélectionnée ; la couleur indique uniquement l’intensité du risque théorique."
        : "The border marks the selected category; color indicates theoretical risk intensity only."}
    </p>
    <div className="mt-2 flex items-center gap-3 text-xs font-semibold text-slate-200/75" aria-label={fr ? "Légende de l’intensité du risque" : "Risk intensity legend"}>
      <span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-green-600" />0–49</span>
      <span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-amber-500" />50–74</span>
      <span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-red-600" />75–100</span>
    </div>
    </div>
  );
}

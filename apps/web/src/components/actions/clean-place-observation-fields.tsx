"use client";

import { useMemo } from "react";
import dynamic from "next/dynamic";
import type { ActionDrawing } from "@/lib/actions/types";
import { findMatchingGeometry } from "@/lib/geo/geometry-reference";

const ActionDrawingMap = dynamic(
  () => import("@/components/actions/action-drawing-map").then((module) => module.ActionDrawingMap),
  { ssr: false, loading: () => <div className="h-[400px] rounded-xl bg-slate-100" aria-label="Chargement de la carte" /> },
);

export type CleanPlaceGeometryMode = "point" | "declared_area" | "reference_area";

export function CleanPlaceObservationFields({
  label,
  onLabelChange,
  notes,
  onNotesChange,
  observedAt,
  onObservedAtChange,
  geometryMode,
  onGeometryModeChange,
  drawing,
  onDrawingChange,
  location,
  onPointSelected,
}: {
  label: string;
  onLabelChange: (value: string) => void;
  notes: string;
  onNotesChange: (value: string) => void;
  observedAt: string;
  onObservedAtChange: (value: string) => void;
  geometryMode: CleanPlaceGeometryMode;
  onGeometryModeChange: (value: CleanPlaceGeometryMode) => void;
  drawing: ActionDrawing | null;
  onDrawingChange: (value: ActionDrawing | null) => void;
  location: { lat: number; lng: number } | null;
  onPointSelected: (coordinate: [number, number]) => void;
}) {
  const reference = useMemo(() => findMatchingGeometry(label), [label]);
  const referencePolygon = reference?.kind === "polygon" ? reference : null;
  const pointCoordinates: [number, number] | null = location ? [location.lat, location.lng] : null;
  const previewDrawing = geometryMode === "reference_area" ? referencePolygon : geometryMode === "declared_area" ? drawing : null;

  return <section className="space-y-4 rounded-3xl border border-emerald-300/20 bg-emerald-950/30 p-5" aria-label="Détails du lieu propre">
    <h3 className="text-xs font-black uppercase tracking-[0.2em] text-emerald-100">Lieu et observation</h3>
    <label className="block text-sm font-bold text-emerald-50">Rue, parc, jardin ou point de repère
      <input value={label} onChange={(event) => onLabelChange(event.target.value)} maxLength={255} required placeholder="Ex. jardin du quartier, rue…" className="mt-2 min-h-11 w-full rounded-xl border border-emerald-200/20 bg-slate-950 px-3 text-white" />
    </label>
    <label className="block text-sm font-bold text-emerald-50">Date observée <span className="font-normal text-emerald-100/70">(facultative)</span>
      <input type="date" value={observedAt} onChange={(event) => onObservedAtChange(event.target.value)} className="mt-2 min-h-11 w-full rounded-xl border border-emerald-200/20 bg-slate-950 px-3 text-white" />
    </label>
    <label className="block text-sm font-bold text-emerald-50">Précisions <span className="font-normal text-emerald-100/70">(facultatif)</span>
      <textarea value={notes} onChange={(event) => onNotesChange(event.target.value)} maxLength={2000} rows={3} className="mt-2 w-full rounded-xl border border-emerald-200/20 bg-slate-950 px-3 py-2 text-white" />
    </label>
    <div className="grid gap-2 sm:grid-cols-3" role="group" aria-label="Géométrie déclarée">
      <button type="button" aria-pressed={geometryMode === "point"} onClick={() => onGeometryModeChange("point")} className="min-h-11 rounded-xl border border-emerald-200/30 px-3 py-2 text-sm font-bold text-white aria-pressed:bg-emerald-700">Point observé</button>
      <button type="button" aria-pressed={geometryMode === "declared_area"} onClick={() => onGeometryModeChange("declared_area")} className="min-h-11 rounded-xl border border-emerald-200/30 px-3 py-2 text-sm font-bold text-white aria-pressed:bg-emerald-700">Zone déclarée</button>
      <button type="button" aria-pressed={geometryMode === "reference_area"} disabled={!referencePolygon} onClick={() => onGeometryModeChange("reference_area")} className="min-h-11 rounded-xl border border-emerald-200/30 px-3 py-2 text-sm font-bold text-white aria-pressed:bg-emerald-700 disabled:opacity-40">Emprise de référence</button>
    </div>
    {geometryMode === "point" ? <p className="text-sm text-emerald-50/80">Cliquez sur la carte pour choisir le point observé. La position GPS reste disponible.</p> : null}
    {geometryMode === "declared_area" ? <p className="text-sm text-emerald-50/80">Dessinez le contour constaté. Il décrit la zone déclarée, sans affirmer que toute sa surface a été vérifiée.</p> : null}
    {geometryMode === "reference_area" ? <p className="text-sm text-emerald-50/80">Ce contour approximatif vient du libellé et reste une emprise de référence ; il ne prouve pas une observation exhaustive.</p> : null}
    {geometryMode !== "point" && !referencePolygon && geometryMode === "reference_area" ? <p className="text-sm text-amber-200">Aucun contour de référence ne correspond à ce libellé.</p> : null}
    <ActionDrawingMap
      locationCoordinates={geometryMode === "point" ? pointCoordinates : null}
      pointSelectionEnabled={geometryMode === "point"}
      onPointSelected={onPointSelected}
      value={previewDrawing}
      drawingSource={geometryMode === "reference_area" ? "reference" : "manual"}
      onChange={(next) => onDrawingChange(next)}
      readOnly={geometryMode === "reference_area"}
    />
  </section>;
}

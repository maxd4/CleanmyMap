"use client";

import dynamic from "next/dynamic";
import { useCallback, useState } from "react";
import { MapPinOff, Pencil, Trash2, Upload, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useQaPreviewMode } from "./qa-preview-context";
import { useInViewOnce } from "@/components/ui/use-in-view-once";
import { ActionDrawingUndoToast } from "../action-drawing-undo-toast";
import {
  areActionDrawingSnapshotsEqual,
  canRestoreActionDrawingUndo,
  createActionDrawingSnapshot,
  createActionDrawingUndoState,
  type ActionDrawingUndoState,
} from "../action-drawing-undo";
import { formatGeometryPointCount, parseActionLocationCoordinates, type ActionLocationViewModel } from "./action-location.model";
import type { ActionLocationGeometryPanelProps } from "./action-location.types";

const ActionDrawingMap = dynamic(
  () => import("@/components/actions/action-drawing-map").then((mod) => mod.ActionDrawingMap),
  { ssr: false },
);

function SectionTitle({ color, children }: { color: string; children: React.ReactNode }) {
  return <div className="mb-3 flex items-center gap-2"><span className={cn("h-1 w-5 rounded-full", color)} /><h3 className="text-xs font-bold uppercase tracking-[0.18em] text-emerald-950">{children}</h3></div>;
}

type GpxImportProps = Pick<ActionLocationGeometryPanelProps, "form" | "gpxImport" | "gpxError" | "onImportGpx" | "onRemoveGpx" | "onSetGpxIntent"> & { compact?: boolean };

export function ActionLocationGpxImport({ form, gpxImport, gpxError, onImportGpx, onRemoveGpx, onSetGpxIntent, compact = false }: GpxImportProps) {
  if (form.recordType === "clean_place") return null;
  return (
    <div className={cn("rounded-xl border border-violet-200/80 bg-violet-50/55", compact ? "px-3 py-2" : "px-4 py-3")}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><p className="flex items-center gap-2 text-sm font-semibold text-violet-950"><Upload size={16} aria-hidden="true" />Importer un tracé GPX</p><p className="mt-1 text-xs text-violet-900/70">Tracé importé.</p></div>
        <label htmlFor="gpx-import" className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-violet-300 bg-white px-3 py-2 text-xs font-semibold text-violet-900 transition hover:bg-violet-100 focus-within:ring-2 focus-within:ring-violet-500/20">
          <Upload size={14} aria-hidden="true" />Ajouter des fichiers GPX
          <input id="gpx-import" type="file" multiple accept=".gpx,application/gpx+xml" className="sr-only" onChange={(event) => { const files = Array.from(event.currentTarget.files ?? []); event.currentTarget.value = ""; void /* fire-and-forget -- UI event boundary delegates to the existing stateful action. */ onImportGpx(files); }} />
        </label>
      </div>
      {gpxImport ? <div className="mt-3 space-y-3 rounded-lg border border-violet-200 bg-white px-3 py-3 text-xs text-violet-950">
        <div className="flex flex-wrap items-center justify-between gap-3"><span><strong>{gpxImport.files?.length ?? 1} fichier(s) · {gpxImport.segmentCount ?? 1} segment(s)</strong>{` · ${gpxImport.observedDistanceKm.toFixed(2).replace(".", ",")} km · ${gpxImport.pointCount} points`}</span><button type="button" onClick={() => onRemoveGpx()} className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 font-semibold text-rose-700 transition hover:bg-rose-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400/30"><Trash2 size={13} aria-hidden="true" />Tout supprimer</button></div>
        <fieldset className="flex flex-wrap gap-3 border-t border-violet-100 pt-2"><legend className="sr-only">Intention de l’import GPX</legend><label className="inline-flex items-center gap-2"><input type="radio" name="gpx-intent" checked={(gpxImport.intent ?? "planned") === "planned"} onChange={() => onSetGpxIntent("planned")} />Parcours prévu <span className="text-violet-900/55">(aucune contribution)</span></label><label className="inline-flex items-center gap-2"><input type="radio" name="gpx-intent" disabled={gpxImport.files?.some((file) => file.provenance === "planned")} checked={gpxImport.intent === "observed"} onChange={() => onSetGpxIntent("observed")} />Trace de terrain <span className="text-violet-900/55">(soumise à éligibilité)</span></label>{gpxImport.files?.some((file) => file.provenance === "planned") ? <p className="basis-full text-amber-800">Un fichier exporté comme planned reste un parcours prévu ; réimportez une nouvelle trace terrain pour déclarer une observation.</p> : null}</fieldset>
        <p className="rounded-md bg-amber-50 px-2 py-1.5 text-amber-800">GPX local jusqu’à la création.</p>
        {(gpxImport.files ?? []).map((file, fileIndex) => <div key={file.fileId ?? `${file.fileName}:${fileIndex}`} className="rounded-md border border-violet-100 px-2.5 py-2"><div className="flex items-center justify-between gap-2"><strong>{file.fileName}</strong>{file.error ? <span className="text-rose-700">Erreur : {file.error}</span> : null}<button type="button" aria-label={`Supprimer ${file.fileName}`} onClick={() => onRemoveGpx({ kind: "file", fileId: file.fileId, fileIndex })} className="text-rose-700 hover:underline">Supprimer</button></div>{file.segments.map((segment, segmentIndex) => <div key={`${file.fileId ?? fileIndex}:${segment.sourceFingerprint}:${segmentIndex}`} className="mt-1 flex flex-wrap items-center justify-between gap-2 pl-3 text-violet-900/75"><span>Segment {segment.segmentIndex + 1} · {segment.distanceKm.toFixed(2).replace(".", ",")} km · {segment.pointCount} points · {segment.topology === "loop" ? "boucle" : "ouvert"}</span><button type="button" aria-label={`Supprimer le segment ${segment.segmentIndex + 1} de ${file.fileName}`} onClick={() => onRemoveGpx({ kind: "segment", fileId: file.fileId, fileIndex, sourceFingerprint: segment.sourceFingerprint })} className="text-rose-700 hover:underline">Supprimer</button></div>)}</div>)}
      </div> : null}
      {gpxError ? <p role="alert" className="mt-2 text-xs font-medium text-rose-700">{gpxError}</p> : null}
    </div>
  );
}

type MapPanelProps = Pick<ActionLocationGeometryPanelProps, "form" | "setManualDrawing" | "onResetManualDrawing" | "gpxImport"> & { viewModel: ActionLocationViewModel; compact?: boolean };

const statusStyles = {
  success: "border-emerald-200/70 bg-[#ECF8EF] text-emerald-700",
  warning: "border-amber-200 bg-[#FFF8E8] text-amber-700",
  error: "border-rose-200 bg-[#FFF7F8] text-rose-700",
  neutral: "border-emerald-200/70 bg-[#F3FBF6] text-emerald-950",
} as const;

function ActionLocationMapCanvas({
  isMapVisible,
  form,
  setManualDrawing,
  gpxImport,
  viewModel,
  undoState,
  onUndoAvailable,
  onUndo,
  onCloseUndo,
}: Pick<MapPanelProps, "form" | "setManualDrawing" | "gpxImport" | "viewModel"> & {
  isMapVisible: boolean;
  undoState: ActionDrawingUndoState | null;
  onUndoAvailable: (state: ActionDrawingUndoState | null) => void;
  onUndo: () => void;
  onCloseUndo: () => void;
}) {
  const qaPreview = useQaPreviewMode();
  const previewDrawings = gpxImport?.files?.flatMap((file) => file.segments).slice(1).map((segment) => ({
    kind: "polyline" as const,
    coordinates: segment.coordinates,
  })) ?? [];
  const locationCoordinates = parseActionLocationCoordinates(form);
  return <>
      {isMapVisible ? <>
        <ActionDrawingMap drawing={viewModel.displayedDrawing} previewDrawings={previewDrawings} locationCoordinates={locationCoordinates} drawingSource={viewModel.activeGeometry?.source} onDrawingChange={setManualDrawing} onUndoAvailable={onUndoAvailable} readOnly={Boolean(gpxImport) || (viewModel.activeGeometry?.source != null && viewModel.activeGeometry.source !== "manual")} interactiveGestures={!qaPreview} suppressExternalTiles={qaPreview} />
        {!viewModel.hasDrawing ? <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#F3FBF6]/72 backdrop-blur-[2px]"><div className="rounded-2xl border border-emerald-200/70 bg-[#F3FBF6] px-5 py-4 text-center shadow-sm"><Pencil size={20} className="mx-auto mb-2 text-emerald-900" /><p className="text-sm font-semibold text-emerald-950">Aucun repère</p><p className="mt-1 text-xs text-emerald-950">Saisissez une adresse ou utilisez le GPS pour placer le lieu</p></div></div> : null}
        {viewModel.isGpx && viewModel.hasDrawing ? <div className="pointer-events-none absolute left-3 top-3 z-[1000] rounded-lg border border-violet-200 bg-white/95 px-3 py-2 text-xs font-semibold text-violet-900 shadow-sm">Tracé GPX importé</div> : null}
        {viewModel.isTracking && viewModel.hasDrawing ? <div className="pointer-events-none absolute left-3 top-3 z-[1000] rounded-lg border border-emerald-200 bg-white/95 px-3 py-2 text-xs font-semibold text-emerald-900 shadow-sm">Trace GPS observée</div> : null}
      </> : <div className="flex h-full items-center justify-center bg-[#F3FBF6]"><div className="space-y-3 text-center"><div className="mx-auto h-10 w-10 animate-spin rounded-full border-2 border-emerald-500/20 border-t-emerald-500" /><p className="cmm-text-caption font-black uppercase tracking-[0.3em] text-emerald-950">Chargement de la carte...</p></div></div>}
      {undoState ? <ActionDrawingUndoToast state={undoState} onUndo={onUndo} onClose={onCloseUndo} /> : null}
    </>;
}

function ActionLocationStatus({
  viewModel,
  onResetManualDrawing,
  compact = false,
}: Pick<MapPanelProps, "viewModel" | "onResetManualDrawing"> & { compact?: boolean }) {
  const label = viewModel.isGpx
    ? "Tracé GPX importé"
    : viewModel.isTracking
      ? "Trace GPS observée"
      : viewModel.isManual
        ? "Repère manuel"
        : viewModel.hasDrawing
          ? "Aperçu automatique"
          : "Aucun repère";
  return (
    <div className={cn("flex items-center justify-between gap-3 rounded-xl border border-emerald-200/60 bg-[#ECF8EF]", compact ? "px-3 py-2" : "px-4 py-3")}>
      <div className="flex flex-wrap items-center gap-2"><span className={cn("inline-flex items-center rounded-full border px-2.5 py-1 cmm-text-caption font-semibold", statusStyles[viewModel.statusTone])}>{label}</span>{viewModel.hasDrawing ? <span className="text-xs text-emerald-950">{formatGeometryPointCount(viewModel.activeSummary.pointCount)}</span> : null}</div>
      {viewModel.isManual && !viewModel.isGpx && !viewModel.isTracking && onResetManualDrawing ? <button type="button" onClick={onResetManualDrawing} aria-label="Effacer le repère manuel" className="flex items-center gap-1.5 rounded-lg border border-rose-200 bg-[#FFF7F8] px-3 py-1.5 text-xs font-medium text-rose-700 transition-colors hover:bg-[#FFEFF2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400/30"><X size={13} />Effacer</button> : null}
      {!viewModel.hasDrawing ? <span className="text-xs text-emerald-950">Saisissez un lieu, utilisez le GPS ou placez un repère sur la carte</span> : null}
    </div>
  );
}

export function ActionLocationMapPanel({ form, setManualDrawing, onResetManualDrawing, gpxImport, viewModel, compact = false }: MapPanelProps) {
  const isCleanPlaceMode = form.recordType === "clean_place";
  const { ref: mapShellRef, isInView: isMapVisible } = useInViewOnce<HTMLDivElement>({ rootMargin: "260px 0px" });
  const [undoState, setUndoState] = useState<ActionDrawingUndoState | null>(null);
  const currentSnapshot = createActionDrawingSnapshot(
    viewModel.displayedDrawing,
    viewModel.activeGeometry?.source,
  );
  const onUndoAvailable = useCallback((nextState: ActionDrawingUndoState | null) => {
    setUndoState(nextState);
  }, []);
  const onUndo = useCallback(() => {
    if (!undoState || !canRestoreActionDrawingUndo(undoState, currentSnapshot)) {
      setUndoState(null);
      return;
    }
    setManualDrawing(undoState.previous.drawing, undoState.previous.source);
    setUndoState(null);
  }, [currentSnapshot, setManualDrawing, undoState]);
  const onResetManualDrawingWithUndo = useCallback(() => {
    const previous = createActionDrawingSnapshot(
      viewModel.displayedDrawing,
      viewModel.activeGeometry?.source,
    );
    if (!previous || !onResetManualDrawing) {
      setUndoState(null);
      return;
    }
    setUndoState(createActionDrawingUndoState(previous, null, "removed"));
    onResetManualDrawing();
  }, [onResetManualDrawing, viewModel.activeGeometry?.source, viewModel.displayedDrawing]);
  const visibleUndoState = undoState && areActionDrawingSnapshotsEqual(undoState.current, currentSnapshot)
    ? undoState
    : null;
  return (
    <div className={cn("block rounded-2xl border border-emerald-200/70 bg-[#F3FBF6] shadow-[0_18px_36px_-28px_rgba(34,197,94,0.18)]", compact ? "space-y-2 p-3" : "space-y-3 p-5")}>
      <div className="flex items-center justify-between gap-3"><SectionTitle color="bg-slate-700">{isCleanPlaceMode ? "Point géographique" : "Aperçu de localisation"}</SectionTitle><p className="cmm-text-small text-emerald-950">{isCleanPlaceMode ? "Situez le lieu sur la carte" : "Situez le lieu sur la carte ou renseignez une adresse"}</p></div>
      <div ref={mapShellRef} className={cn("relative overflow-hidden rounded-xl border border-emerald-200/70 bg-[#EFFAF3]", compact ? "h-[300px] sm:h-[320px]" : "h-[420px]")}>
        <ActionLocationMapCanvas isMapVisible={isMapVisible} form={form} setManualDrawing={setManualDrawing} gpxImport={gpxImport} viewModel={viewModel} undoState={visibleUndoState} onUndoAvailable={onUndoAvailable} onUndo={onUndo} onCloseUndo={() => setUndoState(null)} />
      </div>
      <ActionLocationStatus viewModel={viewModel} onResetManualDrawing={onResetManualDrawingWithUndo} compact={compact} />
    </div>
  );
}

type AdjustmentProps = Pick<ActionLocationGeometryPanelProps, "form" | "updateField"> & { compact?: boolean };

export function ActionLocationAdjustmentNotes({ form, updateField, compact = false }: AdjustmentProps) {
  return <>
    <div className={cn("rounded-2xl border border-emerald-200/70 bg-[#F3FBF6] shadow-[0_18px_36px_-28px_rgba(34,197,94,0.18)] md:hidden", compact ? "space-y-2 p-3" : "space-y-3 p-5")}><div className="flex items-center gap-2"><MapPinOff size={15} className="text-emerald-900" /><SectionTitle color="bg-emerald-500">Précisions de localisation</SectionTitle></div><p className={cn("text-xs text-emerald-950", compact ? "-mt-1" : "-mt-2")}>Optionnel.</p><textarea rows={compact ? 3 : 5} placeholder="Ex : Départ rue de Rivoli, passage par les quais, retour par le boulevard Saint-Germain…" className={cn("w-full resize-none rounded-xl border border-emerald-200/70 bg-[#F3FBF6] text-sm text-emerald-950 outline-none transition placeholder:text-emerald-900 focus:border-sky-400 focus:ring-2 focus:ring-sky-500/15", compact ? "px-3 py-2" : "px-4 py-3")} value={form.routeAdjustmentMessage} onChange={(event) => updateField("routeAdjustmentMessage", event.target.value)} /></div>
    <div className={cn("hidden rounded-2xl border border-emerald-200/70 bg-[#F3FBF6] shadow-[0_18px_36px_-28px_rgba(34,197,94,0.18)] md:block", compact ? "space-y-2 p-3" : "space-y-3 p-5")}><SectionTitle color="bg-emerald-500">Précisions de localisation</SectionTitle><p className={cn("text-xs text-emerald-950", compact ? "-mt-1" : "-mt-2")}>Optionnel.</p><textarea rows={compact ? 2 : 3} placeholder="Ex : Départ rue de Rivoli, passage par les quais, retour par le boulevard Saint-Germain…" className={cn("w-full resize-none rounded-xl border border-emerald-200/70 bg-[#F3FBF6] text-sm text-emerald-950 outline-none transition placeholder:text-emerald-900 focus:border-sky-400 focus:ring-2 focus:ring-sky-500/15", compact ? "px-3 py-2" : "px-4 py-3")} value={form.routeAdjustmentMessage} onChange={(event) => updateField("routeAdjustmentMessage", event.target.value)} /></div>
  </>;
}

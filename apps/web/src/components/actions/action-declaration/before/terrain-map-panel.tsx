"use client";

import dynamic from "next/dynamic";
import { Info, MapPinned } from "lucide-react";
import { useInViewOnce } from "@/components/ui/use-in-view-once";
import { CmmCard } from "@/components/ui/cmm-card";
import { CmmButton } from "@/components/ui/cmm-button";
import type { FormState } from "../model";
import { hasValidCoordinatePair } from "./planned-action-location-section";

const TerrainMapCanvas = dynamic(
  () => import("./terrain-map-canvas").then((module) => module.TerrainMapCanvas),
  { ssr: false },
);

export function TerrainMapPanel({ form, onEditDefinition, compact = false, active = true }: { form: FormState; onEditDefinition?: () => void; compact?: boolean; active?: boolean }) {
  const { ref, isInView } = useInViewOnce<HTMLDivElement>({ rootMargin: "260px 0px" });
  const hasCoordinates = hasValidCoordinatePair(form.latitude, form.longitude);
  const plannedRoutes = form.plannedRouteGpx?.files?.flatMap((file) => file.segments.map((segment) => segment.coordinates)) ?? [];
  const plannedRoutePoints = plannedRoutes.flat();
  const hasMapLocation = hasCoordinates || plannedRoutePoints.length > 0;
  const coordinate: [number, number] = hasCoordinates ? [Number(form.latitude), Number(form.longitude)] : plannedRoutePoints[0] ?? [0, 0];

  return (
    <CmmCard tone="emerald" variant="outlined" size="lg" className="space-y-3" data-testid="terrain-map-panel">
      <div className="flex items-center justify-between gap-3">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700"><MapPinned size={16} aria-hidden="true" /></span>
        <div className="min-w-0 flex-1">
          <h3 className="text-base font-black text-emerald-950">{compact ? "Aperçu du parcours prévu" : form.departureLocationLabel.trim() || form.locationLabel.trim() || form.communeZoneLabel.trim() || "Lieu à préciser"}</h3>
        </div>
        {onEditDefinition ? <CmmButton type="button" tone="tertiary" variant="pill" size="sm" onClick={onEditDefinition}>Modifier</CmmButton> : null}
      </div>
      <div ref={ref} role="region" aria-label="Carte du secteur d’intervention" className={`relative overflow-hidden rounded-2xl border border-emerald-200/70 bg-emerald-50/70 ${compact ? "h-28 sm:h-32" : "h-64 sm:h-80 lg:h-[min(65vh,42rem)]"}`}>
        {hasMapLocation && isInView ? <TerrainMapCanvas coordinate={coordinate} label={hasCoordinates ? "Point de rendez-vous confirmé" : "Parcours GPX prévu"} plannedRoutes={plannedRoutes} visible={active} /> : (
          <div className="flex h-full items-center justify-center p-6 text-center">
            <div className="max-w-sm space-y-2 text-emerald-950">
              <Info size={24} className="mx-auto text-amber-600" aria-hidden="true" />
              <p className="font-bold">Emplacement à confirmer</p>
              {onEditDefinition ? <CmmButton type="button" tone="primary" variant="pill" size="sm" onClick={onEditDefinition}>Modifier le lieu</CmmButton> : null}
            </div>
          </div>
        )}
      </div>
      <p role="status" className="sr-only">{hasCoordinates ? "Coordonnées confirmées." : plannedRoutePoints.length ? "Parcours GPX prévu · aucune géométrie observée." : "Adresse sans coordonnées."}</p>
    </CmmCard>
  );
}

"use client";

import {
  AlertTriangle,
  ShieldCheck,
  ClipboardCheck,
  Loader2,
  Trash2,
  Route,
  CalendarDays,
  Building2,
  MapPin,
  Users,
  Cigarette,
  Info,
  CheckCircle2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { CmmButton } from "@/components/ui/cmm-button";
import type { CreateActionPayload } from "@/lib/actions/types";
import type { ActionDataQualityResult } from "../utils/action-declaration-form.quality";
import { getOrganizerTypeLabel } from "@/lib/actions/organizer-type";
import { summarizeActionDrawingValidation } from "../action-drawing-validation";
import { formatGeometryPointCount } from "../../map/layers/actions-map-geometry-render";
import { formatBusinessDurationMinutes } from "@/lib/actions/time-contract";

interface ActionStepReviewProps {
  payload: CreateActionPayload;
  dataQuality: ActionDataQualityResult;
  isSubmitting: boolean;
  onSubmit: () => void;
  showSubmitButton?: boolean;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmtKg(v: number | undefined | null): string {
  if (v == null || !Number.isFinite(v)) return "Non renseigné";
  return `${v < 1 ? v.toFixed(2) : v.toFixed(1)} kg`.replace(".", ",");
}

function fmtDate(iso: string): string {
  if (!iso) return "Non renseignée";
  try {
    return new Intl.DateTimeFormat("fr-FR", { dateStyle: "long" }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function fmtAssociation(name: string | undefined): string {
  if (!name || name.trim() === "" || name === "Entreprise -") return "Non renseignée";
  return name;
}

function fmtLocation(label: string | undefined): string {
  return label?.trim() || "Non renseigné";
}

function fmtDeclaredActivitySource(source: string | undefined): string {
  switch (source) {
    case "user_declared": return "Déclarée par l’utilisateur";
    case "coros_declared": return "Déclarée depuis COROS";
    case "strava_declared": return "Déclarée depuis Strava";
    default: return "Provenance inconnue";
  }
}

function fmtMeters(value: number | null | undefined, maximumFractionDigits: number): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "Non renseignée";
  return `${new Intl.NumberFormat("fr-FR", { maximumFractionDigits }).format(value)} m`;
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function SectionTitle({ color, children }: { color: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2 mb-4">
      <span className={cn("h-1 w-5 rounded-full", color)} />
      <h4 className="text-xs font-bold text-slate-500 uppercase tracking-[0.18em]">{children}</h4>
    </div>
  );
}

function DataRow({
  icon: Icon,
  label,
  value,
  valueClass,
}: {
  icon: React.ElementType;
  label: string;
  value: string;
  valueClass?: string;
}) {
  const isEmpty = value === "Non renseigné" || value === "Non renseignée";
  return (
    <div className="flex items-center justify-between gap-3 py-2.5 border-b border-slate-100 last:border-0">
      <div className="flex items-center gap-2 text-slate-500 shrink-0">
        <Icon size={13} />
        <span className="text-xs font-medium">{label}</span>
      </div>
      <span className={cn(
        "text-sm font-semibold text-right truncate max-w-[55%]",
        isEmpty ? "text-slate-600 italic" : (valueClass ?? "text-slate-900")
      )}>
        {value}
      </span>
    </div>
  );
}

function ReviewWarnings({ warnings }: { warnings: string[] }) {
  if (warnings.length === 0) return null;
  return (
    <section className="rounded-2xl border border-amber-200 bg-amber-50 p-5 shadow-sm space-y-3">
      <div className="flex items-center gap-2"><AlertTriangle size={15} className="text-amber-600 shrink-0" /><h4 className="text-xs font-bold text-amber-800 uppercase tracking-wide">Points d&apos;attention ({warnings.length})</h4></div>
      <ul className="space-y-2">{warnings.map((warning, i) => <li key={i} className="flex items-start gap-2.5 rounded-xl border border-amber-100 bg-white px-3 py-2.5"><span className="mt-0.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" /><p className="cmm-text-small text-slate-700 leading-5">{warning}</p></li>)}</ul>
      <p className="cmm-text-caption text-amber-700">Avertissements non bloquants.</p>
    </section>
  );
}

function ReviewSubmit({ showSubmitButton, isSubmitting, onSubmit }: Pick<ActionStepReviewProps, "showSubmitButton" | "isSubmitting" | "onSubmit">) {
  if (!showSubmitButton) return null;
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
      <div className="flex items-start gap-3"><div className="h-8 w-8 shrink-0 rounded-xl bg-emerald-100 flex items-center justify-center"><ShieldCheck size={15} className="text-emerald-600" /></div><div><p className="text-sm font-semibold text-slate-900">Dernière vérification</p><p className="text-xs text-slate-600 mt-0.5">Confirmation avant envoi.</p></div></div>
      <CmmButton tone="primary" variant="default" size="md" className="w-full h-11 rounded-xl font-semibold text-sm flex items-center justify-center gap-2" onClick={onSubmit} disabled={isSubmitting}>{isSubmitting ? <><Loader2 size={16} className="animate-spin" />Envoi en cours…</> : <><ClipboardCheck size={16} />Vérifier avant envoi</>}</CmmButton>
    </section>
  );
}

function getReviewReadyMessage(isCleanPlaceMode: boolean, hasWarnings: boolean) {
  if (hasWarnings) return "Déclaration transmissible — certains éléments peuvent être améliorés.";
  return isCleanPlaceMode
    ? "Aucun point d’attention supplémentaire détecté pour ce lieu."
    : "Aucun point d’attention supplémentaire détecté dans ce formulaire.";
}

function ReviewHarvestSummary({ payload, isCleanPlaceMode }: Pick<ActionStepReviewProps, "payload"> & { isCleanPlaceMode: boolean }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <SectionTitle color="bg-emerald-500">La récolte</SectionTitle>
      {isCleanPlaceMode ? <>
        <DataRow icon={MapPin} label="Type" value="Lieu propre" />
        <DataRow icon={MapPin} label="Lieu" value={fmtLocation(payload.locationLabel)} />
        <DataRow icon={ClipboardCheck} label="Photos" value={String(payload.photos?.length ?? 0) + " photo(s)"} />
      </> : <>
        <DataRow icon={Trash2} label="Déchets" value={fmtKg(payload.wasteKg)} valueClass="text-emerald-700 font-bold" />
        <DataRow icon={Cigarette} label="Masse de mégots" value={fmtKg(payload.cigaretteButtsKg)} valueClass="text-amber-700" />
        <DataRow icon={Cigarette} label="Nombre de mégots" value={payload.cigaretteButtsCount == null ? "Non renseigné" : String(payload.cigaretteButtsCount)} valueClass="text-amber-700" />
        <DataRow icon={Users} label="Participants présents" value={payload.volunteersCount == null ? "Non renseigné" : String(payload.volunteersCount) + " personne" + (payload.volunteersCount > 1 ? "s" : "")} />
        <DataRow icon={Users} label="Personnes ayant ramassé" value={payload.collectorsCount == null ? "Non renseigné" : String(payload.collectorsCount) + " personne" + (payload.collectorsCount > 1 ? "s" : "")} />
      </>}
    </section>
  );
}

function ReviewLocationSummary({ payload, drawingSummary }: Pick<ActionStepReviewProps, "payload"> & { drawingSummary: ReturnType<typeof summarizeActionDrawingValidation> }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <SectionTitle color="bg-sky-500">La localisation</SectionTitle>
      {payload.manualDrawing ? <>
        <DataRow icon={Route} label="Type" value={payload.manualDrawing.kind === "polygon" ? "Zone libre" : "Repère ajusté"} />
        <DataRow icon={MapPin} label="Points" value={formatGeometryPointCount(drawingSummary.pointCount)} />
        <DataRow icon={CheckCircle2} label="Statut" value="Localisation validée" valueClass="text-emerald-700" />
      </> : payload.departureLocationLabel ? <>
        <DataRow icon={MapPin} label="Lieu" value={fmtLocation(payload.departureLocationLabel)} />
        <DataRow icon={Route} label="Complément" value={fmtLocation(payload.arrivalLocationLabel)} />
        <DataRow icon={Info} label="Précision" value="Aperçu automatique" valueClass="text-amber-600" />
      </> : (
        <div className="rounded-xl border border-amber-100 bg-amber-50 px-4 py-3 space-y-1">
          <p className="text-xs font-semibold text-amber-800">Aucune localisation détaillée</p>
          <p className="text-xs text-amber-700">Ajoutez des précisions dans Localisation.</p>
        </div>
      )}
    </section>
  );
}

function ReviewActivitySummary({ payload }: Pick<ActionStepReviewProps, "payload">) {
  const preparation = payload.preparationData;
  const observedDistanceKm = preparation?.routeObservedDistanceKm;
  const hasDeclaredSummary = preparation?.durationMinutesDeclared === true ||
    preparation?.declaredTotalDistanceMeters != null ||
    preparation?.declaredStepCount != null;
  const hasObservedDistance = typeof observedDistanceKm === "number" && Number.isFinite(observedDistanceKm);
  if (!hasDeclaredSummary && !hasObservedDistance) return null;

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <SectionTitle color="bg-teal-500">Résumé de séance et trace</SectionTitle>
      {preparation?.durationMinutesDeclared === true ? (
        <DataRow icon={Info} label="Durée totale de collecte déclarée" value={formatBusinessDurationMinutes(payload.durationMinutes)} />
      ) : null}
      {hasObservedDistance ? (
        <DataRow icon={Route} label="Distance de la trace GPX/GPS" value={fmtMeters(observedDistanceKm * 1000, 0)} />
      ) : null}
      {preparation?.declaredTotalDistanceMeters != null ? (
        <DataRow icon={Route} label="Distance totale déclarée" value={fmtMeters(preparation.declaredTotalDistanceMeters, 2)} />
      ) : null}
      {preparation?.declaredStepCount != null ? (
        <DataRow icon={Info} label="Pas déclarés" value={new Intl.NumberFormat("fr-FR").format(preparation.declaredStepCount)} />
      ) : null}
      {hasDeclaredSummary ? (
        <DataRow icon={Info} label="Provenance déclarée" value={fmtDeclaredActivitySource(preparation?.declaredActivitySummarySource)} />
      ) : null}
    </section>
  );
}

function ReviewContextSummary({ payload }: Pick<ActionStepReviewProps, "payload">) {
  const primaryOrganizer = payload.organizerName?.trim() || "Non renseigné";
  const coOrganizers = payload.organizerAccounts?.length ? payload.organizerAccounts.join(", ") : "Non renseigné";
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <SectionTitle color="bg-violet-500">Le contexte</SectionTitle>
      <DataRow icon={CalendarDays} label="Date" value={fmtDate(payload.actionDate)} />
      <DataRow icon={Building2} label="Structure" value={fmtAssociation(payload.associationName)} valueClass="text-violet-700" />
      <DataRow icon={Building2} label="Type de structure" value={getOrganizerTypeLabel(payload.organizerType)} valueClass="text-violet-700" />
      {payload.recordType === "action" ? <>
        <DataRow icon={Users} label="Organisateur principal" value={primaryOrganizer} valueClass="text-violet-700" />
        <DataRow icon={Users} label="Coorganisateurs" value={coOrganizers} valueClass="text-violet-700" />
      </> : null}
      <DataRow icon={MapPin} label="Lieu" value={fmtLocation(payload.locationLabel)} />
    </section>
  );
}

// ─── Main ─────────────────────────────────────────────────────────────────────

export function ActionStepReview({ payload, dataQuality, isSubmitting, onSubmit, showSubmitButton = true }: ActionStepReviewProps) {
  const isCleanPlaceMode = payload.recordType === "clean_place" || payload.recordType === "spot";
  const drawingSummary = summarizeActionDrawingValidation(payload.manualDrawing ?? null);
  const readyMessage = getReviewReadyMessage(isCleanPlaceMode, dataQuality.warnings.length > 0);

  return (
    <div className="space-y-4 animate-in fade-in slide-in-from-bottom-2 duration-500">
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <SectionTitle color="bg-emerald-500">Aide à la relecture</SectionTitle>
        <p className="mt-4 text-sm font-medium leading-snug text-slate-700">{readyMessage}</p>
      </section>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <ReviewHarvestSummary payload={payload} isCleanPlaceMode={isCleanPlaceMode} />
        <ReviewActivitySummary payload={payload} />
        <ReviewLocationSummary payload={payload} drawingSummary={drawingSummary} />
        <ReviewContextSummary payload={payload} />
      </div>
      <ReviewWarnings warnings={dataQuality.warnings} />
      <ReviewSubmit showSubmitButton={showSubmitButton} isSubmitting={isSubmitting} onSubmit={onSubmit} />
    </div>
  );
}

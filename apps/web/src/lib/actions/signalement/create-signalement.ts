import type { SupabaseClient } from "@supabase/supabase-js";
import { revalidateTag } from "next/cache";
import { invalidatePublicSurfaceSnapshotsByRoute } from "@/lib/public-surface-snapshots";
import { trackServerEvent } from "@/lib/analytics.server";
import { trackSpotCreated } from "@/lib/gamification/progression";
import { logFailure } from "@/lib/logging/failure-log";
import type { WasteCategorySlug } from "@/lib/waste";
import type { ActionDrawing } from "@/lib/actions/types";
import { findMatchingGeometry } from "@/lib/geo/geometry-reference";
import { normalizeActionDrawing } from "@/lib/actions/geometry/geometry-core";
import { GEOMETRY_CONFIDENCE } from "@/lib/actions/geometry/geometry-core";
import {
  appendWasteCategoriesToNotes,
  stripWasteCategoryMarkersFromNotes,
} from "@/lib/waste";

type SignalementType = "clean_place" | "spot";

export type CreateSignalementParams = {
  userId: string;
  type: SignalementType;
  label: string;
  latitude?: number | null;
  longitude?: number | null;
  notes?: string;
  wasteCategories?: readonly WasteCategorySlug[];
  observedAt?: string | null;
  geometry?: { kind: "polygon"; coordinates: [number, number][] } | { kind: "reference" };
  creationRequestId?: string;
  actorName: string;
  consentGranted: boolean;
};

export class SignalementCreationValidationError extends Error {
  constructor(public readonly fieldErrors: Record<string, string[]>) {
    super("Signalement validation failed.");
    this.name = "SignalementCreationValidationError";
  }
}

export type CreatedSignalement = {
  id: string;
  created_at: string;
  created_by_clerk_id: string;
  user_id?: string | null;
  label: string;
  spot_type: SignalementType;
  latitude: number | null;
  longitude: number | null;
  status: "new" | "validated" | "cleaned";
  notes: string | null;
  observed_at?: string | null;
  derived_geometry_kind?: "point" | "polygon" | null;
  derived_geometry_geojson?: string | null;
  geometry_confidence?: number | null;
  geometry_source?: "manual" | "reference" | null;
};

const SIGNALEMENT_SELECT =
  "id, created_at, created_by_clerk_id, user_id, label, spot_type, latitude, longitude, status, notes, observed_at, derived_geometry_kind, derived_geometry_geojson, geometry_confidence, geometry_source";

function resolveCleanPlaceDrawing(
  label: string,
  latitude: number | null | undefined,
  longitude: number | null | undefined,
  geometry: CreateSignalementParams["geometry"],
): { drawing: ActionDrawing | { kind: "point"; coordinates: [number, number][] }; source: "manual" | "reference" } | null {
  if (geometry?.kind === "reference") {
    const drawing = findMatchingGeometry(label);
    if (!drawing || drawing.kind !== "polygon") {
      throw new SignalementCreationValidationError({ geometry: ["Aucun contour de référence n'est disponible pour ce libellé."] });
    }
    return { drawing: normalizeActionDrawing(drawing) ?? drawing, source: "reference" };
  }
  if (geometry?.kind === "polygon") {
    const drawing = normalizeActionDrawing(geometry);
    if (!drawing || drawing.kind !== "polygon") {
      throw new SignalementCreationValidationError({ geometry: ["Le contour de zone doit contenir au moins trois coordonnées valides."] });
    }
    const distinct = new Set(drawing.coordinates.map(([lat, lng]) => `${lat},${lng}`));
    if (distinct.size < 3) throw new SignalementCreationValidationError({ geometry: ["Le contour de zone doit contenir trois points distincts."] });
    return { drawing, source: "manual" };
  }
  if (typeof latitude === "number" && typeof longitude === "number") {
    return { drawing: { kind: "point", coordinates: [[latitude, longitude]] }, source: "manual" };
  }
  return null;
}

function toGeometryGeoJson(drawing: ActionDrawing | { kind: "point"; coordinates: [number, number][] }): string {
  if (drawing.kind === "point") {
    const [latitude, longitude] = drawing.coordinates[0]!;
    return JSON.stringify({ type: "Point", coordinates: [longitude, latitude] });
  }
  return JSON.stringify({
    type: "Polygon",
    coordinates: [(() => {
      const ring = drawing.coordinates.map(([latitude, longitude]) => [longitude, latitude]);
      const first = ring[0];
      const last = ring.at(-1);
      if (first && last && (first[0] !== last[0] || first[1] !== last[1])) ring.push(first);
      return ring;
    })()],
  });
}

function validateCreationParams(
  params: CreateSignalementParams,
  cleanPlaceDrawing: ReturnType<typeof resolveCleanPlaceDrawing>,
): void {
  const fieldErrors: Record<string, string[]> = {};
  if (params.type === "clean_place" && !cleanPlaceDrawing) {
    fieldErrors.geometry = ["Indiquez un point observé ou un contour de zone."];
  }
  if (params.type === "spot" && (typeof params.latitude !== "number" || !Number.isFinite(params.latitude))) {
    fieldErrors.latitude = ["La localisation du signalement est requise."];
  }
  if (params.type === "spot" && (typeof params.longitude !== "number" || !Number.isFinite(params.longitude))) {
    fieldErrors.longitude = ["La localisation du signalement est requise."];
  }
  if (Object.keys(fieldErrors).length > 0) throw new SignalementCreationValidationError(fieldErrors);
}

function composeSignalementNotes(params: CreateSignalementParams): string {
  const normalizedNotes = params.type === "clean_place"
    ? stripWasteCategoryMarkersFromNotes(params.notes)
    : params.wasteCategories
      ? appendWasteCategoriesToNotes(stripWasteCategoryMarkersFromNotes(params.notes), params.wasteCategories)
      : params.notes?.trim();
  return normalizedNotes ? `[spot-by:${params.actorName}] ${normalizedNotes}` : `[spot-by:${params.actorName}]`;
}

function buildSignalementRow(
  params: CreateSignalementParams,
  label: string,
  notes: string,
  cleanPlaceDrawing: ReturnType<typeof resolveCleanPlaceDrawing>,
) {
  return {
    created_by_clerk_id: params.userId,
    user_id: params.userId,
    label,
    spot_type: params.type,
    latitude: params.latitude ?? null,
    longitude: params.longitude ?? null,
    status: "new",
    notes,
    ...(params.type === "clean_place" ? {
      observed_at: params.observedAt ?? null,
      derived_geometry_kind: cleanPlaceDrawing?.drawing.kind ?? null,
      derived_geometry_geojson: cleanPlaceDrawing ? toGeometryGeoJson(cleanPlaceDrawing.drawing) : null,
      geometry_confidence: cleanPlaceDrawing?.source === "reference"
        ? GEOMETRY_CONFIDENCE.REFERENCE_GEOMETRY
        : cleanPlaceDrawing ? GEOMETRY_CONFIDENCE.MANUAL_DRAWING : null,
      geometry_source: cleanPlaceDrawing?.source ?? null,
      creation_request_id: params.creationRequestId ?? null,
    } : {}),
  };
}

async function insertCanonicalSignalement(
  supabase: SupabaseClient,
  params: CreateSignalementParams,
  row: ReturnType<typeof buildSignalementRow>,
): Promise<{ signalement: CreatedSignalement; created: boolean }> {
  const inserted = await supabase.from("trash_spotter_spots").insert(row).select(SIGNALEMENT_SELECT).single();
  if (!inserted.error) return { signalement: inserted.data as CreatedSignalement, created: true };
  if (params.type === "clean_place" && params.creationRequestId && inserted.error.code === "23505") {
    const retry = await supabase.from("trash_spotter_spots")
      .select(SIGNALEMENT_SELECT)
      .eq("created_by_clerk_id", params.userId)
      .eq("creation_request_id", params.creationRequestId)
      .maybeSingle();
    if (!retry.error && retry.data) return { signalement: retry.data as CreatedSignalement, created: false };
  }
  throw inserted.error;
}

/**
 * Création métier canonique d'un signalement.
 *
 * Les routes HTTP ne doivent pas connaître la table de persistance : toute
 * nouvelle création de spot ou de clean place passe par cette capacité afin
 * de rester visible dans les flux unifiés et dans la progression utilisateur.
 */
export async function createSignalement(
  supabase: SupabaseClient,
  params: CreateSignalementParams,
): Promise<CreatedSignalement> {
  const label = params.label.trim();
  const cleanPlaceDrawing = params.type === "clean_place"
    ? resolveCleanPlaceDrawing(label, params.latitude, params.longitude, params.geometry)
    : null;
  validateCreationParams(params, cleanPlaceDrawing);
  const { signalement, created } = await insertCanonicalSignalement(
    supabase,
    params,
    buildSignalementRow(params, label, composeSignalementNotes(params), cleanPlaceDrawing),
  );
  if (!created) return signalement;
  revalidateTag("spots-map", "max");

  try {
    await invalidatePublicSurfaceSnapshotsByRoute(["api/actions", "api/actions/map"]);
  } catch (snapshotError) {
    logFailure(
      "Actions/CreateSignalement",
      "Public action snapshots invalidation failed",
      snapshotError,
      { signalementId: signalement.id },
    );
  }

  try {
    await trackSpotCreated(supabase, {
      userId: params.userId,
      spotId: String(signalement.id),
    });
  } catch (progressionError) {
    logFailure(
      "Actions/CreateSignalement",
      "Progression tracking failed",
      progressionError,
      { signalementId: signalement.id, userId: params.userId },
    );
  }

  if (params.consentGranted) {
    await trackServerEvent(
      params.userId,
      "spot_created",
      {
        waste_type: signalement.spot_type,
        has_spot_label: Boolean(signalement.label),
      },
      { consentGranted: true },
    );
  }

  return signalement;
}

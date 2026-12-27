import { NextResponse } from"next/server";
import { z } from"zod";
import { getSupabaseServerClient } from"@/lib/supabase/server";
import {
 getCurrentUserIdentity,
 pickTraceableActorName,
} from"@/lib/authz";
import { hasAnalyticsConsentCookie } from "@/lib/analytics-consent";
import { unauthorizedJsonResponse } from"@/lib/http/auth-responses";
import {
 handleApiError,
 parseJsonBodyWithValidation,
 validationErrorResponse,
} from"@/lib/http/api-errors";
import { createSignalement } from "@/lib/actions/signalement/create-signalement";
import { parsePositiveInteger } from "@/lib/http/query-params";
import { enforceServerRateLimit } from "@/lib/rate-limit/server";
import { requireActionRequestAccess } from "@/lib/auth/action-request-access";
import { wasteCategorySlugSchema } from "@/lib/validation/action-measurements";

export const runtime ="nodejs";
const PUBLIC_SPOT_STATUSES = ["validated", "cleaned"] as const;
type PublicSpotStatus = (typeof PUBLIC_SPOT_STATUSES)[number];

type PublicSpotRow = {
 created_at: string;
 observed_at: string | null;
 label: string;
 spot_type: string | null;
 latitude: number | null;
 longitude: number | null;
 derived_geometry_kind: "point" | "polygon" | null;
 derived_geometry_geojson: string | null;
 geometry_confidence: number | null;
 geometry_source: "manual" | "reference" | null;
 status: string | null;
};

const createSpotSchema = z.object({
  type: z.enum(["clean_place","spot"]).default("spot"),
  label: z.string().trim().min(2).max(255),
  latitude: z.number().finite().min(-90).max(90).optional(),
  longitude: z.number().finite().min(-180).max(180).optional(),
  notes: z.string().trim().max(2000).optional(),
 wasteCategories: z.array(wasteCategorySlugSchema).max(20).optional(),
  observedAt: z.string().date().optional(),
  geometry: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("polygon"), coordinates: z.array(z.tuple([
      z.number().finite().min(-90).max(90),
      z.number().finite().min(-180).max(180),
    ])).min(3).max(400) }).strict(),
    z.object({ kind: z.literal("reference") }).strict(),
  ]).optional(),
}).strict().superRefine((value, context) => {
  if (value.type === "spot") {
    if (value.latitude === undefined) context.addIssue({ code: z.ZodIssueCode.custom, path: ["latitude"], message: "La latitude est requise." });
    if (value.longitude === undefined) context.addIssue({ code: z.ZodIssueCode.custom, path: ["longitude"], message: "La longitude est requise." });
    if (value.observedAt || value.geometry) context.addIssue({ code: z.ZodIssueCode.custom, path: ["type"], message: "Ces champs sont réservés aux lieux propres." });
  } else if ((value.latitude === undefined) !== (value.longitude === undefined)) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["latitude"], message: "Le point observé doit contenir latitude et longitude." });
  } else if (value.geometry?.kind === "polygon" || value.geometry?.kind === "reference") {
    if (value.latitude !== undefined || value.longitude !== undefined) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ["geometry"], message: "Un contour de zone ne peut pas être combiné avec un point observé." });
    }
  } else if (value.latitude === undefined || value.longitude === undefined) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["geometry"], message: "Indiquez un point observé ou un contour de zone." });
  }
});

function parseStatusParam(rawValues: string[]):
 | { status: PublicSpotStatus | null }
 | { error: string } {
 if (rawValues.length === 0) {
  return { status: null };
 }
 if (rawValues.length !== 1) {
  return { error: "Un seul statut de signalement peut être demandé." };
 }

 const raw = rawValues[0];
 if (PUBLIC_SPOT_STATUSES.includes(raw as PublicSpotStatus)) {
  return { status: raw as PublicSpotStatus };
 }
 if (raw === "new") {
  return { error: "Le statut new est réservé au suivi propriétaire." };
 }
 return { error: "Le statut de signalement demandé est invalide." };
}

function isPublicSpotRow(
 row: PublicSpotRow,
): row is PublicSpotRow & { status: PublicSpotStatus } {
 return typeof row.status === "string" && PUBLIC_SPOT_STATUSES.includes(row.status as PublicSpotStatus);
}

function toPublicSpotDto(row: PublicSpotRow & { status: PublicSpotStatus }) {
 return {
  created_at: row.created_at,
  observed_at: row.observed_at,
  label: row.label,
  spot_type: row.spot_type,
  latitude: row.latitude,
  longitude: row.longitude,
  geometry_kind: row.derived_geometry_kind,
  geometry_geojson: row.derived_geometry_geojson,
  geometry_confidence: row.geometry_confidence,
  geometry_source: row.geometry_source,
  status: row.status,
 };
}

async function loadPublicSpots(limit: number, status: PublicSpotStatus | null) {
 const supabase = getSupabaseServerClient(true);
 let query = supabase
  .from("trash_spotter_spots")
  .select("created_at, observed_at, label, spot_type, latitude, longitude, derived_geometry_kind, derived_geometry_geojson, geometry_confidence, geometry_source, status")
  .order("created_at", { ascending: false })
  .limit(limit);

 if (status) {
  query = query.eq("status", status);
 } else {
  query = query.in("status", [...PUBLIC_SPOT_STATUSES]);
 }

 const result = await query;
 if (result.error) {
  throw result.error;
 }

 return ((result.data ?? []) as PublicSpotRow[])
  .filter(isPublicSpotRow)
  .filter((row) => status === null || row.status === status)
  .map(toPublicSpotDto);
}

export async function GET(request: Request) {
 const access = await requireActionRequestAccess(request);
 if (!access.ok) {
 return unauthorizedJsonResponse();
 }

 const url = new URL(request.url);
 const limit = parsePositiveInteger(
 url.searchParams.get("limit"),
 1,
 300,
 120,
 );
  const parsedStatus = parseStatusParam(url.searchParams.getAll("status"));
  if ("error" in parsedStatus) {
   return validationErrorResponse({ status: [parsedStatus.error] });
  }

  try {
 const items = await loadPublicSpots(limit, parsedStatus.status);
 return NextResponse.json({
 status:"ok",
 count: items.length,
 items,
 }, { headers: {
  // Cache/no-store justification: authenticated spot projections are
  // user-scoped and must not be reused by a shared cache.
  "Cache-Control": "private, no-store",
 } });
 } catch (error) {
 return handleApiError(error,"api/spots");
 }
}

export async function POST(request: Request) {
 const rateLimitResponse = await enforceServerRateLimit(request, { limit: 10, window: 300 });
 if (rateLimitResponse) {
  return rateLimitResponse;
 }

 const access = await requireActionRequestAccess(request);
 if (!access.ok) {
 return unauthorizedJsonResponse();
 }
 const { userId } = access;

 const parsed = await parseJsonBodyWithValidation(request, createSpotSchema);
 if (!parsed.ok) return parsed.response;
 const idempotencyKey = request.headers.get("Idempotency-Key")?.trim() || undefined;
 if (idempotencyKey && (idempotencyKey.length < 16 || idempotencyKey.length > 160)) {
  return validationErrorResponse({ idempotencyKey: ["La clé de reprise doit contenir entre 16 et 160 caractères."] });
 }

 try {
 const supabase = getSupabaseServerClient(true);
 const identity = await getCurrentUserIdentity({ userId });
 const actorName = pickTraceableActorName(identity, undefined) ?? userId;
 const inserted = await createSignalement(supabase, {
   userId,
   type: parsed.data.type,
   label: parsed.data.label,
   latitude: parsed.data.latitude,
   longitude: parsed.data.longitude,
   notes: parsed.data.notes,
   wasteCategories: parsed.data.wasteCategories,
   observedAt: parsed.data.observedAt,
   geometry: parsed.data.geometry,
   creationRequestId: parsed.data.type === "clean_place" ? idempotencyKey : undefined,
   actorName,
   consentGranted: hasAnalyticsConsentCookie(request.headers.get("cookie")),
 });

return NextResponse.json(
 { status:"created", source:"trash_spotter_spots", item: inserted },
 { status: 201 },
);
 } catch (error) {
 return handleApiError(error,"POST /api/spots");
 }
}

import { NextResponse } from"next/server";
import {
 ASSOCIATION_SELECTION_OPTIONS,
 normalizeAssociationSelectionForPrefill,
} from"@/lib/actions/association-options";
import { isOrganizerType, type OrganizerType } from "@/lib/actions/organizer-type";
import { extractActionMetadataFromNotes } from"@/lib/actions/metadata";
import {
 getCurrentUserIdentity,
 requireAuthenticatedAccess,
} from"@/lib/authz";
import { fetchRecentActionsByUser } from"@/lib/actions/store";
import { getSupabaseServerClient } from"@/lib/supabase/server";
import { unauthorizedJsonResponse } from"@/lib/http/auth-responses";
import { handleApiError } from"@/lib/http/api-errors";

export const runtime ="nodejs";
const ACTIONS_PREFILL_CACHE_HEADERS = {
 "Cache-Control": "private, max-age=30, stale-while-revalidate=120",
};

function median(values: number[], fallback: number): number {
 if (values.length === 0) {
 return fallback;
 }
 const sorted = [...values].sort((a, b) => a - b);
 const mid = Math.floor(sorted.length / 2);
 if (sorted.length % 2 === 0) {
 const left = sorted[mid - 1];
 const right = sorted[mid];
 return left !== undefined && right !== undefined
 ? Math.round((left + right) / 2)
 : fallback;
 }
  const value = sorted[mid];
  return value !== undefined ? Math.round(value) : fallback;
}

function pickMostFrequentLabel(counts: Map<string, number>): string | null {
 let topLabel: string | null = null;
 let topCount = -1;

 for (const [label, count] of counts.entries()) {
  if (
   count > topCount ||
   (count === topCount &&
    topLabel !== null &&
    label.localeCompare(topLabel, "fr") < 0)
  ) {
   topLabel = label;
   topCount = count;
  }
 }

 return topLabel;
}

type RecentPrefillAction = Awaited<ReturnType<typeof fetchRecentActionsByUser>>[number];

function collectRecentActionSignals(recent: RecentPrefillAction[]) {
 const locationCounts = new Map<string, number>();
 const associationCounts = new Map<string, number>();
 const organizerTypeCounts = new Map<OrganizerType, number>();
 const volunteersSamples: number[] = [];
 const durationSamples: number[] = [];

 for (const item of recent) {
  const location = item.location_label?.trim();
  if (location) locationCounts.set(location, (locationCounts.get(location) ?? 0) + 1);

  const associationName = extractActionMetadataFromNotes(item.notes).associationName;
  const normalizedAssociation = associationName
   ? normalizeAssociationSelectionForPrefill(associationName)
   : null;
  if (normalizedAssociation) {
   associationCounts.set(normalizedAssociation, (associationCounts.get(normalizedAssociation) ?? 0) + 1);
  }

  if (isOrganizerType(item.organizer_type)) {
   organizerTypeCounts.set(item.organizer_type, (organizerTypeCounts.get(item.organizer_type) ?? 0) + 1);
  }
  if (typeof item.volunteers_count === "number" && Number.isFinite(item.volunteers_count) && item.volunteers_count > 0) {
   volunteersSamples.push(item.volunteers_count);
  }
  if (typeof item.duration_minutes === "number" && Number.isFinite(item.duration_minutes) && item.duration_minutes >= 0) {
   durationSamples.push(item.duration_minutes);
  }
 }

 return { locationCounts, associationCounts, organizerTypeCounts, volunteersSamples, durationSamples };
}

function buildActionPrefill(recent: RecentPrefillAction[], userId: string, identity: Awaited<ReturnType<typeof getCurrentUserIdentity>>) {
 const signals = collectRecentActionSignals(recent);
 const firstAction = recent[0];
 const preferredLocation = pickMostFrequentLabel(signals.locationCounts);
 const preferredAssociation = pickMostFrequentLabel(signals.associationCounts) ?? ASSOCIATION_SELECTION_OPTIONS[0];
 const preferredOrganizerType = pickMostFrequentLabel(signals.organizerTypeCounts) as OrganizerType | null;

 return {
  actionDate: new Date().toISOString().slice(0, 10),
  actorName: identity?.displayName ?? firstAction?.actor_name ?? userId,
  associationName: preferredAssociation,
  organizerType: preferredOrganizerType,
  locationLabel: preferredLocation ?? firstAction?.location_label?.trim() ?? null,
  volunteersCount: median(signals.volunteersSamples, 1),
  durationMinutes: median(signals.durationSamples, 60),
 };
}

async function loadCachedRecentActionsForPrefill(userId: string) {
 const supabase = getSupabaseServerClient(true);
 return fetchRecentActionsByUser(supabase, {
  userId,
  limit: 25,
 });
}

export async function GET() {
 const access = await requireAuthenticatedAccess();
 if (!access.ok) {
 return unauthorizedJsonResponse();
 }
 const { userId } = access;

 try {
 const identity = await getCurrentUserIdentity();
 const recent = await loadCachedRecentActionsForPrefill(userId);

  return NextResponse.json({
  status:"ok",
  prefill: buildActionPrefill(recent, userId, identity),
 basedOn: { recentDeclarations: recent.length },
 }, {
  headers: ACTIONS_PREFILL_CACHE_HEADERS,
 });
 } catch (error) {
 return handleApiError(error, "GET /api/actions/prefill");
 }
}

import type { SupabaseClient } from "@supabase/supabase-js";
import type { ActionPhase } from "@/lib/actions/types";
import { usesRegistrationStore } from "./action-phase";
import {
  escapeSearchPattern,
  loadParticipantProfilesForUserIds,
  PENDING_PARTICIPATION_STATUS,
  POST_ACTION_CLAIM_PARTICIPATION_SOURCE,
  type ParticipantSearchRow,
  type ParticipationSource,
  type ParticipationStatus,
} from "./group-participation.helpers";
import {
  type ActionParticipationReviewItem,
  type ActionParticipationSearchItem,
} from "./group-participation-contract";
import { REVIEW_SELECT, toIndividualImpactMeasurement } from "./individual-impact";

function toParticipationSearchItem(row: ParticipantSearchRow): ActionParticipationSearchItem {
  return {
    userId: row.id,
    displayName: row.display_name?.trim() || row.handle?.trim() || row.id,
    handle: row.handle?.trim() || null,
    previousHandle: row.previous_handle?.trim() || null,
  };
}

export type ActionParticipationReviewPage = {
  items: ActionParticipationReviewItem[];
  hasMore: boolean;
  nextOffset: number | null;
};

export async function loadActionParticipationReviews(
  supabase: SupabaseClient,
  params: {
    actionId: string;
    limit?: number;
    offset?: number;
    userId?: string;
    statuses?: ParticipationStatus[];
    actionPhase?: ActionPhase;
  },
): Promise<ActionParticipationReviewItem[]> {
  const page = await loadActionParticipationReviewPage(supabase, params);
  return page.items;
}

export async function loadActionParticipationReviewPage(
  supabase: SupabaseClient,
  params: {
    actionId: string;
    limit?: number;
    offset?: number;
    userId?: string;
    statuses?: ParticipationStatus[];
    actionPhase?: ActionPhase;
  },
): Promise<ActionParticipationReviewPage> {
  const reviewLimit = Math.max(1, Math.min(params.limit ?? 24, 100));
  const reviewOffset = Math.max(0, Math.min(params.offset ?? 0, 100_000));
  const statuses = params.statuses ?? [PENDING_PARTICIPATION_STATUS];
  const rows = await loadParticipationReviewRows(
    supabase,
    params.actionId,
    reviewLimit,
    reviewOffset,
    statuses,
    params.actionPhase,
    params.userId,
  );
  const hasMore = rows.length > reviewLimit;
  const pageRows = rows.slice(0, reviewLimit);
  if (pageRows.length === 0) {
    return { items: [], hasMore: false, nextOffset: null };
  }

  const registeredBeforeAction = await loadRegisteredBeforeActionUserIds(
    supabase,
    params.actionId,
    pageRows,
  );
  const profileMap = await loadParticipantProfilesForUserIds(
    supabase,
    pageRows.map((row) => row.user_id),
  );
  const spogomiIdentityByUserId = await loadSpogomiIdentityStatuses(
    supabase,
    params.actionId,
    pageRows.map((row) => row.user_id),
  );

  return {
    items: buildParticipationReviewItems(pageRows, profileMap, registeredBeforeAction, spogomiIdentityByUserId),
    hasMore,
    nextOffset: hasMore ? reviewOffset + reviewLimit : null,
  };
}

async function loadSpogomiIdentityStatuses(
  supabase: SupabaseClient,
  actionId: string,
  userIds: string[],
): Promise<Map<string, "verified_present" | "verified_not_present">> {
  const uniqueUserIds = [...new Set(userIds.filter(Boolean))];
  if (uniqueUserIds.length === 0) return new Map();
  try {
    const eventResult = await supabase
      .from("spogomi_events")
      .select("id")
      .eq("action_id", actionId)
      .maybeSingle();
    if (eventResult.error || !eventResult.data?.id) return new Map();
    const participantResult = await supabase
      .from("spogomi_participants")
      .select("clerk_id, attendance_status")
      .eq("event_id", eventResult.data.id)
      .eq("account_link_status", "verified")
      .in("clerk_id", uniqueUserIds);
    if (participantResult.error) return new Map();
    return new Map(
      (participantResult.data ?? []).flatMap((row) => {
        if (typeof row.clerk_id !== "string" || !row.clerk_id) return [];
        return [[row.clerk_id, row.attendance_status === "present" ? "verified_present" : "verified_not_present"] as const];
      }),
    );
  } catch {
    // SPOGOMI is an optional context for the canonical review queue. A missing
    // or not-yet-applied SPOGOMI schema must not make ordinary review fail.
    return new Map();
  }
}

type ParticipationReviewRow = {
  id: string;
  action_id: string;
  created_at: string;
  updated_at?: string;
  user_id: string;
  status: ParticipationStatus;
  source: ParticipationSource;
  joined_at: string;
  individualImpact: ReturnType<typeof toIndividualImpactMeasurement>;
  collectionStatus: "collected" | "not_collected" | null;
};

async function loadParticipationReviewRows(
  supabase: SupabaseClient,
  actionId: string,
  reviewLimit: number,
  reviewOffset: number,
  statuses: ParticipationStatus[],
  actionPhase?: ActionPhase,
  userId?: string,
): Promise<ParticipationReviewRow[]> {
  const useRegs = usesRegistrationStore(actionPhase);
  let query = supabase
    .from(useRegs ? "action_registrations" : "action_participants")
    .select(useRegs ? "id, action_id, created_at, registered_at, updated_at, user_id, registration_status, registration_source" : REVIEW_SELECT)
    .eq("action_id", actionId)
    .in(useRegs ? "registration_status" : "participation_status", statuses);

  if (userId) {
    query = query.eq("user_id", userId);
  }

  if (useRegs && statuses.includes(PENDING_PARTICIPATION_STATUS)) {
    // Une invitation manual_add est réservée à la réponse de son destinataire.
    query = query.eq("registration_source", "group_form");
  }

  const result = await query
    .order("created_at", { ascending: true })
    .order("id", { ascending: true })
    .range(reviewOffset, reviewOffset + reviewLimit);

  if (result.error) {
    throw new Error(result.error.message);
  }

  return (result.data ?? []).map((row) => {
    const value = row as unknown as Record<string, unknown>;
    return {
      id: String(value["id"]),
      action_id: String(value["action_id"]),
      created_at: String(value["created_at"]),
      updated_at: typeof value["updated_at"] === "string" ? value["updated_at"] : undefined,
      user_id: String(value["user_id"]),
      status: (useRegs ? value["registration_status"] : value["participation_status"]) as ParticipationStatus,
      source: (useRegs ? value["registration_source"] : value["participation_source"]) as ParticipationSource,
      joined_at: String(useRegs ? value["registered_at"] ?? value["created_at"] : value["joined_at"] ?? value["created_at"]),
      individualImpact: useRegs ? null : toIndividualImpactMeasurement(value),
      collectionStatus: useRegs || (value["collection_status"] !== "collected" && value["collection_status"] !== "not_collected")
        ? null
        : value["collection_status"],
    };
  });
}

async function loadRegisteredBeforeActionUserIds(
  supabase: SupabaseClient,
  actionId: string,
  rows: ParticipationReviewRow[],
): Promise<Set<string>> {
  const claimUserIds = rows
    .filter((row) => row.source === POST_ACTION_CLAIM_PARTICIPATION_SOURCE)
    .map((row) => row.user_id);
  if (claimUserIds.length === 0) {
    return new Set();
  }

  const registrationsResult = await supabase
    .from("action_registrations")
    .select("user_id")
    .eq("action_id", actionId)
    .in("user_id", claimUserIds);
  if (registrationsResult.error) {
    throw new Error(registrationsResult.error.message);
  }

  return new Set(
    ((registrationsResult.data ?? []) as Array<{ user_id?: string }>)
      .map((row) => row.user_id?.trim())
      .filter((userId): userId is string => Boolean(userId)),
  );
}

function buildParticipationReviewItems(
  rows: ParticipationReviewRow[],
  profileMap: Map<string, ParticipantSearchRow>,
  registeredBeforeAction: Set<string>,
  spogomiIdentityByUserId: Map<string, "verified_present" | "verified_not_present">,
): ActionParticipationReviewItem[] {
  return rows.map((row) => {
    const profile = profileMap.get(row.user_id);
    return {
      id: row.id,
      actionId: row.action_id,
      userId: row.user_id,
      displayName: profile?.display_name?.trim() || profile?.handle?.trim() || row.user_id,
      handle: profile?.handle?.trim() || null,
      previousHandle: profile?.previous_handle?.trim() || null,
      joinedAt: row.joined_at,
      updatedAt: row.updated_at ?? row.joined_at,
      participationStatus: row.status,
      participationSource: row.source,
      wasRegisteredBeforeAction:
        row.source === POST_ACTION_CLAIM_PARTICIPATION_SOURCE &&
        registeredBeforeAction.has(row.user_id),
      spogomiIdentityStatus: spogomiIdentityByUserId.get(row.user_id),
      individualImpact: row.individualImpact ?? null,
      collectionStatus: row.collectionStatus,
    };
  });
}

export async function searchActionParticipationCandidates(
  supabase: SupabaseClient,
  searchTerm: string,
  limit = 8,
): Promise<ActionParticipationSearchItem[]> {
  const term = searchTerm.trim();
  if (term.length === 0) {
    return [];
  }

  const cappedLimit = Math.max(1, Math.min(limit, 20));
  const exactQueries = await Promise.all([
    supabase
      .from("public_profiles")
      .select("id, display_name, handle, previous_handle")
      .eq("id", term)
      .limit(cappedLimit),
    supabase
      .from("public_profiles")
      .select("id, display_name, handle, previous_handle")
      .eq("handle", term)
      .limit(cappedLimit),
    supabase
      .from("public_profiles")
      .select("id, display_name, handle, previous_handle")
      .eq("previous_handle", term)
      .limit(cappedLimit),
  ]);

  const exactRows = exactQueries.flatMap((result) =>
    result.error ? [] : ((result.data ?? []) as ParticipantSearchRow[]),
  );
  const exactMatches = exactRows.filter((row, index, rows) =>
    rows.findIndex((candidate) => candidate.id === row.id) === index,
  );
  if (exactMatches.length > 0) {
    return exactMatches.slice(0, cappedLimit).map(toParticipationSearchItem);
  }

  const pattern = `%${escapeSearchPattern(term)}%`;
  const partial = await supabase
    .from("public_profiles")
    .select("id, display_name, handle, previous_handle")
    .or(`handle.ilike.${pattern},previous_handle.ilike.${pattern},display_name.ilike.${pattern}`)
    .order("display_name", { ascending: true })
    .limit(cappedLimit);

  if (partial.error) {
    return [];
  }

  const partialRows = (partial.data ?? []) as ParticipantSearchRow[];
  return partialRows
    .filter((row, index, rows) =>
      rows.findIndex((candidate) => candidate.id === row.id) === index,
    )
    .map(toParticipationSearchItem);
}

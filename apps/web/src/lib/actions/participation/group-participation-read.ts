import { extractActionMetadataFromNotes } from "@/lib/actions/metadata";
import {
  runActionQuery,
  runSingleActionQuery,
  type ActionQuery,
} from "@/lib/actions/query";
import {
  isJoinableFuturePreAction,
  isPublishedFuturePreAction,
} from "@/lib/actions/temporal";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  ACTION_PREVIEW_COLUMNS,
  ACTIVE_PARTICIPATION_STATUS,
  buildJoinableItem,
  buildPublicActionFields,
  PENDING_PARTICIPATION_STATUS,
  resolveJoinedAt,
  resolveParticipationUpdatedAt,
  getActionTitle,
  buildActionWeatherRequest,
  type ActionParticipantRecordRow,
  type ActionPreviewRow,
} from "./group-participation.helpers";
import {
  type ActionRegistrationStatusRow,
  resolveRegisteredAt,
  resolveRegistrationUpdatedAt,
} from "./registration-records";
import {
  loadActionParticipantSummaries,
  type ActionParticipantSummary,
} from "./participant-summaries";
import type {
  JoinableActionHistoryItem,
  JoinableActionItem,
} from "./group-participation-contract";
import { usesRegistrationStore } from "./action-phase";
import {
  buildParticipantImpactKey,
  loadParticipantImpactAttributions,
  loadStrictParticipantImpactAttributions,
  ParticipantImpactReadError,
} from "./group-participation-impact-read";
import { buildPublicActionPracticalInformation } from "./group-participation-public-projection";
export {
  loadActionParticipantImpactSnapshot,
  type ActionParticipantImpactSnapshot,
} from "./group-participation-impact-read";
import {
  INDIVIDUAL_IMPACT_SELECT,
  toIndividualImpactMeasurement,
  type ActionParticipantImpactAttribution,
} from "./individual-impact";

export function isVisibleInGroupForms(
  action: Pick<
    ActionPreviewRow,
    | "action_date"
    | "event_start_time"
    | "action_timezone"
    | "event_start_at"
    | "action_phase"
    | "status"
    | "review_state"
    | "moderation_visibility"
    | "published_at"
    | "access_mode"
  >,
  metadata: { groupJoinEnabled: boolean },
  now = new Date(),
): boolean {
  return action.access_mode === "public" && isJoinableFuturePreAction(action, metadata, now);
}

export type PublicRegistrationOpportunity = {
  id: string;
  title: string | null;
  actionDate: string;
  locationLabel: string;
};

export type PublicRegistrationOpportunityPage = {
  items: PublicRegistrationOpportunity[];
  nextCursor: string | null;
  hasMore: boolean;
  partialSource: boolean;
};

const OPPORTUNITY_SCAN_PAGE_SIZE = 100;
const OPPORTUNITY_MAX_SCAN_PER_REQUEST = 1000;

function parseOpportunityCursor(value: string | null | undefined): { offset: number; skipEligible: number } | null {
  if (!value) return { offset: 0, skipEligible: 0 };
  const match = /^(0|[1-9]\d{0,8}):(0|[1-9]\d{0,5})$/.exec(value);
  if (!match) return null;
  return { offset: Number(match[1]), skipEligible: Number(match[2]) };
}

/**
 * Public opportunities use the same eligibility owner as the registration
 * forms. Candidates are scanned in bounded pages so ineligible rows never
 * consume the caller's result limit; cursors expose when another scan is due.
 */
export async function loadPublicRegistrationOpportunityPage(
  supabase: SupabaseClient,
  params: { limit: number; cursor?: string | null; now?: Date },
): Promise<PublicRegistrationOpportunityPage> {
  const cursor = parseOpportunityCursor(params.cursor);
  if (!cursor || !Number.isInteger(params.limit) || params.limit < 1 || params.limit > 100) {
    throw new Error("Invalid public registration opportunity pagination.");
  }
  const now = params.now ?? new Date();
  let offset = cursor.offset;
  let skipEligible = cursor.skipEligible;
  let scanned = 0;
  const items: PublicRegistrationOpportunity[] = [];

  while (scanned < OPPORTUNITY_MAX_SCAN_PER_REQUEST && items.length <= params.limit) {
    const batchOffset = offset;
    const batch = await runActionQuery<ActionPreviewRow>(supabase, (query) =>
      configureJoinableActionQuery(query, now, null, null, "public")
        .order("action_date", { ascending: false })
        .order("created_at", { ascending: false })
        .order("id", { ascending: true })
        .range(batchOffset, batchOffset + OPPORTUNITY_SCAN_PAGE_SIZE - 1),
    );
    if (batch.length === 0) return { items, nextCursor: null, hasMore: false, partialSource: false };

    let eligibleReturnedFromBatch = 0;
    const skipAtBatchStart = skipEligible;
    for (const action of batch) {
      offset += 1;
      scanned += 1;
      const metadata = extractActionMetadataFromNotes(action.notes);
      if (!isVisibleInGroupForms(action, metadata, now)) continue;
      if (skipEligible > 0) { skipEligible -= 1; continue; }
      if (items.length === params.limit) {
        const alreadyReturned = skipAtBatchStart + eligibleReturnedFromBatch;
        return { items, nextCursor: `${batchOffset}:${alreadyReturned}`, hasMore: true, partialSource: false };
      }
      items.push({
        id: action.id,
        title: getActionTitle(action),
        actionDate: action.action_date,
        locationLabel: action.location_label,
      });
      eligibleReturnedFromBatch += 1;
    }
    if (batch.length < OPPORTUNITY_SCAN_PAGE_SIZE) {
      return { items, nextCursor: null, hasMore: false, partialSource: false };
    }
  }

  return {
    items: items.slice(0, params.limit),
    nextCursor: `${offset}:0`,
    hasMore: true,
    partialSource: scanned >= OPPORTUNITY_MAX_SCAN_PER_REQUEST,
  };
}

/** The agenda lists eligible public actions even when their registration form is closed. */
function isVisibleInFutureActions(
  action: Pick<
    ActionPreviewRow,
    | "action_date"
    | "event_start_time"
    | "action_timezone"
    | "event_start_at"
    | "action_phase"
    | "status"
    | "review_state"
    | "moderation_visibility"
    | "published_at"
    | "access_mode"
  >,
  now = new Date(),
): boolean {
  return action.access_mode === "public" && isPublishedFuturePreAction(action, now);
}

function configureJoinableActionQuery(
  query: ActionQuery,
  now: Date,
  actionId?: string | null,
  actionIds?: string[] | null,
  accessScope: "public" | "organization" = "public",
): ActionQuery {
  let nextQuery = query
    .select(ACTION_PREVIEW_COLUMNS)
    .eq("action_phase", "pre_action")
    .eq("moderation_visibility", "visible")
    .in("status", ["approved", "pending"])
    .in("review_state", ["not_required", "approved"])
    .not("published_at", "is", null)
    .gte("event_start_at", now.toISOString());
  nextQuery = accessScope === "organization"
    ? nextQuery.in("access_mode", ["public", "internal"])
    : nextQuery.eq("access_mode", "public");

  if (actionId) {
    nextQuery = nextQuery.eq("id", actionId);
  } else if (actionIds) {
    nextQuery = actionIds.length === 0
      ? nextQuery.eq("id", "00000000-0000-0000-0000-000000000000")
      : nextQuery.in("id", actionIds);
  }

  return nextQuery;
}

async function loadJoinableActionCandidates(
  supabase: SupabaseClient,
  params: { limit: number; actionId?: string | null; actionIds?: string[] | null; accessScope?: "public" | "organization" },
  now: Date,
): Promise<Array<{ action: ActionPreviewRow; metadata: ReturnType<typeof extractActionMetadataFromNotes> }>> {
  const fetchLimit = Math.max(params.limit * 4, params.limit);
  const actions = await runActionQuery<ActionPreviewRow>(supabase, (query) =>
    configureJoinableActionQuery(query, now, params.actionId, params.actionIds, params.accessScope)
      .order("action_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(fetchLimit),
  );
  if (actions.length === 0) return [];
  let orderedActions = actions;
  if (params.actionId) {
    const focusedAction = await runSingleActionQuery<ActionPreviewRow>(supabase, (query) =>
      configureJoinableActionQuery(query, now, params.actionId, null, params.accessScope).maybeSingle(),
    );
    if (focusedAction) orderedActions = [focusedAction, ...actions.filter((action) => action.id !== params.actionId)].slice(0, fetchLimit);
  }
  return orderedActions
    .map((action) => ({ action, metadata: extractActionMetadataFromNotes(action.notes) }))
    .filter(({ action }) => params.accessScope === "organization" && action.access_mode === "internal"
      ? isPublishedFuturePreAction(action, now)
      : isVisibleInFutureActions(action, now))
    .slice(0, params.limit);
}

async function loadConfirmedFinalParticipation(
  supabase: SupabaseClient,
  userId: string | null,
): Promise<boolean | null> {
  if (!userId) return null;
  const historyResult = await supabase
    .from("action_participants")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("participation_status", "confirmed");
  return historyResult.error ? null : Number(historyResult.count ?? 0) > 0;
}

export async function loadJoinableActions(
  supabase: SupabaseClient,
  params: {
    limit: number;
    userId: string | null;
    actionId?: string | null;
    actionIds?: string[] | null;
    accessScope?: "public" | "organization";
    now?: Date;
  },
): Promise<JoinableActionItem[]> {
  const now = params.now ?? new Date();
  const joinableActions = await loadJoinableActionCandidates(supabase, params, now);

  if (joinableActions.length === 0) {
    return [];
  }

  const actionIds = joinableActions.map(({ action }) => action.id);
  const participantSummaries = await loadActionParticipantSummaries(supabase, {
    actionIds,
    userId: params.userId,
  });

  // This is an optional private orientation signal only. It reads final,
  // confirmed history and never establishes eligibility for the future action.
  const hasConfirmedFinalParticipation = await loadConfirmedFinalParticipation(supabase, params.userId);

  const participantCounts = new Map<string, number>();
  const participantSummaryByActionId = new Map<string, ActionParticipantSummary>();
  for (const summary of participantSummaries) {
    participantCounts.set(summary.actionId, summary.activeCount);
    participantSummaryByActionId.set(summary.actionId, summary);
  }

  return joinableActions.map(({ action, metadata }) =>
    buildJoinableItem(
      action,
      metadata,
      participantCounts.get(action.id) ?? 0,
      participantSummaryByActionId.get(action.id) ?? null,
      hasConfirmedFinalParticipation,
    ),
  );
}

export type ConfirmedParticipantImpactAttribution = {
  actionId: string;
  actionDate: string;
  userId: string;
  attribution: ActionParticipantImpactAttribution;
};

/**
 * Loads the current user's personal impact from the confirmed participant
 * roster. Children and form counters are intentionally absent from this
 * contract: one confirmed account is one attribution unit.
 */
export async function loadConfirmedParticipantImpactAttributions(
  supabase: SupabaseClient,
  userId: string,
  limit = 6000,
  options: { recalculateDerived?: boolean } = {},
): Promise<ConfirmedParticipantImpactAttribution[]> {
  const participantResult = await supabase
    .from("action_participants")
    .select(`user_id, action_id, participation_status, ${INDIVIDUAL_IMPACT_SELECT}`, { count: "exact" })
    .eq("user_id", userId)
    .eq("participation_status", ACTIVE_PARTICIPATION_STATUS)
    .limit(limit + 1);
  if (participantResult.error) {
    throw new ParticipantImpactReadError(participantResult.error.message, { cause: participantResult.error });
  }
  if (!Array.isArray(participantResult.data)) {
    throw new ParticipantImpactReadError("La liste des participations confirmées est incomplète.");
  }
  const participantCount = participantResult.count;
  if (typeof participantCount !== "number" || !Number.isInteger(participantCount) || participantCount < 0 ||
    participantResult.data.length > limit ||
    participantCount !== participantResult.data.length) {
    throw new ParticipantImpactReadError("La liste des participations confirmées est tronquée.");
  }

  const participantRows = participantResult.data as unknown as Array<Record<string, unknown>>;
  if (participantRows.some((row) =>
    typeof row.user_id !== "string" || row.user_id.trim() === "" || row.user_id !== userId ||
    typeof row.action_id !== "string" || row.action_id.trim() === "" ||
    row.participation_status !== ACTIVE_PARTICIPATION_STATUS)) {
    throw new ParticipantImpactReadError("La liste des participations confirmées contient une ligne invalide.");
  }
  const actionIds = [
    ...new Set(
      participantRows
        .map((row) => (typeof row.action_id === "string" ? row.action_id : null))
        .filter((actionId): actionId is string => Boolean(actionId)),
    ),
  ];
  if (actionIds.length === 0) return [];

  let actions: ActionPreviewRow[];
  try {
    actions = await runActionQuery<ActionPreviewRow>(supabase, (query) =>
      query.select(ACTION_PREVIEW_COLUMNS).in("id", actionIds).limit(actionIds.length + 1),
    );
  } catch (error) {
    throw new ParticipantImpactReadError("La lecture des actions des participations confirmées a échoué.", { cause: error });
  }
  const actionById = new Map(actions.map((action) => [action.id, action] as const));
  if (actions.length > actionIds.length || actionById.size !== actions.length ||
    actionIds.some((actionId) => !actionById.has(actionId))) {
    throw new ParticipantImpactReadError("La lecture des actions des participations confirmées est incomplète.");
  }
  const finalActionIds = actions
    .filter((action) => action.status === "approved" && !usesRegistrationStore(action.action_phase))
    .map((action) => action.id);
  const finalActionIdSet = new Set(finalActionIds);
  const expectedParticipantKeys = new Set(
    participantRows
      .filter((row) => finalActionIdSet.has(row.action_id as string))
      .map((row) => buildParticipantImpactKey(row.action_id as string, row.user_id as string)),
  );
  const participantImpactByActionId = await loadStrictParticipantImpactAttributions(
    supabase,
    actionById,
    finalActionIds,
    options,
    expectedParticipantKeys,
  );

  return participantRows.flatMap((row) => {
    const actionId = typeof row.action_id === "string" ? row.action_id : null;
    const participantUserId = typeof row.user_id === "string" ? row.user_id : null;
    const action = actionId ? actionById.get(actionId) : null;
    const attribution = actionId && participantUserId
      ? participantImpactByActionId.get(actionId)?.get(participantUserId)
      : null;
    if (actionId && finalActionIdSet.has(actionId) && !attribution) {
      throw new ParticipantImpactReadError("La projection des participations ne contient pas une attribution attendue.");
    }
    if (!actionId || !participantUserId || !action || !attribution) return [];
    return [{ actionId, actionDate: action.action_date, userId: participantUserId, attribution }];
  });
}

type ParticipationHistoryContext = {
  actionIds: string[];
  actionById: Map<string, ActionPreviewRow>;
  registrationRows: ActionRegistrationStatusRow[];
  participationRows: ActionParticipantRecordRow[];
  participantImpactByActionId: Awaited<ReturnType<typeof loadParticipantImpactAttributions>>;
  participantCounts: Map<string, number>;
  participantSummaryByActionId: Map<string, ActionParticipantSummary>;
};

async function loadParticipationHistorySources(
  supabase: SupabaseClient,
  params: { userId: string; limit: number; actionIds?: string[] | null },
) {
  if (params.actionIds?.length === 0) return { registrationRows: [], participationRows: [] };
  const registrations = supabase.from("action_registrations")
    .select("action_id, created_at, registered_at, updated_at, registration_status, registration_source")
    .eq("user_id", params.userId).order("updated_at", { ascending: false })
    .order("registered_at", { ascending: false });
  const participants = supabase.from("action_participants")
    .select(`user_id, action_id, created_at, joined_at, updated_at, participation_status, participation_source, ${INDIVIDUAL_IMPACT_SELECT}`)
    .eq("user_id", params.userId).order("updated_at", { ascending: false })
    .order("joined_at", { ascending: false });
  if (params.actionIds) {
    registrations.in("action_id", params.actionIds);
    participants.in("action_id", params.actionIds);
  }
  const [registrationResult, participationResult] = await Promise.all([
    registrations.limit(params.limit),
    participants.limit(params.limit),
  ]);
  if (registrationResult.error) throw new Error(registrationResult.error.message);
  if (participationResult.error) throw new Error(participationResult.error.message);
  return {
    registrationRows: (registrationResult.data ?? []) as ActionRegistrationStatusRow[],
    participationRows: (participationResult.data ?? []) as unknown as ActionParticipantRecordRow[],
  };
}

async function loadParticipationHistoryContext(
  supabase: SupabaseClient,
  params: { userId: string; limit: number; actionIds?: string[] | null },
): Promise<ParticipationHistoryContext | null> {
  const sources = await loadParticipationHistorySources(supabase, params);
  if (sources.registrationRows.length === 0 && sources.participationRows.length === 0) return null;
  const actionIds = [...new Set([
    ...sources.registrationRows.map((row) => row.action_id),
    ...sources.participationRows.map((row) => row.action_id),
  ])];
  const actions = await runActionQuery<ActionPreviewRow>(supabase, (query) =>
    query.select(ACTION_PREVIEW_COLUMNS).in("id", actionIds),
  );
  const actionById = new Map(actions.map((action) => [action.id, action] as const));
  const finalActionIds = actionIds.filter((actionId) => {
    const action = actionById.get(actionId);
    return action && !usesRegistrationStore(action.action_phase);
  });
  const participantImpactByActionId = await loadParticipantImpactAttributions(supabase, actionById, finalActionIds);
  const participantCounts = new Map<string, number>();
  const participantSummaryByActionId = new Map<string, ActionParticipantSummary>();
  const summaries = await loadActionParticipantSummaries(supabase, { actionIds, userId: params.userId });
  for (const summary of summaries) {
    participantCounts.set(summary.actionId, summary.activeCount);
    participantSummaryByActionId.set(summary.actionId, summary);
  }
  return { actionIds, actionById, ...sources, participantImpactByActionId, participantCounts, participantSummaryByActionId };
}

function buildActionHistoryItems(
  context: ParticipationHistoryContext,
  actionId: string,
): JoinableActionHistoryItem[] {
  const action = context.actionById.get(actionId);
  if (!action) return [];
  const registrations = context.registrationRows.filter((row) => row.action_id === actionId);
  const participations = context.participationRows.filter((row) => row.action_id === actionId);
  const records = usesRegistrationStore(action.action_phase)
    ? registrations.map((registration) => ({
        status: registration.registration_status, source: registration.registration_source,
        joinedAt: resolveRegisteredAt(registration), updatedAt: resolveRegistrationUpdatedAt(registration),
      }))
    : participations.map((participation) => ({
        status: participation.participation_status, source: participation.participation_source,
        joinedAt: resolveJoinedAt(participation), updatedAt: resolveParticipationUpdatedAt(participation),
        participantId: participation.user_id, individualImpact: toIndividualImpactMeasurement(participation),
      }));
  const metadata = extractActionMetadataFromNotes(action.notes);
  return records.map((record) => {
    return {
      ...buildPublicActionFields(action),
      actionTitle: getActionTitle(action), actionPhase: action.action_phase ?? "post_action_complete",
      participantsCount: context.participantCounts.get(action.id) ?? 0,
      joined: record.status === ACTIVE_PARTICIPATION_STATUS,
      awaitingApproval: record.status === PENDING_PARTICIPATION_STATUS,
      joinedAt: record.joinedAt, participationStatus: record.status, participationSource: record.source,
      participationUpdatedAt: record.updatedAt, groupJoinEnabled: metadata.groupJoinEnabled,
      pendingRequestsCount: Math.max(0, (context.participantSummaryByActionId.get(action.id)?.totalCount ?? 0) - (context.participantCounts.get(action.id) ?? 0)),
      practicalInfo: buildPublicActionPracticalInformation(action.preparation_data, {
        confirmedParticipants: context.participantSummaryByActionId.get(action.id)
          ? context.participantCounts.get(action.id) ?? 0
          : null,
        weatherRequest: buildActionWeatherRequest(action),
      }),
      individualImpact: "individualImpact" in record ? record.individualImpact : null,
      personalImpactAttribution: "participantId" in record
        ? context.participantImpactByActionId.get(action.id)?.get(record.participantId) ?? null
        : null,
    } satisfies JoinableActionHistoryItem;
  });
}

function buildParticipationHistory(
  context: ParticipationHistoryContext,
  limit: number,
): JoinableActionHistoryItem[] {
  return context.actionIds.flatMap((actionId) => buildActionHistoryItems(context, actionId))
    .sort((left, right) => (right.participationUpdatedAt ?? "").localeCompare(left.participationUpdatedAt ?? ""))
    .slice(0, limit);
}

export async function loadUserParticipationHistory(
  supabase: SupabaseClient,
  params: { userId: string; limit: number; actionIds?: string[] | null },
): Promise<JoinableActionHistoryItem[]> {
  try {
    if (params.limit <= 0) return [];
    const context = await loadParticipationHistoryContext(supabase, params);
    return context ? buildParticipationHistory(context, params.limit) : [];
  } catch (error) {
    console.warn("[group-participation] unable to load participation history", {
      userId: params.userId,
      limit: params.limit,
      error: error instanceof Error ? error.message : String(error),
    });
    return [];
  }
}

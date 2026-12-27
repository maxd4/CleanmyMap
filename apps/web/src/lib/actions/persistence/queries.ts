import type { ActionGeometrySource, ActionMapViewportQuery, ActionStatus } from "@/lib/actions/types";
import type { ActionRow } from "@/types/database";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ActionQuery } from "@/lib/actions/query";
import { runActionQuery, runSingleActionQuery } from "@/lib/actions/query";
import { isPublishedFuturePreAction } from "../temporal";
import {
  ACTION_SELECT_FIELDS_LEGACY_WITHOUT_ACCESS_MODE,
  ACTION_SELECT_FIELDS_LEGACY_WITHOUT_DEPARTMENT_AND_ACCESS_MODE,
  ACTION_SELECT_FIELDS_WITH_PHASE,
  isMissingActionColumnError,
} from "./selects";
import { normalizeStoredAction } from "./normalization";
import { readBoundedPages } from "../pagination";

const ACTION_RESUME_SELECT_FIELDS = [
  "id",
  "created_by_clerk_id",
  "action_date",
  "event_start_time",
  "action_timezone",
  "event_start_at",
  "status",
  "review_state",
  "published_at",
  "moderation_visibility",
  "action_phase",
].join(", ");

export type ActionResumeRow = Pick<
  ActionRow,
  | "id"
  | "created_by_clerk_id"
  | "action_date"
  | "event_start_time"
  | "action_timezone"
  | "event_start_at"
  | "status"
  | "review_state"
  | "published_at"
  | "moderation_visibility"
  | "action_phase"
>;

type ActionListParams = {
  actionId?: string | null;
  actionIds?: string[] | null;
  limit: number | null;
  status: ActionStatus | null;
  includeFuturePublicActions?: boolean;
  futurePublicPreActionsOnly?: boolean;
  futureOnly?: boolean;
  floorDate?: string;
  requireCoordinates?: boolean;
  requirePublicCompletedActions?: boolean;
  viewport?: ActionMapViewportQuery;
  ceilingDate?: string;
  includePrivateActions?: boolean;
  locationLabelPattern?: string;
  departmentCode?: string;
  geometrySources?: readonly ActionGeometrySource[];
};

const PUBLIC_ACTION_PAGE_SIZE = 1000;

function applyActionStatusFilter(
  query: ActionQuery,
  params: ActionListParams,
  selectFields: string,
): ActionQuery {
  if (params.requirePublicCompletedActions) {
    return query
      .eq("status", "approved")
      .eq("action_phase", "post_action_complete")
      .not("published_at", "is", null)
      .eq("moderation_visibility", "visible");
  }
  if (params.futurePublicPreActionsOnly && params.status === "approved") {
    return query
      .in("status", ["approved", "pending"])
      .eq("action_phase", "pre_action")
      .not("published_at", "is", null)
      .gte("event_start_at", new Date().toISOString());
  }
  if (params.includeFuturePublicActions && params.status === "approved") {
    const now = new Date().toISOString();
    return query.or(
      `and(status.eq.approved,action_phase.neq.pre_action),and(action_phase.eq.pre_action,published_at.not.is.null,status.in.(approved,pending),event_start_at.gte.${now})`,
    );
  }
  if (params.status === "approved" && selectFields.includes("action_phase")) {
    return query.eq("status", "approved").or("action_phase.neq.pre_action");
  }
  return params.status ? query.eq("status", params.status) : query;
}

function buildActionListQuery(
  query: ActionQuery,
  params: ActionListParams,
  selectFields: string,
  pageRange?: { from: number; to: number },
  policyFields: string = selectFields,
) {
  let nextQuery = query
    .select(selectFields)
    .order("action_date", { ascending: false })
    .order("id", { ascending: false });
  if (params.actionId) {
    nextQuery = nextQuery.eq("id", params.actionId);
  }
  if (params.actionIds && params.actionIds.length > 0) {
    nextQuery = nextQuery.in("id", params.actionIds);
  }
  if (params.locationLabelPattern) {
    nextQuery = nextQuery.imatch("location_label", params.locationLabelPattern);
  }
  if (params.departmentCode) {
    nextQuery = nextQuery.eq("department_code", params.departmentCode);
  }
  if (params.geometrySources) {
    nextQuery = nextQuery.in("geometry_source", [...params.geometrySources]);
  }

  if (policyFields.includes("moderation_visibility")) {
    nextQuery = nextQuery.eq("moderation_visibility", "visible");
  }
  if (!params.includePrivateActions && policyFields.includes("review_state")) {
    nextQuery = nextQuery.or("review_state.is.null,review_state.in.(not_required,approved)");
  }
  if (!params.includePrivateActions && policyFields.includes("access_mode")) {
    nextQuery = nextQuery.eq("access_mode", "public");
  }

  // Public approved reads must never expose an unclassified/private pre-action.
  nextQuery = applyActionStatusFilter(nextQuery, params, policyFields);
  if (params.floorDate) {
    nextQuery = nextQuery.gte("action_date", params.floorDate);
  }
  if (params.ceilingDate) {
    nextQuery = nextQuery.lt("action_date", params.ceilingDate);
  }
  if (params.requireCoordinates) {
    nextQuery = nextQuery.not("latitude", "is", null).not("longitude", "is", null);
  }
  if (params.viewport) {
    nextQuery = nextQuery
      .gte("latitude", params.viewport.south)
      .lte("latitude", params.viewport.north)
      .gte("longitude", params.viewport.west)
      .lte("longitude", params.viewport.east);
  }
  if (params.limit !== null) {
    nextQuery = nextQuery.limit(params.limit);
  }
  if (pageRange) {
    nextQuery = nextQuery.range(pageRange.from, pageRange.to);
  }

  return nextQuery;
}

function shouldPaginateActionQuery(params: ActionListParams): boolean {
  return params.limit === null || params.limit > PUBLIC_ACTION_PAGE_SIZE;
}

async function fetchActionRowsWithSelect(
  supabase: SupabaseClient,
  params: ActionListParams,
  selectFields: string,
): Promise<ActionRow[]> {
  if (!shouldPaginateActionQuery(params)) {
    return runActionQuery<ActionRow>(supabase, (query) =>
      buildActionListQuery(query, params, selectFields),
    );
  }

  return readBoundedPages({
    requestedLimit: params.limit,
    pageSize: PUBLIC_ACTION_PAGE_SIZE,
    loadPage: ({ limit, from, to }) => runActionQuery<ActionRow>(supabase, (query) =>
      buildActionListQuery(query, { ...params, limit }, selectFields, { from, to }),
    ),
    safetyError: "Action source pagination exceeded its safety bound.",
  });
}

export async function fetchActionRows(
  supabase: SupabaseClient,
  params: ActionListParams,
): Promise<ActionRow[]> {
  if (params.actionIds?.length === 0) {
    return [];
  }

  try {
    const rows = await fetchActionRowsWithSelect(
      supabase,
      params,
      ACTION_SELECT_FIELDS_WITH_PHASE,
    );
    const normalized = rows.map(normalizeStoredAction);
    return params.futureOnly
      ? normalized.filter((row) => isPublishedFuturePreAction(row))
      : normalized;
  } catch (error) {
    if (!isMissingActionColumnError(error) || params.requirePublicCompletedActions) {
      throw error;
    }

    try {
      const rows = await fetchActionRowsWithSelect(
        supabase,
        { ...params, includeFuturePublicActions: false, futurePublicPreActionsOnly: false },
        ACTION_SELECT_FIELDS_LEGACY_WITHOUT_ACCESS_MODE,
      );
      const normalized = rows.map(normalizeStoredAction);
      return params.futureOnly
        ? normalized.filter((row) => isPublishedFuturePreAction(row))
        : normalized;
    } catch (legacyError) {
      if (!isMissingActionColumnError(legacyError)) {
        throw legacyError;
      }
      const rows = await fetchActionRowsWithSelect(
        supabase,
        { ...params, includeFuturePublicActions: false, futurePublicPreActionsOnly: false },
          ACTION_SELECT_FIELDS_LEGACY_WITHOUT_DEPARTMENT_AND_ACCESS_MODE,
      );
      const normalized = rows.map(normalizeStoredAction);
      return params.futureOnly
        ? normalized.filter((row) => isPublishedFuturePreAction(row))
        : normalized;
    }
  }
}

/**
 * Read only the identifiers of public, published, completed actions observed
 * in the requested date window. Filtering stays in Supabase; the browser never
 * receives private, preparation, or moderation columns for this eligibility
 * check.
 */
export async function fetchPublicCompletedActionIds(
  supabase: SupabaseClient,
  params: { actionIds: string[]; floorDate?: string },
): Promise<string[]> {
  if (params.actionIds.length === 0) return [];

  const rows = await runActionQuery<Pick<ActionRow, "id">>(supabase, (query) =>
    buildActionListQuery(
      query,
      {
        actionIds: params.actionIds,
        limit: params.actionIds.length,
        status: "approved",
        floorDate: params.floorDate,
        requireCoordinates: false,
        requirePublicCompletedActions: true,
      },
      "id",
      undefined,
      ACTION_SELECT_FIELDS_WITH_PHASE,
    ),
  );

  return rows.map(({ id }) => id);
}

export async function fetchActionRowById(
  supabase: SupabaseClient,
  actionId: string,
): Promise<ActionRow | null> {
  try {
    const row = await runSingleActionQuery<ActionRow>(supabase, (query) =>
      query
        .select(ACTION_SELECT_FIELDS_WITH_PHASE)
        .eq("id", actionId)
        .maybeSingle(),
    );

    if (!row) {
      return null;
    }

    return normalizeStoredAction(row);
  } catch (error) {
    if (!isMissingActionColumnError(error)) {
      throw error;
    }

    let row: ActionRow | null;
    try {
      row = await runSingleActionQuery<ActionRow>(supabase, (query) =>
        query.select(ACTION_SELECT_FIELDS_LEGACY_WITHOUT_ACCESS_MODE).eq("id", actionId).maybeSingle(),
      );
    } catch (legacyError) {
      if (!isMissingActionColumnError(legacyError)) {
        throw legacyError;
      }
      row = await runSingleActionQuery<ActionRow>(supabase, (query) =>
        query
          .select(ACTION_SELECT_FIELDS_LEGACY_WITHOUT_DEPARTMENT_AND_ACCESS_MODE)
          .eq("id", actionId)
          .maybeSingle(),
      );
    }

    if (!row) {
      return null;
    }

    return normalizeStoredAction(row);
  }
}

export async function fetchActions(
  supabase: SupabaseClient,
  params: ActionListParams,
): Promise<ActionRow[]> {
  return fetchActionRows(supabase, params);
}

export type PublicCompletedActionRouteGeometryRow = Pick<
  ActionRow,
  "id" | "action_date" | "derived_geometry_kind" | "derived_geometry_geojson" | "geometry_source"
>;

/**
 * Loads only route geometry for public, approved, completed actions.
 * Eligibility predicates reuse the canonical action-list query, while the
 * selected projection excludes organizer notes and preparation data.
 */
export async function fetchPublicCompletedActionRouteGeometries(
  supabase: SupabaseClient,
  params: { floorDate: string; ceilingDate: string; limit: number },
): Promise<{ rows: PublicCompletedActionRouteGeometryRow[]; isTruncated: boolean }> {
  const limit = Math.max(0, Math.min(1_000, Math.trunc(params.limit)));
  if (limit === 0) return { rows: [], isTruncated: false };

  const fields = "id, action_date, derived_geometry_kind, derived_geometry_geojson, geometry_source";
  const rows = await runActionQuery<PublicCompletedActionRouteGeometryRow>(supabase, (query) =>
    buildActionListQuery(
      query,
      {
        limit: limit + 1,
        status: "approved",
        floorDate: params.floorDate,
        ceilingDate: params.ceilingDate,
        requireCoordinates: false,
        requirePublicCompletedActions: true,
        geometrySources: ["gpx_import", "gps_tracking"],
      },
      fields,
      undefined,
      ACTION_SELECT_FIELDS_WITH_PHASE,
    ),
  );

  return {
    rows: rows.slice(0, limit),
    isTruncated: rows.length > limit,
  };
}

export async function fetchRecentActionsByUser(
  supabase: SupabaseClient,
  params: { userId: string; limit: number },
): Promise<ActionRow[]> {
  try {
    const rows = await runActionQuery<ActionRow>(supabase, (query) =>
      query
        .select(ACTION_SELECT_FIELDS_WITH_PHASE)
        .eq("created_by_clerk_id", params.userId)
        .order("action_date", { ascending: false })
        .limit(params.limit),
    );
    return rows.map(normalizeStoredAction);
  } catch (error) {
    if (!isMissingActionColumnError(error)) {
      throw error;
    }

    try {
      const rows = await runActionQuery<ActionRow>(supabase, (query) =>
        query
          .select(ACTION_SELECT_FIELDS_LEGACY_WITHOUT_ACCESS_MODE)
          .eq("created_by_clerk_id", params.userId)
          .order("action_date", { ascending: false })
          .limit(params.limit),
      );
      return rows.map(normalizeStoredAction);
    } catch (legacyError) {
      if (!isMissingActionColumnError(legacyError)) {
        throw legacyError;
      }
      const rows = await runActionQuery<ActionRow>(supabase, (query) =>
        query
          .select(ACTION_SELECT_FIELDS_LEGACY_WITHOUT_DEPARTMENT_AND_ACCESS_MODE)
          .eq("created_by_clerk_id", params.userId)
          .order("action_date", { ascending: false })
          .limit(params.limit),
      );
      return rows.map(normalizeStoredAction);
    }
  }
}

export async function loadActionById(
  supabase: SupabaseClient,
  actionId: string,
): Promise<ActionRow | null> {
  return fetchActionRowById(supabase, actionId);
}

/**
 * Minimal action projection for resume-tab inference.
 * RLS remains the authorization boundary; callers must not replace this
 * client with a service-role client for anonymous requests.
 */
export async function loadActionResumeRowById(
  supabase: SupabaseClient,
  actionId: string,
): Promise<ActionResumeRow | null> {
  return runSingleActionQuery<ActionResumeRow>(supabase, (query) =>
    query
      .select(ACTION_RESUME_SELECT_FIELDS)
      .eq("id", actionId)
      .maybeSingle(),
  );
}

import { vi } from "vitest";
import { appendActionMetadataToNotes } from "@/lib/actions/metadata";
const authMock=vi.hoisted(()=>vi.fn());
const requireAuthenticatedAccessMock=vi.hoisted(()=>vi.fn());
const getCurrentUserIdentityMock=vi.hoisted(()=>vi.fn());
const getSupabaseServerClientMock=vi.hoisted(()=>vi.fn());
const canAccessOrganizationActionMock=vi.hoisted(()=>vi.fn(async()=>false));
const loadActionOrganizerIdsForActionMock=vi.hoisted(()=>vi.fn());
const rebuildUserGamificationBadgesMock = vi.hoisted(()=>vi.fn(async()=>({inserted:0})));
const refreshProgressionProfileMock=vi.hoisted(()=>vi.fn());
const reconcileActionParticipantImpactProgressionMock = vi.hoisted(() => vi.fn());
const verifyRateLimitMock = vi.hoisted(() => vi.fn());
const createServerRateLimitResponseMock = vi.hoisted(() => vi.fn());
export type GroupJoinAuditEntry = {
  operation?: string;
  actorUserId?: string;
  targetActionId?: string;
  targetUserId?: string;
  outcome?: string;
  reason?: string;
  details?: Record<string, unknown>;
  previousValue?: Record<string, unknown> | null;
  newValue?: Record<string, unknown> | null;
};
const appendActionModerationAuditMock = vi.hoisted(() =>
  vi.fn<(entry: GroupJoinAuditEntry) => Promise<void>>(),
);
const hasPersistedAdministrativeParticipantRejectionMock = vi.hoisted(() =>
  vi.fn(async () => false),
);
vi.mock("@clerk/nextjs/server", () => ({
  auth: authMock,
}));
vi.mock("@/lib/authz", () => ({
  getCurrentUserIdentity: getCurrentUserIdentityMock,
  requireAuthenticatedAccess: requireAuthenticatedAccessMock,
}));
vi.mock("@/lib/supabase/server", () => ({
  getSupabaseServerClient: getSupabaseServerClientMock,
}));
vi.mock("@/lib/organizations/service", () => ({ canAccessOrganizationAction: canAccessOrganizationActionMock }));
vi.mock("@/lib/actions/participation/organizers", () => ({
  loadCanonicalActionOrganizerIdsForAction: loadActionOrganizerIdsForActionMock,
}));
vi.mock("@/lib/gamification/reconciliation/progression-tracking", () => ({
  refreshProgressionProfile: refreshProgressionProfileMock,
  reconcileActionParticipantImpactProgression: reconcileActionParticipantImpactProgressionMock,
}));
vi.mock("@/lib/gamification/badges/rebuild", () => ({ rebuildUserGamificationBadges: rebuildUserGamificationBadgesMock }));
vi.mock("@/lib/rate-limit/server", () => ({
  verifyRateLimit: verifyRateLimitMock,
  createServerRateLimitResponse: createServerRateLimitResponseMock,
}));
vi.mock("@/lib/actions/moderation-audit", () => ({
  appendActionModerationAudit: appendActionModerationAuditMock,
  hasPersistedAdministrativeParticipantRejection: hasPersistedAdministrativeParticipantRejectionMock,
  normalizeModerationReason: (value: unknown, options?: { required?: boolean }) => {
    if (typeof value !== "string") {
      return null;
    }
    const normalized = value.trim();
    if (!normalized || (options?.required && normalized.length < 5)) {
      return null;
    }
    return normalized;
  },
}));
export type GroupJoinActionRow = { id: string; created_by_clerk_id: string | null; status: "pending" | "approved" | "rejected" | "cancelled"; notes: string | null; access_mode?: "public" | "invite_link" | "internal" | null; action_phase?: "pre_action" | "post_action_draft" | "post_action_complete"; published_at?: string | null; moderation_visibility?: "visible" | "hidden" | null; action_date?: string; event_start_time?: string | null };
export type GroupJoinParticipantRow = { id: string; created_at: string; updated_at?: string; action_id: string; user_id: string; joined_at?: string; participation_status?: "pending" | "confirmed" | "cancelled"; participation_source?: "group_form" | "admin" | "admin_override" | "import" | "post_action_claim"; registered_at?: string; registration_status?: "pending" | "confirmed" | "cancelled"; registration_source?: "group_form" | "admin" | "admin_override" | "import" };
export type GroupJoinProfileRow = { id: string; display_name: string | null; handle: string | null; previous_handle?: string | null };
export type GroupJoinSupabaseErrors = { actionLookup?: string; actionUpdate?: string; participantLookup?: string; participantUpdate?: string; participantInsert?: string; participantCount?: string };
type GroupJoinRegistrationSource = "group_form" | "admin" | "admin_override" | "import";
function toRegistrationSource(source: GroupJoinParticipantRow["participation_source"] | GroupJoinRegistrationSource | undefined): GroupJoinRegistrationSource { return source === "post_action_claim" || !source ? "group_form" : source; }
export const groupJoinMocks = { authMock,requireAuthenticatedAccessMock,getCurrentUserIdentityMock,getSupabaseServerClientMock,loadActionOrganizerIdsForActionMock,canAccessOrganizationActionMock,rebuildUserGamificationBadgesMock,refreshProgressionProfileMock,reconcileActionParticipantImpactProgressionMock,appendActionModerationAuditMock,hasPersistedAdministrativeParticipantRejectionMock,verifyRateLimitMock,createServerRateLimitResponseMock };
type GroupJoinRouteMethod = "DELETE" | "GET" | "PATCH" | "POST";
type GroupJoinRouteCallOptions = {
  requestActionId?: string;
  paramsActionId?: string;
  query?: string;
  body?: string | Record<string, unknown>;
};

export async function invokeGroupJoinRoute(
  method: GroupJoinRouteMethod,
  options: GroupJoinRouteCallOptions = {},
): Promise<Response> {
  const requestActionId = options.requestActionId ?? "action-1";
  const paramsActionId = options.paramsActionId ?? requestActionId;
  const request = new Request(
    `http://localhost/api/actions/${requestActionId}/group-join${options.query ?? ""}`,
    options.body === undefined
      ? { method }
      : {
          method,
          body: typeof options.body === "string" ? options.body : JSON.stringify(options.body),
        },
  );
  const context = { params: Promise.resolve({ actionId: paramsActionId }) };
  const route = await import("@/app/api/actions/[actionId]/group-join/route");
  switch (method) {
    case "DELETE":
      return callDelete(route, request, context);
    case "GET":
      return callGet(route, request, context);
    case "PATCH":
      return callPatch(route, request, context);
    case "POST":
      return callPost(route, request, context);
  }
}

export async function invokeGroupJoinRouteJson<T>(
  method: GroupJoinRouteMethod,
  options: GroupJoinRouteCallOptions = {},
): Promise<{ response: Response; body: T }> {
  const response = await invokeGroupJoinRoute(method, options);
  return { response, body: (await response.json()) as T };
}

function callDelete(route: typeof import("@/app/api/actions/[actionId]/group-join/route"), request: Request, context: { params: Promise<{ actionId: string }> }) {
  return route.DELETE(request, context);
}

function callGet(route: typeof import("@/app/api/actions/[actionId]/group-join/route"), request: Request, context: { params: Promise<{ actionId: string }> }) {
  return route.GET(request, context);
}

function callPatch(route: typeof import("@/app/api/actions/[actionId]/group-join/route"), request: Request, context: { params: Promise<{ actionId: string }> }) {
  return route.PATCH(request, context);
}

function callPost(route: typeof import("@/app/api/actions/[actionId]/group-join/route"), request: Request, context: { params: Promise<{ actionId: string }> }) {
  return route.POST(request, context);
}

export function createGroupJoinAction(params: { id?: string; createdByClerkId?: string | null; status?: GroupJoinActionRow["status"]; notes?: string | null; accessMode?: GroupJoinActionRow["access_mode"]; groupJoinEnabled?: boolean; actionPhase?: GroupJoinActionRow["action_phase"]; actionDate?: string; eventStartTime?: string | null; moderationVisibility?: GroupJoinActionRow["moderation_visibility"] }): GroupJoinActionRow {
  return {
    id: params.id ?? "action-1",
    created_by_clerk_id: params.createdByClerkId ?? "user-1",
    status: params.status ?? "approved",
    access_mode: params.accessMode ?? "public",
    action_phase: params.actionPhase ?? "pre_action",
    published_at: "2026-01-01T00:00:00.000Z",
    moderation_visibility: params.moderationVisibility ?? "visible",
    action_date: params.actionDate ?? "2026-09-13",
    event_start_time: params.eventStartTime ?? null,
    notes:
      params.notes ??
      appendActionMetadataToNotes("Observation", {
        groupJoinEnabled: params.groupJoinEnabled ?? true,
      }),
  };
}
export function createGroupJoinParticipant(params: { id?: string; created_at: string; updated_at?: string; action_id: string; user_id: string; joined_at?: string; participation_status?: "pending" | "confirmed" | "cancelled"; participation_source?: "group_form" | "admin" | "admin_override" | "import" | "post_action_claim"; registered_at?: string; registration_status?: "pending" | "confirmed" | "cancelled"; registration_source?: "group_form" | "admin" | "admin_override" | "import" }): GroupJoinParticipantRow {
  return {
    id: params.id ?? `participant-${params.user_id}`,
    created_at: params.created_at,
    updated_at: params.updated_at,
    action_id: params.action_id,
    user_id: params.user_id,
    joined_at: params.joined_at,
    participation_status: params.participation_status,
    participation_source: params.participation_source,
    registered_at: params.registered_at ?? params.joined_at ?? params.created_at,
    registration_status: params.registration_status ?? params.participation_status,
    registration_source: toRegistrationSource(params.registration_source ?? params.participation_source),
  };
}
export function createGroupJoinProfile(params: { id: string; display_name: string | null; handle: string | null; previous_handle?: string | null }): GroupJoinProfileRow {
  return { id: params.id,display_name: params.display_name,handle: params.handle,previous_handle: params.previous_handle ?? null };
}
export function createGroupJoinSupabaseMock(params: { action: GroupJoinActionRow; participants?: GroupJoinParticipantRow[]; registrations?: GroupJoinParticipantRow[]; profiles?: GroupJoinProfileRow[]; errors?: GroupJoinSupabaseErrors }) {
  return {
    rpc: vi.fn(async (functionName: string, args?: Record<string, unknown>): Promise<{ data: unknown; error: { message: string } | null }> => {
      if (functionName === "persist_action_participant_individual_impact") {
        if (params.errors?.participantUpdate) {
          return { data: null, error: { message: params.errors.participantUpdate } };
        }
        const participant = (params.participants ?? []).find((row) => row.id === args?.p_participant_id);
        const reviewerId = args?.p_reviewer_user_id;
        const authorized = args?.p_admin_override === true || reviewerId === params.action.created_by_clerk_id;
        if (
          !participant ||
          participant.action_id !== args?.p_action_id ||
          participant.participation_status !== "confirmed" ||
          params.action.status !== "approved" ||
          !authorized
        ) {
          return { data: { ok: false, code: "impact_target_not_eligible" }, error: null };
        }
        const mutableParticipant = participant as Record<string, unknown>;
        for (const [key, value] of Object.entries(args ?? {})) {
          if (key.startsWith("p_individual_")) {
            mutableParticipant[key.slice(2)] = value;
          }
        }
        participant.updated_at = "2026-06-04T12:00:00Z";
        return {
          data: {
            ok: true,
            id: participant.id,
            updatedAt: participant.updated_at,
            userId: participant.user_id,
          },
          error: null,
        };
      }
      if (functionName === "persist_action_participant_collection_status") {
        const participant = (params.participants ?? []).find((row) => row.id === args?.p_participant_id);
        const reviewerId = args?.p_reviewer_user_id;
        const authorized = args?.p_admin_override === true || reviewerId === params.action.created_by_clerk_id;
        if (
          !participant ||
          participant.action_id !== args?.p_action_id ||
          participant.participation_status !== "confirmed" ||
          params.action.status !== "approved" ||
          !authorized
        ) {
          return { data: { ok: false, code: "impact_target_not_eligible" }, error: null };
        }
        const mutableParticipant = participant as Record<string, unknown>;
        if (mutableParticipant.collection_status === args?.p_collection_status) {
          return { data: { ok: true, changed: false }, error: null };
        }
        mutableParticipant.collection_status = args?.p_collection_status;
        participant.updated_at = "2026-06-04T12:00:00Z";
        return { data: { ok: true, changed: true, id: participant.id, updatedAt: participant.updated_at }, error: null };
      }
      return { data: "conversation-test", error: null };
    }),
    from: vi.fn((table: string) => {
      if (table === "actions") {
        return createActionsChain(params.action, params.errors);
      }
      if (table === "action_participants") {
        return createParticipantsChain(params.participants ?? [], params.errors, "participants");
      }
      if (table === "action_registrations") {
        return createParticipantsChain(
          params.registrations ?? params.participants ?? [],
          params.errors,
          "registrations",
        );
      }
      if (table === "public_profiles") {
        return createProfilesChain(params.profiles ?? []);
      }
      if (table === "app_notifications") {
        return { insert: vi.fn(async () => ({ error: null })) };
      }
      throw new Error(`Unexpected table: ${table}`);
    }),
  };
}
export function seedGroupJoinTestDefaults() {
  vi.resetModules();
  vi.clearAllMocks();
  authMock.mockResolvedValue({ userId: "user-1" });
  requireAuthenticatedAccessMock.mockImplementation(async () => {
    try {
      const session = await authMock();
      return session.userId
        ? { ok: true, userId: session.userId }
        : { ok: false, status: 401, error: "Unauthorized" };
    } catch {
      return { ok: false, status: 401, error: "Unauthorized" };
    }
  });
  getCurrentUserIdentityMock.mockResolvedValue(null);
  canAccessOrganizationActionMock.mockResolvedValue(false);
  loadActionOrganizerIdsForActionMock.mockResolvedValue(["user-1"]);
  canAccessOrganizationActionMock.mockResolvedValue(false);
  refreshProgressionProfileMock.mockResolvedValue(undefined);
  reconcileActionParticipantImpactProgressionMock.mockResolvedValue(undefined);
  verifyRateLimitMock.mockResolvedValue({
    allowed: true,
    limit: 10,
    remaining: 9,
    reset: 1_700_000_060,
  });
  createServerRateLimitResponseMock.mockReturnValue(null);
}

export async function postActionGroupJoin(
  payload: Record<string, unknown> | string,
  options: { requestActionId?: string; paramsActionId?: string } = {},
) {
  return invokeGroupJoinRoute("POST", { ...options, body: payload });
}

export function seedApprovedActionParticipants(
  participants: GroupJoinParticipantRow[] = [],
  options: {
    createdByClerkId?: string;
    status?: "pending" | "approved" | "rejected" | "cancelled";
    actionPhase?: "pre_action" | "post_action_draft" | "post_action_complete";
    profiles?: ReturnType<typeof createGroupJoinProfile>[];
    errors?: Parameters<typeof createGroupJoinSupabaseMock>[0]["errors"];
  } = {},
): GroupJoinParticipantRow[] {
  getSupabaseServerClientMock.mockReturnValue(
    createGroupJoinSupabaseMock({
      action: createGroupJoinAction({
        createdByClerkId: options.createdByClerkId ?? "user-owner",
        status: options.status ?? "approved",
        actionPhase: options.actionPhase,
        groupJoinEnabled: true,
      }),
      participants,
      profiles: options.profiles,
      errors: options.errors,
    }),
  );
  return participants;
}

function createActionsChain(
  action: GroupJoinActionRow,
  errors?: GroupJoinSupabaseErrors,
) {
  const state = {
    notes: action.notes,
    pendingNotes: undefined as string | null | undefined,
    requestedId: null as string | null,
  };
  type SingleResult<T> = { data: T | null; error: { message: string } | null };
  type ActionChain = {
    select: (columns: string) => ActionChain;
    eq: (field: string, value: string) => ActionChain;
    maybeSingle: () => Promise<SingleResult<{
      id: string;
      created_by_clerk_id: string | null;
      status: "pending" | "approved" | "rejected" | "cancelled";
      notes: string | null;
      access_mode?: GroupJoinActionRow["access_mode"];
      action_phase?: GroupJoinActionRow["action_phase"];
      published_at?: string | null;
      moderation_visibility?: GroupJoinActionRow["moderation_visibility"];
      action_date?: string;
      event_start_time?: string | null;
    }>>;
    update: (payload: { notes: string | null }) => ActionChain;
    single: () => Promise<SingleResult<{
      id: string;
      notes: string | null;
    }>>;
  };
  const chain: ActionChain = {
    select: vi.fn(() => chain),
    eq: vi.fn((field: string, value: string) => {
      if (field === "id") {
        state.requestedId = value;
      }
      return chain;
    }),
    maybeSingle: vi.fn(async () =>
      errors?.actionLookup
        ? { data: null, error: { message: errors.actionLookup } }
        : state.requestedId && state.requestedId !== action.id
          ? { data: null, error: null }
        : {
            data: {
              id: action.id,
              created_by_clerk_id: action.created_by_clerk_id,
              status: action.status,
              notes: state.notes,
              access_mode: action.access_mode,
              action_phase: action.action_phase,
              published_at: action.published_at,
              moderation_visibility: action.moderation_visibility,
              action_date: action.action_date,
              event_start_time: action.event_start_time,
            },
            error: null,
          },
    ),
    update: vi.fn((payload: { notes: string | null }) => {
      state.pendingNotes = payload.notes;
      return chain;
    }),
    single: vi.fn(async () => {
      if (errors?.actionUpdate) {
        state.pendingNotes = undefined;
        return { data: null, error: { message: errors.actionUpdate } };
      }
      if (state.pendingNotes !== undefined) {
        state.notes = state.pendingNotes;
        state.pendingNotes = undefined;
      }
      return {
        data: {
          id: action.id,
          notes: state.notes,
        },
        error: null,
      };
    }),
  };
  return chain;
}

type GroupJoinStoreTable = "participants" | "registrations";

function normalizeGroupJoinStoreRow(
  row: GroupJoinParticipantRow,
  table: GroupJoinStoreTable,
) {
  const base = {
    ...row,
    id: row.id,
    created_at: row.created_at,
    updated_at: row.updated_at,
    action_id: row.action_id,
    user_id: row.user_id,
    joined_at: row.joined_at ?? row.created_at,
    participation_status: row.participation_status ?? "pending",
    participation_source: row.participation_source ?? "group_form",
  };
  if (table === "participants") {
    delete base.registered_at;
    delete base.registration_status;
    delete base.registration_source;
    return base;
  }
  return {
    ...base,
    registered_at: row.registered_at ?? row.joined_at ?? row.created_at,
    registration_status: row.registration_status ?? row.participation_status ?? "pending",
    registration_source: toRegistrationSource(row.registration_source ?? row.participation_source),
  };
}

function applyGroupJoinStoreUpdate(
  original: GroupJoinParticipantRow,
  pendingUpdate: Record<string, unknown>,
  table: GroupJoinStoreTable,
) {
  const isRegistration = table === "registrations";
  const joinedAt = isRegistration ? original.registered_at : original.joined_at;
  const nextJoinedAt = pendingUpdate[isRegistration ? "registered_at" : "joined_at"];
  Object.assign(original, pendingUpdate, {
    updated_at: "2026-06-04T12:00:00Z",
    ...(isRegistration
      ? { registered_at: typeof nextJoinedAt === "string" ? nextJoinedAt : joinedAt ?? original.created_at }
      : { joined_at: typeof nextJoinedAt === "string" ? nextJoinedAt : joinedAt ?? original.created_at }),
  });
  if (isRegistration) {
    if ("registration_status" in pendingUpdate) {
      original.registration_status = pendingUpdate["registration_status"] as GroupJoinParticipantRow["registration_status"];
      original.participation_status = original.registration_status;
    }
    if ("registration_source" in pendingUpdate) {
      original.registration_source = pendingUpdate["registration_source"] as GroupJoinParticipantRow["registration_source"];
      original.participation_source = original.registration_source;
    }
    original.joined_at = original.registered_at;
  } else {
    if ("participation_status" in pendingUpdate) {
      original.participation_status = pendingUpdate["participation_status"] as GroupJoinParticipantRow["participation_status"];
      original.registration_status = original.participation_status;
    }
    if ("participation_source" in pendingUpdate) {
      original.participation_source = pendingUpdate["participation_source"] as GroupJoinParticipantRow["participation_source"];
      original.registration_source = toRegistrationSource(original.participation_source);
    }
    original.registered_at = original.joined_at;
  }
}

type ParticipantChainState = {
  filters: Record<string, string>;
  inFilters: Record<string, string[]>;
  countRequested: boolean;
  limitValue: number | null;
  rangeFrom: number | null;
  rangeTo: number | null;
  inserting?: GroupJoinParticipantRow;
  pendingUpdate?: Record<string, unknown>;
  pendingInsert?: GroupJoinParticipantRow;
};

type ParticipantManyResult<T> = { data: T[]; error: null };
type ParticipantSingleResult<T> = { data: T | null; error: { message: string } | null };
type ParticipantChain = {
  select: (columns: string, options?: { count?: string; head?: boolean }) => ParticipantChain;
  eq: (field: string, value: string) => ParticipantChain;
  in: (field: string, values: string[]) => ParticipantChain;
  order: (field: string, options?: { ascending?: boolean }) => ParticipantChain;
  range: (from: number, to: number) => ParticipantChain;
  limit: (limit: number) => Promise<ParticipantManyResult<GroupJoinParticipantRow>>;
  maybeSingle: () => Promise<ParticipantSingleResult<GroupJoinParticipantRow>>;
  update: (values: Record<string, unknown>) => ParticipantChain;
  single: () => Promise<ParticipantSingleResult<GroupJoinParticipantRow>>;
  insert: (values: {
    action_id: string;
    user_id: string;
    joined_at?: string;
    participation_status?: "pending" | "confirmed" | "cancelled";
    participation_source?: "group_form" | "admin" | "admin_override" | "import" | "post_action_claim";
    registered_at?: string;
    registration_status?: "pending" | "confirmed" | "cancelled";
    registration_source?: "group_form" | "admin" | "admin_override" | "import";
  }) => ParticipantChain;
  then: (
    resolve: (value: { data: GroupJoinParticipantRow[] | null; count?: number; error: { message: string } | null }) => void,
    reject: (reason: unknown) => void,
  ) => Promise<void>;
};

function createParticipantsChain(
  participants: GroupJoinParticipantRow[],
  errors?: GroupJoinSupabaseErrors,
  table: GroupJoinStoreTable = "participants",
) {
  const state: ParticipantChainState = {
    filters: {},
    inFilters: {},
    countRequested: false,
    limitValue: null,
    rangeFrom: null,
    rangeTo: null,
  };
  const normalizeRow = (row: GroupJoinParticipantRow) =>
    normalizeGroupJoinStoreRow(row, table);
  const statusField = table === "registrations" ? "registration_status" : "participation_status";
  const buildFiltered = () =>
    participants.filter((row) => {
      const normalized = normalizeRow(row);
      if (
        table === "registrations" &&
        normalized.participation_source === "post_action_claim"
      ) {
        return false;
      }
      if (state.filters["action_id"] && normalized["action_id"] !== state.filters["action_id"]) {
        return false;
      }
      if (state.filters["user_id"] && normalized["user_id"] !== state.filters["user_id"]) {
        return false;
      }
      const normalizedStatus = table === "registrations"
        ? (normalized as { registration_status?: string }).registration_status
        : normalized.participation_status;
      if (state.filters[statusField] && normalizedStatus !== state.filters[statusField]) {
        return false;
      }
      const allowedStatuses = state.inFilters[statusField];
      if (allowedStatuses && (!normalizedStatus || !allowedStatuses.includes(normalizedStatus))) {
        return false;
      }
      const allowedActionIds = state.inFilters["action_id"];
      if (allowedActionIds && !allowedActionIds.includes(normalized["action_id"])) {
        return false;
      }
      const allowedUserIds = state.inFilters["user_id"];
      if (allowedUserIds && !allowedUserIds.includes(normalized["user_id"])) {
        return false;
      }
      return true;
    });
  const chain: ParticipantChain = {
    select: vi.fn((_: string, options?: { count?: string; head?: boolean }) => {
      state.countRequested = Boolean(options?.count || options?.head);
      return chain;
    }),
    eq: vi.fn((field: string, value: string) => {
      state.filters[field] = value;
      return chain;
    }),
    in: vi.fn((field: string, values: string[]) => {
      state.inFilters[field] = values;
      return chain;
    }),
    order: vi.fn(() => chain),
    range: vi.fn((from: number, to: number) => {
      state.rangeFrom = from;
      state.rangeTo = to;
      return chain;
    }),
    limit: vi.fn(async (limit: number) => {
      state.limitValue = limit;
      const filtered = buildFiltered();
      return {
        data: filtered.slice(0, limit).map((row) => normalizeRow(row)),
        error: null,
      };
    }),
    maybeSingle: vi.fn(async () => {
      if (errors?.participantLookup) {
        return { data: null, error: { message: errors.participantLookup } };
      }
      const filtered = buildFiltered();
      return {
        data: filtered[0] ? normalizeRow(filtered[0]) : null,
        error: null,
      };
    }),
    update: vi.fn((values: Record<string, unknown>) => {
      state.pendingUpdate = values;
      return chain;
    }),
    single: vi.fn(async () => {
        if (state.pendingUpdate) {
          if (errors?.participantUpdate) {
            state.pendingUpdate = undefined;
            return { data: null, error: { message: errors.participantUpdate } };
          }
          const original =
            participants.find((row) => {
              const normalized = normalizeRow(row);
              if (state.filters["action_id"] && normalized["action_id"] !== state.filters["action_id"]) {
                return false;
              }
              if (state.filters["user_id"] && normalized["user_id"] !== state.filters["user_id"]) {
                return false;
              }
              const normalizedStatus = table === "registrations"
                ? (normalized as { registration_status?: string }).registration_status
                : normalized.participation_status;
              if (state.filters[statusField] && normalizedStatus !== state.filters[statusField]) {
                return false;
              }
              return true;
            }) ?? null;
        if (original) {
          applyGroupJoinStoreUpdate(original, state.pendingUpdate, table);
        }
        state.pendingUpdate = undefined;
        return {
          data: original ? normalizeRow(original) : null,
          error: null,
        };
      }
      if (state.pendingInsert) {
        const inserting = state.pendingInsert;
        state.pendingInsert = undefined;
        if (errors?.participantInsert) {
          return { data: null, error: { message: errors.participantInsert } };
        }
        participants.push(inserting);
        return {
          data: normalizeRow(inserting),
          error: null,
        };
      }
      const filtered = buildFiltered();
      return {
        data: filtered[0] ? normalizeRow(filtered[0]) : null,
        error: null,
      };
    }),
    insert: vi.fn(
      (values: {
        action_id: string;
        user_id: string;
        joined_at?: string;
      participation_status?: "pending" | "confirmed" | "cancelled";
      participation_source?: "group_form" | "admin" | "admin_override" | "import" | "post_action_claim";
      registered_at?: string;
      registration_status?: "pending" | "confirmed" | "cancelled";
      registration_source?: "group_form" | "admin" | "admin_override" | "import";
      }) => {
        const joinedAt = values.joined_at ?? values.registered_at ?? "2026-06-04T12:00:00Z";
        const status = values.participation_status ?? values.registration_status ?? "confirmed";
        const source = values.participation_source ?? values.registration_source ?? "group_form";
        state.inserting = {
          id: `participant-${participants.length + 1}`,
          created_at: joinedAt,
          joined_at: joinedAt,
          participation_status: status,
          participation_source: source,
          registered_at: joinedAt,
          registration_status: status,
          registration_source: toRegistrationSource(source),
          action_id: values.action_id,
          user_id: values.user_id,
        };
        state.pendingInsert = state.inserting as GroupJoinParticipantRow;
        return chain;
      },
    ),
    then: (
      resolve: (value: {
        data: GroupJoinParticipantRow[] | null;
        count?: number;
        error: { message: string } | null;
      }) => void,
      reject: (reason: unknown) => void,
    ) =>
      Promise.resolve(
        errors?.participantCount && state.countRequested
          ? {
              data: null,
              count: undefined,
              error: { message: errors.participantCount },
            }
          : {
              data: state.countRequested
                ? null
                : (() => {
                    const filtered = buildFiltered();
                    const start = state.rangeFrom ?? 0;
                    const end = state.rangeTo === null ? undefined : state.rangeTo + 1;
                    return filtered
                      .slice(
                        state.rangeFrom === null ? 0 : start,
                        state.rangeFrom === null ? state.limitValue ?? undefined : end,
                      )
                      .map((row) => normalizeRow(row));
                  })(),
              count: buildFiltered().length,
              error: null,
            },
      ).then(resolve, reject),
  };
  return chain;
}
function createProfilesChain(profiles: GroupJoinProfileRow[]) {
  const state: {
    eqFilters: Record<string, string>;
    inFilters: Record<string, string[]>;
    orExpression: string | null;
  } = {
    eqFilters: {},
    inFilters: {},
    orExpression: null,
  };
  type ProfilesChain = {
    select: (columns: string) => ProfilesChain;
    eq: (field: string, value: string) => ProfilesChain;
    in: (field: string, values: string[]) => ProfilesChain;
    or: (expression: string) => ProfilesChain;
    limit: (limit: number) => Promise<{
      data: GroupJoinProfileRow[];
      error: null;
    }>;
    then: (
      resolve: (value: {
        data: GroupJoinProfileRow[];
        error: null;
      }) => void,
      reject: (reason: unknown) => void,
    ) => Promise<void>;
  };
  const chain = {
    select: vi.fn(() => chain),
    eq: vi.fn((field: string, value: string) => {
      state.eqFilters[field] = value;
      return chain;
    }),
    in: vi.fn((field: string, values: string[]) => {
      state.inFilters[field] = values;
      return chain;
    }),
    or: vi.fn((expression: string) => {
      state.orExpression = expression;
      return chain;
    }),
    limit: vi.fn(async (limit: number) => ({
      data: profiles
        .filter((profile) => {
          if (state.eqFilters["id"] && profile["id"] !== state.eqFilters["id"]) {
            return false;
          }
          if (state.eqFilters["handle"] && profile["handle"] !== state.eqFilters["handle"]) {
            return false;
          }
          if (state.eqFilters["previous_handle"] && profile["previous_handle"] !== state.eqFilters["previous_handle"]) {
            return false;
          }
          const allowedIds = state.inFilters["id"];
          if (allowedIds && !allowedIds.includes(profile["id"])) {
            return false;
          }
          if (state.orExpression) {
            const needle = state.orExpression.match(/%([^%]+)%/)?.[1]?.toLowerCase() ?? "";
            const display = (profile["display_name"] ?? "").toLowerCase();
            const handle = (profile["handle"] ?? "").toLowerCase();
            const previousHandle = (profile["previous_handle"] ?? "").toLowerCase();
            if (!display.includes(needle) && !handle.includes(needle) && !previousHandle.includes(needle)) {
              return false;
            }
          }
          return true;
        })
        .slice(0, limit),
      error: null,
    })),
    then: (
      resolve: (value: {
        data: GroupJoinProfileRow[];
        error: null;
      }) => void,
      reject: (reason: unknown) => void,
    ) =>
      Promise.resolve({
        data: profiles.filter((profile) => {
          if (state.eqFilters["id"] && profile["id"] !== state.eqFilters["id"]) {
            return false;
          }
          if (state.eqFilters["handle"] && profile["handle"] !== state.eqFilters["handle"]) {
            return false;
          }
          if (state.eqFilters["previous_handle"] && profile["previous_handle"] !== state.eqFilters["previous_handle"]) {
            return false;
          }
          const allowedIds = state.inFilters["id"];
          if (allowedIds && !allowedIds.includes(profile["id"])) {
            return false;
          }
          if (state.orExpression) {
            const needle = state.orExpression.match(/%([^%]+)%/)?.[1]?.toLowerCase() ?? "";
            const display = (profile["display_name"] ?? "").toLowerCase();
            const handle = (profile["handle"] ?? "").toLowerCase();
            const previousHandle = (profile["previous_handle"] ?? "").toLowerCase();
            if (!display.includes(needle) && !handle.includes(needle) && !previousHandle.includes(needle)) {
              return false;
            }
          }
          return true;
        }),
        error: null,
      }).then(resolve, reject),
  } as ProfilesChain;
  return chain;
}

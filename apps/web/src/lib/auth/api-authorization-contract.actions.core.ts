import type { ApiAuthorizationContract } from "./api-authorization-contract.types";

export const coreActionAuthorizationContract = {
  "actions/group-join": {
    GET: {
      expected: "Public joinable approved/pre-action read; private history only with session context",
      dimensions: ["public-safe", "ownership"],
      actual: "No mandatory handler gate; joinable read is public-safe and history is filtered by the optional current user",
      evidence: ["loadJoinableActions", "loadUserParticipationHistory"],
      evidenceScope: "module",
    },
    POST: {
      expected: "Authenticated user creates or reuses only their own participation",
      dimensions: ["authentication", "ownership"],
      actual: "requireAuthenticatedAccess + userId passed to joinActionParticipation",
      evidence: ["requireAuthenticatedAccess", "joinActionParticipation"],
    },
  },
  "actions/import": {
    POST: {
      expected: "ACTIVE_ROLE=admin|max plus mandatory import audit",
      dimensions: ["admin/creator role", "audit"],
      actual: "requireAdminAccess + normalizeExternalActionImport + createAction; the ingestion actor is audited but no synthetic action_organizers relation is created when the source organizer is unknown",
      evidence: ["requireAdminAccess", "normalizeExternalActionImport", "createAction", "auditImportFailure"],
      evidenceScope: "module",
    },
  },
  "actions/map/initial-nearest": {
    GET: {
      expected: "Public bounded validated/cleaned map read",
      dimensions: ["public-safe"],
      actual: "No session gate; bounded public-safe source projection",
      evidence: ["loadInitialPollutionItems"],
      evidenceScope: "module",
    },
  },
  "actions/map": {
    GET: {
      expected: "Public approved and visible actions plus validated/cleaned spots map read",
      dimensions: ["public-safe"],
      actual:
        "No session gate; status is normalized to approved and both snapshot/API and RPC projections enforce the public map boundary",
      evidence: [
        "parseMapActionsParams",
        "filterPublicMapResponse",
        "loadOrRefreshPublicSurfaceSnapshot",
        "actions_map_feed",
      ],
      evidenceScope: "module",
    },
  },
  "actions/map/pollution-score-references": {
    GET: {
      expected: "Public weekly pollution-score reference snapshot read",
      dimensions: ["public-safe"],
      actual:
        "No session gate; bounded persisted reference is served through the public map contract",
      evidence: ["loadPollutionScoreReferencesForMap"],
    },
  },
  "actions/prefill": {
    GET: {
      expected: "Authenticated user reads only their own prefill history",
      dimensions: ["authentication", "ownership"],
      actual: "requireAuthenticatedAccess + user-scoped fetchRecentActionsByUser",
      evidence: ["requireAuthenticatedAccess", "fetchRecentActionsByUser"],
      evidenceScope: "module",
    },
  },
  "actions/organizers": {
    GET: {
      expected: "Authenticated type-scoped organizer suggestions",
      dimensions: ["authentication", "ownership"],
      actual: "requireAuthenticatedAccess + type-scoped directory read; the service client is explicit after authentication",
      evidence: ["requireAuthenticatedAccess", "searchOrganizerDirectory"],
      evidenceScope: "module",
    },
    POST: {
      expected: "ACTIVE_ROLE=admin|max may create or reuse a canonical organizer directory entry",
      dimensions: ["authentication", "admin/creator role"],
      actual: "requireAdminAccess + strict name/type validation + createActionOrganizer; the service client remains server-only",
      evidence: ["requireAdminAccess", "parseJsonBodyWithValidation", "createActionOrganizer"],
      evidenceScope: "module",
    },
  },
  "actions/account-options": {
    GET: {
      expected: "Authenticated minimal Clerk account options for action participant and organizer selectors",
      dimensions: ["authentication"],
      actual: "requireAuthenticatedAccess + verifyRateLimit + bounded query/pagination + current-account exclusion + minimal public projection",
      evidence: ["requireAuthenticatedAccess", "verifyRateLimit", "parseOffset", "loadEligibleAccounts"],
      evidenceScope: "module",
    },
  },
  actions: {
    GET: {
      expected: "Public approved view; non-public statuses require central moderation permission",
      dimensions: ["public-safe", "authentication", "business permission"],
      actual: "Public snapshot for safe status; requireGlobalActionsModerationAccess for pending/rejected/all, backed by canModerateActionsGlobally",
      evidence: [
        "requireGlobalActionsModerationAccess",
        "requireAuthenticatedAccess",
        "canModerateActionsGlobally",
      ],
      evidenceScope: "module",
    },
    POST: {
      expected: "Authenticated creation owned by current user; every role follows the normal moderation flow",
      dimensions: ["authentication", "ownership"],
      actual: "requireActionRequestAccess preserves the web cookie and bounded Clerk Bearer transports; creator ownership is resolved from access.userId with explicit organizer fallback only",
      evidence: [
        "requireActionRequestAccess",
        "canManageActionsGlobally",
      ],
    },
  },
  "actions/[actionId]/audit": {
    GET: {
      expected: "Authenticated creator/organizer or admin/max action-audit read",
      dimensions: ["authentication", "business permission", "ownership", "audit"],
      actual: "requireAuthenticatedAccess + minimized owner/organizer history or full canViewActionModerationAudit journal",
      evidence: [
        "requireAuthenticatedAccess",
        "canViewActionAudit",
        "canViewActionModerationAudit",
      ],
      evidenceScope: "module",
    },
  },
  "actions/[actionId]/cancel": {
    POST: {
      expected: "ACTIVE_ROLE=admin|max may cancel only a published future pre-action after explicit confirmation",
      dimensions: ["authentication", "admin/creator role", "business permission", "audit"],
      actual: "requireAdminAccess + future pre-action cancellation guard + appendActionModerationAudit",
      evidence: ["requireAdminAccess", "cancelFutureAction", "appendActionModerationAudit"],
      evidenceScope: "module",
    },
  },
  "actions/[actionId]/group-join": {
    PATCH: {
      expected: "Authenticated creator/organizer or admin/max participant-review permission; admin participant override is audited",
      dimensions: ["authentication", "business permission", "ownership", "participant override", "audit"],
      actual: "requireAuthenticatedAccess + canReviewActionParticipants/canOverrideActionParticipants + appendActionModerationAudit",
      evidence: [
        "requireAuthenticatedAccess",
        "canReviewActionParticipants",
        "canOverrideActionParticipants",
        "appendActionModerationAudit",
      ],
      evidenceScope: "module",
    },
    GET: {
      expected: "Public action shell; participant queue/search is conditional on reviewer permission",
      dimensions: ["public-safe", "authentication", "business permission", "ownership"],
      actual: "Optional current-user context; queue/search is returned only after resolveReviewerAccess",
      evidence: [
        "resolveReviewerAccess",
        "canReviewActionParticipants",
        "canOverrideActionParticipants",
      ],
      evidenceScope: "module",
    },
    POST: {
      expected: "Authenticated creator/organizer or admin/max participant-review permission; admin participant override is audited",
      dimensions: ["authentication", "business permission", "ownership", "participant override", "audit"],
      actual: "requireAuthenticatedAccess + canReviewActionParticipants/canOverrideActionParticipants + appendActionModerationAudit",
      evidence: [
        "requireAuthenticatedAccess",
        "canReviewActionParticipants",
        "canOverrideActionParticipants",
        "appendActionModerationAudit",
      ],
      evidenceScope: "module",
    },
    DELETE: {
      expected: "Authenticated user cancels only their own participation",
      dimensions: ["authentication", "ownership"],
      actual: "requireAuthenticatedAccess + current userId passed to cancelActionParticipation",
      evidence: ["requireAuthenticatedAccess", "cancelActionParticipation"],
    },
  },
  "actions/[actionId]/participation-claim": {
    POST: {
      expected: "Authenticated member submits an organizer-provided present roster id without roster search; an authorized review is required before participation is confirmed",
      dimensions: ["authentication", "ownership", "business permission", "audit"],
      actual: "requireAuthenticatedAccess + rate limit + opaque roster UUID + service-only atomic claim RPC; review trigger links attendance with participation confirmation",
      evidence: [
        "requireAuthenticatedAccess",
        "verifyRateLimit",
        "rosterEntryId",
        "claimFinishedActionParticipation",
        "appendParticipationClaimAudit",
      ],
      evidenceScope: "module",
    },
  },
  "actions/[actionId]/participant-impact": {
    PATCH: {
      expected: "Authenticated action organizer or admin/max records an individual measurement only for a confirmed target participation; ordinary participants are denied",
      dimensions: ["authentication", "business permission", "ownership", "participant override", "audit"],
      actual: "requireAuthenticatedAccess + shared resolveReviewerAccess + confirmed participant guard + appendActionModerationAudit",
      evidence: [
        "requireAuthenticatedAccess",
        "resolveReviewerAccess",
        "participation_status !== \"confirmed\"",
        "appendActionModerationAudit",
      ],
      evidenceScope: "module",
    },
  },
  "actions/[actionId]": {
    GET: {
      expected: "Authenticated creator/organizer/admin/max or explicitly delegated action-form editor reads the form",
      dimensions: ["authentication", "business permission", "ownership"],
      actual: "requireActionRequestAccess preserves the web cookie and bounded Clerk Bearer transports before canEditActionForm",
      evidence: ["requireActionRequestAccess", "canEditActionForm"],
    },
    PATCH: {
      expected: "Authenticated creator/organizer/admin/max or delegated editor can edit allowed pre/post form fields; protected relations stay manager-only and admin/max validated-impact correction is explicit, reasoned and audited",
      dimensions: ["authentication", "business permission", "ownership", "validated impact correction", "audit"],
      actual: "requireActionRequestAccess preserves the web cookie and bounded Clerk Bearer transports before canEditActionForm; delegated payloads strip unchanged protected relations and reject changes; approved impact changes still require canEditValidatedImpact, a reason and appendActionModerationAudit",
      evidence: [
        "requireActionRequestAccess",
        "canManageAction",
        "canEditActionForm",
        "canManageActionsGlobally",
        "canEditValidatedImpact",
        "appendActionModerationAudit",
        "preparePatchMutation",
        "executePreparedActionUpdate",
      ],
      handlerEvidence: ["requireActionRequestAccess", "executePatchRequest"],
      evidenceScope: "module",
    },
  },
  "actions/[actionId]/branding": {
    GET: {
      expected: "Public-safe verified organization branding for one action, with malformed identifiers returning an empty projection",
      dimensions: ["public-safe"],
      actual: "UUID validation precedes projectVerifiedActionBranding; the bounded projection exposes only verified organizations and responses do not enter a shared cache",
      evidence: ["projectVerifiedActionBranding", "Cache-Control", "private, no-store"],
    },
  },
  "actions/[actionId]/administrative-requirements": {
    GET: {
      expected: "Public future pre-actions expose only administrative status; admin/max/elu and canonical organizers also receive canValidate",
      dimensions: ["public-safe", "business permission", "ownership"],
      actual: "loadAdministrativeAction service-side visibility check + isPublishedFuturePreAction + canValidateActionAdministrativeRequirements; only status, validatedAt and canValidate are returned",
      evidence: [
        "loadAdministrativeAction",
        "isPublishedFuturePreAction",
        "canValidateActionAdministrativeRequirements",
        "loadCanonicalActionOrganizerIdsForAction",
      ],
    },
    POST: {
      expected: "Authenticated admin/max/elu or canonical action organizer/coorganizer validates a pre-action administrative state",
      dimensions: ["authentication", "business permission", "audit"],
      actual: "requireAuthenticatedAccess + canValidateActionAdministrativeRequirements against action_organizers + service-role atomic validation RPC; repeated validation is idempotent",
      evidence: [
        "requireAuthenticatedAccess",
        "canValidateActionAdministrativeRequirements",
        "loadCanonicalActionOrganizerIdsForAction",
        "validate_action_administrative_requirements",
      ],
    },
  },
  "actions/[actionId]/collection-contributors": {
    PUT: {
      expected: "Only an action manager can explicitly revise collection contributors",
      dimensions: ["authentication", "business permission", "audit", "ownership"],
      actual: "requireActionRequestAccess supplies the actor to set_action_collection_contributors, which locks the action and checks management, declared identities and the expected selection",
      evidence: ["requireActionRequestAccess", "set_action_collection_contributors"],
      evidenceScope: "module",
    },
  },
  "actions/[actionId]/participation-structure": {
    GET: {
      expected: "A confirmed participant can read their own structure choice after completion",
      dimensions: ["authentication", "ownership"],
      actual: "requireAuthenticatedAccess and action_participation_structure_choice restrict the private response to the authenticated participant",
      evidence: ["requireAuthenticatedAccess", "action_participation_structure_choice", "private, no-store"],
      evidenceScope: "module",
    },
    PUT: {
      expected: "A confirmed participant can revise only their own action-local structure choice",
      dimensions: ["authentication", "ownership", "audit"],
      actual: "requireAuthenticatedAccess supplies the actor to action_participation_structure_choice, which checks confirmation, declared structure and revision under lock",
      evidence: ["requireAuthenticatedAccess", "action_participation_structure_choice", "private, no-store"],
      evidenceScope: "module",
    },
  },
  "actions/[actionId]/attendance-registry": {
    GET: {
      expected: "The creator and verified coorganizers may manage the private preparation register; operational attendance mutations remain limited to action managers; linked account categories require active action-scoped consent",
      dimensions: ["authentication", "business permission", "ownership"],
      actual: "requireActionRequestAccess + canManageActionFormEditors (creator, verified coorganizer, or global action admin) run before the service-only registry read; the response is private no-store and reprojects account categories from current preference and action/user consent",
      evidence: ["requireActionRequestAccess", "canManageActionFormEditors", "canManageAction", "listActionAttendanceEntries", "projectAttendanceAccountDemographics", "private, no-store"],
      evidenceScope: "module",
    },
    POST: {
      expected: "The creator and verified coorganizers may mutate preparation entries, teams, and coorganizer relations; only action managers may mark attendance or assign operational roles; coorganizer writes are individual, transactional, audited, idempotent, and permission-checked in the RPC",
      dimensions: ["authentication", "business permission", "ownership", "audit"],
      actual: "requireActionRequestAccess + canManageActionFormEditors authorize preparation writes; mark and field_roles_set additionally require canManageAction; manual account linking and individual structure assignment are denied; team structure changes use a permission-checked RPC",
      evidence: ["requireActionRequestAccess", "canManageActionFormEditors", "canManageAction", "mutate_action_attendance_entry_coorganizer", "set_action_attendance_team_structure", "privateRegistryJson", "projectAttendanceAccountDemographics", "private, no-store"],
      evidenceScope: "module",
    },
  },
} as const satisfies ApiAuthorizationContract;

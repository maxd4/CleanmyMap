import type { ApiAuthorizationContract } from "./api-authorization-contract.types";
import { actionMediaAuthorizationContract } from "./api-authorization-contract.action-media";
import { actionFormEditorsAuthorizationContract } from "./api-authorization-contract.action-form-editors";
import { actionRoleAttestationsAuthorizationContract } from "./api-authorization-contract.role-attestations";
import { schoolAttestationAuthorizationContract } from "./api-authorization-contract.school-attestation";

export const actionsAuthorizationContract = {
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
      actual: "requireActionRequestAccess + canManageActionFormEditors authorize preparation writes; mark and field_roles_set additionally require canManageAction; the organizer_set and link RPCs recheck creator/coorganizer/global-manager scope while locking the action and participant, then audit the coorganization and account reconciliation atomically",
      evidence: ["requireActionRequestAccess", "canManageActionFormEditors", "canManageAction", "mutate_action_attendance_entry_coorganizer", "link_action_attendance_entry_and_reconcile_coorganizer", "privateRegistryJson", "projectAttendanceAccountDemographics", "private, no-store"],
      evidenceScope: "module",
    },
  },
  "actions/[actionId]/equipment-needs": {
    GET: {
      expected: "Authenticated action manager reads private needs and aggregates; published eligible public volunteer, authorized organization member, or confirmed invite-link participant reads only their own promise and public need fields",
      dimensions: ["authentication", "business permission", "ownership"],
      actual: "requireActionRequestAccess + canonical action manager ownership; volunteers require a visible published future pre-action, with organization membership for internal actions or confirmed registration for invite-link actions; service-only read RPC omits aggregates for volunteers",
      evidence: ["requireActionRequestAccess", "canManageAction", "isPublishedFuturePreAction", "canAccessOrganizationAction", "readActionRegistrationRecord", "get_action_equipment_needs"],
      evidenceScope: "module",
    },
    POST: {
      expected: "Authorized volunteers replace or withdraw only their own commitment; only action managers record receipts with the current need revision",
      dimensions: ["authentication", "business permission", "ownership"],
      actual: "requireActionRequestAccess + volunteer visibility/organization/registration gates; promise RPC receives authenticated user id; receipt RPC is manager-only and revision-checked",
      evidence: ["requireActionRequestAccess", "canManageAction", "isPublishedFuturePreAction", "canAccessOrganizationAction", "readActionRegistrationRecord", "set_action_equipment_commitment", "set_action_equipment_received"],
      evidenceScope: "module",
    },
  },
  ...actionFormEditorsAuthorizationContract,
  ...schoolAttestationAuthorizationContract,
  "actions/[actionId]/formalities": {
    GET: {
      expected: "Authenticated owner/organizer or admin/max action-management read of the local-formalities workflow",
      dimensions: ["authentication", "business permission", "ownership"],
      actual: "requireActionRequestAccess (Clerk session or Bearer token) + loadActionById + canonical organizer resolution + canManageAction; only pre-action formalities state is returned",
      evidence: [
        "requireActionRequestAccess",
        "loadActionById",
        "loadCanonicalActionOrganizerIdsForAction",
        "canManageAction",
      ],
      evidenceScope: "module",
    },
    PATCH: {
      expected: "Authenticated owner/organizer or admin/max action-management update of facts and user formalities state",
      dimensions: ["authentication", "business permission", "ownership"],
      actual: "requireActionRequestAccess (Clerk session or Bearer token) + loadActionById + canonical organizer resolution + canManageAction before persisted qualification/workflow update",
      evidence: [
        "requireActionRequestAccess",
        "loadActionById",
        "loadCanonicalActionOrganizerIdsForAction",
        "canManageAction",
      ],
      evidenceScope: "module",
    },
  },
  "actions/[actionId]/route-version": {
    GET: {
      expected: "Authenticated owner/organizer or admin/max action-management read of the active route version and freshness signals",
      dimensions: ["authentication", "business permission", "ownership"],
      actual: "requireAuthenticatedAccess + loadActionById + canonical organizer resolution + canManageAction + isPublishedFuturePreAction; only the action's route-version state is returned",
      evidence: [
        "requireAuthenticatedAccess",
        "loadActionById",
        "loadCanonicalActionOrganizerIdsForAction",
        "canManageAction",
        "isPublishedFuturePreAction",
      ],
      evidenceScope: "module",
    },
    POST: {
      expected: "Authenticated owner/organizer or admin/max action-management refresh of a published future action route version",
      dimensions: ["authentication", "business permission", "ownership"],
      actual: "requireAuthenticatedAccess + loadActionById + canonical organizer resolution + canManageAction + isPublishedFuturePreAction before route-version persistence",
      evidence: [
        "requireAuthenticatedAccess",
        "loadActionById",
        "loadCanonicalActionOrganizerIdsForAction",
        "canManageAction",
        "isPublishedFuturePreAction",
      ],
      evidenceScope: "module",
    },
  },
  "actions/[actionId]/publish": {
    POST: {
      expected: "Authenticated owner/organizer or explicit admin/max pre-action publication",
      dimensions: ["authentication", "business permission", "ownership"],
      actual: "requireActionRequestAccess preserves the web cookie and bounded Clerk Bearer transports before canManageAction, with canPublishPreAction keeping moderation and publication separate",
      evidence: ["requireActionRequestAccess", "canManageAction", "canPublishPreAction"],
      evidenceScope: "method",
    },
  },
  "actions/[actionId]/retrospective": {
    GET: {
      expected: "Authenticated action actor or authorized organizer reads the private retrospective draft",
      dimensions: ["authentication", "business permission", "ownership"],
      actual: "requireAuthenticatedAccess + loadRetrospectiveWriteContext before the service projection",
      evidence: ["requireAuthenticatedAccess", "loadRetrospectiveWriteContext", "loadActionRetrospectiveForActor"],
      evidenceScope: "module",
    },
    PUT: {
      expected: "Authenticated action actor or authorized organizer saves the private retrospective draft",
      dimensions: ["authentication", "business permission", "ownership"],
      actual: "requireAuthenticatedAccess + loadRetrospectiveWriteContext + server schema validation before saveActionRetrospective",
      evidence: ["requireAuthenticatedAccess", "loadRetrospectiveWriteContext", "parseJsonBodyWithValidation", "saveActionRetrospective"],
      evidenceScope: "module",
    },
    POST: {
      expected: "Authenticated action actor or authorized organizer publishes an eligible retrospective",
      dimensions: ["authentication", "business permission", "ownership"],
      actual: "requireAuthenticatedAccess + loadRetrospectiveWriteContext before publishActionRetrospective",
      evidence: ["requireAuthenticatedAccess", "loadRetrospectiveWriteContext", "publishActionRetrospective"],
      evidenceScope: "module",
    },
  },
  "actions/[actionId]/rides": {
    GET: {
      expected: "Authenticated confirmed member reads only the private ride projection for a public future action",
      dimensions: ["authentication", "ownership", "business permission"],
      actual: "requireActionRequestAccess + confirmed-registration/action-state checks before service-role read",
      evidence: ["resolveRideAuth"],
      handlerEvidence: ["resolveRideAuth"],
    },
    POST: {
      expected: "Authenticated confirmed member creates their own bounded ride for an eligible future action",
      dimensions: ["authentication", "ownership", "business permission"],
      actual: "requireActionRequestAccess + confirmed-registration/action-state checks + server payload validation",
      evidence: ["resolveRideAuth"],
      handlerEvidence: ["resolveRideAuth"],
    },
  },
  "actions/[actionId]/rides/[rideId]": {
    PATCH: {
      expected: "Authenticated ride driver modifies or closes only their own ride under the canonical SQL guards",
      dimensions: ["authentication", "ownership", "business permission"],
      actual: "requireActionRequestAccess + driver ownership in service/RPC + transactional update/transition",
      evidence: ["resolveRideAuth"],
      handlerEvidence: ["resolveRideAuth"],
    },
    DELETE: {
      expected: "Authenticated ride driver cancels only their own ride and triggers idempotent passenger information",
      dimensions: ["authentication", "ownership", "business permission"],
      actual: "requireActionRequestAccess + driver ownership in transition_action_ride; cancellation notification is transaction-scoped",
      evidence: ["resolveRideAuth"],
      handlerEvidence: ["resolveRideAuth"],
    },
  },
  "actions/[actionId]/rides/[rideId]/requests": {
    POST: {
      expected: "Authenticated confirmed member creates only one active request on another member's eligible open ride",
      dimensions: ["authentication", "ownership", "business permission"],
      actual: "requireActionRequestAccess + confirmed-registration/action-state checks + server payload validation and database uniqueness",
      evidence: ["resolveRideAuth"],
      handlerEvidence: ["resolveRideAuth"],
    },
  },
  "actions/[actionId]/rides/[rideId]/requests/[requestId]": {
    PATCH: {
      expected: "Authenticated driver accepts/declines their ride requests or passenger withdraws their own request",
      dimensions: ["authentication", "ownership", "business permission"],
      actual: "requireActionRequestAccess + request/ride ownership in server-only transactional RPC",
      evidence: ["resolveRideAuth"],
      handlerEvidence: ["resolveRideAuth"],
    },
  },
  "actions/[actionId]/rides/[rideId]/contact": {
    GET: {
      expected: "Authenticated confirmed ride actor resolves only the accepted counterparty for an existing private DM",
      dimensions: ["authentication", "ownership", "business permission"],
      actual: "requireActionRequestAccess + confirmed membership + accepted request relationship before minimal recipient projection",
      evidence: ["resolveRideAuth"],
      handlerEvidence: ["resolveRideAuth"],
    },
  },
  "actions/invitations": {
    GET: {
      expected: "Authenticated recipient-only read of pending manual action invitations",
      dimensions: ["authentication", "ownership"],
      actual: "Clerk auth userId + service-only recipient-scoped pending invitation RPC",
      evidence: ["auth", "list_pending_action_invitations_for_recipient"],
      evidenceScope: "module",
    },
    PATCH: {
      expected: "Authenticated recipient-only atomic and idempotent invitation decision",
      dimensions: ["authentication", "ownership"],
      actual: "Clerk auth userId + recipient-scoped respond_to_action_invitation RPC",
      evidence: ["auth", "respond_to_action_invitation"],
      evidenceScope: "module",
    },
  },
  "actions/[actionId]/invite-link": {
    GET: {
      expected: "Authenticated action owner/organizer or admin/max reads the private invitation-link state",
      dimensions: ["authentication", "business permission", "ownership"],
      actual: "requireActionRequestAccess + loadActionById + canonical organizer resolution + canManageAction before the link-state projection",
      evidence: [
        "requireActionRequestAccess",
        "loadActionById",
        "loadCanonicalActionOrganizerIdsForAction",
        "canManageAction",
      ],
      evidenceScope: "module",
    },
    POST: {
      expected: "Authenticated action owner/organizer or admin/max creates a private invitation link only for an eligible pre-action",
      dimensions: ["authentication", "business permission", "ownership"],
      actual: "requireActionRequestAccess + canManageAction + pre-action invite-link eligibility guard + create_action_invitation_link RPC",
      evidence: [
        "requireActionRequestAccess",
        "canManageAction",
        "action_phase !== \"pre_action\"",
        "create_action_invitation_link",
      ],
      evidenceScope: "module",
    },
    DELETE: {
      expected: "Authenticated action owner/organizer or admin/max revokes the private invitation link",
      dimensions: ["authentication", "business permission", "ownership"],
      actual: "requireActionRequestAccess + canManageAction + revoke_action_invitation_link RPC",
      evidence: [
        "requireActionRequestAccess",
        "canManageAction",
        "revoke_action_invitation_link",
      ],
      evidenceScope: "module",
    },
  },
  "actions/[actionId]/private-code": {
    GET: {
      expected: "Authenticated action owner/organizer or admin/max reads only whether its private code is active and its expiry",
      dimensions: ["authentication", "business permission", "ownership"],
      actual: "requireActionRequestAccess + loadActionById + canonical organizer IDs + canManageAction; no code or hash in response",
      evidence: ["requireActionRequestAccess", "loadActionById", "canManageAction", "access_code_expires_at"],
      evidenceScope: "module",
    },
    POST: {
      expected: "Authenticated action owner/organizer or admin/max rotates a private access code without storing its plaintext",
      dimensions: ["authentication", "business permission", "ownership"],
      actual: "requireActionRequestAccess + canManageAction + strict format + server HMAC + service-only set_action_private_access_code RPC",
      evidence: ["requireActionRequestAccess", "canManageAction", "hashPrivateAccessCode", "set_action_private_access_code"],
      evidenceScope: "module",
    },
  },
  "actions/private-code": {
    POST: {
      expected: "Fail-closed rate-limited short-code lookup returns a bounded private projection; registration requires Clerk and is directly confirmed atomically",
      dimensions: ["authentication", "public-safe"],
      actual: "8-character allowlisted code + HMAC lookup + 5/300-second fail-closed rate limit + minimal preview; register intent rechecks the code under the existing idempotent private registration RPC with authenticated userId",
      evidence: ["verifyRateLimit", "isPrivateAccessCodeFormat", "hashPrivateAccessCode", "request_private_action_registration", "requireActionRequestAccess"],
      evidenceScope: "module",
    },
  },
  "actions/invite/[token]": {
    GET: {
      expected: "Public bounded projection for a valid, unrevoked private invitation token",
      dimensions: ["public-safe"],
      actual: "strict invitation-token format/hash lookup + revoked/action-state checks before minimal projection",
      evidence: ["isInvitationTokenFormat", "hashInvitationToken", "minimalProjection"],
      evidenceScope: "module",
    },
    POST: {
      expected: "Authenticated recipient requests a private pre-action registration or a permitted post-action claim through a valid invitation token",
      dimensions: ["authentication", "ownership"],
      actual: "requireActionRequestAccess + valid invitation-state resolution + recipient-bound pre-action registration RPC or token-bound atomic private post-action claim RPC/audit flow",
      evidence: [
        "requireActionRequestAccess",
        "isInvitationTokenFormat",
        "request_private_action_registration",
        "claimFinishedActionParticipation",
        "appendParticipationClaimAudit",
      ],
      evidenceScope: "module",
    },
  },
  "actions/registration-requests": {
    GET: {
      expected: "Authenticated creator/organizer or admin/max read of still-pending group_form requests",
      dimensions: ["authentication", "business permission", "ownership"],
      actual: "Clerk auth userId + service-only reviewer-scoped pending registration RPC; the projection rechecks the canonical registration and current reviewer rights",
      evidence: ["auth", "list_pending_action_registration_requests_for_reviewer"],
      evidenceScope: "module",
    },
  },
  "actions/post-action-prompts": {
    GET: {
      expected: "Authenticated confirmed-registration recipient read of still-actionable final-result prompts",
      dimensions: ["authentication", "ownership"],
      actual: "Clerk auth userId + service-only recipient-scoped public-result prompt RPC",
      evidence: ["auth", "list_pending_action_result_prompts_for_recipient"],
      evidenceScope: "module",
    },
    PATCH: {
      expected: "Authenticated confirmed-registration recipient response that either creates a pending post_action_claim or closes only the prompt",
      dimensions: ["authentication", "ownership", "business permission"],
      actual: "Clerk auth userId + recipient-bound atomic respond_to_action_result_prompt RPC",
      evidence: ["auth", "respond_to_action_result_prompt"],
      evidenceScope: "module",
    },
  },
  "actions/post-action-claims": {
    GET: {
      expected: "Authenticated action creator/organizer or admin/max read of still-pending post_action_claim review cards",
      dimensions: ["authentication", "business permission", "ownership"],
      actual: "Clerk auth userId + service-only reviewer-scoped pending post_action_claim RPC",
      evidence: ["auth", "list_pending_post_action_claims_for_reviewer"],
      evidenceScope: "module",
    },
  },
  "actions/[actionId]/day": {
    GET: {
      expected: "Authenticated action organizer or confirmed registration recipient read of the operational briefing",
      dimensions: ["authentication", "business permission", "ownership"],
      actual: "requireActionRequestAccess preserves the web cookie and bounded Clerk Bearer transports before canManageAction for organizers; otherwise public visibility plus confirmed action_registrations; projection contains no private notes and performs no attendance mutation",
      evidence: ["requireActionRequestAccess", "canManageAction", "isPublicActionReferenceAvailable", "readActionRegistrationRecord"],
      evidenceScope: "module",
    },
  },
  "actions/[actionId]/accessibility-support": {
    GET: {
      expected: "Confirmed participant reads their own private functional-support request, or authorized action manager reads requests scoped to that action",
      dimensions: ["authentication", "business permission", "ownership"],
      actual: "requireAuthenticatedAccess + canonical action-manager authorization; participant requests are loaded only by the session userId and organizer projection is action-scoped",
      evidence: ["requireAuthenticatedAccess", "resolveOrganizerAccess", "loadOwnActionAccessibilitySupportRequest", "loadActionAccessibilitySupportRequestsForOrganizer"],
      evidenceScope: "module",
    },
    PUT: {
      expected: "Confirmed participant replaces only their own functional needs and explicit day-tracking consent",
      dimensions: ["authentication", "business permission", "ownership"],
      actual: "requireAuthenticatedAccess + saveActionAccessibilitySupportRequest validates the allowlisted needs and reads confirmed registration before service-role upsert",
      evidence: ["requireAuthenticatedAccess", "saveActionAccessibilitySupportRequest"],
      evidenceScope: "module",
    },
    PATCH: {
      expected: "Authorized action manager records an allowlisted manual check-in only for an unexpired consented request scoped to the action",
      dimensions: ["authentication", "business permission", "ownership"],
      actual: "requireAuthenticatedAccess + canonical action-manager authorization + validated fields; service update rechecks action scope, explicit consent and retention window",
      evidence: ["requireAuthenticatedAccess", "resolveOrganizerAccess", "updateActionAccessibilityCheckIn"],
      evidenceScope: "module",
    },
    DELETE: {
      expected: "Authenticated participant deletes only their own action-scoped support request",
      dimensions: ["authentication", "ownership"],
      actual: "requireAuthenticatedAccess + deleteOwnActionAccessibilitySupportRequest scopes deletion to the action and Clerk session userId",
      evidence: ["requireAuthenticatedAccess", "deleteOwnActionAccessibilitySupportRequest"],
      evidenceScope: "module",
    },
  },
  "actions/[actionId]/accessibility-observations": {
    GET: {
      expected: "Action creator or canonical organizer reads declared measures and only current matching observations",
      dimensions: ["authentication", "business permission", "ownership"],
      actual: "requireAuthenticatedAccess + resolveAccessibilitySupportOrganizerAccess applies canonical action-manager authorization before returning the minimal current observation projection",
      evidence: ["requireAuthenticatedAccess", "resolveAccessibilitySupportOrganizerAccess", "getActionAccessibilityObservationState"],
      evidenceScope: "module",
    },
    PATCH: {
      expected: "Authorized action manager records an observation only for the current stable measurement definition and exact action revision",
      dimensions: ["authentication", "business permission", "ownership"],
      actual: "requireAuthenticatedAccess + resolveAccessibilitySupportOrganizerAccess + updateActionAccessibilityObservation validates stable definition identity, non-future date and compare-and-swap revision",
      evidence: ["requireAuthenticatedAccess", "resolveAccessibilitySupportOrganizerAccess", "updateActionAccessibilityObservation"],
      evidenceScope: "module",
    },
  },
  "actions/[actionId]/field-roles": {
    GET: {
      expected: "Authenticated confirmed volunteer reads own per-action responsibilities, or authorized action manager reads the confirmed roster",
      dimensions: ["authentication", "business permission", "ownership"],
      actual: "requireActionRequestAccess + resolveActionFieldRoleAccess enforces action ownership/organizer relation or confirmed registration before the minimal field-role projection",
      evidence: ["requireActionRequestAccess", "resolveActionFieldRoleAccess", "loadActionFieldRoleState"],
      evidenceScope: "module",
    },
    PUT: {
      expected: "Legacy per-account role replacement is retired; operational assignments can only be changed on attendance entries in the authorized registry",
      dimensions: ["authentication", "business permission", "ownership"],
      actual: "requireActionRequestAccess + explicit private 409 response directing users to the team editor; the legacy per-account write endpoint performs no mutation",
      evidence: ["requireActionRequestAccess", "409", "responsabilités opérationnelles se gèrent depuis les équipes", "private, no-store"],
    },
  },
  "actions/[actionId]/field-roles/transfer": {
    POST: {
      expected: "Primary organizer, action creator, or admin/max proposes an explicit primary-organizer transfer to an existing coorganizer",
      dimensions: ["authentication", "business permission", "ownership", "audit"],
      actual: "requireActionRequestAccess + resolveActionFieldRoleAccess + primary/creator/global guard + transactional propose_action_field_role_transfer RPC",
      evidence: ["requireActionRequestAccess", "resolveActionFieldRoleAccess", "proposeActionFieldRoleTransfer"],
    },
    PATCH: {
      expected: "Successor accepts or authorized actor rejects a pending primary-organizer transfer",
      dimensions: ["authentication", "business permission", "ownership", "audit"],
      actual: "requireActionRequestAccess + resolveActionFieldRoleAccess + action-scoped transactional respond_action_field_role_transfer RPC; PostgreSQL rechecks the lifecycle, proposal ownership and terminal decision before mutating",
      evidence: ["requireActionRequestAccess", "resolveActionFieldRoleAccess", "respondToActionFieldRoleTransfer"],
    },
  },
  "actions/[actionId]/buddy": {
    GET: {
      expected: "Authenticated confirmed registrant reads only their private buddy state for an eligible future action",
      dimensions: ["authentication", "business permission", "ownership"],
      actual: "requireAuthenticatedAccess + loadActionBuddyState scopes availability, own request and own proposals to the Clerk session identity; no public mentor list is returned",
      evidence: ["requireAuthenticatedAccess", "loadActionBuddyState"],
      evidenceScope: "module",
    },
    POST: {
      expected: "Confirmed registrant creates one own open buddy request for an eligible future action",
      dimensions: ["authentication", "business permission", "ownership"],
      actual: "requireAuthenticatedAccess + createActionBuddyRequest uses only the Clerk session userId and the database partial unique index rejects a second active request",
      evidence: ["requireAuthenticatedAccess", "createActionBuddyRequest"],
      evidenceScope: "module",
    },
    DELETE: {
      expected: "Confirmed request owner cancels only their own buddy request without reopening it",
      dimensions: ["authentication", "business permission", "ownership", "audit"],
      actual: "requireAuthenticatedAccess + cancelActionBuddyRequest action-scopes the request by the session userId and preserves the cancelled history",
      evidence: ["requireAuthenticatedAccess", "cancelActionBuddyRequest"],
      evidenceScope: "module",
    },
  },
  "actions/[actionId]/buddy/availability": {
    PUT: {
      expected: "Confirmed registrant publishes only their own private mentor availability for an eligible future action",
      dimensions: ["authentication", "business permission", "ownership"],
      actual: "requireAuthenticatedAccess + setActionBuddyAvailability derives mentor_user_id exclusively from the Clerk session and writes through service_role",
      evidence: ["requireAuthenticatedAccess", "setActionBuddyAvailability"],
      evidenceScope: "module",
    },
    DELETE: {
      expected: "Authenticated user withdraws only their own availability, including after new requests close",
      dimensions: ["authentication", "ownership", "audit"],
      actual: "requireAuthenticatedAccess + removeActionBuddyAvailability filters action_id and the session userId; browser roles have no direct table grant",
      evidence: ["requireAuthenticatedAccess", "removeActionBuddyAvailability"],
      evidenceScope: "module",
    },
  },
  "actions/[actionId]/buddy/requests/[requestId]/proposals": {
    POST: {
      expected: "Confirmed available mentor creates one pending proposal for an open request in the same action",
      dimensions: ["authentication", "business permission", "ownership"],
      actual: "requireAuthenticatedAccess + createActionBuddyProposal verifies action/request scope, confirmed registration, availability and self-match before the pending partial unique index",
      evidence: ["requireAuthenticatedAccess", "createActionBuddyProposal"],
      evidenceScope: "module",
    },
  },
  "actions/[actionId]/buddy/proposals/[proposalId]/accept": {
    POST: {
      expected: "Request owner accepts one proposal through the server-only transactional matching RPC",
      dimensions: ["authentication", "business permission", "ownership", "audit"],
      actual: "requireAuthenticatedAccess + requester ownership check + service-only accept_action_buddy_proposal; PostgreSQL rechecks eligibility, locks resources deterministically and protects active matches with constraints",
      evidence: ["requireAuthenticatedAccess", "acceptActionBuddyProposal"],
      evidenceScope: "module",
    },
  },
  "actions/[actionId]/buddy/proposals/[proposalId]/reject": {
    POST: {
      expected: "Request owner rejects only a pending proposal received for their own action buddy request",
      dimensions: ["authentication", "business permission", "ownership", "audit"],
      actual: "requireAuthenticatedAccess + requester ownership and action-scoped request checks in rejectActionBuddyProposal",
      evidence: ["requireAuthenticatedAccess", "rejectActionBuddyProposal"],
      evidenceScope: "module",
    },
  },
  "actions/[actionId]/buddy/proposals/[proposalId]/decline": {
    POST: {
      expected: "Only the proposed mentor declines their own pending proposal",
      dimensions: ["authentication", "business permission", "ownership", "audit"],
      actual: "requireAuthenticatedAccess + proposal ownership and action-scoped request checks in declineActionBuddyProposal",
      evidence: ["requireAuthenticatedAccess", "declineActionBuddyProposal"],
      evidenceScope: "module",
    },
  },
  "actions/[actionId]/buddy/proposals/[proposalId]": {
    DELETE: {
      expected: "Only the proposed mentor withdraws their own pending proposal and retains its history",
      dimensions: ["authentication", "business permission", "ownership", "audit"],
      actual: "requireAuthenticatedAccess + proposal ownership and action-scoped request checks in withdrawActionBuddyProposal; terminal proposals cannot be rewritten",
      evidence: ["requireAuthenticatedAccess", "withdrawActionBuddyProposal"],
      evidenceScope: "module",
    },
  },
  ...actionRoleAttestationsAuthorizationContract,
  ...actionMediaAuthorizationContract,
  "actions/[actionId]/duplicate": {
    GET: {
      expected: "Authenticated creator/organizer or admin/max read of a sanitized reuse prefill; terminal actions and outsiders are denied",
      dimensions: ["authentication", "business permission", "ownership"],
      actual: "requireAuthenticatedAccess + loadActionById + canonical organizer resolution + canManageAction + terminal-state guard before buildActionDuplicatePrefill",
      evidence: ["requireAuthenticatedAccess", "loadActionById", "loadCanonicalActionOrganizerIdsForAction", "canManageAction", "buildActionDuplicatePrefill"],
      evidenceScope: "module",
    },
  },
  "actions/[actionId]/public": {
    GET: {
      expected: "Public-safe dynamic action reference projection; inaccessible actions return a neutral not-found response",
      dimensions: ["public-safe"],
      actual: "loadActionById + isPublicActionReferenceAvailable before buildPublicActionReference; no private preparation or measurements are returned",
      evidence: ["loadActionById", "isPublicActionReferenceAvailable", "buildPublicActionReference"],
      evidenceScope: "module",
    },
  },
  "actions/[actionId]/participant-visibility": {
    GET: {
      expected: "Only the authenticated holder can read their own action visibility consent",
      dimensions: ["authentication", "ownership"],
      actual: "requireAuthenticatedAccess + action/user predicate on a server-only consent table + private no-store response",
      evidence: ["requireAuthenticatedAccess", "action_participant_visibility_consents", "private, no-store"],
      evidenceScope: "module",
    },
    PATCH: {
      expected: "Only the authenticated holder can opt in or revoke; enabling also requires current server-verified age eligibility and confirmed action participation",
      dimensions: ["authentication", "business permission", "ownership"],
      actual: "requireAuthenticatedAccess + Clerk eligibility + service-only set_action_participant_visibility_consent RPC with the authenticated user id",
      evidence: ["requireAuthenticatedAccess", "getUserOptionalConsentEligibility", "set_action_participant_visibility_consent", "p_user_id: access.userId"],
      evidenceScope: "module",
    },
  },
  "actions/[actionId]/demographic-share-consent": {
    GET: {
      expected: "Only the authenticated account holder can read their own private demographic sharing consent for this action; the decision is never reusable across actions",
      dimensions: ["authentication", "ownership"],
      actual: "requireActionRequestAccess + action/user predicates on the private consent row + private no-store response to prevent shared-cache disclosure",
      evidence: ["requireActionRequestAccess", "action_attendance_demographic_share_consents", "eq(\"user_id\", access.userId)", "private, no-store"],
      evidenceScope: "module",
    },
    POST: {
      expected: "Only the authenticated account holder with action manager access or confirmed registration can explicitly grant their own demographic sharing consent for one action; it authorizes no other action or account",
      dimensions: ["authentication", "ownership", "audit"],
      actual: "requireActionRequestAccess + resolveActionFieldRoleAccess checks action manager or confirmed registration before the action/user-scoped consent upsert; DELETE remains available to the holder after access loss",
      evidence: ["requireActionRequestAccess", "resolveActionFieldRoleAccess", "action_attendance_demographic_share_consents", "consent_version", "consented_at", "private, no-store"],
      evidenceScope: "module",
    },
    DELETE: {
      expected: "The authenticated account holder can always revoke their own consent for this action, including after action participation or access changes",
      dimensions: ["authentication", "ownership", "audit"],
      actual: "requireActionRequestAccess + action/user-scoped revocation timestamp update without an action-membership prerequisite + private no-store response",
      evidence: ["requireActionRequestAccess", "action_attendance_demographic_share_consents", "revoked_at", "eq(\"user_id\", access.userId)", "private, no-store"],
      evidenceScope: "module",
    },
  },
} as const satisfies ApiAuthorizationContract;

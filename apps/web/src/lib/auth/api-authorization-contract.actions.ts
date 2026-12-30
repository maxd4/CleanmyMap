import { actionBuddyAuthorizationContract } from "./api-authorization-contract.action-buddy";
import type { ApiAuthorizationContract } from "./api-authorization-contract.types";
import { actionMediaAuthorizationContract } from "./api-authorization-contract.action-media";
import { actionFormEditorsAuthorizationContract } from "./api-authorization-contract.action-form-editors";
import { actionRoleAttestationsAuthorizationContract } from "./api-authorization-contract.role-attestations";
import { schoolAttestationAuthorizationContract } from "./api-authorization-contract.school-attestation";
import { actionConsentAuthorizationContract } from "./api-authorization-contract.action-consents";
import { actionReferenceAuthorizationContract } from "./api-authorization-contract.action-references";

import { coreActionAuthorizationContract } from "./api-authorization-contract.actions.core";
export const actionsAuthorizationContract = {
  "organizations/[organizationId]/action-templates": {
    GET: {
      expected: "Active organization owners and managers read only their own active sanitized action templates",
      dimensions: ["authentication", "business permission", "ownership"],
      actual: "requireAuthenticatedAccess + authenticated rate limit + active owner/manager membership + private no-store projection",
      evidence: ["requireOrganizationManager", "listOrganizations", "sanitizeActionTemplateConfig"],
      handlerEvidence: ["requireAuthenticatedAccess", "enforceServerRateLimitForAuthenticatedUser", "listActionTemplates", "private, no-store"],
      evidenceScope: "module",
    },
    POST: {
      expected: "Active organization owners and managers create a strict blank template or derive one only from an action they manage in the same organization",
      dimensions: ["authentication", "business permission", "ownership"],
      actual: "strict Zod discriminated union + authenticated rate limit + owner/manager membership + canonical action manager and organization-link checks + shared sanitizer",
      evidence: ["requireOrganizationManager", "canManageAction", "sanitizeActionTemplateConfig", "action_organizations"],
      handlerEvidence: ["requireAuthenticatedAccess", "enforceServerRateLimitForAuthenticatedUser", "createBlankActionTemplate", "createActionTemplateFromAction", "safeParse", "private, no-store"],
      evidenceScope: "module",
    },
  },
  "organizations/[organizationId]/action-templates/[templateId]": {
    PATCH: {
      expected: "Active organization owners and managers update only an active template in their organization using strict sanitized configuration",
      dimensions: ["authentication", "business permission", "ownership"],
      actual: "requireAuthenticatedAccess + authenticated rate limit + organization-scoped template lookup + strict Zod patch + shared sanitizer + private no-store response",
      evidence: ["requireOrganizationManager", "loadTemplate", "sanitizeActionTemplateConfig"],
      handlerEvidence: ["requireAuthenticatedAccess", "enforceServerRateLimitForAuthenticatedUser", "updateActionTemplate", "safeParse", "private, no-store"],
      evidenceScope: "module",
    },
    DELETE: {
      expected: "Active organization owners and managers archive only an active template in their organization without changing actions",
      dimensions: ["authentication", "business permission", "ownership"],
      actual: "requireAuthenticatedAccess + authenticated rate limit + organization-scoped soft archive + private no-store response",
      evidence: ["requireOrganizationManager", "archiveActionTemplate", "archived_at"],
      handlerEvidence: ["requireAuthenticatedAccess", "enforceServerRateLimitForAuthenticatedUser", "archiveActionTemplate", "private, no-store"],
      evidenceScope: "module",
    },
  },
  "organizations/[organizationId]/action-templates/[templateId]/duplicate": {
    POST: {
      expected: "Active organization owners and managers duplicate only a current template inside that same organization",
      dimensions: ["authentication", "business permission", "ownership"],
      actual: "strict Zod name + authenticated rate limit + organization-scoped source lookup + sanitized copied configuration + private no-store response",
      evidence: ["requireOrganizationManager", "loadTemplate", "sanitizeActionTemplateConfig"],
      handlerEvidence: ["requireAuthenticatedAccess", "enforceServerRateLimitForAuthenticatedUser", "duplicateActionTemplate", "safeParse", "private, no-store"],
      evidenceScope: "module",
    },
  },
  "organizations/[organizationId]/action-templates/[templateId]/prefill": {
    GET: {
      expected: "Active organization owners and managers receive an independent sanitized create-form prefill for a current template in their organization",
      dimensions: ["authentication", "business permission", "ownership"],
      actual: "authenticated rate limit + organization-scoped current-template lookup + fresh sanitized projection + private no-store response",
      evidence: ["requireOrganizationManager", "loadTemplate", "readActionTemplatePrefill", "sanitizeActionTemplateConfig"],
      handlerEvidence: ["requireAuthenticatedAccess", "enforceServerRateLimitForAuthenticatedUser", "readActionTemplatePrefill", "private, no-store"],
      evidenceScope: "module",
    },
  },
  ...coreActionAuthorizationContract,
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
  ...actionBuddyAuthorizationContract,
  ...actionRoleAttestationsAuthorizationContract,
  ...actionMediaAuthorizationContract,
  ...actionConsentAuthorizationContract,
  ...actionReferenceAuthorizationContract,
} as const satisfies ApiAuthorizationContract;

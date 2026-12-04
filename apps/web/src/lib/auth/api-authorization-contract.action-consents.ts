export const actionConsentAuthorizationContract = {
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
      evidence: ["requireActionRequestAccess", "action_attendance_demographic_share_consents", 'eq("user_id", access.userId)', "private, no-store"],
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
      evidence: ["requireActionRequestAccess", "action_attendance_demographic_share_consents", "revoked_at", 'eq("user_id", access.userId)', "private, no-store"],
      evidenceScope: "module",
    },
  },
} as const;

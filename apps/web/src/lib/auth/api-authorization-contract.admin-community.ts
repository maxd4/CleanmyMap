import type { ApiAuthorizationContract } from "./api-authorization-contract.types";

export const adminCommunityAuthorizationContract = {
  "admin/brigade-verte": {
    GET: {
      expected: "Admin/creator role for Brigade Verte qualification search and inspection",
      dimensions: ["admin/creator role"],
      actual: "requireCreatorAccess",
      evidence: ["requireCreatorAccess"],
    },
    POST: {
      expected: "Admin/creator role plus justification URL/reason and mandatory operation audit",
      dimensions: ["admin/creator role", "audit"],
      actual: "requireCreatorAccess + appendAdminOperationAudit",
      evidence: ["appendAdminOperationAudit"],
      evidenceScope: "module",
      handlerEvidence: ["requireCreatorAccess", "qualifyBrigadeAction", "revokeBrigadeQualification"],
    },
  },
  "admin/codex-usage": {
    GET: {
      expected: "Admin-like role",
      dimensions: ["admin/creator role"],
      actual: "requireAdminAccess",
      evidence: ["requireAdminAccess"],
    },
    POST: {
      expected: "Admin-like role",
      dimensions: ["admin/creator role"],
      actual: "requireAdminAccess",
      evidence: ["requireAdminAccess"],
    },
  },
  "admin/creator-inbox": {
    GET: {
      expected: "Admin-like access",
      dimensions: ["admin/creator role"],
      actual: "requireAdminAccess",
      evidence: ["requireAdminAccess"],
    },
    PATCH: {
      expected: "Admin-like inbox actions with audit; feedback qualification reserved to the canonical max identity",
      dimensions: ["admin/creator role", "ownership", "audit"],
      actual: "requireAdminAccess + isImuOwnerIdentity for qualification + transactional qualifyCommunityBugReport; other inbox actions use appendDecisionAudit",
      evidence: ["requireAdminAccess", "isImuOwnerIdentity", "handleCreatorInboxFeedback", "appendDecisionAudit"],
    },
  },
  "admin/legal-content-reports/decision": {
    POST: {
      expected: "Décision de modération réservée à un admin canonique et auditée",
      dimensions: ["admin/creator role", "audit"],
      actual: "requireAdminAccess + getCurrentUserIdentity + appendDecisionAudit",
      evidence: [
        "requireAdminAccess",
        "getCurrentUserIdentity",
        "appendDecisionAudit",
      ],
    },
  },
  "admin/environmental-impact": {
    POST: {
      expected: "Admin-like role",
      dimensions: ["admin/creator role"],
      actual: "requireAdminAccess",
      evidence: ["requireAdminAccess"],
    },
  },
  "admin/external-sync": {
    GET: {
      expected: "Admin-like role for external action sync state inspection",
      dimensions: ["admin/creator role"],
      actual: "requireAdminAccess",
      evidence: ["requireAdminAccess"],
    },
    POST: {
      expected: "Admin-like role with rate limit and operation audit for external sync commands",
      dimensions: ["admin/creator role", "audit"],
      actual: "requireAdminAccess + enforceServerRateLimitForAuthenticatedUser + appendAdminOperationAudit",
      evidence: [
        "requireAdminAccess",
        "enforceServerRateLimitForAuthenticatedUser",
        "appendAdminOperationAudit",
      ],
    },
  },
  "admin/free-plan-services": {
    GET: {
      expected: "Admin-like role",
      dimensions: ["admin/creator role"],
      actual: "requireAdminAccess",
      evidence: ["requireAdminAccess"],
    },
    POST: {
      expected: "Admin-like role",
      dimensions: ["admin/creator role"],
      actual: "Delegates to GET, preserving requireAdminAccess",
      evidence: ["requireAdminAccess"],
      evidenceScope: "module",
      delegatesTo: "GET",
    },
  },
  "admin/moderation": {
    POST: {
      expected: "Admin-like role plus confirmation/reason and mandatory operation audit",
      dimensions: ["admin/creator role", "audit"],
      actual: "requireAdminAccess + appendAdminOperationAudit/action moderation audit",
      evidence: ["appendAdminOperationAudit"],
      evidenceScope: "module",
      handlerEvidence: ["requireAdminAccess", "parseModerationRequest", "executeModeration"],
    },
  },
  "admin/moderation/pollution-records": {
    GET: {
      expected: "Admin-only bounded audit projection of eligible pollution reference records",
      dimensions: ["admin/creator role", "audit"],
      actual: "requireAdminAccess before a service_role RPC; private no-store response",
      evidence: ["requireAdminAccess"],
      evidenceScope: "module",
      handlerEvidence: ["requireAdminAccess", "loadActionPollutionReferenceRecords"],
    },
  },
  "admin/operations": {
    GET: {
      expected: "Admin-like role for audit-log read",
      dimensions: ["admin/creator role", "audit"],
      actual: "requireAdminAccess + listAdminOperationAuditPage",
      evidence: ["requireAdminAccess", "listAdminOperationAuditPage"],
    },
  },
  "admin/ops-health-digest": {
    GET: {
      expected: "Canonical IMU owner admin session reads a private operational and data-integrity aggregate without PII or secret values",
      dimensions: ["admin/creator role", "ownership"],
      actual: "enforceServerRateLimit + requireAdminAccess + getCurrentUserIdentity + isImuOwnerIdentity + bounded read-only aggregate projection",
      evidence: ["enforceServerRateLimit", "requireAdminAccess", "getCurrentUserIdentity", "isImuOwnerIdentity", "buildOpsHealthDigest"],
      evidenceScope: "module",
      handlerEvidence: ["enforceServerRateLimit", "requireAdminAccess", "isImuOwnerIdentity", "buildOpsHealthDigest"],
    },
  },
  "admin/organizations/bootstrap": {
    GET: {
      expected: "Admin reads a minimized, private list of accepted organization applications for manual mandate review",
      dimensions: ["admin/creator role"],
      actual: "requireAdminAccess + authenticated rate limit + accepted company application filter + no-store response",
      evidence: ["requireAdminAccess", "enforceServerRateLimitForAuthenticatedUser"],
      evidenceScope: "method",
      handlerEvidence: ["requireAdminAccess", "enforceServerRateLimitForAuthenticatedUser"],
    },
    POST: {
      expected: "Admin verifies an accepted organization mandate or directory claim and exact organizer identity before creating or updating the private organization; the submitting or claimant account receives the verified membership",
      dimensions: ["admin/creator role", "audit"],
      actual: "requireAdminAccess + authenticated rate limit + accepted partner/source or directory claim checks + legal identity and founder checks + service-only bootstrap_organization_atomic and review_organization_directory_claim RPCs",
      evidence: ["bootstrap_organization_atomic", "review_organization_directory_claim"],
      evidenceScope: "module",
      handlerEvidence: [
        "requireAdminAccess",
        "enforceServerRateLimitForAuthenticatedUser",
        "bootstrapAcceptedEntry",
        "reviewClaim",
      ],
    },
  },
  "admin/organizations/branding": {
    GET: {
      expected: "Admin-only read of organization branding applications with authenticated rate limiting and private no-store responses",
      dimensions: ["admin/creator role"],
      actual: "requireAdminAccess + authenticated rate limit + listAdminOrganizationBranding + private no-store response",
      evidence: ["requireAdminAccess", "enforceServerRateLimitForAuthenticatedUser", "listAdminOrganizationBranding", "private, no-store"],
    },
    PATCH: {
      expected: "Admin-only review of one strictly validated organization branding decision with authenticated rate limiting and private no-store responses",
      dimensions: ["admin/creator role", "audit"],
      actual: "requireAdminAccess + authenticated rate limit + organizationBrandingReviewSchema + reviewOrganizationBranding + private no-store response",
      evidence: ["requireAdminAccess", "enforceServerRateLimitForAuthenticatedUser", "safeParse", "reviewOrganizationBranding", "private, no-store"],
      evidenceScope: "module",
      handlerEvidence: ["requireAdminAccess", "enforceServerRateLimitForAuthenticatedUser", "safeParse", "reviewOrganizationBranding"],
    },
  },
  "admin/partners/institutional-relations": {
    GET: {
      expected: "Admin-like role for private institutional relations read",
      dimensions: ["admin/creator role"],
      actual: "requireAdminAccess",
      evidence: ["requireAdminAccess"],
    },
    POST: {
      expected: "Admin-like role plus operation audit for institutional relation write",
      dimensions: ["admin/creator role", "audit"],
      actual: "requireAdminAccess + appendAdminOperationAudit",
      evidence: ["appendAdminOperationAudit"],
      evidenceScope: "module",
      handlerEvidence: ["requireAdminAccess", "parseInstitutionalPayload", "persistInstitutionalContact", "persistInstitutionalFact"],
    },
    PATCH: {
      expected: "Admin-like role plus reason and operation audit for fact review",
      dimensions: ["admin/creator role", "audit"],
      actual: "requireAdminAccess + appendAdminOperationAudit",
      evidence: ["requireAdminAccess", "appendAdminOperationAudit"],
    },
  },
  "admin/partners/published-directory": {
    POST: {
      expected: "Admin-like role plus confirmation/reason and operation audit",
      dimensions: ["admin/creator role", "audit"],
      actual: "requireAdminAccess + appendAdminOperationAudit",
      evidence: ["requireAdminAccess", "appendAdminOperationAudit"],
    },
  },
  "admin/promotion-requests": {
    GET: {
      expected: "ACTIVE_ROLE=max",
      dimensions: ["admin/creator role"],
      actual: "getCurrentUserIdentity must resolve canonical max with activeRole=max and the exact IMU owner id via isImuOwnerIdentity; authenticated distributed rate limit is enforced before listing",
      evidence: ["getCurrentUserIdentity", "isImuOwnerIdentity", "enforceServerRateLimitForAuthenticatedUser"],
    },
    POST: {
      expected: "ACTIVE_ROLE=max plus operation audit",
      dimensions: ["admin/creator role", "audit"],
      actual: "getCurrentUserIdentity must resolve canonical max with activeRole=max and the exact IMU owner id via isImuOwnerIdentity + authenticated distributed rate limit + appendAdminOperationAudit",
      evidence: ["getCurrentUserIdentity", "isImuOwnerIdentity", "enforceServerRateLimitForAuthenticatedUser", "appendAdminOperationAudit"],
      evidenceScope: "module",
      handlerEvidence: [
        "getCurrentUserIdentity",
        "isImuOwnerIdentity",
        "enforceServerRateLimitForAuthenticatedUser",
        "respondToPromotionRejection",
        "respondToPromotionAcceptance",
      ],
    },
  },
  "admin/referrals.csv": {
    GET: {
      expected: "Admin-like role",
      dimensions: ["admin/creator role"],
      actual: "requireAdminAccess",
      evidence: ["requireAdminAccess"],
    },
  },
  "admin/role-accounts": {
    GET: {
      expected: "ACTIVE_ROLE=max for the dedicated privileged-role management surface",
      dimensions: ["admin/creator role"],
      actual: "requireCreatorAccess checks ACTIVE_ROLE=max and an authenticated distributed rate limit is enforced before listing",
      evidence: ["requireCreatorAccess", "enforceServerRateLimitForAuthenticatedUser"],
    },
    POST: {
      expected: "ACTIVE_ROLE=max plus operation audit and self-target protection; target role is elu or admin only",
      dimensions: ["admin/creator role", "ownership", "audit"],
      actual: "requireCreatorAccess checks ACTIVE_ROLE=max + authenticated distributed rate limit + appendAdminOperationAudit",
      evidence: ["requireCreatorAccess", "enforceServerRateLimitForAuthenticatedUser", "appendAdminOperationAudit"],
      evidenceScope: "method",
    },
  },
  "admin/storage-usage": {
    GET: {
      expected: "Admin-like role",
      dimensions: ["admin/creator role"],
      actual: "requireAdminAccess",
      evidence: ["requireAdminAccess"],
    },
    POST: {
      expected: "Admin-like role",
      dimensions: ["admin/creator role"],
      actual: "requireAdminAccess",
      evidence: ["requireAdminAccess"],
    },
  },
  "admin/triage-digest": {
    GET: {
      expected: "Dedicated read-only agent bearer token or canonical IMU owner admin session",
      dimensions: ["bearer token", "admin/creator role", "ownership"],
      actual: "enforceServerRateLimit + timingSafeEqual dedicated bearer token or requireAdminAccess + isImuOwnerIdentity; read-only structured projection without free text, page paths or report identifiers",
      evidence: ["enforceServerRateLimit", "timingSafeEqual", "requireAdminAccess", "isImuOwnerIdentity", "getSupabaseServerClient"],
      evidenceScope: "module",
      handlerEvidence: ["enforceServerRateLimit", "authorizeTriageDigest", "parseLimit"],
    },
  },
  "community/bug-reports": {
    GET: {
      expected: "Authenticated owner-only feedback history with minimal projection",
      dimensions: ["authentication", "ownership"],
      actual: "requireAuthenticatedAccess + server-bound submittedByUserId + bounded keyset pagination + public-safe qualification projection",
      evidence: ["requireAuthenticatedAccess", "submittedByUserId", "listCommunityBugReportsForUser"],
    },
    POST: {
      expected: "Authenticated user submits a report attributed to their current identity",
      dimensions: ["authentication", "ownership"],
      actual: "auth() + submittedByUserId from current session",
      evidence: ["auth()", "submittedByUserId"],
    },
    PATCH: {
      expected: "Max role plus operation audit for status moderation",
      dimensions: ["admin/creator role", "audit"],
      actual: "getCurrentUserActiveRole must resolve max + appendAdminOperationAudit",
      evidence: ["getCurrentUserActiveRole", "appendAdminOperationAudit"],
      evidenceScope: "module",
    },
  },
  "community/page-evaluations": {
    GET: {
      expected: "Public-safe aggregate evaluation summary or authenticated owner's private evaluation",
      dimensions: ["public-safe", "authentication", "ownership"],
      actual: "Public aggregate projection; mine=true requires auth() and filters by the current session userId; private response is no-store",
      evidence: ["auth()", "userId", "submitted_by_user_id", "private, no-store", "buildPageEvaluationSummary"],
    },
    PUT: {
      expected: "Authenticated user upserts only their own strictly validated page evaluation with rate limiting",
      dimensions: ["authentication", "ownership", "business permission"],
      actual: "withServerRateLimit + auth() + strict Zod parse + current session userId on upsert",
      evidence: ["withServerRateLimit", "auth()", "parseJsonBodyWithSchema", "submitted_by_user_id", "onConflict"],
    },
    DELETE: {
      expected: "Authenticated user deletes only their own page evaluation with rate limiting",
      dimensions: ["authentication", "ownership", "business permission"],
      actual: "withServerRateLimit + auth() + strict Zod parse + current session userId ownership predicate",
      evidence: ["withServerRateLimit", "auth()", "parseJsonBodyWithSchema", "submitted_by_user_id"],
    },
  },
  "community/bug-reports/[reportId]/screenshot": {
    GET: {
      expected: "Feedback screenshot read by its owner or an authorized admin, with a short-lived signed URL",
      dimensions: ["authentication", "ownership", "admin/creator role"],
      actual: "requireActionRequestAccess + getBugReportScreenshot owner/admin check",
      evidence: ["requireActionRequestAccess", "getBugReportScreenshot"],
    },
    DELETE: {
      expected: "Screenshot deletion by the feedback owner only",
      dimensions: ["authentication", "ownership"],
      actual: "requireActionRequestAccess + deleteBugReportScreenshot owner check",
      evidence: ["requireActionRequestAccess", "deleteBugReportScreenshot"],
    },
  },
  "community/bug-reports/[reportId]/screenshot/intent": {
    POST: {
      expected: "Bug feedback owner receives a bounded signed upload intent",
      dimensions: ["authentication", "ownership"],
      actual: "requireActionRequestAccess + createBugReportScreenshotUploadIntent owner and server-side file validation",
      evidence: ["requireActionRequestAccess", "createBugReportScreenshotUploadIntent"],
    },
  },
  "community/bug-reports/[reportId]/screenshot/finalize": {
    POST: {
      expected: "Bug feedback owner finalizes only after server-side Storage content verification",
      dimensions: ["authentication", "ownership"],
      actual: "requireActionRequestAccess + finalizeBugReportScreenshot storage verification",
      evidence: ["requireActionRequestAccess", "finalizeBugReportScreenshot"],
    },
  },
  "community/events/ops": {
    POST: {
      expected: "Admin-like role",
      dimensions: ["admin/creator role"],
      actual: "requireAdminAccess",
      evidence: ["requireAdminAccess"],
    },
  },
  "community/events": {
    GET: {
      expected: "Public-safe community read with optional current-user RSVP context",
      dimensions: ["public-safe", "ownership"],
      actual: "getSafeAuthSession() with nullable userId; public counts remain available and personal RSVP/ownership context is optional",
      evidence: ["getSafeAuthSession", "loadCachedCommunityEvents", "userId", "myRsvpStatus", "canEditOwnOps"],
      evidenceScope: "module",
    },
    POST: {
      expected: "Authenticated user receives the retired-event response",
      dimensions: ["authentication"],
      actual: "auth() + userId guard before the explicit 410 retirement response",
      evidence: ["auth()", "userId"],
    },
  },
  "community/funnel.csv": {
    GET: {
      expected: "Admin-like role",
      dimensions: ["admin/creator role"],
      actual: "requireAdminAccess",
      evidence: ["requireAdminAccess"],
    },
  },
  "community/promotion-requests": {
    POST: {
      expected: "Authenticated user requests promotion for their own account; elevated roles are rejected",
      dimensions: ["authentication", "ownership", "business permission"],
      actual: "auth() + current identity/role checks + submittedByUserId from session",
      evidence: ["auth()", "getCurrentUserRoleLabel", "submittedByUserId"],
    },
  },
  "community/rsvps": {
    POST: {
      expected: "Authenticated user writes only their own RSVP",
      dimensions: ["authentication", "ownership"],
      actual: "auth() + current userId used for RSVP ownership",
      evidence: ["auth()", "userId"],
    },
  },
  "community/helper-skills": {
    GET: {
      expected: "Authenticated member reads only their private helper categories",
      dimensions: ["authentication", "ownership"],
      actual: "requireAuthenticatedAccess + session userId passed to the private service",
      evidence: ["requireAuthenticatedAccess", "access.userId"],
    },
    PUT: {
      expected: "Authenticated member replaces only their private helper categories",
      dimensions: ["authentication", "ownership"],
      actual: "requireAuthenticatedAccess + session userId passed to the atomic server replacement",
      evidence: ["requireAuthenticatedAccess", "access.userId"],
    },
  },
  "community/subscriptions": {
    GET: {
      expected: "Authenticated user reads only their own private subscriptions",
      dimensions: ["authentication", "ownership"],
      actual: "requireAuthenticatedAccess + userId filter on the owner-scoped projection",
      evidence: ["requireAuthenticatedAccess", "access.userId"],
    },
    POST: {
      expected: "Authenticated user creates or updates only their own explicit subscription",
      dimensions: ["authentication", "ownership"],
      actual: "requireAuthenticatedAccess + userId from the session for insert, lookup and race convergence",
      evidence: ["requireAuthenticatedAccess", "access.userId"],
    },
  },
  "community/subscriptions/[subscriptionId]": {
    PATCH: {
      expected: "Authenticated owner updates only their own subscription",
      dimensions: ["authentication", "ownership"],
      actual: "requireAuthenticatedAccess + id and session userId ownership predicates",
      evidence: ["requireAuthenticatedAccess", "access.userId"],
    },
    DELETE: {
      expected: "Authenticated owner deletes only their own subscription",
      dimensions: ["authentication", "ownership"],
      actual: "requireAuthenticatedAccess + id and session userId ownership predicates",
      evidence: ["requireAuthenticatedAccess", "access.userId"],
    },
  },
  "community/needs": {
    GET: {
      expected: "Public-safe needs with private manager projection scoped to actions the current member can manage",
      dimensions: ["public-safe", "business permission"],
      actual: "getSafeAuthSession + bounded listActionNeeds projection; the service resolves public eligibility and canonical manager scope",
      evidence: ["getSafeAuthSession", "userId", "listActionNeeds"],
      evidenceScope: "module",
    },
    POST: {
      expected: "Authenticated canonical action manager creates a need with the session identity",
      dimensions: ["authentication", "business permission", "ownership"],
      actual: "requireAuthenticatedAccess + loadActionById + canManageActionNeed; created_by_clerk_id comes from access.userId",
      evidence: ["requireAuthenticatedAccess", "canManageActionNeed", "access.userId"],
      evidenceScope: "module",
    },
  },
  "community/needs/[needId]": {
    PATCH: {
      expected: "Authenticated canonical action manager applies only explicit transitions or updates to an open need",
      dimensions: ["authentication", "business permission", "ownership"],
      actual: "requireAuthenticatedAccess + loadActionNeedById + canManageActionNeed + optimistic status/version predicates",
      evidence: ["requireAuthenticatedAccess", "canManageActionNeed", "access.userId", "loadActionNeedById"],
      evidenceScope: "module",
    },
  },
  "community/needs/[needId]/offers": {
    GET: {
      expected: "Authenticated offer author reads only their offer, while the canonical action manager reads the action offers",
      dimensions: ["authentication", "ownership", "business permission"],
      actual: "requireAuthenticatedAccess + loadActionNeedById + canManageActionNeed + author-scoped offer query",
      evidence: ["requireAuthenticatedAccess", "loadActionNeedById", "canManageActionNeed", "access.userId"],
      evidenceScope: "module",
    },
    POST: {
      expected: "Authenticated member proposes help only through the server eligibility and active-offer boundary",
      dimensions: ["authentication", "public-safe", "business permission"],
      actual: "requireAuthenticatedAccess + createActionNeedOffer RPC with canonical public need and session identity",
      evidence: ["requireAuthenticatedAccess", "createActionNeedOffer", "access.userId"],
      evidenceScope: "module",
    },
  },
  "community/needs/[needId]/offers/[offerId]": {
    PATCH: {
      expected: "Canonical manager accepts or declines, and offer author withdraws, through an atomic status transition",
      dimensions: ["authentication", "ownership", "business permission"],
      actual: "requireAuthenticatedAccess + transitionActionNeedOffer RPC rechecking actor, offer, need and action eligibility",
      evidence: ["requireAuthenticatedAccess", "transitionActionNeedOffer", "access.userId"],
      evidenceScope: "module",
    },
  },
  "community/needs/suggestions": {
    GET: {
      expected: "Authenticated member receives only public needs matching their private helper categories",
      dimensions: ["authentication", "public-safe", "ownership"],
      actual: "requireAuthenticatedAccess + session-scoped skills + canonical public action-need projection",
      evidence: ["requireAuthenticatedAccess", "access.userId", "listCommunityHelperSkills", "listSuggestedActionNeeds"],
      evidenceScope: "module",
    },
  },
  "community/digest/refresh": {
    POST: {
      expected: "Authenticated member refreshes at most one in-app digest run per subscribed cadence and Paris period",
      dimensions: ["authentication", "public-safe"],
      actual: "requireAuthenticatedAccess + authenticated rate limit + service-role RPC with session userId",
      evidence: ["requireAuthenticatedAccess", "enforceServerRateLimitForAuthenticatedUser", "access.userId", "commitCommunityDigestRun"],
      evidenceScope: "module",
    },
  },
} as const satisfies ApiAuthorizationContract;

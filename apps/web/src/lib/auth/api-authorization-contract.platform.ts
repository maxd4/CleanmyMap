import type { ApiAuthorizationContract } from "./api-authorization-contract.types";

export const platformAuthorizationContract = {
  "webhooks/monitoring/sentry": {
    POST: {
      expected: "Sentry event is accepted only with a valid raw-body HMAC signature and bounded rate-limited processing",
      dimensions: ["webhook signature"],
      actual: "verifySentryWebhookSignature over the bounded raw body + enforceServerRateLimit before allowlisted event processing",
      evidence: ["verifySentryWebhookSignature", "enforceServerRateLimit", "readBoundedRequestBody"],
    },
  },
  "webhooks/monitoring/uptimerobot": {
    POST: {
      expected: "UptimeRobot alert is accepted only with a valid shared webhook secret and bounded rate-limited processing",
      dimensions: ["webhook signature"],
      actual: "verifyUptimeRobotWebhookSecret + enforceServerRateLimit before allowlisted event processing",
      evidence: ["verifyUptimeRobotWebhookSecret", "enforceServerRateLimit", "readBoundedRequestJson"],
    },
  },
  "email/test": {
    POST: {
      expected: "Admin-like role for test email delivery with actor attribution and service audit event",
      dimensions: ["admin/creator role", "audit"],
      actual: "requireAdminAccess + sendEmail(actorUserId), whose service event records the sending outcome",
      evidence: ["requireAdminAccess", "sendEmail", "actorUserId"],
    },
  },
  "recycling/breakdown": {
    GET: {
      expected: "Authenticated user reads the bounded approved recycling breakdown",
      dimensions: ["authentication"],
      actual:
        "requireAuthenticatedAccess before the approved-only snapshot is loaded; no owner or elevated role is required",
      evidence: ["requireAuthenticatedAccess"],
    },
  },
  "users/profile/demographic-category": {
    GET: {
      expected: "Authenticated user reads only their own private demographic category with no shared-cache exposure",
      dimensions: ["authentication", "ownership"],
      actual: "requireActionRequestAccess + user_id predicate on private_profile_demographic_preferences + private no-store response to prevent shared-cache exposure",
      evidence: ["requireActionRequestAccess", "private_profile_demographic_preferences", "eq(\"user_id\", access.userId)", "privateHeaders"],
      evidenceScope: "module",
    },
    PATCH: {
      expected: "Authenticated user can set or erase only their own private demographic category through a strict contract; clearing it prevents registry projections from resolving a stale copy",
      dimensions: ["authentication", "ownership", "audit"],
      actual: "requireActionRequestAccess + strict demographicCategory enum/null schema + owner-filtered delete or owner-keyed upsert + private no-store response to prevent shared-cache exposure",
      evidence: ["requireActionRequestAccess", "updateSchema", "private_profile_demographic_preferences", "eq(\"user_id\", access.userId)", "onConflict: \"user_id\"", "privateHeaders"],
      evidenceScope: "module",
    },
  },
  "route/recommend": {
    POST: {
      expected: "Authenticated user requests a bounded route recommendation using their current location preference",
      dimensions: ["authentication"],
      actual:
        "getSafeAuthSession() + session.userId with unauthorizedJsonResponse when the current user is absent; route response uses getCurrentUserLocationPreference and tracks use through trackRouteRecommendationUse",
      evidence: ["getCurrentUserLocationPreference", "trackRouteRecommendationUse"],
      handlerEvidence: ["getSafeAuthSession", "session.userId", "buildRouteRecommendationResponse"],
      evidenceScope: "module",
    },
  },
  "partners/collection-identities": {
    GET: {
      expected: "Public accepted directory identity bridges for collection allocation",
      dimensions: ["public-safe"],
      actual: "Bounded organizer identifiers, rate limiting and accepted-only directory resolution",
      evidence: ["withServerRateLimit", "resolveCollectionDirectoryIdentities", "idsSchema"],
      evidenceScope: "module",
    },
  },
  "partners/onboarding-requests": {
    GET: {
      expected: "Creator access",
      dimensions: ["admin/creator role"],
      actual: "requireCreatorAccess",
      evidence: ["requireCreatorAccess"],
    },
    POST: {
      expected: "Authenticated user submits an onboarding request attributed to their account",
      dimensions: ["authentication", "ownership"],
      actual: "auth() + submittedByUserId from current session",
      evidence: ["auth()", "submittedByUserId"],
      evidenceScope: "module",
    },
  },
  "partners/published-directory": {
    GET: {
      expected: "Public accepted-only partner directory",
      dimensions: ["public-safe"],
      actual: "No session gate; publicationStatus is filtered to accepted and metadata stripped",
      evidence: ["publicationStatus", "accepted", "stripPublicationMetadata"],
      evidenceScope: "module",
    },
  },
  "pilotage/overview": {
    GET: {
      expected: "Authenticated coordinateur pilotage access scoped to canonical organized actions",
      dimensions: ["authentication", "business permission"],
      actual: "auth() + getCurrentUserEffectiveAccess().canAccessPilotage + server-resolved organized action scope",
      evidence: ["auth()", "getCurrentUserEffectiveAccess", "canAccessPilotage", "loadPilotageOverview", "forbiddenJsonResponse"],
    },
  },
  "reports/actions.csv": {
    GET: {
      expected: "Admin-like role for heavy action export",
      dimensions: ["admin/creator role"],
      actual: "requireAdminAccess",
      evidence: ["requireAdminAccess"],
    },
  },
  "reports/actions.json": {
    GET: {
      expected: "Admin-like role for heavy action export",
      dimensions: ["admin/creator role"],
      actual: "requireAdminAccess",
      evidence: ["requireAdminAccess"],
    },
  },
  "reports/ai-export": {
    POST: {
      expected: "Authenticated user may download a bounded Markdown projection only after the server resolves the canonical report scope and admissible public actions",
      dimensions: ["authentication", "business permission"],
      actual: "requireAuthenticatedAccess + server rate limit + strict canonical report parser and resolver; admin/max receive an independent atomic Markdown daily quota from the server-resolved identity, other roles retain only the existing rate limit; the allowlisted projection is private/no-store with a 1 MiB refusal limit and no history or persistence",
      evidence: [
        "requireAuthenticatedAccess",
        "verifyRateLimit",
        "getCurrentUserIdentity",
        "reserveReportExportSlot",
        "parseReportGenerationRequest",
        "resolveReportGenerationInput",
        "resolveSingleActionReportContract",
        "buildMultiActionReportGenerationInput",
        "readerUserId",
        "buildAiMarkdownExport",
      ],
      evidenceScope: "module",
      handlerEvidence: [
        "requireAuthenticatedAccess",
        "verifyRateLimit",
        "parseReportGenerationRequest",
        "resolveReportGenerationInput",
        "reserveMarkdownExport",
        "generateReportPackage",
      ],
    },
  },
  "reports/export-quota": {
    GET: {
      expected: "Authenticated user may read only their own current report export quota snapshot",
      dimensions: ["authentication", "ownership"],
      actual: "requireAuthenticatedAccess + server-resolved current identity role + private no-store user-scoped quota snapshot",
      evidence: ["requireAuthenticatedAccess", "getCurrentUserIdentity", "getReportExportQuotaSnapshot"],
    },
  },
  "reports/generations": {
    GET: {
      expected: "Authenticated user may list their own Reports generation history with server pagination and filters",
      dimensions: ["authentication", "ownership"],
      actual: "requireAuthenticatedAccess before owner-scoped listReportGenerationHistoryPage; reads do not reserve generation quota",
      evidence: ["requireAuthenticatedAccess", "listReportGenerationHistoryPage"],
    },
    POST: {
      expected: "Authenticated user may persist their own Reports generation snapshot",
      dimensions: ["authentication", "ownership"],
      actual: "requireAuthenticatedAccess before delegating to generateReportGeneration with the authenticated userId; the generation owner resolves the server role, reserves the independent format quota atomically, and persists through persistReportGeneration",
      evidence: ["requireAuthenticatedAccess", "generateReportGeneration"],
    },
  },
  "reports/exports.csv": {
    GET: {
      expected: "Any authenticated user may generate the non-sensitive detailed CSV Reports export once per Europe/Paris civil day",
      dimensions: ["authentication"],
      actual: "requireAuthenticatedAccess before atomic daily quota reservation and public approved contract export",
      evidence: ["requireAuthenticatedAccess", "reserveReportExportSlot", "fetchCachedUnifiedActionContracts"],
    },
  },
  "reports/organization": {
    POST: {
      expected: "Authenticated organization member with an active, server-resolved organization/site/campaign scope may receive only a bounded private report projection; no global fallback or individual data",
      dimensions: ["authentication", "business permission", "ownership"],
      actual: "requireAuthenticatedAccess + authenticated rate limit + strict scope schema + service-only organization_report_action_ids + canonical action projection + private no-store response",
      evidence: ["requireAuthenticatedAccess", "enforceServerRateLimitForAuthenticatedUser", "loadOrganizationReport"],
      evidenceScope: "method",
      handlerEvidence: ["requireAuthenticatedAccess", "enforceServerRateLimitForAuthenticatedUser", "loadOrganizationReport"],
    },
  },
  organizations: {
    GET: {
      expected: "Authenticated account may list only its own active organization memberships and pending invitations, without depending on the active application role",
      dimensions: ["authentication", "business permission", "ownership"],
      actual: "requireAuthenticatedAccess + authenticated rate limit + session-bound service-only membership projection + private no-store response",
      evidence: ["requireAuthenticatedAccess", "listOrganizations"],
      evidenceScope: "method",
      handlerEvidence: ["requireAuthenticatedAccess", "listOrganizations"],
    },
    POST: {
      expected: "Authenticated account may perform only an operation allowed by the organization RPC for its session-bound membership; invitations resolve verified Clerk email server-side",
      dimensions: ["authentication", "business permission", "ownership"],
      actual: "requireAuthenticatedAccess + authenticated rate limit + strict command schema + Clerk session actor + service-only RPC",
      evidence: ["requireAuthenticatedAccess", "safeParse", "mutateOrganization"],
      evidenceScope: "method",
      handlerEvidence: ["requireAuthenticatedAccess", "safeParse", "mutateOrganization"],
    },
  },
  "reports/generations/[id]": {
    GET: {
      expected: "Authenticated user may load an authorized Reports generation snapshot",
      dimensions: ["authentication", "ownership"],
      actual: "requireAuthenticatedAccess before revalidating the caller's current owner or organization scope for the requested generation snapshot",
      evidence: ["requireAuthenticatedAccess", "getAccessibleReportGenerationSnapshot"],
    },
    POST: {
      expected: "Authenticated owner may derive a compatible Reports generation snapshot with the existing daily quota and audit contract",
      dimensions: ["authentication", "ownership", "audit"],
      actual: "requireAuthenticatedAccess before delegating the authenticated userId to deriveReportGeneration, whose owner-scoped source lookup performs the atomic quota reservation, immutable derived persistence, and post-persistence audit",
      evidence: [
        "requireAuthenticatedAccess",
        "access.userId",
        "deriveReportGeneration",
      ],
    },
  },
  "reports/generations/[id]/pdf": {
    GET: {
      expected: "Authenticated owner or currently authorized organization manager may download the private PDF artifact for their Reports generation snapshot",
      dimensions: ["authentication", "ownership", "audit"],
      actual: "requireAuthenticatedAccess + current owner or organization-scope revalidation + private Storage artifact claim/read + permission revalidation before delivery + audit",
      evidenceScope: "module",
      evidence: [
        "requireAuthenticatedAccess",
        "getAccessibleReportGenerationSnapshot",
        "revalidateOrganizationReportScope",
        "claimReportPdfArtifact",
        "REPORT_PDF_ARTIFACT_BUCKET",
        "appendAdminOperationAudit",
      ],
    },
  },
  "reports/generations/[id]/publication": {
    GET: {
      expected: "Authenticated owner may preview the safe public projection of their report",
      dimensions: ["authentication", "ownership"],
      actual: "requireAuthenticatedAccess + owner-scoped snapshot and artifact lookup + server-side publication projection",
      evidenceScope: "module",
      evidence: ["requireAuthenticatedAccess", "getReportGenerationSnapshotById", "getReportPdfArtifactForOwner", "projectReportPublicationPreview"],
    },
    POST: {
      expected: "Authenticated owner may publish only a ready, safe projection of their report",
      dimensions: ["authentication", "ownership", "audit"],
      actual: "requireAuthenticatedAccess + owner-scoped snapshot/artifact + eligibility check + publication persistence + audit",
      evidenceScope: "module",
      evidence: ["requireAuthenticatedAccess", "getReportGenerationSnapshotById", "assertReportPublicationEligibility", "getReportPdfArtifactForOwner", "createReportPublication", "appendAdminOperationAudit"],
    },
    DELETE: {
      expected: "Authenticated owner may revoke only their own report publication",
      dimensions: ["authentication", "ownership", "audit"],
      actual: "requireAuthenticatedAccess + owner-scoped publication revocation + audit",
      evidenceScope: "module",
      evidence: ["requireAuthenticatedAccess", "revokeReportPublication", "appendAdminOperationAudit"],
    },
  },
  "reports/generations/[id]/json": {
    GET: {
      expected: "Authenticated owner may export the structured JSON projection of their immutable Reports snapshot",
      dimensions: ["authentication", "ownership"],
      actual: "requireReportGenerationAccess before owner-scoped snapshot lookup and scientific export projection",
      evidence: ["requireReportGenerationAccess", "executeReportGenerationRoute", "buildReportScientificExport"],
    },
  },
  "reports/generations/[id]/csv": {
    GET: {
      expected: "Authenticated owner may export the tabular CSV projection of their immutable Reports snapshot",
      dimensions: ["authentication", "ownership"],
      actual: "requireReportGenerationAccess before owner-scoped snapshot lookup and scientific CSV projection",
      evidence: ["requireReportGenerationAccess", "executeReportGenerationRoute", "buildReportScientificCsv"],
    },
  },
  "reports/generations/[id]/share": {
    GET: {
      expected: "Authenticated owner may inspect the exact PDF variant and the revocable share metadata for their historical generation",
      dimensions: ["authentication", "ownership"],
      actual: "requireAuthenticatedAccess + owner-scoped snapshot and artifact lookup + owner-scoped share listing",
      evidenceScope: "module",
      evidence: ["requireAuthenticatedAccess", "getReportGenerationSnapshotById", "getReportPdfArtifactForOwner", "listReportPdfSharesForOwner"],
    },
    POST: {
      expected: "Authenticated owner may create a bounded expiring bearer link only for an already-ready private PDF artifact",
      dimensions: ["authentication", "ownership", "audit"],
      actual: "requireAuthenticatedAccess + authenticated rate limit + owner-scoped snapshot/artifact lookup + hashed-token persistence + post-persistence audit",
      evidenceScope: "module",
      evidence: ["requireAuthenticatedAccess", "enforceServerRateLimitForAuthenticatedUser", "getReportGenerationSnapshotById", "getReportPdfArtifactForOwner", "createReportPdfShare", "appendAdminOperationAudit"],
    },
  },
  "reports/generations/[id]/share/[shareId]": {
    DELETE: {
      expected: "Authenticated owner may revoke only their own report share link",
      dimensions: ["authentication", "ownership", "audit"],
      actual: "requireAuthenticatedAccess + owner-scoped share update + revocation audit",
      evidence: ["requireAuthenticatedAccess", "revokeReportPdfShare", "appendAdminOperationAudit"],
    },
  },
  "reports/shared/[token]": {
    GET: {
      expected: "An anonymous bearer may download only the explicitly shared, unexpired, non-revoked PDF variant",
      dimensions: ["bearer token"],
      actual: "anonymous server rate limit + SHA-256 token lookup with expiry/revocation checks + exact artifact/generation/theme/renderer binding + private Storage read",
      evidence: ["enforceServerRateLimit", "hashReportPdfShareToken", "findActiveReportPdfShareByTokenHash", "getReportPdfArtifactById", "downloadReportPdfArtifact"],
      handlerEvidence: ["enforceServerRateLimit", "hashReportPdfShareToken", "findActiveReportPdfShareByTokenHash", "getReportPdfArtifactById"],
    },
  },
  "reports/library": {
    GET: {
      expected: "Anonymous or authenticated visitors may list only active safe report publication metadata",
      dimensions: ["public-safe"],
      actual: "server-side active publication listing without snapshot or Storage access",
      evidence: ["listPublicReportLibraryPage"],
    },
  },
  "reports/library/[id]": {
    GET: {
      expected: "Anonymous or authenticated visitors may inspect only active safe publication metadata",
      dimensions: ["public-safe"],
      actual: "server-side active publication lookup and safe row projection",
      evidence: ["getActiveReportPublicationById", "projectReportPublicationRow"],
    },
  },
  "reports/library/[id]/pdf": {
    GET: {
      expected: "Anonymous or authenticated visitors may download only the active published exact PDF artifact",
      dimensions: ["public-safe"],
      actual: "active publication lookup + exact artifact binding + private Storage server read",
      evidence: ["getActiveReportPublicationById", "getReportPdfArtifactById", "downloadReportPdfArtifact"],
    },
  },
  "reports/elus-dossier": {
    GET: {
      expected: "Authenticated users retain the existing bounded aggregate export; active elu users require a current canonical assignment matching the requested Paris arrondissement",
      dimensions: ["authentication", "business permission"],
      actual: "requireAuthenticatedAccess + active-role elu territorial assignment lookup before dossier data access + authenticated rate limit; elu responses are private no-store; PDF requests never sign a legacy Storage path",
      evidence: ["requireAuthenticatedAccess", "getCurrentUserActiveRole", "resolveTerritorialScopeAccess", "enforceServerRateLimitForAuthenticatedUser", "buildCachedPdfResponse"],
      evidenceScope: "module",
      handlerEvidence: [
        "requireAuthenticatedAccess",
        "getCurrentUserActiveRole",
        "resolveTerritorialScopeAccess",
        "executeOrRateLimitDossier",
      ],
    },
  },
  "reports/governance-monthly": {
    GET: {
      expected: "Admin-like role for governance report",
      dimensions: ["admin/creator role"],
      actual: "requireAdminAccess",
      evidence: ["requireAdminAccess"],
    },
  },
  send: {
    POST: {
      expected: "Admin-like role for outbound send operation; the exceptional test token is confined to development/test and this route",
      dimensions: ["admin/creator role"],
      actual: "hasValidLocalTestToken permits only the explicitly configured development/test token on /api/send; every other request uses requireAdminAccess before sendEmail",
      evidence: ["hasValidLocalTestToken", "requireAdminAccess", "sendEmail"],
      evidenceScope: "module",
    },
  },
  services: {
    GET: {
      expected: "Admin-like role for service diagnostics",
      dimensions: ["admin/creator role"],
      actual: "requireAdminAccess",
      evidence: ["requireAdminAccess"],
    },
  },
  spots: {
    GET: {
      expected: "Authenticated bounded global spot read",
      dimensions: ["authentication"],
      actual: "requireActionRequestAccess preserves the web cookie and bounded Clerk Bearer transports; loadPublicSpots enforces validated/cleaned and returns a public DTO",
      evidence: ["requireActionRequestAccess", "loadPublicSpots"],
    },
    POST: {
      expected: "Authenticated signalement creation owned by current user",
      dimensions: ["authentication", "ownership"],
      actual: "requireActionRequestAccess + userId passed to createSignalement",
      evidence: ["requireActionRequestAccess", "createSignalement", "userId"],
    },
  },
  "users/checklist-progress": {
    GET: {
      expected: "Authenticated current-user checklist read",
      dimensions: ["authentication", "ownership"],
      actual: "auth() + current userId passed to checklist store",
      evidence: ["auth()", "userId"],
    },
    POST: {
      expected: "Authenticated current-user checklist write",
      dimensions: ["authentication", "ownership"],
      actual: "auth() + current userId passed to checklist store",
      evidence: ["auth()", "userId"],
    },
  },
  "users/map-viewport-fallback": {
    GET: {
      expected: "Authenticated current-user territory preference read",
      dimensions: ["authentication", "ownership"],
      actual: "resolveMapViewportFallbackUserId auth() gate + current-user preference loader",
      evidence: ["resolveMapViewportFallbackUserId", "auth()", "getCurrentUserTerritoryLocationPreference"],
      evidenceScope: "module",
    },
  },
  "users/profile/display-name-mode": {
    GET: {
      expected: "Authenticated current-user profile preference read",
      dimensions: ["authentication", "ownership"],
      actual: "auth()/identity current-user gate",
      evidence: ["auth()", "getCurrentUserIdentity"],
    },
    PATCH: {
      expected: "Authenticated current-user profile preference write",
      dimensions: ["authentication", "ownership"],
      actual: "getCurrentUserIdentity current-user gate",
      evidence: ["getCurrentUserIdentity", "unauthorizedJsonResponse"],
      evidenceScope: "method",
    },
  },
  "users/profile/handle": {
    GET: {
      expected: "Authenticated owner-scoped public handle lifecycle read",
      dimensions: ["authentication", "ownership"],
      actual: "auth() current-user gate + profiles read constrained by Clerk userId with private no-store response",
      evidence: ["auth()", "userId", ".eq(\"id\", userId)", "Cache-Control"],
    },
    PATCH: {
      expected: "Authenticated current-user handle write",
      dimensions: ["authentication", "ownership"],
      actual: "auth() current-user gate + service-only handle RPC receives the Clerk userId",
      evidence: ["auth()", "p_user_id: userId", "change_profile_handle"],
    },
  },
  "users/profile/leaderboard-opt-in": {
    GET: {
      expected: "Authenticated current-user leaderboard preference read",
      dimensions: ["authentication", "ownership"],
      actual: "requireAuthenticatedAccess current-user gate + owner-scoped server profile read",
      evidence: ["requireAuthenticatedAccess", "userId", "getSupabaseServerClient", ".eq(\"id\", userId)"],
    },
    PATCH: {
      expected: "Authenticated current-user leaderboard preference write",
      dimensions: ["authentication", "ownership"],
      actual: "requireAuthenticatedAccess current-user gate + owner-scoped server profile update",
      evidence: ["requireAuthenticatedAccess", "userId", "getSupabaseServerClient", ".eq(\"id\", userId)"],
    },
  },
  "users/profile/public-page-settings": {
    GET: {
      expected: "Authenticated owner reads only their own private optional public-page choices",
      dimensions: ["authentication", "ownership"],
      actual: "requireAuthenticatedAccess binds settings lookup to the Clerk userId; private no-store response and server eligibility gate",
      evidence: ["requireAuthenticatedAccess", "getProfilePublicationSettings", "access.userId", "headers: privateHeaders"],
    },
    PATCH: {
      expected: "Authenticated owner writes only their own strict public-page choices; activation requires verified optional-treatment eligibility",
      dimensions: ["authentication", "ownership", "audit"],
      actual: "requireAuthenticatedAccess binds the service-only upsert to the Clerk userId; strict schema and age eligibility gate; private no-store response",
      evidence: ["requireAuthenticatedAccess", "parseJsonBodyWithValidation", "saveProfilePublicationSettings", "access.userId", "isOptionalConsentTreatmentAllowed"],
    },
  },
  "users/profile/territorial-legend-consent": {
    GET: {
      expected: "Authenticated current-user territorial legend consent read",
      dimensions: ["authentication", "ownership"],
      actual: "requireActionRequestAccess preserves Web cookie and Clerk Mobile Bearer transports before owner-scoped server consent read",
      evidence: ["requireActionRequestAccess", "userId", "getSupabaseServerClient", ".eq(\"user_id\", access.userId)"],
    },
    PATCH: {
      expected: "Authenticated current-user territorial legend consent write with age gate",
      dimensions: ["authentication", "ownership"],
      actual: "requireActionRequestAccess preserves Web cookie and Clerk Mobile Bearer transports + optional-consent age gate + service-only idempotent consent RPC",
      evidence: ["requireActionRequestAccess", "getUserOptionalConsentEligibility", "isOptionalConsentTreatmentAllowed", "set_territorial_legend_consent", "p_user_id: access.userId"],
    },
  },
  "gamification/territorial-leaderboard/overview": {
    GET: {
      expected: "Authenticated owner-scoped territorial legend overview read",
      dimensions: ["authentication", "ownership"],
      actual: "requireActionRequestAccess preserves Web cookie and Clerk Mobile Bearer transports before server-owned owner projection",
      evidence: ["requireActionRequestAccess", "userId", "getSupabaseServerClient(true)", "loadTerritorialLegendOverview"],
    },
  },
} as const satisfies ApiAuthorizationContract;

import type { ApiAuthorizationContract } from "./api-authorization-contract.types";

const questPostEvidence = [
  "requireAuthenticatedAccess",
  "enforceServerRateLimitForAuthenticatedUser",
  "parseJsonBodyWithValidation",
  "questPrivateJson",
] as const;

export const questAuthorizationContract = {
  "admin/quest/self-test": {
    POST: {
      expected: "Only the configured IMU owner can mutate their own quest test progression",
      dimensions: ["authentication", "ownership", "audit"],
      actual: "requireAuthenticatedAccess, fail-closed CLERK_IMU_OWNER_USER_ID equality, authenticated rate limit, strict Zod action body, server-derived owner id, service_role-only atomic RPC and before/after admin audit",
      evidenceScope: "method",
      handlerEvidence: ["requireAuthenticatedAccess", "authorizeQuestSelfTestOwner", "enforceServerRateLimitForAuthenticatedUser", "parseJsonBodyWithValidation", "applyQuestSelfTestAction", "getQuestSupabaseClient"],
      evidence: ["env.CLERK_IMU_OWNER_USER_ID", "auditEntry", "questPrivateJson"],
    },
  },
  "gamification/quest": {
    GET: {
      expected: "Authenticated user reads only their own quest summary",
      dimensions: ["authentication", "ownership"],
      actual: "Authenticated userId is passed to the owner-scoped summary loader; response is private and not cached",
      evidenceScope: "module",
      handlerEvidence: ["handleAuthenticatedQuestGet"],
      evidence: ["requireAuthenticatedAccess", "loadQuestSummaryForUser", "questPrivateJson"],
    },
  },
  "gamification/quest/collab": {
    GET: {
      expected: "Authenticated user reads only their own voluntary quest collaboration status",
      dimensions: ["authentication", "ownership"],
      actual: "Authenticated user, strict empty query, per-user rate limit and private no-store projection of only the current membership",
      evidenceScope: "module",
      handlerEvidence: ["requireAuthenticatedAccess", "enforceServerRateLimitForAuthenticatedUser", "questPrivateJson"],
      evidence: ["emptyQuerySchema", "getQuestCollabStatus", "questPrivateJson"],
    },
    POST: {
      expected: "Authenticated user opts in only after a server-verified quest entry condition",
      dimensions: ["authentication", "ownership"],
      actual: "Strict Zod enrollment action, per-user rate limit, server-derived userId and private no-store response; no client-supplied proof is accepted",
      evidenceScope: "module",
      handlerEvidence: ["requireAuthenticatedAccess", "enforceServerRateLimitForAuthenticatedUser", "parseJsonBodyWithValidation", "questPrivateJson"],
      evidence: ["enrollSchema", "enrollQuestCollabMember", "questPrivateJson"],
    },
    DELETE: {
      expected: "Authenticated user can leave only their own quest collaboration membership",
      dimensions: ["authentication", "ownership"],
      actual: "Strict empty query/body boundary, per-user rate limit, server-derived userId and private no-store leave result",
      evidenceScope: "module",
      handlerEvidence: ["requireAuthenticatedAccess", "enforceServerRateLimitForAuthenticatedUser", "questPrivateJson"],
      evidence: ["emptyQuerySchema", "leaveQuestCollabMember", "questPrivateJson"],
    },
  },
  "gamification/quest/leaderboard": {
    GET: {
      expected: "Authenticated user reads a bounded aggregate of opted-in collaboration members without identities or item details",
      dimensions: ["authentication"],
      actual: "Strict bounded Zod pagination, per-user rate limit, consent-filtered aggregate handle/count projection and private no-store response",
      evidenceScope: "module",
      handlerEvidence: ["requireAuthenticatedAccess", "enforceServerRateLimitForAuthenticatedUser", "questPrivateJson"],
      evidence: ["leaderboardQuerySchema", "getQuestAggregatedLeaderboard", "questPrivateJson"],
    },
  },
  "gamification/quest/check-geo": {
    POST: {
      expected: "Authenticated user submits a strict, rate-limited geographic discovery check without receiving target coordinates",
      dimensions: ["authentication", "ownership"],
      actual: "Strict Zod input, authenticated rate limit, server-side target lookup and generic private no-store response",
      evidenceScope: "module",
      handlerEvidence: ["handleAuthenticatedQuestPost"],
      evidence: [...questPostEvidence, "isWithinGeoTarget", "isAtMaxZoom"],
    },
  },
  "gamification/quest/discover": {
    POST: {
      expected: "Authenticated user submits a strict and rate-limited discovery proof for one quest item",
      dimensions: ["authentication", "ownership"],
      actual: "Strict Zod input, authenticated rate limit and owner-scoped idempotent discovery verification",
      evidenceScope: "module",
      handlerEvidence: ["handleAuthenticatedQuestPost"],
      evidence: [...questPostEvidence, "verifyAndRecordQuestDiscoveryForUser"],
    },
  },
  "gamification/quest/final/submit": {
    POST: {
      expected: "Authenticated user submits a strict, rate-limited final proof verified with the server secret",
      dimensions: ["authentication", "ownership"],
      actual: "Strict Zod input, authenticated rate limit, constant-time secret verification and owner-scoped persistence",
      evidenceScope: "module",
      handlerEvidence: ["handleAuthenticatedQuestPost"],
      evidence: [...questPostEvidence, "verifyQuestSecret", "recordQuestFinalSolutionForUser"],
    },
  },
  "gamification/quest/hints": {
    POST: {
      expected: "Authenticated user unlocks only an eligible hint through a strict, rate-limited request",
      dimensions: ["authentication", "ownership"],
      actual: "Strict Zod input, authenticated rate limit and owner-scoped hint unlock",
      evidenceScope: "module",
      handlerEvidence: ["handleAuthenticatedQuestPost"],
      evidence: [...questPostEvidence, "unlockQuestHintForUser"],
    },
  },
  "gamification/quest/intro": {
    POST: {
      expected: "Authenticated user records only their own introduction acknowledgement",
      dimensions: ["authentication", "ownership"],
      actual: "Strict empty Zod payload, authenticated rate limit and owner-scoped acknowledgement",
      evidenceScope: "module",
      handlerEvidence: ["handleAuthenticatedQuestPost"],
      evidence: [...questPostEvidence, "markQuestIntroSeenForUser"],
    },
  },
  "gamification/quest/keys/claim": {
    POST: {
      expected: "Authenticated user claims only their own eligible quest progression keys",
      dimensions: ["authentication", "ownership"],
      actual: "Strict empty Zod payload, authenticated rate limit and atomic owner-scoped key claim",
      evidenceScope: "module",
      handlerEvidence: ["handleAuthenticatedQuestPost"],
      evidence: [...questPostEvidence, "claimQuestLevelKeysForUser"],
    },
  },
} as const satisfies ApiAuthorizationContract;

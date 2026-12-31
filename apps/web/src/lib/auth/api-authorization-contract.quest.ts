import type { ApiAuthorizationContract } from "./api-authorization-contract.types";

const questPostEvidence = [
  "requireAuthenticatedAccess",
  "enforceServerRateLimitForAuthenticatedUser",
  "parseJsonBodyWithValidation",
  "questPrivateJson",
] as const;

export const questAuthorizationContract = {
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

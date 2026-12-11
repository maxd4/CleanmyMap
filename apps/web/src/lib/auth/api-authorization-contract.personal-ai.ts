import type { ApiAuthorizationContract } from "./api-authorization-contract.types";

export const personalAiAuthorizationContract = {
  "personal-ai/imports": {
    POST: {
      expected: "Authenticated atomic confirmation of normalized imports under the Clerk owner",
      dimensions: ["authentication", "ownership"],
      actual: "requireAuthenticatedAccess derives the Clerk owner before strict validation, server verification of both hashes, recalculation, and a service_role-only owner-explicit transactional RPC",
      evidence: ["requireAuthenticatedAccess", "hashPersonalAiImportValue", "personalAiImportIdentityHash", "calculatePersonalAiDeclaration", "confirm_personal_ai_import_for_owner", "getSupabaseAdminClient", "noStore"],
      evidenceScope: "module",
      handlerEvidence: ["requireAuthenticatedAccess", "confirm_personal_ai_import_for_owner"],
    },
  },
  "personal-ai/declarations": {
    GET: {
      expected: "Authenticated owner-scoped declaration list with bounded pagination",
      dimensions: ["authentication", "ownership"],
      actual: "requireAuthenticatedAccess current-user gate plus Clerk RLS and owner-filtered list query",
      evidence: ["requireAuthenticatedAccess", "userId", "personal_ai_declarations", "owner_clerk_id"],
      evidenceScope: "module",
      handlerEvidence: ["requireAuthenticatedAccess"],
    },
    POST: {
      expected: "Authenticated private declaration creation/edit with server-controlled owner and canonical snapshot",
      dimensions: ["authentication", "ownership"],
      actual: "requireAuthenticatedAccess supplies the owner; request is strictly normalized before canonical estimate and a service_role-only owner-explicit RPC",
      evidence: ["requireAuthenticatedAccess", "userId", "save_personal_ai_declaration_for_owner", "getSupabaseAdminClient", "calculatePersonalAiDeclaration"],
      evidenceScope: "module",
      handlerEvidence: ["requireAuthenticatedAccess"],
    },
  },
  "personal-ai/declarations/[id]": {
    PATCH: {
      expected: "Authenticated owner-only declaration edit or status transition with UUID validation",
      dimensions: ["authentication", "ownership"],
      actual: "requireAuthenticatedAccess plus UUID validation and service_role-only RPCs that receive only the verified Clerk owner; read/delete retain Clerk RLS owner filters",
      evidence: ["requireAuthenticatedAccess", "isPersonalAiId", "owner_clerk_id", "save_personal_ai_declaration_for_owner", "set_personal_ai_declaration_status_for_owner", ".eq"],
      evidenceScope: "module",
      handlerEvidence: ["requireAuthenticatedAccess", "isPersonalAiId"],
    },
    DELETE: {
      expected: "Authenticated owner-only hard delete with UUID validation",
      dimensions: ["authentication", "ownership"],
      actual: "requireAuthenticatedAccess plus UUID and owner filters with Clerk RLS",
      evidence: ["requireAuthenticatedAccess", "isPersonalAiId", "owner_clerk_id", ".eq"],
      evidenceScope: "module",
      handlerEvidence: ["requireAuthenticatedAccess", "isPersonalAiId"],
    },
  },
  "personal-ai/budgets": {
    GET: {
      expected: "Private owner-scoped monthly token and currency budgets with no-store caching",
      dimensions: ["authentication", "ownership"],
      actual: "requireAuthenticatedAccess gates the route and Clerk RLS scopes private reads by the verified owner",
      evidence: ["requireAuthenticatedAccess", "personal_ai_monthly_budgets", "owner_clerk_id", "noStore"],
      evidenceScope: "module",
      handlerEvidence: ["requireAuthenticatedAccess"],
    },
    PUT: {
      expected: "Private budget create/update/removal with optimistic concurrency and no direct client writes",
      dimensions: ["authentication", "ownership"],
      actual: "Strictly validated metric/currency input and verified Clerk owner are sent to the service_role-only compare-and-swap RPC",
      evidence: ["requireAuthenticatedAccess", "save_personal_ai_budget_for_owner", "p_expected_revision", "getSupabaseAdminClient"],
      evidenceScope: "module",
      handlerEvidence: ["requireAuthenticatedAccess", "save_personal_ai_budget_for_owner"],
    },
  },
  "personal-ai/declarations/[id]/revisions": {
    GET: {
      expected: "Private owner-scoped append-only scientific revision history",
      dimensions: ["authentication", "ownership"],
      actual: "requireAuthenticatedAccess gates Clerk RLS reads filtered by the verified owner and declaration id",
      evidence: ["requireAuthenticatedAccess", "personal_ai_scientific_revisions", "owner_clerk_id", "declaration_id", "noStore"],
      evidenceScope: "module",
      handlerEvidence: ["requireAuthenticatedAccess"],
    },
    POST: {
      expected: "Server-recalculated, idempotent and append-only scientific revision for an owner declaration",
      dimensions: ["authentication", "ownership"],
      actual: "Manual declaration is read through Clerk RLS, recalculated server-side, then appended by the service_role-only owner-explicit RPC with source snapshot CAS",
      evidence: ["requireAuthenticatedAccess", "personal_ai_declarations", "source_identity_hash", "calculatePersonalAiDeclaration", "append_personal_ai_scientific_revision_for_owner", "getSupabaseAdminClient"],
      evidenceScope: "module",
      handlerEvidence: ["requireAuthenticatedAccess", "append_personal_ai_scientific_revision_for_owner"],
    },
  },
} as const satisfies ApiAuthorizationContract;

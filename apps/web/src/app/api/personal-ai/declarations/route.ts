import { requireAuthenticatedAccess } from "@/lib/authz";
import { PersonalAiDeclarationInputError } from "@/lib/environmental-impact-estimator/personal-ai-declaration-http";
import { PersonalAiActivityOverlapError, PersonalAiStorageOperationError, personalAiJson, listPersonalAiDeclarations, createPersonalAiDeclaration, parseRequestJson } from "./route.shared";

function safeTechnicalCode(error: unknown): string {
  if (!error || typeof error !== "object" || !("code" in error)) return "UNCLASSIFIED";
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" && /^[A-Z0-9_]{2,24}$/.test(code) ? code : "UNCLASSIFIED";
}

function logPersonalAiStorageFailure(operation: string, step: string, code: string, constraint?: string): void {
  // Deliberately exclude request bodies, owner IDs, headers, tokens and provider data.
  console.error("[personal-ai] storage operation failed", { operation, step, code, ...(constraint ? { constraint } : {}) });
}

export async function GET(request: Request) {
  // API_AUTHORIZATION_CONTRACT: private rows are always scoped to the Clerk session owner.
  const access = await requireAuthenticatedAccess();
  if (!access.ok) return personalAiJson({ error: "Connexion requise" }, 401);
  const search = new URL(request.url).searchParams;
  const limit = Number(search.get("limit") ?? 20);
  const offset = Number(search.get("offset") ?? 0);
  if (!Number.isInteger(limit) || limit < 1 || limit > 50 || !Number.isInteger(offset) || offset < 0 || offset > 5000) {
    return personalAiJson({ error: "Pagination invalide" }, 400);
  }
  try {
    return personalAiJson(await listPersonalAiDeclarations({ userId: access.userId, limit, offset }));
  } catch (error) {
    if (error instanceof PersonalAiStorageOperationError) {
      logPersonalAiStorageFailure(error.operation, error.step, error.technicalCode);
    } else {
      logPersonalAiStorageFailure("list_declarations", "rls_select_or_projection", safeTechnicalCode(error));
    }
    return personalAiJson({ error: "Lecture indisponible" }, 503);
  }
}

export async function POST(request: Request) {
  // API_AUTHORIZATION_CONTRACT: ownership is assigned from the authenticated Clerk identity.
  const access = await requireAuthenticatedAccess();
  if (!access.ok) return personalAiJson({ error: "Connexion requise" }, 401);
  const parsed = await parseRequestJson(request);
  if (!parsed.ok) return personalAiJson({ error: parsed.error }, parsed.status);
  try {
    return personalAiJson({ item: await createPersonalAiDeclaration(access.userId, parsed.value) }, 201);
  } catch (error) {
    if (error instanceof PersonalAiDeclarationInputError) return personalAiJson({ error: error.message }, 400);
    if (error instanceof PersonalAiActivityOverlapError) return personalAiJson({ error: error.message }, 409);
    if (error instanceof PersonalAiStorageOperationError) {
      logPersonalAiStorageFailure(error.operation, error.step, error.technicalCode, error.constraint);
    } else {
      logPersonalAiStorageFailure("save_declaration", "declaration_operation", safeTechnicalCode(error));
    }
    return personalAiJson({ error: "Enregistrement indisponible" }, 503);
  }
}

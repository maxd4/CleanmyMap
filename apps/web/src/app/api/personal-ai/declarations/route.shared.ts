import { NextResponse } from "next/server";
import { z } from "zod";
import {
  calculatePersonalAiDeclaration,
  PersonalAiDeclarationInputError,
  parsePersonalAiDeclaration,
} from "@/lib/environmental-impact-estimator/personal-ai-declaration-http";
import { requireSupabaseClerkRlsClient } from "@/lib/supabase/clerk-rls";
import { getSupabaseAdminClient } from "@/lib/supabase/server";

// Justification Vercel: private owner-scoped usage declarations must never enter a shared or stale cache.
const PERSONAL_AI_NO_STORE = { "Cache-Control": "private, no-store" };
const MAX_BODY_BYTES = 32 * 1024;

export class PersonalAiActivityOverlapError extends Error {
  constructor() {
    super("Cette période recoupe une autre déclaration active du même fournisseur. Excluez ou réconciliez une source avant de l'ajouter.");
    this.name = "PersonalAiActivityOverlapError";
  }
}

export class PersonalAiDeclarationNotFoundError extends Error {
  constructor() {
    super("Déclaration introuvable");
    this.name = "PersonalAiDeclarationNotFoundError";
  }
}

export class PersonalAiImportedDeclarationEditError extends Error {
  constructor() {
    super("Un relevé importé se modifie en réimportant sa source.");
    this.name = "PersonalAiImportedDeclarationEditError";
  }
}

export class PersonalAiLinkedDeclarationEditError extends Error {
  constructor() {
    super("Un bilan lié conserve son snapshot scientifique. Excluez-le ou supprimez-le avant de créer un nouveau bilan.");
    this.name = "PersonalAiLinkedDeclarationEditError";
  }
}

export class PersonalAiStorageOperationError extends Error {
  constructor(readonly operation: string, readonly step: string, readonly technicalCode: string, readonly constraint?: string) {
    super("Personal AI storage operation failed");
    this.name = "PersonalAiStorageOperationError";
  }
}

function safeTechnicalCode(error: unknown): string {
  if (!error || typeof error !== "object" || !("code" in error)) return "UNCLASSIFIED";
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" && /^[A-Z0-9_]{2,24}$/.test(code) ? code : "UNCLASSIFIED";
}

function safeConstraint(error: unknown): string | undefined {
  if (!error || typeof error !== "object") return undefined;
  const record = error as { constraint?: unknown; message?: unknown };
  const direct = typeof record.constraint === "string" ? record.constraint : null;
  const fromMessage = typeof record.message === "string"
    ? record.message.match(/constraint\s+["'](personal_ai_[a-z0-9_]{1,60})["']/i)?.[1]
    : null;
  const constraint = direct ?? fromMessage;
  return typeof constraint === "string" && /^personal_ai_[a-z0-9_]{1,60}$/.test(constraint) ? constraint : undefined;
}

function assertNoPersonalAiOverlap(error: { code?: string } | null): void {
  if (error?.code === "23P01") throw new PersonalAiActivityOverlapError();
  if (error?.code === "42501") throw new PersonalAiDeclarationNotFoundError();
}

export function personalAiJson(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: PERSONAL_AI_NO_STORE });
}

export async function parseRequestJson(request: Request): Promise<{ ok: true; value: unknown } | { ok: false; status: number; error: string }> {
  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) return { ok: false, status: 413, error: "Corps trop volumineux" };
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) return { ok: false, status: 413, error: "Corps trop volumineux" };
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, status: 400, error: "JSON invalide" };
  }
}

export function projectPersonalAiRow(row: Record<string, unknown>) {
  const personalRecord = { ...row };
  delete personalRecord.owner_clerk_id;
  if (personalRecord.quick_scenario && typeof personalRecord.declaration === "object" && personalRecord.declaration !== null) {
    personalRecord.declaration = { ...(personalRecord.declaration as Record<string, unknown>), quickScenario: personalRecord.quick_scenario };
  }
  return personalRecord;
}

function declarationForStorage(declaration: Awaited<ReturnType<typeof parsePersonalAiDeclaration>>) {
  const { quickScenario, ...storedDeclaration } = declaration;
  return { declaration: storedDeclaration, quickScenario: quickScenario ?? null };
}

function requirePersistableQuickPeriod(declaration: Awaited<ReturnType<typeof parsePersonalAiDeclaration>>) {
  if (declaration.quickScenario && (!declaration.periodStartUtc || !declaration.periodEndUtc)) {
    throw new PersonalAiDeclarationInputError();
  }
}

export async function listPersonalAiDeclarations(params: { userId: string; limit: number; offset: number }) {
  let step = "create_rls_client";
  try {
    const client = await requireSupabaseClerkRlsClient();
    step = "rls_select";
    const { data, error } = await client.from("personal_ai_declarations")
      .select("*")
      .eq("owner_clerk_id", params.userId)
      .eq("personal_visibility", true)
      .order("created_at", { ascending: false })
      .order("id", { ascending: true })
      .range(params.offset, params.offset + params.limit);
    if (error) throw error;
    step = "project_rows";
    const rows = data ?? [];
    const hasMore = rows.length > params.limit;
    return { items: rows.slice(0, params.limit).map((row) => projectPersonalAiRow(row)), hasMore };
  } catch (error) {
    if (error instanceof PersonalAiStorageOperationError) throw error;
    throw new PersonalAiStorageOperationError("list_declarations", step, safeTechnicalCode(error));
  }
}

export async function createPersonalAiDeclaration(userId: string, draft: unknown) {
  let step = "parse_declaration";
  try {
    const declaration = parsePersonalAiDeclaration(draft);
    requirePersistableQuickPeriod(declaration);
    step = "calculate_snapshot";
    const calculated = calculatePersonalAiDeclaration(declaration);
    const stored = declarationForStorage(declaration);
    step = "service_role_rpc";
    const result = await getSupabaseAdminClient().rpc("save_personal_ai_declaration_for_owner", {
      p_owner_clerk_id: userId,
      p_id: null,
      p_declaration: stored.declaration,
      p_quick_scenario: stored.quickScenario,
      p_snapshot: calculated.snapshot,
      p_methodology_version: calculated.methodologyVersion,
      p_factor_version: calculated.factorVersion,
      p_status: null,
    });
    const { data, error } = result;
    try { assertNoPersonalAiOverlap(error); }
    catch (cause) {
      if (cause instanceof PersonalAiDeclarationNotFoundError) {
        throw new PersonalAiStorageOperationError("save_declaration", "service_role_rpc", safeTechnicalCode(error));
      }
      throw cause;
    }
    if (error) throw new PersonalAiStorageOperationError("save_declaration", "service_role_rpc", safeTechnicalCode(error), safeConstraint(error));
    step = "rpc_readback";
    const row = Array.isArray(data) ? data[0] : data;
    if (!row) throw new PersonalAiStorageOperationError("save_declaration", step, "EMPTY_RESULT");
    step = "project_response";
    return projectPersonalAiRow(row as Record<string, unknown>);
  } catch (error) {
    if (error instanceof PersonalAiDeclarationInputError || error instanceof PersonalAiActivityOverlapError || error instanceof PersonalAiStorageOperationError) throw error;
    throw new PersonalAiStorageOperationError("save_declaration", step, safeTechnicalCode(error));
  }
}

const updateSchema = z.object({
  declaration: z.unknown().optional(),
  status: z.enum(["ACTIVE", "EXCLUDED"]).optional(),
}).strict().refine((value) => value.declaration !== undefined || value.status !== undefined);

export async function updatePersonalAiDeclaration(params: { userId: string; id: string; payload: unknown }) {
  let update: z.infer<typeof updateSchema>;
  try { update = updateSchema.parse(params.payload); } catch { throw new PersonalAiDeclarationInputError(); }
  if (update.declaration !== undefined) {
    const client = await requireSupabaseClerkRlsClient();
    const { data: existing, error: lookupError } = await client.from("personal_ai_declarations")
      .select("source_identity_hash, scoped_snapshot")
      .eq("id", params.id)
      .eq("owner_clerk_id", params.userId)
      .maybeSingle();
    if (lookupError) throw lookupError;
    if (!existing) throw new PersonalAiDeclarationNotFoundError();
    if (existing.source_identity_hash !== null) throw new PersonalAiImportedDeclarationEditError();
    if (existing.scoped_snapshot) throw new PersonalAiLinkedDeclarationEditError();

    const declaration = parsePersonalAiDeclaration(update.declaration);
    requirePersistableQuickPeriod(declaration);
    const calculated = calculatePersonalAiDeclaration(declaration);
    const stored = declarationForStorage(declaration);
    const { data, error } = await getSupabaseAdminClient().rpc("save_personal_ai_declaration_for_owner", {
      p_owner_clerk_id: params.userId,
      p_id: params.id,
      p_declaration: stored.declaration,
      p_quick_scenario: stored.quickScenario,
      p_snapshot: calculated.snapshot,
      p_methodology_version: calculated.methodologyVersion,
      p_factor_version: calculated.factorVersion,
      p_status: update.status ?? null,
    });
    assertNoPersonalAiOverlap(error);
    if (error) throw error;
    const row = Array.isArray(data) ? data[0] : data;
    return row ? projectPersonalAiRow(row as Record<string, unknown>) : null;
  }
  const { data, error } = await getSupabaseAdminClient().rpc("set_personal_ai_declaration_status_for_owner", {
    p_owner_clerk_id: params.userId,
    p_id: params.id,
    p_status: update.status,
  });
  assertNoPersonalAiOverlap(error);
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  return row ? projectPersonalAiRow(row as Record<string, unknown>) : null;
}

export async function deletePersonalAiDeclaration(params: { userId: string; id: string }) {
  const client = await requireSupabaseClerkRlsClient();
  const { data, error } = await client.from("personal_ai_declarations").delete()
    .eq("id", params.id)
    .eq("owner_clerk_id", params.userId)
    .select("id").maybeSingle();
  if (error) throw error;
  return data !== null;
}

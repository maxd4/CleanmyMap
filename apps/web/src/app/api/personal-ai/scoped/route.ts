import { z } from "zod";
import { requireAuthenticatedAccess } from "@/lib/authz";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { calculatePersonalAiDeclaration, parsePersonalAiDeclaration, PersonalAiDeclarationInputError } from "@/lib/environmental-impact-estimator/personal-ai-declaration-http";
import { personalAiSnapshotIdentity } from "@/lib/environmental-impact-estimator/personal-ai-snapshot-identity";
import { personalAiJson, parseRequestJson } from "../declarations/route.shared";

const scopeSchema = z.object({
  requestId: z.string().uuid(), declaration: z.unknown(), snapshotIdentity: z.string().regex(/^[a-f0-9]{64}$/),
  personal: z.boolean(), organizations: z.array(z.string().uuid()).max(20),
}).strict().refine(value => (value.personal || value.organizations.length > 0)
  && value.organizations.length <= 1 && value.personal === (value.organizations.length === 0));

export async function GET(request: Request) {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) return personalAiJson({ error: "Connexion requise" }, 401);
  const search = new URL(request.url).searchParams;
  const org = search.get("organization");
  try {
    if (search.get("mine") === "1") {
      const { data, error } = await getSupabaseAdminClient().rpc("list_personal_ai_shares", { p_actor: access.userId });
      return error ? personalAiJson({ error: "Lecture indisponible" }, 503) : personalAiJson({ shares: data });
    }
    if (org) {
      if (!z.string().uuid().safeParse(org).success) return personalAiJson({ error: "Organisation invalide" }, 400);
      const { data, error } = await getSupabaseAdminClient().rpc("read_organization_ai_footprint", { p_actor: access.userId, p_org: org });
      if (error) return personalAiJson({ error: "Accès indisponible" }, error.code === "42501" ? 403 : 503);
      return personalAiJson({ footprint: data });
    }
    const { data, error } = await getSupabaseAdminClient().rpc("list_personal_ai_destinations", { p_actor: access.userId });
    return error ? personalAiJson({ error: "Lecture indisponible" }, 503) : personalAiJson({ organizations: data });
  } catch { return personalAiJson({ error: "Lecture indisponible" }, 503); }
}

export async function POST(request: Request) {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) return personalAiJson({ error: "Connexion requise" }, 401);
  const body = await parseRequestJson(request);
  if (!body.ok) return personalAiJson({ error: body.error }, body.status);
  const parsed = scopeSchema.safeParse(body.value);
  if (!parsed.success) return personalAiJson({ error: "Demande invalide" }, 400);
  const input = parsed.data;
  try {
    const declaration = parsePersonalAiDeclaration(input.declaration);
    if (!declaration.periodStartUtc || !declaration.periodEndUtc) return personalAiJson({ error: "Période requise" }, 400);
    const calculated = calculatePersonalAiDeclaration(declaration);
    if (await personalAiSnapshotIdentity(calculated.snapshot) !== input.snapshotIdentity) {
      return personalAiJson({ error: "Le calcul a changé. Recalculez avant d’enregistrer." }, 409);
    }
    const { quickScenario, ...storedDeclaration } = declaration;
    const { data, error } = await getSupabaseAdminClient().rpc("save_personal_ai_scoped", {
      p_actor: access.userId, p_request_id: input.requestId,
      p_request: { declaration, snapshotIdentity: input.snapshotIdentity, personal: input.personal, organizations: [...input.organizations].sort() },
      p_declaration: storedDeclaration, p_quick: quickScenario ?? null, p_snapshot: calculated.snapshot,
      p_method: calculated.methodologyVersion, p_factor: calculated.factorVersion,
      p_personal: input.personal, p_organizations: input.organizations,
    });
    if (error) return personalAiJson({ error: error.code === "42501" ? "Permission insuffisante" : error.code === "23505" || error.code === "23P01" ? "Bilan déjà enregistré ou période en conflit" : "Enregistrement indisponible" }, error.code === "42501" ? 403 : error.code === "23505" || error.code === "23P01" ? 409 : 503);
    if (typeof data !== "string") return personalAiJson({ error: "Enregistrement indisponible" }, 503);
    return personalAiJson({ id: data }, 201);
  } catch (error) {
    return personalAiJson({ error: error instanceof PersonalAiDeclarationInputError ? "Déclaration invalide" : "Enregistrement indisponible" }, error instanceof PersonalAiDeclarationInputError ? 400 : 503);
  }
}

export async function DELETE(request: Request) {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) return personalAiJson({ error: "Connexion requise" }, 401);
  const body = await parseRequestJson(request);
  if (!body.ok) return personalAiJson({ error: body.error }, body.status);
  const parsed = z.object({ declarationId: z.string().uuid(), organizationId: z.string().uuid() }).strict().safeParse(body.value);
  if (!parsed.success) return personalAiJson({ error: "Demande invalide" }, 400);
  const { data, error } = await getSupabaseAdminClient().rpc("revoke_personal_ai_share", {
    p_actor: access.userId, p_declaration: parsed.data.declarationId, p_org: parsed.data.organizationId,
  });
  if (error) return personalAiJson({ error: "Révocation indisponible" }, error.code === "42501" ? 403 : 503);
  return personalAiJson({ revoked: data === true });
}

export async function PATCH(request: Request) {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) return personalAiJson({ error: "Connexion requise" }, 401);
  const body = await parseRequestJson(request);
  if (!body.ok) return personalAiJson({ error: body.error }, body.status);
  const parsed = z.object({ declarationId: z.string().uuid(), expectedOrganizationId: z.string().uuid().nullable(),
    organizationId: z.string().uuid().nullable(), reason: z.string().trim().min(1).max(500) }).strict().safeParse(body.value);
  if (!parsed.success) return personalAiJson({ error: "Demande invalide" }, 400);
  const input = parsed.data;
  const { data, error } = await getSupabaseAdminClient().rpc("reassign_personal_ai_beneficiary", {
    p_actor: access.userId, p_declaration: input.declarationId, p_expected: input.expectedOrganizationId,
    p_org: input.organizationId, p_reason: input.reason,
  });
  if (error) return personalAiJson({ error: "Réaffectation refusée ou indisponible" },
    error.code === "42501" ? 403 : error.code === "PT409" ? 409 : 503);
  return personalAiJson({ changed: data === true });
}

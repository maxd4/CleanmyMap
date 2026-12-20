import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminAccess, requireAuthenticatedAccess } from "@/lib/authz";
import { enforceServerRateLimitForAuthenticatedUser } from "@/lib/rate-limit/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { adoptGoal, goalDatabaseFailure, goalCommand, goalScope, goalSource, GoalError, syncGoalBalance } from "@/lib/environmental-impact-estimator/environmental-goals.server";
import { contributionCommand, readContributionHistory, readEnvironmentalContributions, writeEnvironmentalContribution } from "@/lib/environmental-impact-estimator/environmental-contributions.server";

export const runtime = "nodejs";
// Justification: private no-store balances must reflect revocation and source corrections on every request.
export const dynamic = "force-dynamic";
const command = z.discriminatedUnion("operation", [
  z.object({ operation: z.literal("adopt"), scope: goalScope, source: goalSource, requestId: z.string().uuid(),
    title: z.string().trim().min(1).max(120), goalId: z.string().uuid().nullable(), expected: z.number().int().positive().nullable(),
    footprintScope: z.enum(["operational", "partial_lca"]),
    reason: z.string().trim().min(1).max(500) }).strict(),
  z.object({ operation: z.literal("mobilize"), scope: goalScope, command: goalCommand }).strict(),
  z.object({ operation: z.literal("publication"), goalId: z.string().uuid(), version: z.number().int().positive().nullable() }).strict(),
  z.object({ operation: z.literal("resolve_legacy"), declarationId: z.string().uuid(), organizationId: z.string().uuid().nullable(),
    reason: z.string().trim().min(1).max(500) }).strict(),
  z.object({ operation: z.literal("admin_revoke"), goalId: z.string().uuid(), allocationId: z.string().uuid(),
    quantity: z.number().int().positive().max(Number.MAX_SAFE_INTEGER), requestId: z.string().uuid(),
    reason: z.string().trim().min(1).max(500) }).strict(),
]);
function json(body: unknown, status = 200) {
  // Justification: no-store keeps private balances and publication revocation current.
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}
async function access(request: Request) {
  const auth = await requireAuthenticatedAccess();
  if (!auth.ok) return { ok: false as const, response: json({ error: "Connexion requise." }, 401) };
  const rate = await enforceServerRateLimitForAuthenticatedUser(request, auth.userId, { limit: 20, window: 60 });
  if (rate) { rate.headers.set("Cache-Control", "private, no-store"); return { ok: false as const, response: rate }; }
  return { ok: true as const, actor: auth.userId };
}
function failure(error: unknown) {
  return json({ error: "Objectif ou solde indisponible. Actualisez les données avant de réessayer." },
    error instanceof GoalError ? error.status : 503);
}
export async function GET(request: Request) {
  const auth = await access(request);
  if (!auth.ok) return auth.response;
  const params = new URL(request.url).searchParams;
  const adminGoal = params.get("adminGoalId");
  if (adminGoal !== null) {
    if (!z.string().uuid().safeParse(adminGoal).success) return json({ error: "Référence invalide." }, 400);
    const admin = await requireAdminAccess();
    if (!admin.ok) return json({ error: "Accès refusé." }, admin.status);
    const { data, error } = await getSupabaseServerClient(true).rpc("admin_environmental_goal_audit", {
      p_actor: admin.userId, p_goal: adminGoal,
    });
    return error ? json({ error: "Audit indisponible." }, error.code === "42501" ? 403 : 404) : json(data);
  }
  const org = params.get("organizationId");
  const scope = goalScope.safeParse(org ? { kind: "organization", id: org } : { kind: "personal" });
  if (!scope.success) return json({ error: "Espace invalide." }, 400);
  if (params.get("view") === "contributions") {
    try { return json({ contributions: await readEnvironmentalContributions(scope.data, auth.actor) }); }
    catch (error) { return failure(error); }
  }
  if (params.get("view") === "contribution-history") {
    const id = z.string().uuid().safeParse(params.get("id"));
    if (!id.success) return json({ error: "Référence invalide." }, 400);
    try { return json({ history: await readContributionHistory(scope.data, auth.actor, id.data) }); }
    catch (error) { return failure(error); }
  }
  try { return json(await syncGoalBalance(scope.data, auth.actor)); } catch (error) { return failure(error); }
}
export async function POST(request: Request) {
  const auth = await access(request);
  if (!auth.ok) return auth.response;
  const body: unknown = await request.json().catch(() => null);
  const contribution = z.object({ operation: z.literal("contribution"), command: contributionCommand }).strict().safeParse(body);
  if (contribution.success) {
    try { return json({ id: await writeEnvironmentalContribution(auth.actor, contribution.data.command) }); }
    catch (error) { return failure(error); }
  }
  const parsed = command.safeParse(body);
  if (!parsed.success) return json({ error: "Demande invalide." }, 400);
  const c = parsed.data;
  try {
    if (c.operation === "admin_revoke") {
      const admin = await requireAdminAccess();
      if (!admin.ok) return json({ error: "Accès refusé." }, admin.status);
      const { error } = await getSupabaseServerClient(true).rpc("admin_revoke_environmental_allocation", {
        p_actor: admin.userId, p_goal: c.goalId, p_allocation: c.allocationId, p_quantity: c.quantity,
        p_request: c.requestId, p_reason: c.reason,
      });
      if (error) throw goalDatabaseFailure(error);
      return json({ ok: true });
    }
    if (c.operation === "adopt") return json({ id: await adoptGoal(c.scope, auth.actor, c) });
    if (c.operation === "mobilize") return json(await syncGoalBalance(c.scope, auth.actor, c.command));
    const client = getSupabaseServerClient(true);
    const { error } = c.operation === "publication"
      ? await client.rpc("set_environmental_goal_publication", { p_actor: auth.actor, p_goal: c.goalId, p_version: c.version })
      : await client.rpc("resolve_legacy_personal_ai_owner", { p_actor: auth.actor, p_declaration: c.declarationId,
        p_org: c.organizationId, p_reason: c.reason });
    if (error) throw goalDatabaseFailure(error);
    return json({ ok: true });
  } catch (error) { return failure(error); }
}

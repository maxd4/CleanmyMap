import "server-only";
import { z } from "zod";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { readCollectionDistribution } from "@/lib/actions/participation/collection-distribution-read.server";
import { resolveAiCollectionProjection } from "./ai-collection-projection";
import { COLLECTION_SCIENCE_VERSION } from "./ai-cleanwalk-goal-solver-v2";
import { projectGoalMetricBalance, toDisplayGoalMetricBalance } from "./goal-balance-projection";

export const goalScope = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("personal") }).strict(),
  z.object({ kind: z.literal("organization"), id: z.string().uuid() }).strict(),
]);
export const goalSource = z.object({
  kind: z.enum(["declaration", "report"]), id: z.string().uuid(), version: z.number().int().positive().nullable(),
}).strict();
export type GoalScope = z.infer<typeof goalScope>;
export type GoalSource = z.infer<typeof goalSource>;
export const goalCommand = z.object({
  operation: z.enum(["allocate", "revoke"]), goalId: z.string().uuid(), allocationId: z.string().uuid().optional(),
  metric: z.enum(["wasteKg", "butts"]), quantity: z.union([z.literal("all"), z.number().int().positive().max(Number.MAX_SAFE_INTEGER)]),
  requestId: z.string().uuid(), reason: z.string().trim().min(1).max(500),
}).strict();
export class GoalError extends Error {
  constructor(public readonly status: number) { super("Environmental goal unavailable"); }
}
export function goalDatabaseFailure(error: { code?: string; message?: string }) {
  if (error.code === "42501") return new GoalError(403);
  if (error.code === "22023") return new GoalError(400);
  if (error.code === "PT409" || (error.code === "23505" &&
    ["request_reused", "plan_already_adopted"].includes(error.message ?? ""))) return new GoalError(409);
  return new GoalError(503);
}
function check(error: { code?: string; message?: string } | null) {
  if (error) throw goalDatabaseFailure(error);
}
function scopeArgs(scope: GoalScope, actor: string) {
  return { k: scope.kind, owner_id: scope.kind === "personal" ? actor : scope.id, actor };
}
function units(value: number | null | undefined, scale: number) {
  if (value == null) return null;
  const n = Math.round(value * scale);
  if (!Number.isSafeInteger(n) || n < 0 || Math.abs(value * scale - n) > .00001) throw new GoalError(409);
  return n;
}

// Use the lot 2 projector for every source. Only this server can submit its
// quantities to the SQL synchronization RPC.
async function reconcileGoalBalanceWithViews(scope: GoalScope, actor: string, command: z.infer<typeof goalCommand> | null = null) {
  const client = getSupabaseServerClient(true);
  const { data, error } = scope.kind === "personal"
    ? await client.rpc("list_my_collection_distribution_actions", { p_actor: actor })
    : await client.rpc("list_collection_distribution_actions", { p_actor: actor, p_org: scope.id });
  check(error);
  const ids = z.array(z.string().uuid()).max(500).parse(data);
  const views: Awaited<ReturnType<typeof readCollectionDistribution>>[] = [];
  const sources: { actionId: string; revision: string; decisions: Record<string, number>; wasteKg: number | null; butts: number | null }[] = [];
  for (let i = 0; i < ids.length; i += 4) {
    const batch = await Promise.all(ids.slice(i, i + 4).map(id => readCollectionDistribution(id, actor, scope.kind === "organization" ? scope.id : null, true)));
    views.push(...batch);
    batch.forEach((view, index) => {
      const metric = (key: "wasteKg" | "butts") => {
        const p = view.projection[key];
        if (p.unassigned === null) return null;
        if (scope.kind === "organization") return p.organizations.get("org:" + scope.id)?.effective ?? 0;
        const person = view.source.participants.find(x => x.user_id === actor && x.participation_status === "confirmed");
        return person ? p.personal.get(person.id) ?? 0 : null;
      };
      sources.push({ actionId: ids[i + index], revision: view.revision,
        decisions: Object.fromEntries(view.source.participants.map(p => [p.id, p.revision])),
        wasteKg: units(metric("wasteKg"), 1_000_000), butts: units(metric("butts"), 1) });
    });
  }
  const result = await client.rpc("sync_environmental_goal_balance", {
    ...scopeArgs(scope, actor), sources, command,
  });
  check(result.error);
  return { result: result.data, ids, views };
}

export async function syncGoalBalance(scope: GoalScope, actor: string, command: z.infer<typeof goalCommand> | null = null) {
  return (await reconcileGoalBalanceWithViews(scope, actor, command)).result;
}

const reconciledBalanceSchema = z.object({
  goals: z.array(z.object({
    progress: z.object({ wasteKg: z.number().nonnegative().optional(), butts: z.number().nonnegative().optional() }),
  })),
  sources: z.array(z.object({
    metric: z.enum(["wasteKg", "butts"]),
    quantity: z.number().int().nonnegative().nullable(),
    state: z.enum(["active", "ineligible"]),
  })),
});

/** Reconcile sources and goal allocations in a single locked pass for distribution APIs. */
export async function readReconciledCollectionBalance(scope: GoalScope, actor: string) {
  const { result, ids, views } = await reconcileGoalBalanceWithViews(scope, actor, null);
  const parsed = reconciledBalanceSchema.parse(result);
  return {
    ids,
    views,
    metrics: {
      wasteKg: toDisplayGoalMetricBalance(projectGoalMetricBalance(parsed.sources, parsed.goals, "wasteKg"), "wasteKg"),
      butts: toDisplayGoalMetricBalance(projectGoalMetricBalance(parsed.sources, parsed.goals, "butts"), "butts"),
    },
  };
}

export async function adoptGoal(scope: GoalScope, actor: string, input: {
  source: GoalSource; requestId: string; title: string; goalId: string | null; expected: number | null; reason: string;
}) {
  const client = getSupabaseServerClient(true);
  const source = await client.rpc("read_environmental_goal_source", {
    ...scopeArgs(scope, actor), kind: input.source.kind, source_id: input.source.id, p_version: input.source.version,
  });
  check(source.error);
  const data = z.object({ data: z.object({ snapshot: z.unknown().optional(), aggregate: z.unknown().optional(),
    method: z.string().optional(), factor: z.string().optional(), start: z.string().optional(), end: z.string().optional(),
    declaration: z.unknown().optional(), source: z.string().optional(), version: z.number().optional() }),
    fingerprint: z.string() }).parse(source.data);
  const carbon = input.source.kind === "declaration"
    ? z.object({ physicalTotals: z.object({ operationalKgCo2e: z.number().nonnegative().nullable() }) }).parse(data.data.snapshot).physicalTotals.operationalKgCo2e
    : z.object({ carbonKg: z.number().nonnegative().nullable() }).parse(data.data.aggregate).carbonKg;
  const projection = resolveAiCollectionProjection(carbon);
  if (!projection || projection.wasteKg == null || projection.buttsCount == null) throw new GoalError(409);
  const result = await client.rpc("adopt_environmental_goal", {
    ...scopeArgs(scope, actor), request_id: input.requestId, goal: input.goalId, expected: input.expected,
    title: input.title, targets: { wasteKg: units(Math.ceil(projection.wasteKg * 1_000_000) / 1_000_000, 1_000_000), butts: units(projection.buttsCount, 1),
      personHours: projection.requiredPersonHours ?? null, carbonKg: carbon },
    methodology: { collection: COLLECTION_SCIENCE_VERSION, method: data.data.method ?? null,
      factor: data.data.factor ?? null, qualification: "HYPOTHETICAL_LOCAL_AVAILABILITY_UNVERIFIED",
      periodStart: data.data.start ?? null, periodEnd: data.data.end ?? null, source: data.data.source ?? null,
      projectedWasteKg: projection.wasteKg },
    source_ref: { ...input.source, fingerprint: data.fingerprint }, reason: input.reason,
  });
  check(result.error);
  return result.data;
}

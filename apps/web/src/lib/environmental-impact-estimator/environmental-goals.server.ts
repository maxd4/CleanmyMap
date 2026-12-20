import "server-only";
import { z } from "zod";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { readCollectionDistribution } from "@/lib/actions/participation/collection-distribution-read.server";
import { AI_GOAL_CONTRACT_VERSION, projectAiGoalTargets, projectCombinedAiGoal, type FootprintScope } from "./ai-environmental-goal-contract";
import { projectGoalMetricBalance, toDisplayGoalMetricBalance } from "./goal-balance-projection";
import { projectGoalCollectionMasses, projectCollectionShareScience, summarizeCollectionOwnerMasses } from "./collection-goal-mass-projection";

export const goalScope = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("personal") }).strict(),
  z.object({ kind: z.literal("organization"), id: z.string().uuid() }).strict(),
]);
export const goalSource = z.object({
  kind: z.enum(["declaration", "report"]), id: z.string().uuid(), version: z.number().int().positive().nullable(),
  revisionId: z.string().uuid().optional(),
}).strict().refine(source => source.kind === "declaration" || source.revisionId === undefined);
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
  const { result, ids, views } = await reconcileGoalBalanceWithViews(scope, actor, command);
  const allocation = z.object({ id: z.string().uuid(), metric: z.enum(["wasteKg", "butts"]),
    quantity: z.number().int().nonnegative() }).passthrough();
  const parsed = z.object({ goals: z.array(z.object({ targets: z.unknown(), allocations: z.array(allocation).optional() }).passthrough()) }).passthrough().safeParse(result);
  if (!parsed.success) return result;
  const references = new Map<string, z.infer<typeof allocation> & { actionId: string; createdAt: string }>();
  if (parsed.data.goals.some(goal => goal.allocations?.some(a => a.quantity > 0))) {
    const response = await getSupabaseServerClient(true).rpc("read_environmental_goal_allocation_sources", scopeArgs(scope, actor));
    check(response.error);
    const refs = z.array(allocation.extend({ actionId: z.string().uuid(), createdAt: z.string() })).max(5000).parse(response.data);
    for (const ref of refs) references.set(ref.id, ref);
  }
  const linked = parsed.data.goals.flatMap(goal => (goal.allocations ?? []).flatMap(a => {
    const ref = references.get(a.id);
    return ref && ref.quantity === a.quantity && ref.metric === a.metric ? [ref] : [];
  }));
  const expectedLinks = parsed.data.goals.reduce((n, goal) => n + (goal.allocations ?? []).filter(a => a.quantity > 0).length, 0);
  const coherentLinks = linked.filter(a => a.quantity > 0).length === expectedLinks && references.size === expectedLinks;
  const viewMap = new Map(ids.map((id, i) => [id, views[i]]));
  const masses = projectGoalCollectionMasses(viewMap, scope.kind === "personal" ? "personal:" + actor : "org:" + scope.id,
    coherentLinks ? linked : []);
  const availableMasses = coherentLinks && masses.invalid.size === 0 ? summarizeCollectionOwnerMasses(masses.available.values()) : null;
  return { ...parsed.data, availableMasses, goals: parsed.data.goals.map(goal => {
    const target = z.object({ contract: z.literal(AI_GOAL_CONTRACT_VERSION), scope: z.enum(["operational", "partial_lca"]),
      carbonKg: z.number().finite().nonnegative(), waterLiters: z.number().finite().nonnegative().nullable() }).safeParse(goal.targets);
    // The existing collection ledger records physical quantities only. Until a
    // qualified carbon allocation exists, none of those quantities is credited as CO2e.
    const allocations = goal.allocations?.map(a => {
      const breakdown = masses.allocations[a.id]?.masses ?? null;
      const ref = references.get(a.id);
      const view = ref && ref.quantity === a.quantity && ref.metric === a.metric ? viewMap.get(ref.actionId) : undefined;
      return { ...a, massBreakdown: breakdown, massQualification: breakdown ? "proportional_estimate" : null,
        science: view ? projectCollectionShareScience(view, breakdown, a.metric === "butts" ? a.quantity : null) : null };
    });
    return { ...goal, allocations, ...(target.success ? { footprintProgress: projectCombinedAiGoal(target.data, []) } : {}) };
  }) };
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
  footprintScope: FootprintScope;
}) {
  if ((scope.kind === "organization" && input.source.kind !== "report") ||
    (scope.kind === "personal" && input.source.kind !== "declaration")) throw new GoalError(403);
  const client = getSupabaseServerClient(true);
  const sourceArgs = { ...scopeArgs(scope, actor), kind: input.source.kind, source_id: input.source.id, p_version: input.source.version };
  const source = input.source.revisionId
    ? await client.rpc("read_environmental_goal_revision", { ...sourceArgs, p_revision: input.source.revisionId })
    : await client.rpc("read_environmental_goal_source", sourceArgs);
  check(source.error);
  const data = z.object({ data: z.object({ snapshot: z.unknown().optional(), aggregate: z.unknown().optional(),
    method: z.string().nullable().optional(), factor: z.string().nullable().optional(), start: z.string().nullable().optional(), end: z.string().nullable().optional(),
    declaration: z.unknown().optional(), source: z.string().nullable().optional(), version: z.number().optional() }),
    fingerprint: z.string() }).parse(source.data);
  const footprintScope = input.footprintScope;
  let snapshot: { physicalTotals: { operationalKgCo2e?: number | null; partialLcaKgCo2e?: number | null; totalWaterLiters?: number | null } };
  if (input.source.kind === "declaration") {
    const parsed = z.object({ physicalTotals: z.object({ operationalKgCo2e: z.number().nullable().optional(),
      partialLcaKgCo2e: z.number().nullable().optional(), totalWaterLiters: z.number().nullable().optional() }) }).safeParse(data.data.snapshot);
    if (!parsed.success) throw new GoalError(409);
    snapshot = parsed.data;
  } else {
    const parsed = z.object({ footprintContract: z.literal("organization-ai-footprint-v2"),
      status: z.literal("DERIVED"), carbonKg: z.number().nullable(), waterLiters: z.number().nullable() }).safeParse(data.data.aggregate);
    if (!parsed.success) throw new GoalError(409);
    snapshot = { physicalTotals: { operationalKgCo2e: parsed.data.carbonKg, totalWaterLiters: parsed.data.waterLiters } };
  }
  const projection = projectAiGoalTargets(snapshot, footprintScope);
  if (!projection) throw new GoalError(409);
  const reportMetadata = input.source.kind === "report"
    ? z.object({ methodVersion: z.string().nullable().optional(), factorVersion: z.string().nullable().optional(),
      periodStart: z.string().nullable().optional(), periodEnd: z.string().nullable().optional() }).parse(data.data.aggregate)
    : null;
  const result = await client.rpc("adopt_environmental_goal", {
    ...scopeArgs(scope, actor), request_id: input.requestId, goal: input.goalId, expected: input.expected,
    title: input.title, targets: projection.targets,
    methodology: { collection: projection.scenario.collection, method: data.data.method ?? reportMetadata?.methodVersion ?? null,
      factor: data.data.factor ?? reportMetadata?.factorVersion ?? null, qualification: projection.scenario.qualification, scenario: projection.scenario,
      periodStart: data.data.start ?? reportMetadata?.periodStart ?? null,
      periodEnd: data.data.end ?? reportMetadata?.periodEnd ?? null,
      source: data.data.source ?? null,
      },
    source_ref: { ...input.source, fingerprint: data.fingerprint }, reason: input.reason,
  });
  check(result.error);
  return result.data;
}

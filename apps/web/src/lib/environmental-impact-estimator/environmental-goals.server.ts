import "server-only";
import { z } from "zod";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { readCollectionDistribution } from "@/lib/actions/participation/collection-distribution-read.server";
import { AI_GOAL_CONTRACT_VERSION, projectAiGoalTargets, projectCombinedAiGoal, type FootprintScope, type GoalContribution } from "./ai-environmental-goal-contract";
import { projectGoalMetricBalance, toDisplayGoalMetricBalance } from "./goal-balance-projection";
import { projectGoalCollectionMasses, projectCollectionShareScience, summarizeCollectionOwnerMasses } from "./collection-goal-mass-projection";
import { goalDatabaseFailure, GoalError, type GoalScope } from "./environmental-goal-access";
import { readEnvironmentalContributions } from "./environmental-contributions.server";
import { allocatedFundingContributions, type ContributionRow } from "./environmental-contribution-contract";
export { goalScope, goalDatabaseFailure, GoalError, type GoalScope } from "./environmental-goal-access";

export const goalSource = z.object({
  kind: z.enum(["declaration", "report"]), id: z.string().uuid(), version: z.number().int().positive().nullable(),
  revisionId: z.string().uuid().optional(),
}).strict().refine(source => source.kind === "declaration" || source.revisionId === undefined);
export type GoalSource = z.infer<typeof goalSource>;
export const goalCommand = z.object({
  operation: z.enum(["allocate", "revoke"]), goalId: z.string().uuid(), allocationId: z.string().uuid().optional(),
  metric: z.enum(["wasteKg", "butts"]), quantity: z.union([z.literal("all"), z.number().int().positive().max(Number.MAX_SAFE_INTEGER)]),
  requestId: z.string().uuid(), reason: z.string().trim().min(1).max(500),
}).strict();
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
    quantity: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER) }).passthrough();
  const parsed = z.object({ goals: z.array(z.object({ targets: z.unknown(), allocations: z.array(allocation).optional() }).passthrough()) }).passthrough().safeParse(result);
  if (!parsed.success) {
    if (scope.kind === "organization") throw new GoalError(503);
    return result;
  }
  let contributions: ContributionRow[] | null = [];
  if (parsed.data.goals.some(goal => typeof goal.targets === "object" && goal.targets !== null &&
    "contract" in goal.targets && goal.targets.contract === AI_GOAL_CONTRACT_VERSION)) {
    try { contributions = await readEnvironmentalContributions(scope, actor); } catch {
      // This optional projection must never hide a successful goal mutation.
      contributions = null;
    }
  }
  const viewMap = new Map(ids.map((id, i) => [id, views[i]]));
  type References = Map<string, z.infer<typeof allocation> & { actionId: string; createdAt: string }>;
  const response = (references: References | null, masses: ReturnType<typeof projectGoalCollectionMasses> | null) => ({
    ...parsed.data,
    availableMasses: masses ? summarizeCollectionOwnerMasses(masses.available.values()) : null,
    massProjectionStatus: masses && masses.available.size > 0 ? "available" as const : "unavailable" as const,
    goals: parsed.data.goals.map(goal => {
      const target = z.object({ contract: z.literal(AI_GOAL_CONTRACT_VERSION), scope: z.enum(["operational", "partial_lca"]),
        carbonKg: z.number().finite().nonnegative(), waterLiters: z.number().finite().nonnegative().nullable() }).safeParse(goal.targets);
      // Physical allocations alone do not establish qualified CO2e credits.
      const allocations = goal.allocations?.map(a => {
        const breakdown = masses?.allocations[a.id]?.masses ?? null;
        const ref = references?.get(a.id);
        const view = ref ? viewMap.get(ref.actionId) : undefined;
        return { ...a, massBreakdown: breakdown, massQualification: breakdown ? "proportional_estimate" : null,
          science: view ? projectCollectionShareScience(view, breakdown, a.metric === "butts" ? a.quantity : null) : null };
      });
      const collectionScenarios: GoalContribution[] = target.success ? (allocations ?? []).flatMap(a =>
        a.science?.conditionalKgCo2e != null ? [{ sourceId: a.id, allocationId: a.id, revision: a.id,
          origin: "collection" as const, scope: target.data.scope, unit: "kgCO2e" as const,
          quantity: a.science.conditionalKgCo2e, proof: "conditional_scenario" as const, eligible: true }] : []) : [];
      // Organization readers need the chronology, never individual actor IDs
      // or free-text reasons that may contain private information.
      const events = scope.kind === "organization" ? z.array(z.object({
        operation: z.string(), at: z.string(),
      })).safeParse(goal.events) : null;
      return { ...goal, ...(events ? { events: events.success
        ? events.data.map(event => ({ ...event, actor: null, payload: {} })) : [] } : {}),
        allocations, ...(target.success ? { footprintProjectionStatus: contributions ? "available" : "unavailable" } : {}), ...(target.success && contributions ? {
        footprintProgress: projectCombinedAiGoal(target.data,
          [...collectionScenarios, ...allocatedFundingContributions(contributions, String(goal.id), Number(goal.version), target.data.scope)]),
      } : {}) };
    }),
  });

  // The synchronization above owns the mutation and its errors. Everything
  // below is an optional read projection of that committed result.
  try {
    const expected = parsed.data.goals.flatMap(goal => (goal.allocations ?? []).filter(a => a.quantity > 0));
    const references: References = new Map();
    if (expected.length) {
      const read = await getSupabaseServerClient(true).rpc("read_environmental_goal_allocation_sources", scopeArgs(scope, actor));
      const refs = z.array(allocation.extend({ actionId: z.string().uuid(),
        createdAt: z.string().refine(value => Number.isFinite(Date.parse(value))) })).max(5000).safeParse(read.data);
      if (read.error || !refs.success) return response(null, null);
      for (const ref of refs.data) references.set(ref.id, ref);
      if (references.size !== refs.data.length || references.size !== expected.length ||
        expected.some(a => {
          const ref = references.get(a.id);
          return !ref || ref.quantity !== a.quantity || ref.metric !== a.metric || !viewMap.has(ref.actionId);
        })) return response(null, null);
    }
    const masses = projectGoalCollectionMasses(viewMap, scope.kind === "personal" ? "personal:" + actor : "org:" + scope.id,
      [...references.values()]);
    const missingSourceMass = [...viewMap].some(([id, view]) => {
      const metric = view.projection.wasteKg;
      const person = view.source.participants.find(p => p.user_id === actor && p.participation_status === "confirmed");
      const quantity = scope.kind === "organization" ? metric.organizations.get("org:" + scope.id)?.effective
        : person ? metric.personal.get(person.id) : null;
      return quantity != null && quantity > 0 && !masses.available.has(id);
    });
    if (missingSourceMass || masses.invalid.size || [...references.values()].some(ref => ref.metric === "wasteKg" && !masses.allocations[ref.id])) {
      return response(null, null);
    }
    return response(references, masses);
  } catch {
    return response(null, null);
  }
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

import { CLIMATE_CONTRIBUTION_OFFERS, CONTRIBUTION_REFERENCE_VERSION } from "./ai-climate-contributions";
import { resolveAiCollectionProjection } from "./ai-collection-projection";
import { COLLECTION_SCIENCE_VERSION } from "./ai-cleanwalk-goal-solver-v2";

export const AI_GOAL_CONTRACT_VERSION = "ai-environmental-goal-v2";
export type FootprintScope = "operational" | "partial_lca";
export type FootprintTargets = Readonly<{
  contract: typeof AI_GOAL_CONTRACT_VERSION;
  scope: FootprintScope;
  carbonKg: number;
  waterLiters: number | null;
}>;

const known = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;

/** Targets use the saved physical boundary. Operational water cannot be inferred for LCA. */
export function projectAiGoalTargets(snapshot: {
  physicalTotals?: { operationalKgCo2e?: unknown; partialLcaKgCo2e?: unknown; totalWaterLiters?: unknown };
}, scope: FootprintScope) {
  const physical = snapshot.physicalTotals;
  const carbonKg = known(scope === "operational" ? physical?.operationalKgCo2e : physical?.partialLcaKgCo2e);
  if (carbonKg === null) return null;
  const targets: FootprintTargets = { contract: AI_GOAL_CONTRACT_VERSION, scope, carbonKg,
    waterLiters: scope === "operational" ? known(physical?.totalWaterLiters) : null };
  const projection = resolveAiCollectionProjection(carbonKg);
  return { targets, scenario: {
    qualification: "HYPOTHETICAL_LOCAL_AVAILABILITY_UNVERIFIED" as const,
    collection: COLLECTION_SCIENCE_VERSION,
    wasteKg: projection?.wasteKg ?? null,
    butts: projection?.buttsCount ?? null,
    personHours: projection?.requiredPersonHours ?? null,
  } };
}

export type GoalContribution = Readonly<{
  /** Stable source identity, shared across channels when they describe the same benefit. */
  sourceId: string;
  allocationId: string;
  revision: string;
  origin: "collection" | "funding";
  scope: FootprintScope;
  unit: "kgCO2e" | "L" | "EUR" | "USD" | `currency:${string}`;
  quantity: number | null;
  proof: "documented_equivalence" | "conventional_equivalence" | "conditional_scenario" | "declared_payment";
  eligible: boolean;
}>;

/** Read-only projection. Only current, explicitly allocated, compatible evidence is admissible.
 * Ambiguous identities and superseded revisions fail closed. No footprint is mutated.
 */
export function projectCombinedAiGoal(target: FootprintTargets, contributions: readonly GoalContribution[]) {
  const identities = new Map<string, GoalContribution>();
  const conflicts = new Set<string>();
  for (const contribution of contributions) {
    const key = JSON.stringify([contribution.sourceId, contribution.unit.replace(/^currency:/, "")]);
    if (!contribution.eligible) { conflicts.add(key); continue; }
    const previous = identities.get(key);
    if (previous && (previous.allocationId !== contribution.allocationId || previous.revision !== contribution.revision ||
      previous.origin !== contribution.origin || previous.unit !== contribution.unit ||
      previous.scope !== contribution.scope || previous.quantity !== contribution.quantity || previous.proof !== contribution.proof)) {
      conflicts.add(key);
    } else identities.set(key, contribution);
  }
  const byOrigin = { collection: 0, funding: 0 };
  let conventionalFundingKg = 0;
  const conditional = { carbonKg: 0, waterLiters: 0 };
  const payments: Record<string, number> = { EUR: 0, USD: 0 };
  let water = 0, unknown = conflicts.size;
  for (const [id, c] of identities) {
    if (conflicts.has(id)) continue;
    if (known(c.quantity) === null) { unknown++; continue; }
    if (c.proof === "declared_payment" && c.origin === "funding" &&
      (c.unit === "EUR" || c.unit === "USD" || c.unit.startsWith("currency:"))) {
      const currency = c.unit.replace(/^currency:/, "");
      payments[currency] = (payments[currency] ?? 0) + c.quantity!; continue;
    }
    if (c.scope !== target.scope) { unknown++; continue; }
    if (c.proof === "conventional_equivalence" && c.origin === "funding" && c.unit === "kgCO2e") {
      byOrigin.funding += c.quantity!; conventionalFundingKg += c.quantity!; continue;
    }
    if (c.proof === "conditional_scenario") {
      if (c.unit === "kgCO2e") conditional.carbonKg += c.quantity!;
      else if (c.unit === "L") conditional.waterLiters += c.quantity!;
      continue;
    }
    if (c.proof !== "documented_equivalence" || (c.unit !== "kgCO2e" && c.unit !== "L")) { unknown++; continue; }
    if (c.unit === "kgCO2e") byOrigin[c.origin] += c.quantity!;
    else water += c.quantity!;
  }
  const carbon = byOrigin.collection + byOrigin.funding;
  const remainingKg = Math.max(0, target.carbonKg - carbon);
  return { carbon: { target: target.carbonKg, collection: byOrigin.collection, funding: byOrigin.funding,
      admissible: carbon, remaining: remainingKg, surplus: Math.max(0, carbon - target.carbonKg) },
    water: target.waterLiters === null ? null : { target: target.waterLiters, admissible: water,
      remaining: Math.max(0, target.waterLiters - water), surplus: Math.max(0, water - target.waterLiters) },
    conventionalFundingKg, conditional, payments, unknown, budgets: indicativeAiBudgets(remainingKg) };
}

/** Each offer is an alternative in its own currency, with no inferred payment or credit. */
export function indicativeAiBudgets(remainingKg: number) {
  if (known(remainingKg) === null) return [];
  return CLIMATE_CONTRIBUTION_OFFERS.map(offer => ({
    id: offer.id, kind: offer.kind, currency: offer.currency, perTonne: offer.perTonne,
    amount: offer.perTonne === null ? null : remainingKg / 1000 * offer.perTonne,
    referenceVersion: CONTRIBUTION_REFERENCE_VERSION, source: offer.source,
  }));
}

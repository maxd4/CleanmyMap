import { partitionMass, type MassBreakdown } from "@/lib/actions/participation/collection-mass-distribution";
import type { parseCollectionDistribution } from "@/lib/actions/participation/collection-distribution-snapshot";
import { projectCollectionEnvironment } from "./collection-environment-projection";

type View = ReturnType<typeof parseCollectionDistribution>;
type Allocation = { id: string; actionId: string; metric: "wasteKg" | "butts"; quantity: number; createdAt: string };

export function summarizeCollectionOwnerMasses(masses: Iterable<MassBreakdown>) {
  const total = new Map<string, number>();
  let known = 0;
  for (const breakdown of masses) {
    known++;
    for (const [key, n] of Object.entries(breakdown)) total.set(key, (total.get(key) ?? 0) + n);
  }
  return known ? Object.fromEntries(total) : null;
}

/** Derive category quantities from the existing allocation rows. No category
 * creates an independent spendable balance. Order matches creation history. */
export function projectGoalCollectionMasses(
  views: ReadonlyMap<string, View>, owner: string, allocations: readonly Allocation[],
) {
  const remaining = new Map<string, MassBreakdown>();
  const invalid = new Set<string>();
  const applied = new Map<string, string[]>();
  const results: Record<string, { masses: MassBreakdown; qualification: "proportional_estimate" }> = {};
  for (const [actionId, view] of views) {
    const person = owner.startsWith("personal:") ? view.source.participants.find(p => p.user_id === owner.slice(9)) : null;
    const key = person ? "personal:" + person.id : owner;
    const masses = view.massDistribution?.[key];
    if (masses) remaining.set(actionId, { ...masses });
  }
  const ordered = [...allocations].filter(a => a.metric === "wasteKg" && a.quantity > 0)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  for (const allocation of ordered) {
    const available = remaining.get(allocation.actionId);
    if (!available) continue;
    // Missing or stale source data never produces an inferred category credit.
    const total = Object.values(available).reduce((sum, n) => sum + n, 0);
    if (!Number.isSafeInteger(allocation.quantity) || allocation.quantity > total) {
      remaining.delete(allocation.actionId);
      invalid.add(allocation.actionId);
      for (const id of applied.get(allocation.actionId) ?? []) delete results[id];
      continue;
    }
    const masses = partitionMass(allocation.quantity, available);
    for (const [key, n] of Object.entries(masses)) available[key] -= n;
    results[allocation.id] = { masses, qualification: "proportional_estimate" };
    applied.set(allocation.actionId, [...(applied.get(allocation.actionId) ?? []), allocation.id]);
  }
  return { allocations: results, available: remaining, invalid };
}

/** The same scientific owner serves every beneficiary. Its result remains a
 * conditional potential, and the water value is an educational risk proxy. */
export function projectCollectionShareScience(view: View, masses: MassBreakdown | null, butts: number | null) {
  const result = projectCollectionEnvironment({ declaration: view.declaration, wasteKg: view.projection.wasteKg.physical, butts });
  if (!masses || result.physical.wasteKg === null) return { version: result.version, qualification: result.climate.qualification,
    conditionalKgCo2e: null, waterRiskLiters: result.waterRisk.liters, waterQualification: result.waterRisk.qualification };
  const keys: Record<string, string> = { mixed_recyclables: "category:recyclablesKg", glass: view.declaration?.mode === "simple" ? "category:glassKg" : "material:glass",
    mixed_residual: view.declaration?.mode === "simple" ? "category:householdWasteKg" : "material:mixed_residual" };
  const rows = new Map<string, { kg: number; carbon: number | null }>();
  for (const row of result.physical.rows) {
    const key = row.material === "special" ? "category:special" : keys[row.material] ?? "material:" + row.material;
    const previous = rows.get(key) ?? { kg: 0, carbon: 0 };
    rows.set(key, { kg: previous.kg + row.kg,
      carbon: previous.carbon === null || row.carbonKgCo2e === null ? null : previous.carbon + row.carbonKgCo2e });
  }
  let carbon = 0;
  let unknown = false;
  for (const [key, units] of Object.entries(masses)) {
    if (units === 0) continue;
    const row = rows.get(key === "category:remainder" ? "category:special" : key);
    const kg = units / 1_000_000;
    if (!row || row.kg <= 0 || row.carbon === null) unknown = true;
    else carbon += row.carbon * kg / row.kg;
  }
  return { version: result.version, qualification: result.climate.qualification,
    conditionalKgCo2e: unknown ? null : carbon,
    waterRiskLiters: result.waterRisk.liters, waterQualification: result.waterRisk.qualification };
}

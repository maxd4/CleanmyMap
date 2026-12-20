import { collectionDeclarationSchema } from "@/lib/validation/action-measurements";
import { COLLECTION_MATERIALS, projectCollectionBreakdown, validateCollectionDeclaration } from "@/lib/waste/collection-declaration";
import type { DistributionMetric } from "./collection-distribution";

const KG_UNITS = 1_000_000;
export type MassBreakdown = Record<string, number>;

/** Partition integer units by largest remainder. The stable key resolves ties. */
export function partitionMass(units: number, capacities: MassBreakdown): MassBreakdown {
  const entries = Object.entries(capacities).sort(([a], [b]) => a.localeCompare(b, "en"));
  if (!Number.isSafeInteger(units) || units < 0 || entries.some(([, n]) => !Number.isSafeInteger(n) || n < 0)) {
    throw new Error("Invalid collection mass units");
  }
  const total = entries.reduce((sum, [, n]) => sum + BigInt(n), BigInt(0));
  if (BigInt(units) > total) throw new Error("Collection mass exceeds available units");
  if (total === BigInt(0)) return Object.fromEntries(entries.map(([key]) => [key, 0]));
  const shares = entries.map(([key, n]) => {
    const product = BigInt(units) * BigInt(n);
    return { key, floor: Number(product / total), remainder: product % total };
  });
  let rest = units - shares.reduce((sum, row) => sum + row.floor, 0);
  shares.sort((a, b) => a.remainder === b.remainder ? a.key.localeCompare(b.key, "en") : a.remainder > b.remainder ? -1 : 1);
  return Object.fromEntries(shares.map(row => [row.key, row.floor + (rest-- > 0 ? 1 : 0)]));
}

/** The declaration is authoritative for the active breakdown. All values use
 * the existing wasteKg allocation unit. Unknown or inconsistent data stays null. */
export function projectCollectionMassDistribution(raw: unknown, metric: DistributionMetric): Record<string, MassBreakdown> | null {
  const parsed = collectionDeclarationSchema.safeParse(raw);
  if (!parsed.success || metric.physical === null || metric.unassigned === null) return null;
  const declaration = parsed.data;
  if (validateCollectionDeclaration(declaration, projectCollectionBreakdown(declaration), metric.physical) !== null) return null;
  const rows: [string, number][] = declaration.mode === "simple"
    ? Object.entries(declaration.simpleKg).flatMap(([key, n]) => n === null ? [] : [["category:" + key, n]])
    : COLLECTION_MATERIALS.flatMap(([key]) => declaration.detailedKg[key] == null ? [] : [["material:" + key, declaration.detailedKg[key]!]]);
  if (declaration.mode === "detailed" && declaration.remainderKg !== null) rows.push(["category:remainder", declaration.remainderKg]);
  if (declaration.specialKg !== null) rows.push(["category:special", declaration.specialKg]);
  const toUnits = (kg: number) => Math.round(kg * KG_UNITS);
  const owners: MassBreakdown = Object.fromEntries([
    ...[...metric.personal].map(([id, n]) => ["personal:" + id, toUnits(n)]),
    ...[...metric.organizations].map(([id, n]) => [id, toUnits(n.effective)]),
    ["unassigned", toUnits(metric.unassigned)],
  ]);
  const remaining = { ...owners };
  const result: Record<string, MassBreakdown> = Object.fromEntries(Object.keys(owners).map(key => [key, {}]));
  if (rows.reduce((sum, [, n]) => sum + toUnits(n), 0) !== toUnits(metric.physical) ||
      Object.values(owners).reduce((sum, n) => sum + n, 0) !== toUnits(metric.physical)) return null;
  for (const [category, kg] of rows.sort(([a], [b]) => a.localeCompare(b, "en"))) {
    const shares = partitionMass(toUnits(kg), remaining);
    for (const [owner, n] of Object.entries(shares)) {
      result[owner][category] = n;
      remaining[owner] -= n;
    }
  }
  return result;
}

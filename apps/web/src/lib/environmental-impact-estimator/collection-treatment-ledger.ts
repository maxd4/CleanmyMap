import type { Input, Position } from "./ai-cleanwalk-goal-solver-v2";
import { projectResidualImpact } from "./collection-residual-impact";
import { RESIDUAL_FLOW_ID } from "./collection-residual-composition";

export const TREATMENT_LEDGER_VERSION = "collection-treatment-ledger-2026.12-v1";
const close = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(1, a, b);
function mass(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER;
}
function nonnegativeDifference(a: number, b: number) {
  return b > a && !close(a, b) ? null : Math.max(0, a - b);
}

/** A read-only ledger of projected masses, never a new collection solver or net LCA.
 * OMR factors are only mixed-waste proxies. The Paris/France columns are explicit
 * hypothetical destinations, not assignments to actual street waste. The BNR
 * calculation is neither debited nor credited here. */
export function projectCollectionTreatmentLedger(input: Pick<Input, "materials"> | null, position: Position | null | undefined) {
  if (!input || !position || !mass(position.wasteKg)) return null;
  const total = position.wasteKg;
  const byId = new Map(input.materials.map(flow => [flow.id, flow]));
  if (byId.size !== input.materials.length || position.materials.length !== byId.size || !close(input.materials.reduce((sum, flow) => sum + flow.share, 0), 1)) return null;
  const seen = new Set<string>();
  let collected = 0, additional = 0, nonRecycling = 0, unprocessed = 0, incorporationLoss = 0;
  let unknownTreatmentSplit = 0, unknownIncorporationSplit = 0, separateOther = 0;
  let incineration = 0, landfill = 0, unspecified = 0;
  for (const row of position.materials) {
    const flow = byId.get(row.id);
    if (!flow || seen.has(row.id) || flow.material !== row.material || !mass(row.collectedKg) || !mass(flow.share) || flow.share > 1 || !close(row.collectedKg, total * flow.share)) return null;
    seen.add(row.id);
    const kg = row.collectedKg;
    collected += kg;
    if (kg === 0) continue;
    if (flow.destination === "RECYCLING") {
      if (!mass(row.treatedKg)) { unknownTreatmentSplit += kg; continue; }
      const notTreated = nonnegativeDifference(kg, row.treatedKg);
      if (notTreated === null) return null;
      unprocessed += notTreated;
      unspecified += notTreated; // No actual final destination specified for this substream.
      if (!mass(row.incorporatedKg)) unknownIncorporationSplit += row.treatedKg;
      else {
        const loss = nonnegativeDifference(row.treatedKg, row.incorporatedKg);
        if (loss === null) return null;
        incorporationLoss += loss;
      }
      continue;
    }
    if (flow.destination === "REUSE" || flow.destination === "SPECIALIZED") { separateOther += kg; continue; }
    if (row.id === RESIDUAL_FLOW_ID) additional += kg;
    else nonRecycling += kg;
    if (flow.destination === "INCINERATION_WITH_RECOVERY" || flow.destination === "INCINERATION_NO_RECOVERY") incineration += kg;
    else if (flow.destination === "LANDFILL") landfill += kg;
    else unspecified += kg; // UNKNOWN and NO_RECYCLING_CREDIT are not disposal factors.
  }
  if (!close(collected, total)) return null;
  const residual = additional + nonRecycling + unprocessed;
  if (!close(residual, incineration + landfill + unspecified)) return null;
  // Includes only additional mixed residue, other non-recycling streams and
  // known pre-treatment rejects. Does not include manufacturing/BNR losses.
  const scenario = projectResidualImpact(residual, "NO_RECYCLING_CREDIT");
  const knownInduced = incineration * scenario.incFactor + landfill * scenario.landfillFactor;
  const complete = unspecified === 0 && unknownTreatmentSplit === 0;
  return {
    version: TREATMENT_LEDGER_VERSION,
    totalCollectedKg: total, additionalKg: additional, otherNonRecyclingKg: nonRecycling,
    notTreatedKg: unprocessed, postTreatmentLossKg: incorporationLoss,
    unknownTreatmentSplitKg: unknownTreatmentSplit, unknownIncorporationSplitKg: unknownIncorporationSplit,
    otherSeparateRouteKg: separateOther, residualKnownMassKg: residual,
    routeMasses: { incinerationKg: incineration, landfillKg: landfill, unspecifiedKg: unspecified },
    knownInducedKgCo2e: knownInduced,
    selectedResidualInducedKgCo2e: complete ? knownInduced : null,
    // These are partial if a recycling treatment split is missing. They are
    // projections for the identified mass, not emissions of the whole cleanup.
    scenarios: scenario,
    completeResidualMass: unknownTreatmentSplit === 0,
    netCleanupBenefitKgCo2e: total === 0 && position.buttsCount === 0 ? 0 : null,
  };
}

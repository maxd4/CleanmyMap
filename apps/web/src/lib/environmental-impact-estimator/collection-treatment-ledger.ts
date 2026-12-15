import type { Input, Position } from "./ai-cleanwalk-goal-solver-v2";
import { collectionDisposalFactor, projectResidualImpact } from "./collection-residual-impact";
import { RESIDUAL_FLOW_ID } from "./collection-residual-composition";

export const TREATMENT_LEDGER_VERSION = "collection-treatment-ledger-2026.12-v1";
export const COLLECTION_CLIMATE_BALANCE_VERSION = "collection-climate-balance-2026.12-v1";
type DisposalRoute = "INCINERATION" | "LANDFILL" | "UNKNOWN";
export type CollectionClimateScenario = {
  /** Hypothetical route of pre-admission rejects, separate from explicit residual routes. */
  rejectedDestination: DisposalRoute;
  plasticIncineration: "OMR_PROXY" | "OECD_SENSITIVITY";
  rejectedDisposalBoundary: "ADDITIONAL_TO_BNR" | "INCLUDED_IN_BNR" | "UNKNOWN";
  postTreatmentLossBoundary: "INCLUDED_IN_BNR" | "UNKNOWN";
  /** Only additional, non-overlapping charges beyond the BNR and disposal boundaries. */
  additionalKgCo2e: { travel: number | null; logistics: number | null; equipment: number | null; other: number | null };
  /** Optional documented round trips. Use instead of an aggregate travel charge. */
  travelActivities?: readonly CollectionTravelActivity[] | null;
};
export type CollectionTravelActivity = {
  tripId: string;
  mode: string;
  roundTripKm: number;
  persons: number;
  factor: { id: string; version: string; source: string; value: number; unit: "kgCO2e/vehicle-km" | "kgCO2e/person-km"; scope: "additional_collection" };
};
const close = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(1, a, b);
function mass(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER;
}
function nonnegativeDifference(a: number, b: number) {
  return b > a && !close(a, b) ? null : Math.max(0, a - b);
}

/** One entry per vehicle trip or person trip. Vehicle factors are never
 * multiplied by occupants, so a shared vehicle is counted once. */
export function projectAdditionalCollectionTravel(activities: readonly CollectionTravelActivity[] | null): number | null {
  if (activities === null) return null;
  const seen = new Set<string>();
  let total = 0;
  for (const { tripId, mode, roundTripKm, persons, factor } of activities) {
    if (!tripId || seen.has(tripId) || !mode || !mass(roundTripKm) || !Number.isSafeInteger(persons) || persons < 1
      || !factor.id || !factor.version || !factor.source || !mass(factor.value) || factor.scope !== "additional_collection"
      || !["kgCO2e/vehicle-km", "kgCO2e/person-km"].includes(factor.unit)) throw new Error("Invalid additional collection trip");
    seen.add(tripId);
    total += roundTripKm * factor.value * (factor.unit === "kgCO2e/person-km" ? persons : 1);
  }
  if (!mass(total)) throw new Error("Invalid additional collection travel total");
  return total;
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
  let admitted = 0, preAdmissionRejects = 0, awaitingTreatment = 0;
  let incineration = 0, landfill = 0, unspecified = 0;
  for (const row of position.materials) {
    const flow = byId.get(row.id);
    if (!flow || seen.has(row.id) || flow.material !== row.material || !mass(row.collectedKg) || !mass(flow.share) || flow.share > 1 || !close(row.collectedKg, total * flow.share)) return null;
    seen.add(row.id);
    const kg = row.collectedKg;
    collected += kg;
    if (kg === 0) continue;
    if (flow.destination === "RECYCLING") {
      if (flow.admissionFraction !== undefined) {
        if (!mass(row.admittedKg)) { unknownTreatmentSplit += kg; continue; }
        const rejected = nonnegativeDifference(kg, row.admittedKg);
        if (rejected === null) return null;
        admitted += row.admittedKg;
        preAdmissionRejects += rejected;
        unprocessed += rejected;
        unspecified += rejected;
        if (!mass(row.treatedKg)) { unknownTreatmentSplit += row.admittedKg; continue; }
        const pending = nonnegativeDifference(row.admittedKg, row.treatedKg);
        if (pending === null) return null;
        awaitingTreatment += pending;
        if (!mass(row.incorporatedKg)) unknownIncorporationSplit += row.treatedKg;
        else {
          const loss = nonnegativeDifference(row.treatedKg, row.incorporatedKg);
          if (loss === null) return null;
          incorporationLoss += loss;
        }
        continue;
      }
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
  const complete = unspecified === 0 && unknownTreatmentSplit === 0 && awaitingTreatment === 0;
  return {
    version: TREATMENT_LEDGER_VERSION,
    totalCollectedKg: total, additionalKg: additional, otherNonRecyclingKg: nonRecycling,
    notTreatedKg: unprocessed, postTreatmentLossKg: incorporationLoss,
    unknownTreatmentSplitKg: unknownTreatmentSplit, unknownIncorporationSplitKg: unknownIncorporationSplit,
    explicitlyAdmittedKg: admitted, preAdmissionRejectKg: preAdmissionRejects, awaitingTreatmentKg: awaitingTreatment,
    otherSeparateRouteKg: separateOther, residualKnownMassKg: residual,
    routeMasses: { incinerationKg: incineration, landfillKg: landfill, unspecifiedKg: unspecified },
    knownInducedKgCo2e: knownInduced,
    selectedResidualInducedKgCo2e: complete ? knownInduced : null,
    // These are partial if a recycling treatment split is missing. They are
    // projections for the identified mass, not emissions of the whole cleanup.
    scenarios: scenario,
    completeResidualMass: unknownTreatmentSplit === 0 && awaitingTreatment === 0,
    netCleanupBenefitKgCo2e: total === 0 && position.buttsCount === 0 ? 0 : null,
  };
}

/** Signed exploratory balance. A known subtotal never establishes a complete LCA
 * or a counterfactual. The material rows come from the same V2 projection. */
export function projectCollectionClimateBalance(
  input: Pick<Input, "materials">, position: Position, scenario: CollectionClimateScenario,
) {
  const ledger = projectCollectionTreatmentLedger(input, position);
  if (!ledger) return null;
  if (scenario.travelActivities != null && scenario.additionalKgCo2e.travel !== null) throw new Error("Duplicate travel charge");
  const travel = scenario.travelActivities == null ? scenario.additionalKgCo2e.travel : projectAdditionalCollectionTravel(scenario.travelActivities);
  const additional = { ...scenario.additionalKgCo2e, travel };
  const charges = Object.values(additional);
  if (charges.some(value => value !== null && !mass(value))) throw new Error("Invalid additional climate charge");
  if (!["INCINERATION", "LANDFILL", "UNKNOWN"].includes(scenario.rejectedDestination)
    || !["OMR_PROXY", "OECD_SENSITIVITY"].includes(scenario.plasticIncineration)
    || !["ADDITIONAL_TO_BNR", "INCLUDED_IN_BNR", "UNKNOWN"].includes(scenario.rejectedDisposalBoundary)
    || !["INCLUDED_IN_BNR", "UNKNOWN"].includes(scenario.postTreatmentLossBoundary)) throw new Error("Invalid climate scenario");
  const flows = new Map(input.materials.map(flow => [flow.id, flow]));
  let referenceBenefit = 0, benefitUnknownKg = 0, incinerationKg = 0, landfillKg = 0;
  let unknownDestinationKg = 0, plasticIncineratedKg = 0, disposalEmissions = 0;
  let rejectedKg = 0;
  const routeMass = (kg: number, route: DisposalRoute, material: string, coveredByBnr = false) => {
    if (kg === 0) return;
    if (route === "UNKNOWN") { unknownDestinationKg += kg; return; }
    if (route === "INCINERATION") incinerationKg += kg;
    else landfillKg += kg;
    const plastic = route === "INCINERATION" && material === "PLASTIC";
    if (plastic) plasticIncineratedKg += kg;
    if (!coveredByBnr) disposalEmissions += kg * collectionDisposalFactor(route, plastic && scenario.plasticIncineration === "OECD_SENSITIVITY");
  };
  for (const row of position.materials) {
    const flow = flows.get(row.id);
    if (!flow || row.collectedKg === 0) continue;
    if (flow.destination === "RECYCLING") {
      if (row.incorporatedKg === null || !flow.carbonPerKgMpr) benefitUnknownKg += row.incorporatedKg ?? row.collectedKg;
      else {
        if (flow.carbonPerKgMpr.unit !== "kgCO2e/kg_MPR" || flow.carbonPerKgMpr.scope !== "collection_recycling"
          || !Number.isFinite(flow.carbonPerKgMpr.value)) return null;
        referenceBenefit += row.incorporatedKg * flow.carbonPerKgMpr.value;
      }
      if (flow.admissionFraction !== undefined) {
        if (row.admittedKg == null) unknownDestinationKg += row.collectedKg;
        else {
          const rejected = Math.max(0, row.collectedKg - row.admittedKg);
          rejectedKg += rejected;
          routeMass(rejected, scenario.rejectedDestination, row.material, scenario.rejectedDisposalBoundary === "INCLUDED_IN_BNR");
          unknownDestinationKg += row.treatedKg === null ? row.admittedKg : Math.max(0, row.admittedKg - row.treatedKg);
        }
      } else if (row.treatedKg === null) unknownDestinationKg += row.collectedKg;
      else {
        const rejected = Math.max(0, row.collectedKg - row.treatedKg);
        rejectedKg += rejected;
        routeMass(rejected, scenario.rejectedDestination, row.material, scenario.rejectedDisposalBoundary === "INCLUDED_IN_BNR");
      }
    } else {
      if (flow.destination === "UNKNOWN") benefitUnknownKg += row.collectedKg;
      const route = flow.destination === "LANDFILL" ? "LANDFILL"
        : flow.destination === "INCINERATION_WITH_RECOVERY" || flow.destination === "INCINERATION_NO_RECOVERY" ? "INCINERATION" : "UNKNOWN";
      routeMass(row.collectedKg, route, row.material);
    }
  }
  const additionalKnown = charges.reduce<number>((sum, value) => sum + (value ?? 0), 0);
  const missing = [
    ...(benefitUnknownKg > 0 ? ["RECYCLING_BENEFIT"] : []),
    ...(unknownDestinationKg > 0 ? ["RESIDUAL_DESTINATION"] : []),
    ...(rejectedKg > 0 && scenario.rejectedDisposalBoundary === "UNKNOWN" ? ["REJECT_DISPOSAL_BOUNDARY"] : []),
    ...((ledger.postTreatmentLossKg > 0 || ledger.unknownIncorporationSplitKg > 0) && scenario.postTreatmentLossBoundary === "UNKNOWN" ? ["POST_TREATMENT_BOUNDARY"] : []),
    ...Object.entries(additional).filter(([, value]) => value === null).map(([key]) => key),
    ...(position.buttsCount !== 0 ? ["BUTT_TREATMENT_BOUNDARY"] : []),
  ];
  const partialSignedKgCo2e = referenceBenefit - disposalEmissions - additionalKnown;
  if (![referenceBenefit, disposalEmissions, additionalKnown, partialSignedKgCo2e].every(Number.isFinite)) return null;
  return {
    version: COLLECTION_CLIMATE_BALANCE_VERSION, qualification: "HYPOTHESIS_PROXY" as const,
    referenceRecyclingBenefitKnownKgCo2e: referenceBenefit, benefitUnknownKg,
    inducedDisposalKnownKgCo2e: disposalEmissions, additionalKnownKgCo2e: additionalKnown,
    massLedger: { collectedKg: ledger.totalCollectedKg, explicitlyAdmittedKg: ledger.explicitlyAdmittedKg,
      preAdmissionRejectKg: ledger.preAdmissionRejectKg, awaitingTreatmentKg: ledger.awaitingTreatmentKg,
      postTreatmentLossKg: ledger.postTreatmentLossKg, unknownTreatmentSplitKg: ledger.unknownTreatmentSplitKg,
      unknownIncorporationSplitKg: ledger.unknownIncorporationSplitKg },
    routeMasses: { incinerationKg, landfillKg, unknownDestinationKg, plasticIncineratedKg },
    partialSignedKgCo2e, conventionalSignedKgCo2e: missing.length ? null : partialSignedKgCo2e,
    netCleanupBenefitKgCo2e: null, missing,
    scenario: structuredClone(scenario),
  };
}

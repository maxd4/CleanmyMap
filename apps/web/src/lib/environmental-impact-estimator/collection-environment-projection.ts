import { WATER_LITERS_PER_CIGARETTE_BUTT } from "@/lib/impact/impact-terrain-2026-constants";
import {
  COLLECTION_MATERIALS, isCollectionMass, projectCollectionMasses, projectCollectionBreakdown, validateCollectionDeclaration,
  type CollectionDeclaration, type CollectionMaterial, type CollectionRouting,
} from "@/lib/waste/collection-declaration";
import type { WasteCategorySlug } from "@/lib/waste";
import type { MaterialFlow } from "./ai-cleanwalk-goal-solver-v2";
import { resolveCollectionMaterialFactors, type QualifiedMaterial } from "./collection-science-adapter";
import { materialFactor } from "./collection-material-factors";
import { COLLECTION_ASSUMPTIONS, type ScenarioLevel } from "./collection-scenario-parameters";
import { TERRITORIAL_WASTE_REFERENCES } from "./collection-territorial-references";

export const COLLECTION_RESULT_VERSION = "collection-result-2026.12-v1";

/** Fractions refer to the same material and collection context as the input. */
export type CollectionFractionEvidence = {
  material: CollectionMaterial;
  territory: string;
  year: number;
  boundary: "collected_to_recycling" | "recycling_to_incorporation";
  unit: "fraction";
  value: number;
  source: string;
  version: string;
  qualification: "documented" | "territorial_assumption";
};
type Context = { territory: string; year: number };
type Options = {
  context?: Context | null;
  fractions?: readonly CollectionFractionEvidence[];
  materialCompatibility?: readonly { material: CollectionMaterial; territory: string; year: number;
    boundary: "bnr_2021"; source: string; version: string }[];
  /** Explicit opt-in to a hypothetical scenario. */
  scenario?: ScenarioLevel | null;
};
const compatible: Partial<Record<CollectionMaterial, { material: QualifiedMaterial; category: WasteCategorySlug }>> = {
  plastic: { material: "PLASTIC", category: "plastic" },
  aluminium: { material: "ALUMINIUM", category: "metal" },
  steel: { material: "STEEL", category: "metal" },
  glass: { material: "GLASS", category: "glass" },
  textile: { material: "TEXTILE", category: "textile" },
  paper_cardboard: { material: "PAPER_CARDBOARD", category: "paper_cardboard" },
};

function fractionEvidence(material: CollectionMaterial, boundary: CollectionFractionEvidence["boundary"], options: Options) {
  const matches = (options.fractions ?? []).filter(f => f.material === material && f.boundary === boundary
    && f.territory === options.context?.territory && f.year === options.context?.year
    && f.unit === "fraction" && Number.isFinite(f.value) && f.value >= 0 && f.value <= 1
    && Boolean(f.source && f.version) && ["documented", "territorial_assumption"].includes(f.qualification));
  const documented = matches.filter(f => f.qualification === "documented");
  const preferred = documented.length ? documented : matches;
  // Ambiguous evidence is never silently selected.
  return preferred.length === 1 ? preferred[0] : null;
}

function resolveFraction(material: CollectionMaterial, boundary: CollectionFractionEvidence["boundary"], options: Options) {
  const evidence = fractionEvidence(material, boundary, options);
  if (evidence) return { value: evidence.value, qualification: evidence.qualification, source: evidence.source, version: evidence.version };
  if (!options.scenario) return null;
  const assumption = boundary === "collected_to_recycling"
    ? COLLECTION_ASSUMPTIONS.recyclingFraction : COLLECTION_ASSUMPTIONS.incorporationYield;
  return { value: assumption[options.scenario], qualification: "scenario_assumption" as const,
    source: assumption.provenance, version: assumption.version };
}

function recyclingRoute(routing: CollectionRouting) {
  return (routing.status === "planned" || routing.status === "declared" || routing.status === "verified")
    && routing.treatment === "material" && routing.destination !== "unknown" && Boolean(routing.destinationName?.trim());
}

/** A declared route is not proof of incorporation. The result is a potential
 * substitution benefit, with no legacy carbon proxy or additional treatment credit. */
export function projectCollectionEnvironment(input: {
  declaration: CollectionDeclaration | null | undefined;
  wasteKg: number | null | undefined;
  butts: number | null | undefined;
} & Options) {
  const { declaration, wasteKg, butts } = input;
  const total = declaration ? projectCollectionMasses(declaration, declaration.simpleKg) : null;
  const coherent = declaration != null && total !== null && isCollectionMass(wasteKg)
    && validateCollectionDeclaration(declaration, projectCollectionBreakdown(declaration), wasteKg) === null;
  const count = typeof butts === "number" && Number.isSafeInteger(butts) && butts >= 0 ? butts : null;
  const rows: Array<{ material: CollectionMaterial | "mixed_recyclables" | "special"; kg: number;
    carbonKgCo2e: number | null; incorporatedKg: number | null; reason: string;
    factor: MaterialFlow["carbonPerKgMpr"]; routingFraction: ReturnType<typeof resolveFraction>;
    incorporationYield: ReturnType<typeof resolveFraction>; compatibility: "documented" | "scenario_assumption" | null;
    compatibilityEvidence: NonNullable<Options["materialCompatibility"]>[number] | null }> = [];
  function add(material: typeof rows[number]["material"], kg: number) {
    const empty = { material, kg, carbonKgCo2e: null, incorporatedKg: null, factor: null,
      routingFraction: null, incorporationYield: null, compatibility: null, compatibilityEvidence: null };
    if (kg === 0) { rows.push({ ...empty, carbonKgCo2e: 0, incorporatedKg: 0, reason: "zero" }); return; }
    if (material === "mixed_residual") { rows.push({ ...empty, carbonKgCo2e: 0, reason: "no_automatic_recycling_credit" }); return; }
    if (material === "special" || material === "mixed_recyclables" || !compatible[material]) {
      rows.push({ ...empty, reason: "material_not_qualified" }); return;
    }
    if (!declaration || !recyclingRoute(declaration.wasteRouting)) {
      rows.push({ ...empty, reason: "material_route_not_established" }); return;
    }
    const routingFraction = resolveFraction(material, "collected_to_recycling", input);
    const incorporationYield = resolveFraction(material, "recycling_to_incorporation", input);
    const match = compatible[material];
    if (!match) { rows.push({ ...empty, reason: "material_not_qualified" }); return; }
    const compatibilityMatches = input.materialCompatibility?.filter(entry => entry.material === material
      && entry.territory === input.context?.territory && entry.year === input.context?.year
      && entry.boundary === "bnr_2021" && Boolean(entry.source && entry.version)) ?? [];
    const compatibilityEvidence = compatibilityMatches.length === 1 ? compatibilityMatches[0] : null;
    const compatibility = compatibilityEvidence ? "documented" as const : input.scenario ? "scenario_assumption" as const : null;
    const factor = compatibility ? resolveCollectionMaterialFactors(match.material, match.category, true).carbon : null;
    const flow: MaterialFlow = { id: material, material, share: 1, destination: "RECYCLING", collectionAllowed: true,
      admissionFraction: routingFraction?.value ?? null, treatedFraction: 1,
      incorporationYield: incorporationYield?.value ?? null, carbonPerKgMpr: factor, waterPerKgMpr: null };
    const coefficient = materialFactor(flow, "carbon");
    const incorporatedKg = routingFraction && incorporationYield ? kg * routingFraction.value * incorporationYield.value : null;
    const carbon = coefficient === null ? null : kg * coefficient;
    rows.push({ material, kg, carbonKgCo2e: carbon !== null && Number.isFinite(carbon) ? carbon : null,
      incorporatedKg, factor, routingFraction, incorporationYield, compatibility, compatibilityEvidence,
      reason: carbon === null ? "missing_compatible_factor_or_fraction" : "conditional_bnr_substitution" });
  }
  if (coherent && declaration) {
    if (declaration.mode === "simple") {
      add("mixed_recyclables", declaration.simpleKg.recyclablesKg ?? 0);
      add("glass", declaration.simpleKg.glassKg ?? 0);
      add("mixed_residual", declaration.simpleKg.householdWasteKg ?? 0);
    } else {
      for (const [material] of COLLECTION_MATERIALS) {
        const kg = declaration.detailedKg[material];
        if (kg != null) add(material, kg);
      }
      if (declaration.remainderKg != null) add("special", declaration.remainderKg);
    }
    if (declaration.specialKg != null) add("special", declaration.specialKg);
  }
  const excludedKg = rows.filter(r => r.reason === "no_automatic_recycling_credit").reduce((sum, r) => sum + r.kg, 0);
  const knownKg = rows.filter(r => r.carbonKgCo2e !== null && r.reason !== "no_automatic_recycling_credit")
    .reduce((sum, r) => sum + r.kg, 0);
  const knownContribution = rows.reduce((sum, r) => sum + (r.carbonKgCo2e ?? 0), 0);
  const complete = coherent && rows.every(r => r.carbonKgCo2e !== null);
  return {
    version: COLLECTION_RESULT_VERSION, physical: { wasteKg: coherent ? total : null, rows },
    waterRisk: { liters: count === null ? null : count * WATER_LITERS_PER_CIGARETTE_BUTT,
      litersPerButt: WATER_LITERS_PER_CIGARETTE_BUTT, qualification: "educational_proxy" as const },
    climate: { totalKgCo2e: complete ? knownContribution : null,
      knownContributionKgCo2e: coherent && (knownKg > 0 || total === 0) ? knownContribution : null,
      coveredKg: coherent ? knownKg : null, excludedKg: coherent ? excludedKg : null,
      coverage: coherent && total !== null && total > 0 ? knownKg / total : null,
      qualification: "conditional_potential" as const, documentedKgCo2e: null,
      treatmentEmissionsKgCo2e: null, netKgCo2e: null },
    routing: declaration && coherent ? { waste: declaration.wasteRouting, butts: declaration.buttsRouting } : null,
    context: input.context ?? null,
  };
}

/** Contextual reference, never a default rate for street waste or individual materials. */
export function parisMixedSortingScenarioReference() {
  const reference = TERRITORIAL_WASTE_REFERENCES.find(r => r.id === "paris-sort-output-2024");
  if (!reference?.calculation) return null;
  const fraction = reference.calculation.numeratorTonnes / reference.calculation.denominatorTonnes;
  return { reference, sortingFraction: fraction, incorporationAssumption: COLLECTION_ASSUMPTIONS.incorporationYield,
    combinedScenarioFraction: fraction * COLLECTION_ASSUMPTIONS.incorporationYield.central,
    qualification: "contextual_hypothesis" as const };
}

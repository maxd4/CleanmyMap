import type { PersonalAiScenarioMatrix } from "./personal-ai-scenario-estimator";
import type { PersonalAiFootprintEstimate } from "./personal-ai-estimator.types";
import { buildTraceIndicators } from "./personal-ai-trace";

/** Use documented EcoLogits bounds when the catalogue has no documented scalar center. */
export function selectPersonalAiReferenceEstimate(results: PersonalAiScenarioMatrix["cases"][number]["results"]): PersonalAiFootprintEstimate {
  const { low, central, high } = results;
  if (central.scientificTrace.method.startsWith("ECOLOGITS")
    || !low.scientificTrace.method.startsWith("ECOLOGITS") || !high.scientificTrace.method.startsWith("ECOLOGITS")) return central;
  const midpoint = (a: number | null | undefined, b: number | null | undefined) => a == null || b == null ? null : Math.sqrt(a * b);
  const totals = Object.fromEntries((Object.keys(low.physicalTotals) as (keyof typeof low.physicalTotals)[])
    .map(key => [key, midpoint(low.physicalTotals[key], high.physicalTotals[key])])) as PersonalAiFootprintEstimate["physicalTotals"];
  if (totals.operationalKgCo2e !== null && totals.embodiedKgCo2e !== null && totals.partialLcaKgCo2e !== null)
    totals.partialLcaKgCo2e = totals.operationalKgCo2e + totals.embodiedKgCo2e;
  if (totals.directWaterLiters !== null && totals.indirectWaterLiters !== null)
    totals.totalWaterLiters = totals.directWaterLiters + totals.indirectWaterLiters;
  const factors = [...new Map([...low.scientificTrace.factors, ...high.scientificTrace.factors]
    .map(f => [`${f.id}@${f.version}@${f.role}`, f])).values()];
  const method = "ECOLOGITS_ESTIMATED_ARCHITECTURE" as const;
  const qualification = "ASSUMPTION" as const;
  const trace = low.scientificTrace;
  return { ...low, physicalTotals: totals, dataQuality: "PROXY_SCENARIO",
    referenceSensitivity: { qualification: "GEOMETRIC_SENSITIVITY_NOT_CONFIDENCE_INTERVAL",
      lower: { ...low.physicalTotals }, upper: { ...high.physicalTotals } },
    educationalComparisonAmounts: {
      residentialElectricityKwh: totals.facilityEnergyKwh, consumptionCarbonKgCo2e: totals.partialLcaKgCo2e,
      waterLiters: totals.totalWaterLiters, waterDirectLiters: totals.directWaterLiters, waterIndirectLiters: totals.indirectWaterLiters,
    },
    modalities: { ...low.modalities, text: { ...low.modalities.text, energyKwh: totals.facilityEnergyKwh,
      operationalKgCo2e: totals.operationalKgCo2e, indirectWaterLiters: totals.indirectWaterLiters,
      partialLcaKgCo2e: totals.partialLcaKgCo2e, qualityDiagnostic: "PROXY_SCENARIO" } },
    scientificTrace: { ...trace, method, qualification, factors, profileCalculations: undefined, availableArchitecture: null,
      architecture: { ...trace.architecture, activeParametersBillion: null, totalParametersBillion: null,
        evidence: "ECOLOGITS_RANGE", notes: ["Bornes d’architecture EcoLogits, sans paramètre central publié."] },
      equations: [...trace.equations, { id: "cmm-ecologits-range-geometric-sensitivity-v1",
        expression: "Sensibilité centrale = sqrt(borne basse × borne haute) pour chaque indicateur ; aucun intervalle de confiance statistique.", indicators: Object.keys(trace.indicators) }],
      indicators: buildTraceIndicators(totals, method, qualification, factors),
      limits: [...trace.limits, "Point central géométrique de sensibilité CleanMyMap sur les bornes EcoLogits ; aucune architecture centrale n’est inférée."],
    },
    methodologyNotes: [...low.methodologyNotes, "Valeur centrale géométrique des sensibilités EcoLogits documentées ; les bornes restent disponibles."],
  };
}

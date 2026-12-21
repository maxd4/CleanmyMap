import type { PersonalAiScenarioMatrix } from "./personal-ai-scenario-estimator";
import type { AiFootprintScientificTrace, AiSensitivityEndpointTrace, PersonalAiFootprintEstimate } from "./personal-ai-estimator.types";
import { buildTraceIndicators } from "./personal-ai-trace";
import { evaluateAntiDoubleCountingCompliance, resolvePersonalAiModalityCoverage } from "./personal-ai-estimator-derived";

function endpointEvidence(trace: AiFootprintScientificTrace): AiSensitivityEndpointTrace {
  const { method, qualification, physicalEngine, architecture, factors, equations, indicators } = trace;
  return { method, qualification, physicalEngine, architecture, factors, equations, indicators };
}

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
  const lower = low.scientificTrace;
  const upper = high.scientificTrace;
  const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  // Endpoint-specific factors remain in the endpoint traces. Only shared factors
  // can be attached directly to the derived indicator.
  const factors = lower.factors.flatMap(factor => {
    const match = upper.factors.find(candidate => equal({ ...candidate, appliedToIndicators: [] }, { ...factor, appliedToIndicators: [] }));
    if (!match) return [];
    const appliedToIndicators = factor.appliedToIndicators.filter(id => match.appliedToIndicators.includes(id)
      && totals[id as keyof typeof totals] != null && lower.indicators[id]?.value != null && upper.indicators[id]?.value != null);
    return appliedToIndicators.length ? [{ ...factor, appliedToIndicators }] : [];
  });
  const method = "ECOLOGITS_GEOMETRIC_SENSITIVITY" as const;
  const qualification = "ASSUMPTION" as const;
  const infrastructure = Object.fromEntries(Object.entries(lower.infrastructure).map(([key, value]) => [
    key, equal(value, upper.infrastructure[key as keyof typeof upper.infrastructure]) ? value : null,
  ])) as typeof lower.infrastructure;
  const nonCalculable = [...new Set([...low.modalityCoverage.nonCalculableDeclaredModalities, ...high.modalityCoverage.nonCalculableDeclaredModalities])];
  const modalityCoverage = resolvePersonalAiModalityCoverage(totals, nonCalculable);
  const formula = "Sensibilité centrale = sqrt(borne basse × borne haute) ; ACV partielle et eau totale sont les sommes de leurs composantes disponibles.";
  return { ...low, scenario: "central", physicalTotals: totals,
    modalityCoverage,
    dataQuality: nonCalculable.length || !modalityCoverage.calculableModalities.length ? "NOT_CALCULABLE" : "PROXY_SCENARIO",
    modelDetails: low.modelDetails ? { ...low.modelDetails, architectureType: "ECOLOGITS_RANGE",
      activeParametersBillion: null, totalParametersBillion: null } : undefined,
    referenceSensitivity: { qualification: "GEOMETRIC_SENSITIVITY_NOT_CONFIDENCE_INTERVAL",
      lower: { ...low.physicalTotals }, upper: { ...high.physicalTotals } },
    educationalComparisonAmounts: {
      residentialElectricityKwh: totals.facilityEnergyKwh, consumptionCarbonKgCo2e: totals.partialLcaKgCo2e,
      waterLiters: totals.totalWaterLiters, waterDirectLiters: totals.directWaterLiters, waterIndirectLiters: totals.indirectWaterLiters,
    },
    modalities: { ...low.modalities, text: { ...low.modalities.text, energyKwh: totals.facilityEnergyKwh,
      operationalKgCo2e: totals.operationalKgCo2e, indirectWaterLiters: totals.indirectWaterLiters,
      partialLcaKgCo2e: totals.partialLcaKgCo2e, qualityDiagnostic: modalityCoverage.calculableModalities.length ? "PROXY_SCENARIO" : "NOT_CALCULABLE" } },
    marketBasedDisclosure: low.marketBasedDisclosure && high.marketBasedDisclosure
      ? { ...low.marketBasedDisclosure, claimedKgCo2e: low.marketBasedDisclosure.note === high.marketBasedDisclosure.note
        ? midpoint(low.marketBasedDisclosure.claimedKgCo2e, high.marketBasedDisclosure.claimedKgCo2e) : null } : undefined,
    antiDoubleCountingCompliance: evaluateAntiDoubleCountingCompliance({
      input: { measuredDurationSeconds: lower.infrastructure.durationSeconds },
      totals, hasTextActivity: (low.modalities.text.activityCount ?? 0) > 0,
    }),
    methodologyTrace: { ...low.methodologyTrace, formula, version: "cmm-ecologits-range-geometric-sensitivity-v1",
      sources: [...new Set([...low.methodologyTrace.sources, ...high.methodologyTrace.sources])],
      limitations: [...new Set([...low.methodologyTrace.limitations, ...high.methodologyTrace.limitations]),
        "Sensibilité géométrique des deux bornes, sans intervalle de confiance statistique ni architecture centrale publiée."] },
    methodologyNotes: [...new Set([...low.methodologyNotes, ...high.methodologyNotes]),
      "Valeur centrale géométrique de sensibilités EcoLogits documentées ; les traces des bornes restent disponibles."],
    scientificTrace: { ...lower, method, qualification, factors, profileCalculations: undefined, availableArchitecture: null,
      physicalEngine: equal(lower.physicalEngine, upper.physicalEngine) ? lower.physicalEngine
        : { id: "none", packageVersion: null, coreVersion: null, sourceCommit: null },
      model: equal(lower.model, upper.model) ? lower.model : { id: null, name: null, publisher: null, version: null },
      usage: lower.usage && upper.usage && equal({ ...lower.usage, energyScenario: "central" }, { ...upper.usage, energyScenario: "central" })
        ? { ...lower.usage, energyScenario: "central" } : { totalTokens: null, inputTokens: null, outputTokens: null,
          cachedInputTokens: null, uncachedInputTokens: null, reasoningTokensIncludedInOutput: null, granularity: null,
          requestCount: null, energyScenario: "central", aggregation: null },
      infrastructure: { ...infrastructure, executionEnvironment: lower.infrastructure.executionEnvironment === upper.infrastructure.executionEnvironment
        ? lower.infrastructure.executionEnvironment : "MIXED", region: lower.infrastructure.region === upper.infrastructure.region ? lower.infrastructure.region : "UNKNOWN",
        pueApplied: lower.infrastructure.pueApplied && upper.infrastructure.pueApplied },
      architecture: { type: null, isReasoningModel: null, activeParametersBillion: null, totalParametersBillion: null,
        evidence: "ECOLOGITS_RANGE", source: null, sourceUrls: [], reviewedOn: null, confidence: null,
        notes: ["Bornes d’architecture EcoLogits, sans paramètre central publié."] },
      sensitivityEndpoints: { lower: endpointEvidence(lower), upper: endpointEvidence(upper) },
      equations: [{ id: "cmm-ecologits-range-geometric-sensitivity-v1", expression: formula, indicators: Object.keys(lower.indicators) }],
      indicators: buildTraceIndicators(totals, method, qualification, factors),
      scenario: { ...lower.scenario, id: "central" },
      limits: [...lower.limits.filter(limit => upper.limits.includes(limit)),
        "Point central géométrique sur les bornes EcoLogits ; aucune architecture centrale n’est inférée."],
    },
  };
}

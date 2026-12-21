import { CACHE_ENERGY_REFERENCE, resolveKvPrecisionBits } from "./cleanmymap-cache-energy";
import { estimateCleanMyMapHybridScenario, requiresProprietaryReferenceShape } from "./cleanmymap-hybrid-scenario";
import { resolveHybridModelConfiguration } from "./cleanmymap-request-usage";
import { computeRegionalPhysicalTotals } from "./personal-ai-estimator";
import { evaluateAntiDoubleCountingCompliance, resolvePersonalAiModalityCoverage } from "./personal-ai-estimator-derived";
import type { PersonalAiFootprintEstimate } from "./personal-ai-estimator.types";
import { buildTraceFactors, buildTraceIndicators } from "./personal-ai-trace";
import { toPersonalAiEstimatorInput, type PersonalAiNormalizedDeclaration } from "./personal-ai-usage-normalization";

function contextConsentIssue(distribution: NonNullable<PersonalAiNormalizedDeclaration["physicalRefinement"]>["contextDistribution"],
  requests: number | null, freshInput: number, consent: boolean): string | null {
  if (consent) return null;
  if ((!distribution && (requests === null || requests > 1)) || distribution?.some(bin => bin.outputTokens === null))
    return "CONTEXT_ASSUMPTION_CONSENT_REQUIRED";
  if (distribution && requests !== 1 && freshInput > 0) return "FRESH_INPUT_DISTRIBUTION_CONSENT_REQUIRED";
  return null;
}

/** Replaces the text physical estimate as a whole; no EcoLogits energy is added to it. */
export function applyPersonalAiPhysicalRefinement(base: PersonalAiFootprintEstimate, declaration: PersonalAiNormalizedDeclaration): PersonalAiFootprintEstimate {
  const refinement = declaration.physicalRefinement;
  if (!refinement) return base;
  const input = toPersonalAiEstimatorInput(declaration);
  const nonTextWarning = base.modalityCoverage.nonCalculableDeclaredModalities.length
    ? ["Les modalités non textuelles déclarées restent non calculables (NA), faute de méthode physique sourcée."] : [];
  // The replacement model does not use EcoLogits hardware or timing assumptions.
  const infrastructure = { ...base.scientificTrace.infrastructure, pueApplied: false, measuredEnergyKwh: null, measurementBoundary: null,
    measurementEvidence: null, localWatts: null, localIdleWatts: null, localDurationSeconds: null,
    quantizationBits: null, gpuMemoryGb: null, tokensPerSecond: null, timeToFirstTokenSeconds: null, durationSeconds: null,
    batchSize: null };
  if (input.energyMeasurement || input.localPower || input.measuredEnergyKwh != null) {
    return { ...base, physicalRefinement: { status: "MEASUREMENT_PRIORITY", reasons: ["QUALIFIED_ENERGY_INPUT"] } };
  }
  const unavailable = (reason: string): PersonalAiFootprintEstimate => {
    const totals: PersonalAiFootprintEstimate["physicalTotals"] = {
      itEnergyKwh: null, facilityEnergyKwh: null, localWallEnergyKwh: null, localIncrementalEnergyKwh: null,
      operationalKgCo2e: null, directWaterLiters: null, indirectWaterLiters: null, totalWaterLiters: null,
      embodiedKgCo2e: null, partialLcaKgCo2e: null, primaryEnergyMj: null, abioticDepletionKgSbEq: null,
    };
    const trace = base.scientificTrace;
    return { ...base, referenceSensitivity: undefined, physicalRefinement: { status: "UNAVAILABLE", reasons: [reason] }, physicalTotals: totals,
      dataQuality: "NOT_CALCULABLE", pueApplied: false,
      modalities: { ...base.modalities, text: { ...base.modalities.text, energyKwh: null, operationalKgCo2e: null, indirectWaterLiters: null, partialLcaKgCo2e: null, qualityDiagnostic: "NOT_CALCULABLE" } },
      modalityCoverage: resolvePersonalAiModalityCoverage(totals, base.modalityCoverage.nonCalculableDeclaredModalities),
      educationalComparisonAmounts: { residentialElectricityKwh: null, consumptionCarbonKgCo2e: null, waterLiters: null, waterDirectLiters: null, waterIndirectLiters: null },
      antiDoubleCountingCompliance: evaluateAntiDoubleCountingCompliance({ input, totals, hasTextActivity: true }),
      methodologyTrace: { ...base.methodologyTrace, formula: "NA — extension CleanMyMap non calculable", sources: [CACHE_ENERGY_REFERENCE.source],
        limitations: [...base.methodologyTrace.limitations, ...nonTextWarning] },
      scientificTrace: { ...trace, infrastructure, profileCalculations: undefined, sensitivityEndpoints: undefined, availableArchitecture: null, method: "UNAVAILABLE", qualification: "NA", physicalEngine: { id: "none", packageVersion: null, coreVersion: null, sourceCommit: null },
        architecture: { type: null, isReasoningModel: null, evidence: null, activeParametersBillion: null, totalParametersBillion: null,
          source: null, sourceUrls: [], reviewedOn: null, confidence: null, notes: [] },
        factors: [], equations: [], indicators: buildTraceIndicators(totals, "UNAVAILABLE", "NA", []), limits: [reason, ...nonTextWarning] },
      methodologyNotes: [...base.methodologyNotes, `Extension CleanMyMap indisponible : ${reason}.`, ...nonTextWarning],
    };
  };
  if (declaration.execution !== "CLOUD") return unavailable("CLOUD_REFERENCE_REQUIRED");
  const { inputTotal, cacheRead, outputTotal } = declaration.tokens;
  if (inputTotal === null || cacheRead === null || outputTotal === null || cacheRead > inputTotal) return unavailable("TOKEN_BREAKDOWN_REQUIRED");
  const model = declaration.modelCanonical;
  const documented = resolveHybridModelConfiguration(model, null);
  if (!documented && !(refinement.allowReferenceShape && requiresProprietaryReferenceShape(model))) return unavailable("ARCHITECTURE_OR_CONSENT_REQUIRED");
  try { resolveKvPrecisionBits(documented?.architecture.kvPrecisionBits, refinement.kvPrecisionBits); }
  catch { return unavailable("KV_PRECISION_CONFLICTS_WITH_DOCUMENTED_CONFIGURATION"); }
  const distribution = refinement.contextDistribution;
  const requests = declaration.requestCount ?? (distribution ? distribution.reduce((sum, bin) => sum + bin.requests, 0)
    : declaration.granularity === "PER_REQUEST" ? 1 : null);
  if (requests !== null && !Number.isSafeInteger(requests)) return unavailable("INVALID_REQUEST_COUNT");
  const consentIssue = contextConsentIssue(distribution, requests, inputTotal - cacheRead, refinement.allowUniformContext);
  if (consentIssue) return unavailable(consentIssue);
  if (requests === 0 && inputTotal + outputTotal > 0) return unavailable("INVALID_REQUEST_COUNT");
  const result = estimateCleanMyMapHybridScenario({
    groups: [{ model, requests, split: { processed: inputTotal - cacheRead, read: cacheRead, output: outputTotal },
      ...(distribution ? { contextDistribution: distribution } : requests === 1 ? { requestContextTokens: [inputTotal], requestOutputTokens: [outputTotal] } : {}) }],
    contextTokens: refinement.assumedContextTokens, batchSize: refinement.batchSize, kvPrecisionBits: refinement.kvPrecisionBits,
    infrastructure: { region: base.region === "FR" || base.region === "US" ? base.region : "UNKNOWN", pue: base.pue,
      wue: base.scientificTrace.infrastructure.datacenterWueLitersPerKwhIt },
    allowAgenticContextHypothesis: refinement.allowUniformContext, allowProprietaryReferenceShape: refinement.allowReferenceShape,
  });
  if (result.status !== "COMPLETE" || result.center.itKwh === null || !result.low.rows.length) return unavailable(result.reasons[0] ?? "HYBRID_RESULT_UNAVAILABLE");
  const row = result.low.rows[0]!;
  const notes: string[] = [];
  const { totals, comparisonAmounts } = computeRegionalPhysicalTotals({ itEnergyKwhRaw: result.center.itKwh, pue: base.pue,
    region: base.region, datacenterWue: base.scientificTrace.infrastructure.datacenterWueLitersPerKwhIt,
    includeCloudPartialLca: false, recordRegionalWaterGapNote: true, notes });
  const method = "CLEANMYMAP_CACHE_HYBRID" as const;
  const qualification = "ASSUMPTION" as const;
  const factors = [...buildTraceFactors({ input, scenario: base.scenario, region: base.region, method,
    activityCount: base.modalities.text.activityCount, totals }), {
    id: CACHE_ENERGY_REFERENCE.id, version: CACHE_ENERGY_REFERENCE.version, value: null, unit: "method",
    source: CACHE_ENERGY_REFERENCE.source, sourceUrls: [CACHE_ENERGY_REFERENCE.source], proofStatus: "ASSUMPTION",
    role: "cache_aware_physical_model", appliedToIndicators: (["itEnergyKwh", "facilityEnergyKwh", "operationalKgCo2e", "directWaterLiters", "indirectWaterLiters", "totalWaterLiters"] as const)
      .filter(id => totals[id] !== null),
  }];
  const expression = "E_IT = E_prefill + E_generation + E_KV + E_parameter_access + E_server; E_site = E_IT × PUE. CleanMyMap cache-aware analytical model, Vartziotis et al. equations 13–22.";
  const reasons = [
    ...(result.usesReferenceShape ? ["EXPLICIT_LLAMA_REFERENCE_SHAPE"] : []),
    ...(result.uniformDistribution || result.hypotheticalRequestCount || distribution?.some(bin => bin.outputTokens === null) ? ["HYPOTHETICAL_CONTEXT_DISTRIBUTION"] : []),
    ...(distribution && requests !== 1 && inputTotal > cacheRead ? ["FRESH_INPUT_DISTRIBUTION_ASSUMED"] : []),
    ...(result.memory.indeterminate ? ["MEMORY_CAPACITY_INDETERMINATE"] : []),
    ...(result.extrapolations.size ? ["EXTRAPOLATION_PARAMETER_SIZE"] : []),
    ...(result.extrapolations.context ? ["EXTRAPOLATION_CONTEXT"] : []),
    ...(result.extrapolations.hardware ? ["REFERENCE_HARDWARE_ASSUMED"] : []),
    ...result.reasons,
  ];
  const components = result.usesArchitecturalRange ? undefined : {
    prefillComputeJ: row.prefillComputeJ, prefillAttentionComputeJ: row.prefillAttentionComputeJ,
    generationComputeJ: row.generationComputeJ, generationAttentionComputeJ: row.generationAttentionComputeJ,
    kvReadsJ: row.kvReadsJ, kvWritesJ: row.kvWritesJ, parameterAccessJ: row.parameterAccessJ, serverJ: row.serverJ,
  };
  return { ...base, referenceSensitivity: undefined, physicalRefinement: { status: "APPLIED", reasons, components,
      memory: { scenarioBatchFits: row.memoryCapacity.scenarioBatchFits, estimatedMeanScenarioBatchFits: row.memoryCapacity.estimatedMeanScenarioBatchFits } },
    physicalTotals: totals, educationalComparisonAmounts: comparisonAmounts, pueApplied: true,
    modalityCoverage: resolvePersonalAiModalityCoverage(totals, base.modalityCoverage.nonCalculableDeclaredModalities),
    dataQuality: base.modalityCoverage.nonCalculableDeclaredModalities.length ? "NOT_CALCULABLE" : "PROXY_SCENARIO",
    modalities: { ...base.modalities, text: { ...base.modalities.text, energyKwh: totals.facilityEnergyKwh, operationalKgCo2e: totals.operationalKgCo2e,
      indirectWaterLiters: totals.indirectWaterLiters, partialLcaKgCo2e: null, qualityDiagnostic: "PROXY_SCENARIO",
      methodologyNote: "Extension physique CleanMyMap avec traitement des entrées, cache et attention KV." } },
    marketBasedDisclosure: undefined,
    antiDoubleCountingCompliance: evaluateAntiDoubleCountingCompliance({ input, totals, hasTextActivity: true }),
    methodologyTrace: { formula: expression, sources: [CACHE_ENERGY_REFERENCE.source, ...factors.filter(f => f.id !== CACHE_ENERGY_REFERENCE.id).map(f => f.source)],
      date: CACHE_ENERGY_REFERENCE.reviewedAt, version: CACHE_ENERGY_REFERENCE.version,
      limitations: ["Extension analytique CleanMyMap, distincte de la méthode officielle EcoLogits.", "Impacts incorporés et ACV non calculés par cette extension.", ...reasons, ...nonTextWarning] },
    scientificTrace: { ...base.scientificTrace, profileCalculations: undefined, sensitivityEndpoints: undefined, availableArchitecture: null, method, qualification, physicalEngine: { id: "cleanmymap-cache-hybrid", packageVersion: CACHE_ENERGY_REFERENCE.version, coreVersion: null, sourceCommit: null },
      architecture: { ...base.scientificTrace.architecture, type: result.usesArchitecturalRange ? null : row.architecture.attentionMechanism, evidence: row.architecture.qualification,
        activeParametersBillion: result.usesArchitecturalRange ? null : row.parameters.activeParameters / 1e9,
        totalParametersBillion: result.usesArchitecturalRange ? null : row.parameters.totalParameters / 1e9,
        isReasoningModel: null, source: row.architecture.source ?? CACHE_ENERGY_REFERENCE.source,
        sourceUrls: row.architecture.source ? [row.architecture.source] : [CACHE_ENERGY_REFERENCE.source],
        reviewedOn: null, confidence: null, notes: reasons },
      infrastructure: { ...infrastructure, pueApplied: true, batchSize: refinement.batchSize },
      factors, equations: [{ id: CACHE_ENERGY_REFERENCE.id, expression, indicators: ["itEnergyKwh", "facilityEnergyKwh", "operationalKgCo2e", "totalWaterLiters"] }],
      indicators: buildTraceIndicators(totals, method, qualification, factors),
      limits: ["Extension CleanMyMap indépendante du DAG EcoLogits. Aucun impact incorporé ajouté.", ...reasons, ...notes, ...nonTextWarning] },
    methodologyNotes: ["Extension analytique CleanMyMap appliquée aux entrées, au cache et à la mémoire KV. Les frontières et hypothèses sont tracées.", ...reasons, ...notes, ...nonTextWarning],
  };
}

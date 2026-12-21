import { describe, expect, it, vi } from "vitest";
import * as scenarioEstimator from "./personal-ai-scenario-estimator";
import { calculatePersonalAiDeclaration, parsePersonalAiDeclaration } from "./personal-ai-declaration-http";
import { estimatePersonalAiScenarioMatrix } from "./personal-ai-scenario-estimator";
import { toPersonalAiEstimatorInput, type PersonalAiDeclarationDraft } from "./personal-ai-usage-normalization";
import { selectPersonalAiReferenceEstimate } from "./personal-ai-reference-selection";
import { applyPersonalAiPhysicalRefinement } from "./personal-ai-method-convergence";
import { resolveAiCollectionProjection } from "./ai-collection-projection";

const refinement: NonNullable<PersonalAiDeclarationDraft["physicalRefinement"]> = {
  version: "cache-aware-v1", batchSize: 1, kvPrecisionBits: 16,
  allowReferenceShape: true, allowUniformContext: true, assumedContextTokens: 32_000,
};
const draft: PersonalAiDeclarationDraft = {
  provider: "OPENAI", source: "MANUAL", sourceVersion: null, provenance: "USER_DECLARED", granularity: "AGGREGATE",
  periodStartUtc: null, periodEndUtc: null, modelRaw: null, modelCanonical: "openai/gpt-5.4",
  operator: null, execution: "CLOUD", inferenceRegion: "US", access: "API", requestCount: 100_000,
  tokens: { inputTotal: 995_000_000, inputUncached: 15_000_000, cacheRead: 980_000_000, cacheWrite: 0,
    outputTotal: 5_000_000, outputVisible: null, outputReasoning: null, reasoningRelation: "INCLUDED" },
  modality: { images: null, audioMinutes: null, videoSeconds: null },
  energy: { kwh: null, boundary: null, evidence: null, averageWatts: null, durationSeconds: null, idleWatts: null },
};

function withReferenceSelection(value: PersonalAiDeclarationDraft) {
  const parsed = parsePersonalAiDeclaration(value);
  const matrix = estimatePersonalAiScenarioMatrix({ input: { ...toPersonalAiEstimatorInput(parsed), pue: 1.15 } });
  const selected = matrix.cases.find(item => item.usageProfile.id === "U2") ?? matrix.cases[0]!;
  return parsePersonalAiDeclaration({ ...value, scenarioSelection: {
    version: "personal-ai-scenario-selection-v1", usageProfileId: selected.usageProfile.id,
    usageProfileQualification: selected.usageProfile.qualification, pue: selected.hosting.pue,
    pueQualification: selected.hosting.qualification ?? "ASSUMPTION", nativeReasoningLevel: null, nativeReasoningQualification: null,
  } });
}

describe("method convergence", () => {
  it("keeps the derived scientific snapshot within the persisted size limit", () => {
    const snapshot = calculatePersonalAiDeclaration(withReferenceSelection(draft)).snapshot;
    // jsonb::text inserts a space after each colon and comma.
    const spaces = (value: unknown): number => Array.isArray(value)
      ? Math.max(0, value.length - 1) + value.reduce((sum, item) => sum + spaces(item), 0)
      : value !== null && typeof value === "object"
        ? Object.keys(value).length + Math.max(0, Object.keys(value).length - 1)
          + Object.values(value).reduce((sum, item) => sum + spaces(item), 0)
        : 0;
    const json = JSON.stringify(snapshot);
    expect(Buffer.byteLength(json, "utf8") + spaces(JSON.parse(json))).toBeLessThanOrEqual(24_000);
  });
  it("projects the saved target into V2 without rewriting it when the method changes", () => {
    const saved = calculatePersonalAiDeclaration(withReferenceSelection(draft)).snapshot;
    const historical = structuredClone(saved);
    const before = JSON.stringify(historical);
    const projected = resolveAiCollectionProjection(historical.physicalTotals.operationalKgCo2e);
    const refined = calculatePersonalAiDeclaration(withReferenceSelection({ ...draft, physicalRefinement: refinement })).snapshot;
    expect(projected).not.toBeNull();
    expect(projected).toEqual(resolveAiCollectionProjection(saved.physicalTotals.operationalKgCo2e));
    expect(refined.scientificTrace.method).toBe("CLEANMYMAP_CACHE_HYBRID");
    expect(JSON.stringify(historical)).toBe(before);
    expect(resolveAiCollectionProjection(null)).toBeNull();
    expect(resolveAiCollectionProjection(0)).not.toBeNull();
  });
  it("traces the geometric sensitivity to both endpoints without assigning a central architecture", () => {
    const matrix = estimatePersonalAiScenarioMatrix({ input: { ...toPersonalAiEstimatorInput(parsePersonalAiDeclaration(draft)), pue: 1.15 } });
    const results = matrix.cases.find(item => item.usageProfile.id === "U2")!.results;
    const selected = selectPersonalAiReferenceEstimate(results);
    expect(results.low.scientificTrace.method).toMatch(/^ECOLOGITS/);
    expect(results.high.scientificTrace.method).toMatch(/^ECOLOGITS/);
    expect(selected.scientificTrace.method).toBe("ECOLOGITS_GEOMETRIC_SENSITIVITY");
    expect(selected.scientificTrace.architecture.activeParametersBillion).toBeNull();
    expect(selected.scientificTrace.architecture.totalParametersBillion).toBeNull();
    expect(selected.scientificTrace.sensitivityEndpoints?.lower).toMatchObject({ indicators: results.low.scientificTrace.indicators,
      factors: results.low.scientificTrace.factors, architecture: results.low.scientificTrace.architecture });
    expect(selected.scientificTrace.sensitivityEndpoints?.upper).toMatchObject({ indicators: results.high.scientificTrace.indicators,
      factors: results.high.scientificTrace.factors, architecture: results.high.scientificTrace.architecture });
    for (const [key, indicator] of Object.entries(selected.scientificTrace.indicators)) {
      expect(indicator.value).toBe(selected.physicalTotals[key as keyof typeof selected.physicalTotals] ?? null);
      if (indicator.value === null) expect(indicator.qualification).toBe("NA");
      for (const id of indicator.factorIds) expect(selected.scientificTrace.factors.some(f => f.id === id && f.appliedToIndicators.includes(key))).toBe(true);
    }
    expect(selected.methodologyTrace.formula).toContain("sqrt");
  });

  it("recomputes coverage for the applied and unavailable extension while retaining non-text warnings", () => {
    const value = { ...draft, modality: { images: 2, audioMinutes: 3, videoSeconds: 4 }, physicalRefinement: refinement };
    const applied = calculatePersonalAiDeclaration(withReferenceSelection(value)).snapshot;
    expect(applied.physicalRefinement?.status).toBe("APPLIED");
    expect(applied.modalityCoverage).toEqual({ status: "PARTIAL_MULTIMODAL", calculableModalities: ["text"],
      nonCalculableDeclaredModalities: ["image", "audio", "video"], coversAllDeclaredActivity: false });
    expect(applied.dataQuality).toBe("NOT_CALCULABLE");
    expect(applied.scientificTrace.infrastructure).toMatchObject({ pueApplied: true, batchSize: refinement.batchSize,
      gpuMemoryGb: null, tokensPerSecond: null, measuredEnergyKwh: null });
    const unavailable = calculatePersonalAiDeclaration(withReferenceSelection({ ...value,
      physicalRefinement: { ...refinement, allowReferenceShape: false } })).snapshot;
    const reference = calculatePersonalAiDeclaration(withReferenceSelection({ ...value, physicalRefinement: undefined })).snapshot;
    expect(unavailable.modalityCoverage).toEqual(reference.modalityCoverage);
    expect(unavailable.physicalTotals).toEqual(reference.physicalTotals);
    expect(unavailable.scientificTrace).toEqual(reference.scientificTrace);
    expect(unavailable.modalityCoverage.nonCalculableDeclaredModalities).toEqual(["image", "audio", "video"]);
  });

  it("does not promote a factor or an unknown endpoint into a central measurement", () => {
    const matrix = estimatePersonalAiScenarioMatrix({ input: { ...toPersonalAiEstimatorInput(parsePersonalAiDeclaration(draft)), pue: 1.15 } });
    const results = matrix.cases.find(item => item.usageProfile.id === "U2")!.results;
    const factor = { ...results.low.scientificTrace.factors[0]!, id: "lower-only", appliedToIndicators: ["itEnergyKwh"] };
    const selected = selectPersonalAiReferenceEstimate({ ...results,
      low: { ...results.low, scientificTrace: { ...results.low.scientificTrace, factors: [...results.low.scientificTrace.factors, factor] } },
      high: { ...results.high, physicalTotals: { ...results.high.physicalTotals, itEnergyKwh: null } },
    });
    expect(selected.physicalTotals.itEnergyKwh).toBeNull();
    expect(selected.scientificTrace.indicators.itEnergyKwh).toMatchObject({ value: null, qualification: "NA", factorIds: [] });
    expect(selected.scientificTrace.factors.some(item => item.id === "lower-only")).toBe(false);
    expect(selected.scientificTrace.sensitivityEndpoints?.lower.factors).toContainEqual(factor);
  });

  it("derives coverage from the replacement result even when the previous method had no calculable text", () => {
    const base = calculatePersonalAiDeclaration(withReferenceSelection(draft)).snapshot;
    const declaration = withReferenceSelection({ ...draft, physicalRefinement: refinement });
    const previous = { ...base, modalityCoverage: { status: "NONE" as const, calculableModalities: [],
      nonCalculableDeclaredModalities: ["image" as const], coversAllDeclaredActivity: false } };
    const result = applyPersonalAiPhysicalRefinement(previous, declaration);
    expect(result.physicalRefinement?.status).toBe("APPLIED");
    expect(result.modalityCoverage).toEqual({ status: "PARTIAL_MULTIMODAL", calculableModalities: ["text"],
      nonCalculableDeclaredModalities: ["image"], coversAllDeclaredActivity: false });
    expect(result.scientificTrace.sensitivityEndpoints).toBeUndefined();
    expect(result.scientificTrace.indicators.embodiedKgCo2e).toMatchObject({ value: null, qualification: "NA" });
  });
  it("recalculates the scientific matrix independently on the server for persistence", () => {
    const declaration = withReferenceSelection(draft);
    const spy = vi.spyOn(scenarioEstimator, "estimatePersonalAiScenarioMatrix");
    try {
      const first = calculatePersonalAiDeclaration(declaration);
      expect(spy).toHaveBeenCalledTimes(1);
      const second = calculatePersonalAiDeclaration(declaration);
      expect(spy).toHaveBeenCalledTimes(2);
      expect(second.factorVersion).toBe(first.factorVersion);
      expect(second.snapshot.physicalTotals).toEqual(first.snapshot.physicalTotals);
      expect(second.snapshot.scientificTrace.method).toBe(first.snapshot.scientificTrace.method);
    } finally { spy.mockRestore(); }
  });
  it("uses EcoLogits by default and returns to it after disabling the physical extension", () => {
    const baseline = calculatePersonalAiDeclaration(withReferenceSelection(draft)).snapshot;
    expect(baseline.scientificTrace.method).toMatch(/^ECOLOGITS/);
    expect(baseline.referenceSensitivity?.qualification).toBe("GEOMETRIC_SENSITIVITY_NOT_CONFIDENCE_INTERVAL");
    const bounds = baseline.referenceSensitivity!;
    expect(baseline.physicalTotals.facilityEnergyKwh).toBeCloseTo(Math.sqrt(bounds.lower.facilityEnergyKwh! * bounds.upper.facilityEnergyKwh!));
    const extended = calculatePersonalAiDeclaration(withReferenceSelection({ ...draft, physicalRefinement: refinement })).snapshot;
    expect(extended.scientificTrace.method, JSON.stringify(extended.physicalRefinement)).toBe("CLEANMYMAP_CACHE_HYBRID");
    expect(extended.physicalRefinement?.reasons).toContain("EXPLICIT_LLAMA_REFERENCE_SHAPE");
    expect(extended.physicalTotals.embodiedKgCo2e).toBeNull();
    expect(extended.physicalTotals.partialLcaKgCo2e).toBeNull();
    expect(extended.physicalTotals.facilityEnergyKwh).toBeCloseTo(extended.physicalTotals.itEnergyKwh! * extended.pue);
    expect(extended.physicalTotals.operationalKgCo2e).not.toBeNull();
    expect(extended.referenceSensitivity).toBeUndefined();
    expect(extended.scientificTrace.physicalEngine.id).toBe("cleanmymap-cache-hybrid");
    expect(calculatePersonalAiDeclaration(withReferenceSelection(draft)).snapshot.physicalTotals).toEqual(baseline.physicalTotals);
  });
  it("uses each hybrid component once with documented architecture", () => {
    const value = { ...draft, modelCanonical: "meta-llama/llama-3.1-8b-instruct", provider: "OTHER" as const,
      granularity: "PER_REQUEST" as const, requestCount: 1, physicalRefinement: { ...refinement, allowReferenceShape: false },
      tokens: { ...draft.tokens, inputTotal: 100_000, inputUncached: 10_000, cacheRead: 90_000, outputTotal: 1_000 } };
    const result = calculatePersonalAiDeclaration(parsePersonalAiDeclaration(value)).snapshot;
    expect(result.physicalRefinement?.status, JSON.stringify(result.physicalRefinement)).toBe("APPLIED");
    const joules = Object.values(result.physicalRefinement?.components ?? {}).reduce((sum, n) => sum + n, 0);
    expect(result.physicalTotals.itEnergyKwh).toBeCloseTo(joules / 3_600_000, 5);
    expect(result.physicalTotals.facilityEnergyKwh).toBeCloseTo(joules / 3_600_000 * result.pue, 5);
    expect(result.physicalTotals.embodiedKgCo2e).toBeNull();
  });
  it("keeps all billion tokens and refuses incompatible extensions and missing consent", () => {
    const refused = calculatePersonalAiDeclaration(withReferenceSelection({ ...draft,
      physicalRefinement: { ...refinement, allowReferenceShape: false } })).snapshot;
    expect(refused.physicalRefinement).toMatchObject({ status: "UNAVAILABLE", reasons: ["ARCHITECTURE_OR_CONSENT_REQUIRED"] });
    const reference = calculatePersonalAiDeclaration(withReferenceSelection(draft)).snapshot;
    expect(refused.physicalTotals).toEqual(reference.physicalTotals);
    expect(refused.scientificTrace).toEqual(reference.scientificTrace);
    const noDistribution = calculatePersonalAiDeclaration(withReferenceSelection({ ...draft,
      physicalRefinement: { ...refinement, allowUniformContext: false } })).snapshot;
    expect(noDistribution.physicalRefinement?.reasons).toContain("CONTEXT_ASSUMPTION_CONSENT_REQUIRED");
    const noCounters = calculatePersonalAiDeclaration(withReferenceSelection({ ...draft,
      tokens: { ...draft.tokens, inputTotal: null, inputUncached: null, cacheRead: null, cacheWrite: null, outputTotal: null, aggregateTotal: 1_000_000_000 },
      physicalRefinement: refinement })).snapshot;
    expect(noCounters.physicalRefinement?.reasons).toContain("TOKEN_BREAKDOWN_REQUIRED");
    expect(withReferenceSelection(draft).tokens.logicalTotal).toBe(1_000_000_000);
  });
  it("reconciles declared context groups and qualifies unknown outputs and fresh-input allocation", () => {
    const value: PersonalAiDeclarationDraft = { ...draft, modelCanonical: "meta-llama/llama-3.1-8b-instruct", provider: "OTHER",
      requestCount: 2, physicalRefinement: { ...refinement, allowReferenceShape: false, contextDistribution: [
        { inputTokens: 40_000, outputTokens: 400, requests: 1 }, { inputTokens: 60_000, outputTokens: null, requests: 1 },
      ] }, tokens: { ...draft.tokens, inputTotal: 100_000, inputUncached: 10_000, cacheRead: 90_000, outputTotal: 1_000 } };
    const snapshot = (v: PersonalAiDeclarationDraft) => calculatePersonalAiDeclaration(parsePersonalAiDeclaration(v)).snapshot;
    const result = snapshot(value);
    expect(result.physicalRefinement?.status, JSON.stringify(result.physicalRefinement)).toBe("APPLIED");
    expect(result.physicalRefinement?.reasons).toContain("HYPOTHETICAL_CONTEXT_DISTRIBUTION");
    expect(result.physicalRefinement?.reasons).toContain("FRESH_INPUT_DISTRIBUTION_ASSUMED");
    const groups = value.physicalRefinement!.contextDistribution!;
    const invalid = snapshot({ ...value, physicalRefinement: { ...value.physicalRefinement!, contextDistribution: [
      { ...groups[0]!, outputTokens: 1_001 }, groups[1]!,
    ] } });
    expect(invalid.physicalRefinement).toMatchObject({ status: "UNAVAILABLE", reasons: ["CONTEXT_HISTOGRAM_TOTAL_MISMATCH"] });
    const noConsent = snapshot({ ...value, physicalRefinement: { ...value.physicalRefinement!, allowUniformContext: false } });
    expect(noConsent.physicalRefinement?.reasons).toContain("CONTEXT_ASSUMPTION_CONSENT_REQUIRED");
  });
  it("does not switch for financial metadata and respects a qualified energy measurement", () => {
    const baseline = calculatePersonalAiDeclaration(withReferenceSelection(draft)).snapshot;
    const financial = calculatePersonalAiDeclaration(withReferenceSelection({ ...draft,
      apiPricing: { operator: null, region: "GLOBAL", mode: "STANDARD", timeBand: null, basis: "CURRENT_LIST", priceAsOf: null,
        cacheKind: null, thinkingMode: null, cacheWrite1h: null, cacheTtl: null, cacheTokenHours: null,
        uniformRequestInputTokens: null, subscription: null, paid: null } })).snapshot;
    expect(financial.physicalTotals).toEqual(baseline.physicalTotals);
    expect(financial.scientificTrace.method).toBe(baseline.scientificTrace.method);
    const measured = calculatePersonalAiDeclaration(withReferenceSelection({ ...draft, physicalRefinement: refinement,
      energy: { ...draft.energy, kwh: 2, boundary: "FACILITY", evidence: "MEASURED" } })).snapshot;
    expect(measured.scientificTrace.method).toBe("MEASURED");
    expect(measured.physicalRefinement?.status).toBe("MEASUREMENT_PRIORITY");
    expect(measured.physicalTotals.facilityEnergyKwh).toBe(2);
  });
});

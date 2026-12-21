import { describe, expect, it } from "vitest";
import { estimatePersonalAiFootprint } from "./personal-ai-estimator";
import { AI_MODEL_ARCHITECTURE_REFERENCES } from "./model-catalog";
import { resolveElectricityFactorForRegion, resolveIndirectWaterFactorForRegion } from "./scientific-registry";
import { projectRegionalCacheEnergy } from "./cleanmymap-cache-regional";
import { computeRegionalPhysicalTotals } from "./personal-ai-estimator";
import { resolveEcologitsDeployment } from "./ecologits-model-reference";

function expectTraceFactorIndicatorConsistency(trace: ReturnType<typeof estimatePersonalAiFootprint>["scientificTrace"]) {
  for (const factor of trace.factors) {
    for (const indicatorId of factor.appliedToIndicators) {
      expect(trace.indicators[indicatorId], `${factor.id} references ${indicatorId}`).toBeDefined();
      expect(trace.indicators[indicatorId]?.factorIds, `${factor.id} is missing from ${indicatorId}`).toContain(factor.id);
    }
  }
  for (const [indicatorId, indicator] of Object.entries(trace.indicators)) {
    for (const factorId of indicator.factorIds) {
      expect(trace.factors.find((factor) => factor.id === factorId)?.appliedToIndicators, `${factorId} is not applied to ${indicatorId}`).toContain(indicatorId);
    }
  }
}

describe("personal-ai-estimator", () => {
  it.each(AI_MODEL_ARCHITECTURE_REFERENCES.slice(0, 50).map(reference => [reference.id, reference.evidence] as const))(
    "requalifies physical geography for catalogue reference %s", (modelId, evidence) => {
      const result = estimatePersonalAiFootprint({ modelId, region: "DE", pue: 1.15,
        textUsage: { inputTokens: 1_000, outputTokens: 100, granularity: "PER_REQUEST" }, requestCount: 1 });
      const grid = resolveElectricityFactorForRegion("DE")!;
      const water = resolveIndirectWaterFactorForRegion("DE")!;
      expect(result.region).toBe("DE");
      expect(result.physicalTotals.operationalKgCo2e).toBeCloseTo(result.physicalTotals.facilityEnergyKwh! * grid.value!, 5);
      expect(result.physicalTotals.indirectWaterLiters).toBeCloseTo(result.physicalTotals.facilityEnergyKwh! * water.value!, 5);
      expect(result.physicalTotals.directWaterLiters).toBeNull();
      expect(result.physicalTotals.totalWaterLiters).toBeNull();
      if (evidence === "SELECTION_ONLY") expect(result.scientificTrace.architecture.activeParametersBillion).toBeNull();
      expectTraceFactorIndicatorConsistency(result.scientificTrace);
    });

  it("uses the same regional factors for the hybrid and measured energy projections", () => {
    const hybrid = projectRegionalCacheEnergy(3_600_000, 0, { region: "DE", pue: 1.2, wue: 0.4 });
    const measured = computeRegionalPhysicalTotals({ itEnergyKwhRaw: 1, pue: 1.2, region: "DE", datacenterWue: 0.4,
      includeCloudPartialLca: false, recordRegionalWaterGapNote: true, notes: [] });
    expect(hybrid.operationalKgCo2e).toBeCloseTo(measured.totals.operationalKgCo2e!, 5);
    expect(hybrid.indirectWaterLiters).toBeCloseTo(measured.totals.indirectWaterLiters!, 5);
    expect(hybrid.directWaterLiters).toBe(measured.totals.directWaterLiters);
    const partial = estimatePersonalAiFootprint({ measuredEnergyKwh: 1, region: "AO", datacenterWue: 0 });
    expect(partial.physicalTotals.operationalKgCo2e).toBeGreaterThan(0);
    expect(partial.physicalTotals.directWaterLiters).toBe(0);
    expect(partial.physicalTotals.indirectWaterLiters).toBeNull();
    expect(partial.physicalTotals.totalWaterLiters).toBeNull();
  });
  it("uses documented deployment assumptions only for the matching operator and respects explicit measurements", () => {
    const identity = { provider: "openai", name: "gpt-5.4", exactVersion: true };
    expect(resolveEcologitsDeployment(identity, "openai")).toMatchObject({ tps: 43.5, ttft: 1.17 });
    expect(resolveEcologitsDeployment(identity, "aws_bedrock")).toBeNull();
    expect(resolveEcologitsDeployment({ ...identity, exactVersion: false }, "openai")).toBeNull();
    const input = { modelId: "openai/gpt-5.4", hosterOperator: "openai", region: "DE",
      textUsage: { inputTokens: 100, outputTokens: 50, granularity: "PER_REQUEST" as const }, requestCount: 1 };
    const assumed = estimatePersonalAiFootprint(input);
    expect(assumed.scientificTrace.infrastructure).toMatchObject({ tokensPerSecond: 43.5, timeToFirstTokenSeconds: 1.17 });
    expect(assumed.scientificTrace.factors.some(f => f.role === "deployment_latency_assumption" && f.proofStatus === "ASSUMPTION")).toBe(true);
    const measured = estimatePersonalAiFootprint({ ...input, measuredDurationSeconds: 4 });
    expect(measured.scientificTrace.factors.some(f => f.role === "deployment_latency_assumption")).toBe(false);
    const explicit = estimatePersonalAiFootprint({ ...input, tps: 10, ttftSeconds: 0.5 });
    expect(explicit.scientificTrace.infrastructure).toMatchObject({ tokensPerSecond: 10, timeToFirstTokenSeconds: 0.5 });
    expect(explicit.scientificTrace.factors.some(f => f.role === "deployment_latency_assumption")).toBe(false);
    const unknown = estimatePersonalAiFootprint({ ...input, region: "UNKNOWN" });
    expect(unknown.physicalTotals.operationalKgCo2e).toBeNull();
    expect(unknown.physicalTotals.indirectWaterLiters).toBeNull();
    const other = estimatePersonalAiFootprint({ ...input, hosterOperator: "aws_bedrock" });
    expect(other.scientificTrace.factors.some(f => f.role === "deployment_latency_assumption")).toBe(false);
  });
  it("keeps unrounded comparison inputs separate from physical output values", () => {
    const result = estimatePersonalAiFootprint({ measuredEnergyKwh: 12_345.6789123, pue: 1.1371, region: "US" });

    const rawFacilityKwh = 12_345.6789123 * 1.1371;
    expect(result.physicalTotals.facilityEnergyKwh).toBe(Math.round(rawFacilityKwh * 1_000_000) / 1_000_000);
    expect(result.educationalComparisonAmounts.residentialElectricityKwh).toBe(rawFacilityKwh);
    expect(result.educationalComparisonAmounts.residentialElectricityKwh).not.toBe(result.physicalTotals.facilityEnergyKwh);
    expect(result.educationalComparisonAmounts.consumptionCarbonKgCo2e).toBeGreaterThan(0);
  });

  it("calcule l'empreinte texte selon le scénario central et la région US", () => {
    const result = estimatePersonalAiFootprint({
      textUsage: {
        totalTokens: 10_000_000, // 10 millions de tokens
      },
      energyScenario: "central",
      region: "US",
      pue: 1.15,
    });

    expect(result.accountingScope).toBe("PERSONAL_AI_USAGE");
    expect(result.scenario).toBe("central");
    expect(result.region).toBe("US");
    expect(result.pue).toBe(1.15);

    // IT energy : (10M / 1M) * 0.30 = 3.0 kWh
    expect(result.physicalTotals.itEnergyKwh).toBe(3);
    // Facility energy : 3.0 * 1.15 = 3.45 kWh
    expect(result.physicalTotals.facilityEnergyKwh).toBe(3.45);
    // Operational CO2e : 3.45 * 0.35 = 1.2075 kgCO2e
    expect(result.physicalTotals.operationalKgCo2e).toBe(1.2075);
    // Indirect water (mix US LBNL 4.52 L/kWh) : 3.45 * 4.52 = 15.594 L
    expect(result.physicalTotals.indirectWaterLiters).toBe(15.594);
    // Partial LCA (+30%) : 1.2075 * 1.30 = 1.56975 kgCO2e
    expect(result.physicalTotals.partialLcaKgCo2e).toBe(1.56975);
    expect(result.educationalComparisonAmounts.residentialElectricityKwh).toBeCloseTo(3.45, 12);
    expect(result.educationalComparisonAmounts.consumptionCarbonKgCo2e).toBeCloseTo(1.56975, 12);
    expect(result.educationalComparisonAmounts.waterIndirectLiters).toBeCloseTo(15.594, 12);

    expect(result.dataQuality).toBe("PROXY_SCENARIO");
    expect(result.antiDoubleCountingCompliance.status).toBe("PARTIAL");
    expect(result.antiDoubleCountingCompliance.compliant).toBe(false);
    expect(result.scientificTrace).toMatchObject({
      schemaVersion: "ai-footprint-calculation-trace-v1",
      chain: "AI_ENVIRONMENTAL_FOOTPRINT",
      method: "GENERIC_FALLBACK",
      physicalEngine: { id: "cleanmymap-historical-fallback" },
      usage: { totalTokens: 10_000_000, energyScenario: "central" },
    });
    expect(result.scientificTrace.factors).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "ai-inference-energy-scenario-central-v1", value: 0.3, role: "generic_fallback_it_energy_kwh_per_million_tokens" }),
      expect.objectContaining({ id: "electricity-us-egrid-2024", role: "operational_grid_gwp_kgco2e_per_kwh" }),
      expect.objectContaining({ id: "ai-partial-lca-overhead-v1", value: 0.3 }),
    ]));
    expect(result.scientificTrace.indicators.itEnergyKwh).toMatchObject({ value: 3, method: "GENERIC_FALLBACK", qualification: "PROXY" });
    expect(result.scientificTrace.indicators.itEnergyKwh.factorIds).toContain("ai-inference-energy-scenario-central-v1");
    expect(result.scientificTrace.indicators.facilityEnergyKwh.factorIds).toContain("ai-inference-energy-scenario-central-v1");
    expect(result.scientificTrace.indicators.indirectWaterLiters.value).toBe(15.594);
    expect(result.scientificTrace.indicators.partialLcaKgCo2e.factorIds).toEqual(expect.arrayContaining(["ai-partial-lca-overhead-v1", "electricity-us-egrid-2024"]));
    expect(result.scientificTrace.indicators.indirectWaterLiters.factorIds).toContain("water-indirect-datacenter-us-2024");
    expectTraceFactorIndicatorConsistency(result.scientificTrace);
  });

  it("gère les scénarios de sensibilité bas et haut", () => {
    const lowResult = estimatePersonalAiFootprint({
      textUsage: { totalTokens: 10_000_000 },
      energyScenario: "low",
      region: "US",
      pue: 1.0,
    });
    // Low : 10 * 0.06 = 0.6 kWh
    expect(lowResult.physicalTotals.itEnergyKwh).toBe(0.6);
    expect(lowResult.physicalTotals.facilityEnergyKwh).toBe(0.6);

    const highResult = estimatePersonalAiFootprint({
      textUsage: { totalTokens: 10_000_000 },
      energyScenario: "high",
      region: "US",
      pue: 1.0,
    });
    // High : 10 * 0.60 = 6.0 kWh
    expect(highResult.physicalTotals.itEnergyKwh).toBe(6.0);
    expect(highResult.physicalTotals.facilityEnergyKwh).toBe(6.0);
  });

  it("respecte le facteur décarboné français et n'applique pas l'eau US en France", () => {
    const result = estimatePersonalAiFootprint({
      textUsage: { totalTokens: 10_000_000 },
      energyScenario: "central",
      region: "FR",
      pue: 1.15,
    });

    // Facility energy : 3.45 kWh
    expect(result.physicalTotals.facilityEnergyKwh).toBe(3.45);
    // Carbone français RTE : 3.45 * 0.0217 = 0.074865 kgCO2e
    expect(result.physicalTotals.operationalKgCo2e).toBe(0.074865);
    // Eau indirecte du mix français EcoLogits, sans facteur LBNL américain.
    expect(result.physicalTotals.indirectWaterLiters).toBe(12.674265);
    expect(result.scientificTrace.factors.map(f => f.id)).toContain("ecologits-electricity-fra-wue");
  });

  it("ne propage aucun coefficient américain si la région est UNKNOWN", () => {
    const result = estimatePersonalAiFootprint({
      textUsage: { totalTokens: 5_000_000 },
      energyScenario: "central",
      region: "UNKNOWN",
    });

    // Énergie physique calculable via le scénario
    expect(result.physicalTotals.itEnergyKwh).toBe(1.5);
    expect(result.physicalTotals.facilityEnergyKwh).toBe(1.725);
    // Carbone et eau : strictement null
    expect(result.physicalTotals.operationalKgCo2e).toBeNull();
    expect(result.physicalTotals.indirectWaterLiters).toBeNull();
    expect(result.physicalTotals.partialLcaKgCo2e).toBeNull();
    expect(
      result.methodologyNotes.some((note) =>
        note.includes("Infrastructure électrique inconnue"),
      ),
    ).toBe(true);
  });

  it("traite rigoureusement les modalités multimodales sans méthode sourcée", () => {
    const result = estimatePersonalAiFootprint({
      textUsage: { totalTokens: 1_000_000 },
      imageUsage: { imageCount: 25 },
      audioUsage: { durationMinutes: 60 },
      videoUsage: { durationSeconds: 120 },
      region: "US",
    });

    // Modalité texte : physique calculé
    expect(result.modalities.text.hasSourcedPhysicalMethod).toBe(true);
    expect(result.modalities.text.activityCount).toBe(1_000_000);
    expect(result.modalities.text.energyKwh).not.toBeNull();

    // Modalité image : activité enregistrée, physique null, qualité NOT_CALCULABLE
    expect(result.modalities.image.hasSourcedPhysicalMethod).toBe(false);
    expect(result.modalities.image.activityCount).toBe(25);
    expect(result.modalities.image.activityUnit).toBe("images");
    expect(result.modalities.image.energyKwh).toBeNull();
    expect(result.modalities.image.operationalKgCo2e).toBeNull();
    expect(result.modalities.image.qualityDiagnostic).toBe("NOT_CALCULABLE");

    // Modalité audio : activité enregistrée, physique null, qualité NOT_CALCULABLE
    expect(result.modalities.audio.hasSourcedPhysicalMethod).toBe(false);
    expect(result.modalities.audio.activityCount).toBe(60);
    expect(result.modalities.audio.energyKwh).toBeNull();
    expect(result.modalities.audio.qualityDiagnostic).toBe("NOT_CALCULABLE");

    // Modalité vidéo : activité enregistrée, physique null, qualité NOT_CALCULABLE
    expect(result.modalities.video.hasSourcedPhysicalMethod).toBe(false);
    expect(result.modalities.video.activityCount).toBe(120);
    expect(result.modalities.video.energyKwh).toBeNull();
    expect(result.modalities.video.qualityDiagnostic).toBe("NOT_CALCULABLE");

    // Couverture partielle signalée explicitement
    expect(result.modalityCoverage.status).toBe("PARTIAL_MULTIMODAL");
    expect(result.modalityCoverage.coversAllDeclaredActivity).toBe(false);
    expect(result.modalityCoverage.calculableModalities).toEqual(["text"]);
    expect(result.modalityCoverage.nonCalculableDeclaredModalities).toEqual([
      "image",
      "audio",
      "video",
    ]);
    expect(result.dataQuality).toBe("NOT_CALCULABLE");
    expect(result.modalities.text.qualityDiagnostic).toBe("PROXY_SCENARIO");
    expect(
      result.methodologyNotes.some((n) => n.includes("Couverture partielle")),
    ).toBe(true);
  });

  it("gère l'absence d'activité et l'activité zéro sans classer un zéro déclaré comme MEASURED", () => {
    const zeroUnknownResult = estimatePersonalAiFootprint({
      textUsage: { totalTokens: 0 },
    });
    expect(zeroUnknownResult.physicalTotals.itEnergyKwh).toBe(0);
    expect(zeroUnknownResult.physicalTotals.operationalKgCo2e).toBeNull();
    expect(zeroUnknownResult.dataQuality).toBe("NOT_CALCULABLE");

    const zeroUsResult = estimatePersonalAiFootprint({
      textUsage: { totalTokens: 0 },
      region: "US",
    });
    expect(zeroUsResult.physicalTotals.itEnergyKwh).toBe(0);
    expect(zeroUsResult.physicalTotals.operationalKgCo2e).toBe(0);
    expect(zeroUsResult.dataQuality).toBe("PROXY_SCENARIO");
    expect(zeroUsResult.dataQuality).not.toBe("MEASURED");

    const measuredZeroResult = estimatePersonalAiFootprint({
      measuredEnergyKwh: 0,
      region: "US",
    });
    expect(measuredZeroResult.dataQuality).toBe("MEASURED");

    const emptyResult = estimatePersonalAiFootprint({});
    expect(emptyResult.physicalTotals.itEnergyKwh).toBeNull();
    expect(emptyResult.physicalTotals.operationalKgCo2e).toBeNull();
    expect(emptyResult.dataQuality).toBe("NOT_CALCULABLE");
  });

  it("somme correctement les inputTokens et outputTokens si totalTokens est omis", () => {
    const result = estimatePersonalAiFootprint({
      textUsage: {
        inputTokens: 2_000_000,
        outputTokens: 1_000_000,
      },
      energyScenario: "central",
      pue: 1.0,
    });

    expect(result.modalities.text.activityCount).toBe(3_000_000);
    expect(result.physicalTotals.itEnergyKwh).toBe(0.9);
  });

  it("calcule les impacts pour un modèle documenté du catalogue via les paramètres EcoLogits", () => {
    const result = estimatePersonalAiFootprint({
      modelId: "meta-llama/llama-3.1-70b-instruct",
      hosterOperator: "aws_bedrock",
      textUsage: {
        inputTokens: 50_000,
        outputTokens: 10_000,
        cachedTokens: 20_000,
        granularity: "PER_REQUEST",
      },
      region: "US",
      pue: 1.15,
      datacenterWue: 0.8,
    });

    expect(result.modelDetails).toBeDefined();
    expect(result.modelDetails?.id).toBe("meta-llama/llama-3.1-70b-instruct");
    expect(result.modelDetails?.publisher).toBe("Meta");
    expect(result.modelDetails?.hoster).toBe("AWS Bedrock");
    expect(result.modelDetails?.activeParametersBillion).toBe(70.55);

    expect(result.physicalTotals.itEnergyKwh).toBeGreaterThan(0);
    expect(result.physicalTotals.facilityEnergyKwh).toBeGreaterThan(0);
    expect(result.physicalTotals.operationalKgCo2e).toBeGreaterThan(0);
    expect(result.physicalTotals.embodiedKgCo2e).toBeGreaterThan(0);
    expect(result.physicalTotals.directWaterLiters).toBeGreaterThan(0);
    expect(result.physicalTotals.indirectWaterLiters).toBeGreaterThan(0);
    expect(result.physicalTotals.totalWaterLiters).toBeGreaterThan(0);
    expect(result.dataQuality).toBe("DOCUMENTED_MODEL");
    expect(result.scientificTrace.method).toBe("ECOLOGITS_DOCUMENTED_ARCHITECTURE");
    expect(result.scientificTrace.indicators.partialLcaKgCo2e.factorIds).toContain("electricity-us-egrid-2024");
    expect(result.scientificTrace.indicators.totalWaterLiters.factorIds).toEqual(expect.arrayContaining([
      "water-indirect-datacenter-us-2024",
      "declared-datacenter-wue",
    ]));
    expectTraceFactorIndicatorConsistency(result.scientificTrace);
  });

  it("restitue les plages et avertissements EcoLogits sans les moyenner ni les traiter comme observés", () => {
    const result = estimatePersonalAiFootprint({
      modelId: "openai/gpt-4o",
      textUsage: { inputTokens: 100, outputTokens: 50, granularity: "PER_REQUEST" },
      region: "US",
    });
    const notes = result.methodologyNotes.join(" ");
    expect(notes).toContain("44–132B");
    expect(notes).toContain("model-arch-not-released");
    expect(notes).toContain("ne sont pas moyennés");
    expect(result.modelDetails?.activeParametersBillion).toBeNull();
    expect(result.dataQuality).toBe("PROXY_SCENARIO");
  });

  it("gère les modèles de raisonnement sans multiplicateur artificiel de réflexion", () => {
    const result = estimatePersonalAiFootprint({
      modelId: "deepseek-ai/deepseek-r1",
      textUsage: {
        inputTokens: 1_000,
        outputTokens: 5_000, // contient 3 500 tokens de réflexion
        reasoningTokensIncluded: 3_500,
      },
      region: "US",
    });

    expect(result.modelDetails?.isReasoningModel).toBe(true);
    expect(
      result.methodologyNotes.some((n) =>
        n.includes("tokens de raisonnement inclus dans le volume de génération"),
      ),
    ).toBe(true);
    // Vérification que reasoningTokens n'a pas été ajouté en surplus (anti-double-comptage)
    expect(result.modalities.text.activityCount).toBe(6_000);
  });

  it("utilise prioritairement une mesure électrique directe aux bornes", () => {
    const result = estimatePersonalAiFootprint({
      textUsage: { totalTokens: 1_000_000 },
      measuredEnergyKwh: 4.5, // 4.5 kWh mesurés
      region: "US",
      pue: 1.15,
    });

    expect(result.physicalTotals.itEnergyKwh).toBe(4.5);
    expect(result.physicalTotals.facilityEnergyKwh).toBe(round6(4.5 * 1.15));
    expect(result.dataQuality).toBe("MEASURED");
    expect(
      result.modalities.text.methodologyNote.includes("Consommation électrique directe mesurée"),
    ).toBe(true);
  });

  it("distingue strictement le calcul physique location-based de la déclaration market-based", () => {
    const result = estimatePersonalAiFootprint({
      textUsage: { totalTokens: 10_000_000 },
      region: "US", // 0.35 kgCO2e/kWh location-based
      marketBasedDeclaration: {
        claimedKgCo2ePerKwh: 0.05, // déclaration contractuelle opérateur (PPA éolien/solaire)
        providerCertificateNote: "Certificat de garantie d'origine 100% renouvelable",
      },
    });

    // La valeur physique reste le mix réel du réseau américain
    expect(result.physicalTotals.operationalKgCo2e).toBe(1.2075);
    // La déclaration contractuelle est exposée séparément
    expect(result.marketBasedDisclosure).toBeDefined();
    expect(result.marketBasedDisclosure?.isReported).toBe(true);
    expect(result.marketBasedDisclosure?.claimedKgCo2e).toBe(round6(3.45 * 0.05));
    expect(result.marketBasedDisclosure?.note).toContain("Certificat de garantie d'origine");
  });

  it("gère local_device sans attribuer une mesure historique à une frontière inconnue", () => {
    // 1. Sans measuredEnergyKwh : aucune extrapolation serveur H100 et aucun 0 fictif sur l'incorporé
    const unmeasuredLocal = estimatePersonalAiFootprint({
      modelId: "meta-llama/llama-3.1-8b-instruct",
      executionEnvironment: "local_device",
      textUsage: { outputTokens: 10_000 },
      region: "FR",
    });

    expect(unmeasuredLocal.executionEnvironment).toBe("local_device");
    expect(unmeasuredLocal.pue).toBe(1.0);
    expect(unmeasuredLocal.physicalTotals.itEnergyKwh).toBeNull();
    expect(unmeasuredLocal.physicalTotals.facilityEnergyKwh).toBeNull();
    expect(unmeasuredLocal.physicalTotals.operationalKgCo2e).toBeNull();
    expect(unmeasuredLocal.physicalTotals.embodiedKgCo2e).toBeNull();
    expect(unmeasuredLocal.dataQuality).toBe("NOT_CALCULABLE");

    // Une mesure historique sans frontière établie ne devient ni énergie IT, ni énergie de site, ni LOCAL_WALL.
    const measuredLocal = estimatePersonalAiFootprint({
      modelId: "meta-llama/llama-3.1-8b-instruct",
      executionEnvironment: "local_device",
      measuredEnergyKwh: 2.0,
      region: "FR",
    });

    expect(measuredLocal.pue).toBe(1.0);
    expect(measuredLocal.physicalTotals.itEnergyKwh).toBeNull();
    expect(measuredLocal.physicalTotals.facilityEnergyKwh).toBeNull();
    expect(measuredLocal.physicalTotals.localWallEnergyKwh).toBeNull();
    expect(measuredLocal.physicalTotals.operationalKgCo2e).toBeNull();
    expect(measuredLocal.physicalTotals.embodiedKgCo2e).toBeNull();
    expect(measuredLocal.dataQuality).toBe("NOT_CALCULABLE");
    expect(measuredLocal.methodologyTrace.formula).toContain("sans frontière énergétique qualifiée");
    expect(measuredLocal.scientificTrace.method).toBe("UNAVAILABLE");
    expect(measuredLocal.scientificTrace.architecture.activeParametersBillion).toBeNull();
    expect(measuredLocal.scientificTrace.availableArchitecture?.activeParametersBillion).toBeGreaterThan(0);
    expect(measuredLocal.scientificTrace.infrastructure.measurementBoundary).toBeNull();
    expect(measuredLocal.methodologyNotes.some((note) => note.includes("ni à IT_FULL, ni à FACILITY, ni à LOCAL_WALL"))).toBe(true);
  });

});

describe("personal-ai-estimator trace fidelity", () => {
  it("conserve un cache inconnu comme NA, sans le convertir en zéro", () => {
    const result = estimatePersonalAiFootprint({
      modelId: "meta-llama/llama-3.1-8b-instruct",
      textUsage: { inputTokens: 1_000, outputTokens: 200, totalTokens: 1_200, granularity: "PER_REQUEST" },
      requestCount: 1,
      region: "US",
    });
    expect(result.scientificTrace.usage.cachedInputTokens).toBeNull();
    expect(result.scientificTrace.usage.uncachedInputTokens).toBeNull();
    expect(result.scientificTrace.factors.some((factor) => factor.id === "electricity-us-egrid-2024")).toBe(true);
    expect(result.scientificTrace.indicators.operationalKgCo2e?.factorIds).toContain("electricity-us-egrid-2024");
    expect(result.scientificTrace.indicators.embodiedKgCo2e?.factorIds).not.toContain("electricity-us-egrid-2024");
  });

  it("sépare l'architecture connue des paramètres effectivement utilisés par le repli générique", () => {
    const result = estimatePersonalAiFootprint({
      modelId: "meta-llama/llama-3.1-8b-instruct",
      architectureResolutionMode: "GENERIC_FALLBACK",
      textUsage: { totalTokens: 1_000_000 },
      region: "UNKNOWN",
    });
    expect(result.scientificTrace.method).toBe("GENERIC_FALLBACK");
    expect(result.scientificTrace.architecture.activeParametersBillion).toBeNull();
    expect(result.scientificTrace.availableArchitecture).toMatchObject({ activeParametersBillion: 8.03, totalParametersBillion: 8.03 });
  });

  it("garde un agrégat multi-requêtes en PROXY_SCENARIO sans inventer une requête EcoLogits", () => {
    const result = estimatePersonalAiFootprint({
      modelId: "meta-llama/llama-3.1-70b-instruct",
      textUsage: { inputTokens: 50_000, outputTokens: 10_000 },
      requestCount: 12,
      region: "US",
      energyScenario: "central",
      pue: 1.15,
    });

    expect(result.dataQuality).toBe("PROXY_SCENARIO");
    expect(result.physicalTotals.itEnergyKwh).toBe(0.018);
    expect(result.physicalTotals.facilityEnergyKwh).toBe(round6(0.018 * 1.15));
    expect(result.methodologyNotes.some((note) => note.includes("EcoLogits par requête non appliqué"))).toBe(true);
    expect(result.methodologyNotes.some((note) => note.includes("Hypothèses de déploiement EcoLogits"))).toBe(false);
  });

  it("ne traite jamais totalTokens seul comme outputTokens sur un modèle connu et n'invente aucune énergie sans activité", () => {
    // 1. Modèle connu avec totalTokens seul (sans ventilation outputTokens) -> bascule sur PROXY_SCENARIO
    const totalOnlyOnKnownModel = estimatePersonalAiFootprint({
      modelId: "meta-llama/llama-3.1-70b-instruct",
      textUsage: { totalTokens: 1_000_000 },
      energyScenario: "central",
      region: "US",
      pue: 1.15,
    });

    expect(totalOnlyOnKnownModel.dataQuality).toBe("PROXY_SCENARIO");
    expect(totalOnlyOnKnownModel.physicalTotals.itEnergyKwh).toBe(0.3);
    expect(totalOnlyOnKnownModel.physicalTotals.embodiedKgCo2e).toBeNull();
    expect(
      totalOnlyOnKnownModel.methodologyNotes.some((n) =>
        n.includes("ne sont jamais assimilés à des tokens de sortie dans EcoLogits"),
      ),
    ).toBe(true);

    // 2. Modèle connu sans aucune activité texte -> NA (aucune seconde fictive inventée)
    const knownModelNoActivity = estimatePersonalAiFootprint({
      modelId: "meta-llama/llama-3.1-70b-instruct",
      region: "US",
    });

    expect(knownModelNoActivity.dataQuality).toBe("NOT_CALCULABLE");
    expect(knownModelNoActivity.physicalTotals.itEnergyKwh).toBeNull();
    expect(knownModelNoActivity.physicalTotals.facilityEnergyKwh).toBeNull();
    expect(knownModelNoActivity.physicalTotals.operationalKgCo2e).toBeNull();
    expect(knownModelNoActivity.physicalTotals.embodiedKgCo2e).toBeNull();
  });

  it("n'expose totalWaterLiters que si l'eau directe et l'eau indirecte sont toutes deux calculables", () => {
    // Sans datacenterWue : directWaterLiters = null -> totalWaterLiters = null
    const usIndirectOnly = estimatePersonalAiFootprint({
      textUsage: { totalTokens: 10_000_000 },
      region: "US",
      pue: 1.15,
    });
    expect(usIndirectOnly.physicalTotals.directWaterLiters).toBeNull();
    expect(usIndirectOnly.physicalTotals.indirectWaterLiters).toBe(15.594);
    expect(usIndirectOnly.physicalTotals.totalWaterLiters).toBeNull();

    // Avec datacenterWue en région US : les deux composantes sont présentes -> totalWaterLiters calculé
    const usBothWaters = estimatePersonalAiFootprint({
      textUsage: { totalTokens: 10_000_000 },
      region: "US",
      pue: 1.15,
      datacenterWue: 0.5,
    });
    expect(usBothWaters.physicalTotals.directWaterLiters).toBe(1.5);
    expect(usBothWaters.physicalTotals.indirectWaterLiters).toBe(15.594);
    expect(usBothWaters.physicalTotals.totalWaterLiters).toBe(17.094);
  });

  it("rejette les entrées invalides, non finies, négatives, non entières ou contradictoires", () => {
    expect(() =>
      estimatePersonalAiFootprint({ textUsage: { totalTokens: 100 }, pue: Infinity }),
    ).toThrow(/pue/);
    expect(() =>
      estimatePersonalAiFootprint({ textUsage: { totalTokens: 100 }, pue: 0.9 }),
    ).toThrow(/pue/);
    expect(() =>
      estimatePersonalAiFootprint({ textUsage: { totalTokens: 100 }, pue: 6.0 }),
    ).toThrow(/pue/);
    expect(() =>
      estimatePersonalAiFootprint({ imageUsage: { imageCount: -1 } }),
    ).toThrow(/imageCount/);
    expect(() =>
      estimatePersonalAiFootprint({ imageUsage: { imageCount: 2.5 } }),
    ).toThrow(/imageCount/);
    expect(() =>
      estimatePersonalAiFootprint({ textUsage: { totalTokens: 10.5 } }),
    ).toThrow(/totalTokens/);
    expect(() =>
      estimatePersonalAiFootprint({ audioUsage: { durationMinutes: -5 } }),
    ).toThrow(/durationMinutes/);
    expect(() =>
      estimatePersonalAiFootprint({
        textUsage: { totalTokens: 100, inputTokens: 80, outputTokens: 50 },
      }),
    ).toThrow(/totalTokens/);
    expect(() =>
      estimatePersonalAiFootprint({
        textUsage: { inputTokens: 100, cachedTokens: 120 },
      }),
    ).toThrow(/cachedTokens/);
    expect(() =>
      estimatePersonalAiFootprint({
        textUsage: { outputTokens: 100, reasoningTokensIncluded: 120 },
      }),
    ).toThrow(/reasoningTokensIncluded/);
    const knownModel = estimatePersonalAiFootprint({ modelId: "meta-llama/llama-3.1-8b-instruct", textUsage: { totalTokens: 100, inputTokens: 80 }, region: "US" });
    expect(knownModel.physicalTotals.itEnergyKwh).toBeGreaterThan(0);
    expect(knownModel.methodologyNotes.join(" ")).toContain("seuls les 20 tokens générés");
    expect(estimatePersonalAiFootprint({ textUsage: { totalTokens: 100, inputTokens: 40 } }).physicalTotals.itEnergyKwh).toBeGreaterThan(0);
    expect(estimatePersonalAiFootprint({ textUsage: { totalTokens: 100, cachedTokens: 90 }, modelId: "meta-llama/llama-3.1-8b-instruct", region: "US" }).methodologyNotes.join(" ")).toContain("ventilation entrée/sortie est inconnue");
    expect(() => estimatePersonalAiFootprint({ textUsage: { totalTokens: 100, outputTokens: 90, cachedTokens: 50 } })).toThrow(/cachedTokens/);
    expect(() => estimatePersonalAiFootprint({ textUsage: { totalTokens: 100, outputTokens: 90, cachedTokens: 50 }, modelId: "meta-llama/llama-3.1-8b-instruct", region: "US" })).toThrow(/cachedTokens/);
    expect(estimatePersonalAiFootprint({ textUsage: { totalTokens: 100, outputTokens: 90, cachedTokens: 10 } }).physicalTotals.itEnergyKwh).toBe(0.00003);

    const derivedReasoning = estimatePersonalAiFootprint({
      modelId: "meta-llama/llama-3.1-8b-instruct",
      textUsage: { totalTokens: 100, inputTokens: 80, reasoningTokensIncluded: 10 },
      region: "US",
    });
    const explicitReasoning = estimatePersonalAiFootprint({
      modelId: "meta-llama/llama-3.1-8b-instruct",
      textUsage: { totalTokens: 100, inputTokens: 80, outputTokens: 20, reasoningTokensIncluded: 10 },
      region: "US",
    });
    expect(derivedReasoning.physicalTotals).toEqual(explicitReasoning.physicalTotals);
    expect(() => estimatePersonalAiFootprint({ textUsage: { totalTokens: 100, inputTokens: 80, reasoningTokensIncluded: 21 } })).toThrow(/reasoningTokensIncluded/);

    const cachedWithoutDirection = estimatePersonalAiFootprint({ textUsage: { totalTokens: 100, cachedTokens: 90 } });
    expect(cachedWithoutDirection.methodologyNotes.join(" ")).toContain("ventilation entrée/sortie est inconnue");
    expect(cachedWithoutDirection.physicalTotals.itEnergyKwh).toBe(0.00003);
    expect(() =>
      estimatePersonalAiFootprint({
        textUsage: { outputTokens: 100 },
        requestCount: 0,
      }),
    ).toThrow(/requestCount/);
    expect(() =>
      estimatePersonalAiFootprint({
        textUsage: { outputTokens: 100 },
        measuredDurationSeconds: 0,
      }),
    ).toThrow(/measuredDurationSeconds/);
  });

  it("préserve la précision interne pour de très faibles volumes de tokens non nuls", () => {
    const result = estimatePersonalAiFootprint({
      textUsage: { totalTokens: 1 },
      energyScenario: "central",
      region: "US",
      pue: 1.15,
    });

    expect(result.physicalTotals.itEnergyKwh).toBeGreaterThan(0);
    expect(result.physicalTotals.facilityEnergyKwh).toBeGreaterThan(0);
    expect(result.physicalTotals.operationalKgCo2e).toBeGreaterThan(0);
    expect(result.physicalTotals.indirectWaterLiters).toBeGreaterThan(0);
  });

  it("évalue honnêtement les règles anti-double-comptage et leurs limites externes", () => {
    const frResult = estimatePersonalAiFootprint({
      textUsage: { totalTokens: 1_000_000 },
      region: "FR",
    });
    expect(frResult.antiDoubleCountingCompliance.verifiedRules).toContain(
      "NO_IT_FACILITY_DOUBLE_COUNT",
    );
    expect(frResult.antiDoubleCountingCompliance.verifiedRules).toContain("NO_WATER_DOUBLE_COUNT");
    expect(frResult.antiDoubleCountingCompliance.unverifiableLimits).toContain(
      "NO_CROSS_SCOPE_DOUBLE_COUNT",
    );
    expect(frResult.antiDoubleCountingCompliance.verifiedRules).not.toContain(
      "NO_CROSS_SCOPE_DOUBLE_COUNT",
    );
    expect(frResult.antiDoubleCountingCompliance.status).toBe("PARTIAL");
    expect(frResult.antiDoubleCountingCompliance.compliant).toBe(false);

    const usWithWue = estimatePersonalAiFootprint({
      modelId: "meta-llama/llama-3.1-8b-instruct",
      textUsage: { inputTokens: 10_000, outputTokens: 5_000 },
      region: "US",
      datacenterWue: 0.5,
    });
    expect(usWithWue.antiDoubleCountingCompliance.unverifiableLimits).toContain(
      "NO_WATER_DOUBLE_COUNT",
    );
    expect(usWithWue.antiDoubleCountingCompliance.status).toBe("PARTIAL");
  });

  it("refuse les résultats physiques non finis au lieu de les convertir en zéro", () => {
    expect(() => estimatePersonalAiFootprint({ measuredEnergyKwh: 1e308, pue: 5 })).toThrow(/Résultat physique invalide/);
    expect(() => estimatePersonalAiFootprint({ measuredEnergyKwh: 1e303, region: "US" })).not.toThrow();
  });
});

function round6(val: number): number {
  return Math.round(val * 1_000_000) / 1_000_000;
}

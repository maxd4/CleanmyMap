import { describe, expect, it } from "vitest";
import {
  computeEcologitsCompatibleImpacts,
  ECOLOGITS_METADATA,
  evaluateEcologitsMethodology,
} from "./ecologits-adapter";
import { requireAiModel } from "./model-catalog";

describe("ecologits-adapter", () => {
  it("keeps water and carbon independently available when a selected carbon factor is incompatible", () => {
    const result = computeEcologitsCompatibleImpacts({ model: requireAiModel("meta-llama/llama-3.1-70b-instruct"),
      outputTokens: 2_000, usageGranularity: "PER_REQUEST", region: "US", electricityFactorId: "electricity-fr-rte-2024", datacenterWue: 0.5 });
    expect(result.operationalGwpKgCo2e).toBeNull();
    expect(result.directWaterLiters).toBeGreaterThan(0);
    expect(result.indirectWaterLiters).toBeGreaterThan(0);
    expect(result.totalWaterLiters).toBeCloseTo(result.directWaterLiters! + result.indirectWaterLiters!, 5);
    expect(result.calculationTrace?.factors.some(f => f.id === "electricity-fr-rte-2024")).toBe(false);
  });
  it("expose les métadonnées de la version officielle installée", () => {
    expect(ECOLOGITS_METADATA.packageName).toBe("@ecologits/ecologits.js");
    expect(ECOLOGITS_METADATA.version).toBe("3.1.0");
    expect(ECOLOGITS_METADATA.license).toBe("MPL-2.0");
    expect(ECOLOGITS_METADATA.coreVersion).toBe("0.12.0");
    expect(ECOLOGITS_METADATA.sourceCommit).toBe("ec1a73503616b83827305e2f89b9c5da0f65d177");
    expect(ECOLOGITS_METADATA.specificationVersion).toBe("0.3.0");
    expect(ECOLOGITS_METADATA.complianceVectorsUrl).toContain("ecologits-v3.1.0");

    const evaluation = evaluateEcologitsMethodology();
    expect(evaluation.version).toContain("3.1.0");
    expect(evaluation.license).toBe("MPL-2.0");
    expect(evaluation.units.energy).toContain("kWh");
    expect(evaluation.units.wcfWater).toContain("L");
  });

  it("calcule les impacts pour un modèle documenté du catalogue et sépare strictement les composantes d'eau", () => {
    const llama70b = requireAiModel("meta-llama/llama-3.1-70b-instruct");
    const resultWithBothWaters = computeEcologitsCompatibleImpacts({
      model: llama70b,
      inputTokens: 10_000,
      outputTokens: 2_000,
      usageGranularity: "PER_REQUEST",
      durationSeconds: 40,
      region: "US",
      pue: 1.15,
      datacenterWue: 0.5,
    });

    expect(resultWithBothWaters.isEcologitsCompliant).toBe(true);
    expect(resultWithBothWaters.gpuRequiredCount).toBe(4);
    expect(resultWithBothWaters.itEnergyKwh).toBeGreaterThan(0);
    expect(resultWithBothWaters.facilityEnergyKwh).toBeGreaterThan(
      resultWithBothWaters.itEnergyKwh!,
    );
    expect(resultWithBothWaters.operationalGwpKgCo2e).not.toBeNull();
    expect(resultWithBothWaters.embodiedGwpKgCo2e).toBeGreaterThan(0);
    expect(resultWithBothWaters.directWaterLiters).toBeGreaterThan(0);
    expect(resultWithBothWaters.indirectWaterLiters).toBeGreaterThan(0);
    expect(resultWithBothWaters.totalWaterLiters).toBeGreaterThan(0);
    expect(resultWithBothWaters.diagnostic).toBe("DOCUMENTED_MODEL");
    expect(resultWithBothWaters.calculationTrace).toMatchObject({
      engine: { packageName: "@ecologits/ecologits.js", version: "3.1.0", coreVersion: "0.12.0" },
      architecture: { activeParametersBillion: llama70b.architecture.activeParametersBillion },
      usage: { inputTokens: 10_000, outputTokens: 2_000, cachedTokens: null, usageGranularity: "PER_REQUEST" },
      deployment: { pue: 1.15, datacenterWue: 0.5, region: "US" },
      dagOutputs: { itEnergyKwh: resultWithBothWaters.itEnergyKwh, facilityEnergyKwh: resultWithBothWaters.facilityEnergyKwh },
    });
    expect(resultWithBothWaters.calculationTrace?.factors.length).toBeGreaterThan(0);

    // Sans datacenterWue, directWaterLiters est null et totalWaterLiters DOIT rester null
    const resultWithoutDirectWue = computeEcologitsCompatibleImpacts({
      model: llama70b,
      outputTokens: 2_000,
      usageGranularity: "PER_REQUEST",
      region: "US",
      pue: 1.15,
    });
    expect(resultWithoutDirectWue.directWaterLiters).toBeNull();
    expect(resultWithoutDirectWue.indirectWaterLiters).toBeGreaterThan(0);
    expect(resultWithoutDirectWue.totalWaterLiters).toBeNull();

    // Le mix français EcoLogits fournit une eau indirecte distincte du WUE sur site.
    const resultFrWithDirectWue = computeEcologitsCompatibleImpacts({
      model: llama70b,
      outputTokens: 2_000,
      usageGranularity: "PER_REQUEST",
      region: "FR",
      pue: 1.15,
      datacenterWue: 0.5,
    });
    expect(resultFrWithDirectWue.directWaterLiters).toBeGreaterThan(0);
    expect(resultFrWithDirectWue.indirectWaterLiters).toBeGreaterThan(0);
    expect(resultFrWithDirectWue.totalWaterLiters).toBeCloseTo(resultFrWithDirectWue.directWaterLiters! + resultFrWithDirectWue.indirectWaterLiters!, 5);
  });

  it("refuse la conformité EcoLogits pour une granularité absente ou un agrégat multi-requêtes", () => {
    const model = requireAiModel("meta-llama/llama-3.1-70b-instruct");
    const aggregate = computeEcologitsCompatibleImpacts({
      model,
      inputTokens: 50_000,
      outputTokens: 10_000,
      requestCount: 12,
      usageGranularity: "AGGREGATE",
      region: "US",
    });
    const falselyLabeledAggregate = computeEcologitsCompatibleImpacts({
      model,
      outputTokens: 10_000,
      requestCount: 12,
      usageGranularity: "PER_REQUEST",
      region: "US",
    });
    const unqualified = computeEcologitsCompatibleImpacts({
      model,
      outputTokens: 10_000,
      region: "US",
    });

    for (const result of [aggregate, falselyLabeledAggregate, unqualified]) {
      expect(result.isEcologitsCompliant).toBe(false);
      expect(result.itEnergyKwh).toBeNull();
      expect(result.facilityEnergyKwh).toBeNull();
      expect(result.diagnostic).toBe("NOT_CALCULABLE");
    }
    expect(aggregate.warnings.some((warning) => warning.includes("agrégats non ventilés"))).toBe(true);
  });

  it("gère l'absence de facteur électrique régional sans inventer de valeur (NA)", () => {
    const llama8b = requireAiModel("meta-llama/llama-3.1-8b-instruct");
    const result = computeEcologitsCompatibleImpacts({
      model: llama8b,
      outputTokens: 5_000,
      usageGranularity: "PER_REQUEST",
      region: "UNKNOWN",
    });

    expect(result.isEcologitsCompliant).toBe(true);
    expect(result.itEnergyKwh).toBeGreaterThan(0);
    expect(result.facilityEnergyKwh).toBeGreaterThan(0);
    expect(result.operationalGwpKgCo2e).toBeNull();
    expect(result.totalGwpKgCo2e).toBeNull();
    expect(result.indirectWaterLiters).toBeNull();
    expect(result.totalWaterLiters).toBeNull();
    expect(result.diagnostic).toBe("NOT_CALCULABLE");
    expect(
      result.warnings.some((w) => w.includes("Facteur carbone électrique non disponible")),
    ).toBe(true);
  });

  it("refuse d'extrapoler H100 sur local_device, refuse les architectures non publiées et refuse de substituer inputTokens à outputTokens", () => {
    const llama8b = requireAiModel("meta-llama/llama-3.1-8b-instruct");
    const gpt4o = requireAiModel("openai/gpt-4o");

    // 1. local_device -> tout à null (NA), pas de 0 artificiel sur l'incorporé
    const localResult = computeEcologitsCompatibleImpacts({
      model: llama8b,
      outputTokens: 1_000,
      executionEnvironment: "local_device",
      region: "FR",
    });
    expect(localResult.isEcologitsCompliant).toBe(false);
    expect(localResult.itEnergyKwh).toBeNull();
    expect(localResult.embodiedGwpKgCo2e).toBeNull();
    expect(localResult.diagnostic).toBe("NOT_CALCULABLE");

    // 2. Modèle propriétaire sans paramètres publiés -> pas de substitution d'architecture
    const unreleasedResult = computeEcologitsCompatibleImpacts({
      model: gpt4o,
      outputTokens: 1_000,
      region: "US",
    });
    expect(unreleasedResult.isEcologitsCompliant).toBe(false);
    expect(unreleasedResult.itEnergyKwh).toBeNull();
    expect(unreleasedResult.diagnostic).toBe("NOT_CALCULABLE");

    // 3. outputTokens manquant ou nul avec inputTokens > 0 -> pas de substitution input -> output
    const missingOutputResult = computeEcologitsCompatibleImpacts({
      model: llama8b,
      inputTokens: 10_000,
      region: "US",
    });
    expect(missingOutputResult.isEcologitsCompliant).toBe(false);
    expect(missingOutputResult.itEnergyKwh).toBeNull();

    const promptOnlyResult = computeEcologitsCompatibleImpacts({
      model: llama8b,
      inputTokens: 10_000,
      outputTokens: 0,
      region: "US",
    });
    expect(promptOnlyResult.isEcologitsCompliant).toBe(false);
    expect(promptOnlyResult.itEnergyKwh).toBeNull();
  });

  it("préserve la précision sur une très petite requête (1 token), n'additionne jamais cachedTokens à inputTokens et ne classe pas un zéro déclaré en MEASURED", () => {
    const llama8b = requireAiModel("meta-llama/llama-3.1-8b-instruct");

    const tiny = computeEcologitsCompatibleImpacts({
      model: llama8b,
      inputTokens: 10,
      cachedTokens: 5,
      outputTokens: 1,
      usageGranularity: "PER_REQUEST",
      region: "US",
    });
    expect(tiny.itEnergyKwh).toBeGreaterThan(0);
    expect(tiny.facilityEnergyKwh).toBeGreaterThan(0);
    expect(tiny.notes.some((n) => n.includes("5 servis depuis le KV-cache et 5 non cachés"))).toBe(
      true,
    );

    const declaredZero = computeEcologitsCompatibleImpacts({
      model: llama8b,
      inputTokens: 0,
      outputTokens: 0,
      usageGranularity: "PER_REQUEST",
      region: "US",
    });
    expect(declaredZero.itEnergyKwh).toBe(0);
    expect(declaredZero.embodiedGwpKgCo2e).toBe(0);
    expect(declaredZero.diagnostic).toBe("DOCUMENTED_MODEL");
    expect(declaredZero.diagnostic).not.toBe("MEASURED");

    expect(() =>
      computeEcologitsCompatibleImpacts({
        model: llama8b,
        inputTokens: 100,
        cachedTokens: 200,
        outputTokens: 50,
      }),
    ).toThrow(/cachedTokens/);
  });
});

describe("EcoLogits v3.1.0 — intégrité des paramètres et de l'architecture", () => {
  it("refuse les architectures partielles ou incohérentes et accepte une architecture MoE personnalisée complète", () => {
    const gpt4o = requireAiModel("openai/gpt-4o");
    const llama8b = requireAiModel("meta-llama/llama-3.1-8b-instruct");

    // 1. customActiveParametersBillion sans customTotalParametersBillion (sans modèle ni total documenté)
    const partialCustom = computeEcologitsCompatibleImpacts({
      customActiveParametersBillion: 12,
      outputTokens: 1_000,
      region: "US",
    });
    expect(partialCustom.isEcologitsCompliant).toBe(false);
    expect(partialCustom.gpuRequiredCount).toBeNull();
    expect(partialCustom.diagnostic).toBe("NOT_CALCULABLE");

    // 2. customActiveParametersBillion sans customTotalParametersBillion sur un modèle sans paramètres publiés
    const partialOnUnreleased = computeEcologitsCompatibleImpacts({
      model: gpt4o,
      customActiveParametersBillion: 12,
      outputTokens: 1_000,
      region: "US",
    });
    expect(partialOnUnreleased.isEcologitsCompliant).toBe(false);
    expect(partialOnUnreleased.gpuRequiredCount).toBeNull();
    expect(partialOnUnreleased.diagnostic).toBe("NOT_CALCULABLE");

    // 3. Résolution sans ambiguïté du total depuis un modèle documenté si seul active est personnalisé
    const resolvedFromDocumented = computeEcologitsCompatibleImpacts({
      model: llama8b,
      customActiveParametersBillion: 4,
      outputTokens: 1_000,
      usageGranularity: "PER_REQUEST",
      region: "US",
    });
    expect(resolvedFromDocumented.isEcologitsCompliant).toBe(true);
    expect(resolvedFromDocumented.gpuRequiredCount).toBe(1);

    // 4. Architecture personnalisée complète et valide (MoE 12B actifs / 100B totaux)
    // 1.2 * 100 * 16 / 8 = 240 Go -> ceil(240/80) = 3 -> arrondi puissance de 2 = 4 GPU
    const fullCustomMoe = computeEcologitsCompatibleImpacts({
      customActiveParametersBillion: 12,
      customTotalParametersBillion: 100,
      outputTokens: 1_000,
      usageGranularity: "PER_REQUEST",
      region: "US",
    });
    expect(fullCustomMoe.isEcologitsCompliant).toBe(true);
    expect(fullCustomMoe.gpuRequiredCount).toBe(4);
    expect(fullCustomMoe.notes.some((n) => n.includes("Architecture MoE"))).toBe(true);

    // 5. activeParameters > totalParameters rejeté dans l'adaptateur
    expect(() =>
      computeEcologitsCompatibleImpacts({
        customActiveParametersBillion: 70,
        customTotalParametersBillion: 8,
        outputTokens: 1_000,
        region: "US",
      }),
    ).toThrow(/customActiveParametersBillion/);

  });

  it("valide les facteurs et les paramètres avant le DAG et refuse les sorties non finies", () => {
    const llama8b = requireAiModel("meta-llama/llama-3.1-8b-instruct");
    const base = {
      model: llama8b,
      outputTokens: 200,
      usageGranularity: "PER_REQUEST" as const,
      region: "US",
      datacenterWue: 0.569,
    };

    expect(() => computeEcologitsCompatibleImpacts({ ...base, pue: 0.95 })).toThrow(/pue/);
    expect(() => computeEcologitsCompatibleImpacts({ ...base, datacenterWue: -0.5 })).toThrow(/datacenterWue/);
    expect(() => computeEcologitsCompatibleImpacts({ ...base, batchSize: Number.NaN })).toThrow(/batchSize/);
    expect(() => computeEcologitsCompatibleImpacts({ ...base, modelQuantizationBits: -8 })).toThrow(/modelQuantizationBits/);
    expect(() => computeEcologitsCompatibleImpacts({ ...base, gpuMemoryGb: 0 })).toThrow(/gpuMemoryGb/);
    expect(() => computeEcologitsCompatibleImpacts({ ...base, tps: 0 })).toThrow(/tps/);
    expect(() => computeEcologitsCompatibleImpacts({ ...base, outputTokens: 1e308 })).toThrow(/Physical integrity violation/);
  });
});

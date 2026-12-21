import { describe, expect, it } from "vitest";
import {
  ANTI_DOUBLE_COUNTING_RULES,
  assertNoGenericAiCallsToTokensConversion,
  evaluateDataQualityDiagnostic,
  getScientificFactor,
  listScientificFactors,
  resolveElectricityFactorForRegion,
  resolveIndirectWaterFactorForRegion,
  SCIENTIFIC_FACTOR_REGISTRY,
  type ScientificFactorRecord,
} from "./scientific-registry";
import { IMPACT_PROXY_CONFIG } from "@/lib/gamification/progression/impact-proxy-config";
import { electricityMixes } from "@ecologits/ecologits.js";

describe("scientific-registry", () => {
  it("resolves country-specific EcoLogits factors without accepting world-default water", () => {
    const germany = electricityMixes.findElectricityMix("DEU")!;
    expect(resolveElectricityFactorForRegion("DE")).toMatchObject({ value: germany.gwp, scope: "electricity_usage_gwp", proofStatus: "PROXY" });
    expect(resolveIndirectWaterFactorForRegion("DE")).toMatchObject({ value: germany.wue, scope: "indirect_water" });
    expect(resolveElectricityFactorForRegion("AO")?.value).toBeGreaterThan(0);
    expect(resolveIndirectWaterFactorForRegion("AO")).toBeNull();
    for (const region of ["UNKNOWN", "GLOBAL", "WOR", "ZZ", "de", null]) {
      expect(resolveElectricityFactorForRegion(region)).toBeNull();
      expect(resolveIndirectWaterFactorForRegion(region)).toBeNull();
    }
    expect(resolveElectricityFactorForRegion("DE", "electricity-us-egrid-2024")).toBeNull();
    expect(resolveIndirectWaterFactorForRegion("US")?.id).toBe("water-indirect-datacenter-us-2024");
  });
  it("contient des facteurs uniques et valides dans le registre canonique", () => {
    expect(SCIENTIFIC_FACTOR_REGISTRY.length).toBeGreaterThanOrEqual(10);

    const ids = new Set<string>();
    for (const factor of SCIENTIFIC_FACTOR_REGISTRY) {
      expect(ids.has(factor.id)).toBe(false);
      ids.add(factor.id);

      expect(factor.id).toBeTruthy();
      expect(factor.version).toBeTruthy();
      expect(factor.label).toBeTruthy();
      expect(factor.source).toBeTruthy();
      expect(factor.sourceUrls.length).toBeGreaterThan(0);
      expect(factor.date).toBeTruthy();
      expect(["US", "FR", "GLOBAL", "UNKNOWN"]).toContain(factor.region);
      expect(factor.unit).toBeTruthy();
      expect(factor.hypotheses.length).toBeGreaterThan(0);
      expect(["OBSERVED", "DERIVED", "DECLARED", "ASSUMPTION", "PROXY", "NA"]).toContain(
        factor.proofStatus,
      );
    }
  });

  it("garantit l'exactitude des valeurs de référence historiques et méthodologiques", () => {
    const usElec = getScientificFactor("electricity-us-egrid-2024");
    expect(usElec.value).toBe(0.35);
    expect(usElec.unit).toBe("kgCO2e/kWh");
    expect(usElec.region).toBe("US");
    expect(usElec.proofStatus).toBe("PROXY");

    const frElec = getScientificFactor("electricity-fr-rte-2024");
    expect(frElec.value).toBe(0.0217);
    expect(frElec.unit).toBe("kgCO2e/kWh");
    expect(frElec.region).toBe("FR");
    expect(frElec.proofStatus).toBe("PROXY");
    expect(frElec.isProxy).toBe(true);
    expect(frElec.sourceUrls).toContain(
      "https://analysesetdonnees.rte-france.com/bilan-electrique-2024/emissions",
    );
    expect(frElec.hypotheses.join(" ")).toContain("21,7 gCO₂e/kWh");
    expect(frElec.hypotheses.join(" ")).toContain("30,2 gCO₂e/kWh");

    const usWater = getScientificFactor("water-indirect-datacenter-us-2024");
    expect(usWater.value).toBe(4.52);
    expect(usWater.unit).toBe("L/kWh");
    expect(usWater.region).toBe("US");
    expect(usWater.proofStatus).toBe("PROXY");

    const scenarioLow = getScientificFactor("ai-inference-energy-scenario-low-v1");
    expect(scenarioLow.value).toBe(0.06);
    expect(scenarioLow.unit).toBe("kWh/million_tokens");

    const scenarioCentral = getScientificFactor("ai-inference-energy-scenario-central-v1");
    expect(scenarioCentral.value).toBe(0.30);
    expect(scenarioCentral.unit).toBe("kWh/million_tokens");

    const scenarioHigh = getScientificFactor("ai-inference-energy-scenario-high-v1");
    expect(scenarioHigh.value).toBe(0.60);
    expect(scenarioHigh.unit).toBe("kWh/million_tokens");

    const partialLca = getScientificFactor("ai-partial-lca-overhead-v1");
    expect(partialLca.value).toBe(0.30);
    expect(partialLca.unit).toBe("fraction");

    const carEq = getScientificFactor("digital-car-equivalent-ademe-v1");
    expect(carEq.value).toBe(14.2);
    expect(carEq.unit).toBe("kgCO2e/100km");
  });

  it("versionne le scénario France 2025 et les facteurs du lot de comparaison collecte", () => {
    expect(getScientificFactor("electricity-fr-rte-consumption-2025").value).toBe(0.02);
    expect(resolveElectricityFactorForRegion("FR")?.id).toBe("electricity-fr-rte-2024");
    expect(resolveElectricityFactorForRegion("FR", "electricity-fr-rte-consumption-2025")?.value).toBe(0.02);
    expect(getScientificFactor("ademe-bnr-glass-incorporation-2021").unit).toBe("kgCO2e/kg_MPR");
    expect(IMPACT_PROXY_CONFIG.factors.waterLitersPerCigaretteButt).toBe(500);
  });

  it("gère les modalités sans méthode sourcée avec valeur null et statut NA", () => {
    const imageFactor = getScientificFactor("multimodal-image-unmeasured-v1");
    expect(imageFactor.value).toBeNull();
    expect(imageFactor.proofStatus).toBe("NA");

    const audioFactor = getScientificFactor("multimodal-audio-unmeasured-v1");
    expect(audioFactor.value).toBeNull();
    expect(audioFactor.proofStatus).toBe("NA");

    const videoFactor = getScientificFactor("multimodal-video-unmeasured-v1");
    expect(videoFactor.value).toBeNull();
    expect(videoFactor.proofStatus).toBe("NA");
  });

  it("lève une erreur claire lors de la recherche d'un facteur inconnu", () => {
    expect(() => getScientificFactor("facteur-inexistant")).toThrow(
      /Facteur scientifique introuvable dans le registre canonique/,
    );
  });

  it("filtre les facteurs par région ou périmètre via listScientificFactors", () => {
    const usFactors = listScientificFactors({ region: "US" });
    expect(usFactors.every((f: ScientificFactorRecord) => f.region === "US")).toBe(true);
    expect(usFactors.length).toBeGreaterThanOrEqual(2);

    const inferenceFactors = listScientificFactors({ scope: "ai_inference_energy" });
    expect(inferenceFactors.length).toBe(3);
    expect(inferenceFactors.map((f: ScientificFactorRecord) => f.id)).toEqual([
      "ai-inference-energy-scenario-low-v1",
      "ai-inference-energy-scenario-central-v1",
      "ai-inference-energy-scenario-high-v1",
    ]);
  });

  it("sépare les références par interaction des facteurs d’inférence par token et du traitement des déchets", () => {
    const water = listScientificFactors({ scope: "ai_query_reference_water" });
    const energy = listScientificFactors({ scope: "ai_query_reference_energy" });
    expect(water).toHaveLength(9);
    expect(water.every(factor => factor.unit === "L/query")).toBe(true);
    expect(energy).toHaveLength(4);
    expect(energy.every(factor => factor.unit === "kWh/query")).toBe(true);
    expect(energy.slice(0, 3).map(factor => factor.id)).toEqual([
      "openai-inference-total-energy-median-2026",
      "openai-inference-total-energy-mean-2026",
      "openai-inference-total-energy-p90-2026",
    ]);
    expect(listScientificFactors({ scope: "waste_treatment" })).toHaveLength(5);
    expect(getScientificFactor("oecd-plastic-incineration-direct-2022", "2022.1").value).toBe(2.3);
    expect(listScientificFactors({ scope: "ai_inference_energy" })).toHaveLength(3);
  });

  it("bloque strictement la conversion du proxy aiCalls en facteur par token", () => {
    expect(() =>
      assertNoGenericAiCallsToTokensConversion({
        metricKey: "aiCalls",
        targetUnit: "tokens",
      }),
    ).toThrow(/VIOLATION DU CONTRAT SCIENTIFIQUE/);

    expect(() =>
      assertNoGenericAiCallsToTokensConversion({
        metricKey: "service_aiCalls_count",
        targetUnit: "token_equivalent",
      }),
    ).toThrow(/VIOLATION DU CONTRAT SCIENTIFIQUE/);

    // Ne lève aucune exception pour des usages légitimes
    expect(() =>
      assertNoGenericAiCallsToTokensConversion({
        metricKey: "aiCalls",
        targetUnit: "detections",
      }),
    ).not.toThrow();

    expect(() =>
      assertNoGenericAiCallsToTokensConversion({
        metricKey: "textTokens",
        targetUnit: "tokens",
      }),
    ).not.toThrow();
  });

  it("ne propage jamais automatiquement les coefficients américains à une infrastructure inconnue", () => {
    expect(resolveElectricityFactorForRegion("UNKNOWN")).toBeNull();
    expect(resolveElectricityFactorForRegion(null)).toBeNull();
    expect(resolveElectricityFactorForRegion(undefined)).toBeNull();
    expect(resolveElectricityFactorForRegion("GERMANY")).toBeNull();

    const usResolved = resolveElectricityFactorForRegion("US");
    expect(usResolved).not.toBeNull();
    expect(usResolved?.id).toBe("electricity-us-egrid-2024");
    expect(usResolved?.value).toBe(0.35);

    const frResolved = resolveElectricityFactorForRegion("FR");
    expect(frResolved).not.toBeNull();
    expect(frResolved?.id).toBe("electricity-fr-rte-2024");
    expect(frResolved?.value).toBe(0.0217);
  });

  it("évalue un diagnostic de qualité des données déterministe sans score numérique arbitraire", () => {
    expect(
      evaluateDataQualityDiagnostic({ isMissingOrUnmeasured: true }),
    ).toBe("NOT_CALCULABLE");

    expect(
      evaluateDataQualityDiagnostic({ hasDirectMeasurement: true }),
    ).toBe("MEASURED");

    expect(
      evaluateDataQualityDiagnostic({ hasDocumentedModel: true }),
    ).toBe("DOCUMENTED_MODEL");

    expect(
      evaluateDataQualityDiagnostic({ isScenarioOrRegionalProxy: true }),
    ).toBe("PROXY_SCENARIO");

    expect(
      evaluateDataQualityDiagnostic({}),
    ).toBe("NOT_CALCULABLE");
  });

  it("expose les règles anti-double-comptage canoniques", () => {
    expect(ANTI_DOUBLE_COUNTING_RULES.length).toBe(6);
    const ruleIds = ANTI_DOUBLE_COUNTING_RULES.map((r) => r.id);
    expect(ruleIds).toContain("NO_IT_FACILITY_DOUBLE_COUNT");
    expect(ruleIds).toContain("NO_WATER_DOUBLE_COUNT");
    expect(ruleIds).toContain("NO_ACV_EMBODIED_DOUBLE_COUNT");
    expect(ruleIds).toContain("NO_CROSS_SCOPE_DOUBLE_COUNT");
    expect(ruleIds).toContain("NO_TOKEN_TIME_DOUBLE_COUNT");
    expect(ruleIds).toContain("NO_REVERSE_CO2_TO_KWH");
  });
});

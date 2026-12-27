import { type ExecutionEnvironment } from "./model-catalog";
import { resolveElectricityFactorForRegion, type MultimodalCategory } from "./scientific-registry";
import { evaluateAntiDoubleCountingCompliance, resolveMarketBasedDisclosure, resolvePersonalAiModalityCoverage } from "./personal-ai-estimator-derived";
import { resolveModelContext } from "./personal-ai-model-context";
import { validatePersonalAiInput } from "./personal-ai-estimator.validation";
import { buildPersonalAiMethodologyTrace, resolveNonCalculableModalities, resolveOverallPersonalAiQuality, resolvePersonalAiFormulaTrace } from "./personal-ai-estimator-output";

export { type EnergyScenario, type PersonalAiFootprintInput, type PersonalAiFootprintEstimate } from "./personal-ai-estimator.types";
import type { PersonalAiFootprintInput, PersonalAiFootprintEstimate, ModalityEstimate } from "./personal-ai-estimator.types";

function buildUnmeasuredModality(
  category: MultimodalCategory,
  activityCount: number | null,
  activityUnit: string,
  activeLabel: string,
  emptyLabel: string,
): ModalityEstimate {
  return {
    category, hasSourcedPhysicalMethod: false, activityCount, activityUnit,
    energyKwh: null, operationalKgCo2e: null, indirectWaterLiters: null, partialLcaKgCo2e: null,
    qualityDiagnostic: "NOT_CALCULABLE",
    methodologyNote: activityCount !== null ? activeLabel : emptyLabel,
  };
}

function buildNonTextModalities(input: PersonalAiFootprintInput): {
  imageModality: ModalityEstimate;
  audioModality: ModalityEstimate;
  videoModality: ModalityEstimate;
} {
  const imageCount = typeof input.imageUsage?.imageCount === "number" ? input.imageUsage.imageCount : null;
  const audioMinutes = typeof input.audioUsage?.durationMinutes === "number" ? input.audioUsage.durationMinutes : null;
  const videoSeconds = typeof input.videoUsage?.durationSeconds === "number" ? input.videoUsage.durationSeconds : null;

  return {
    imageModality: buildUnmeasuredModality(
      "image",
      imageCount,
      "images",
      `${imageCount} image(s) déclarée(s). Aucun facteur physique générique sourcé n'est applicable : impact physique NA conformément au protocole.`,
      "Aucune activité image déclarée (NA).",
    ),
    audioModality: buildUnmeasuredModality(
      "audio",
      audioMinutes,
      "minutes",
      `${audioMinutes} minute(s) audio déclarée(s). Facteur physique non calculable (NA).`,
      "Aucune activité audio déclarée (NA).",
    ),
    videoModality: buildUnmeasuredModality(
      "video",
      videoSeconds,
      "seconds",
      `${videoSeconds} seconde(s) vidéo déclarée(s). Facteur physique non calculable (NA).`,
      "Aucune activité vidéo déclarée (NA).",
    ),
  };
}

import { buildScientificTrace } from "./personal-ai-estimator-trace-builder";
import { computeTextImpacts } from "./personal-ai-estimator-text-impacts";
export { computeRegionalPhysicalTotals } from "./personal-ai-estimator-text-impacts";

export function estimatePersonalAiFootprint(
  input: PersonalAiFootprintInput,
  generatedAt = new Date().toISOString(),
): PersonalAiFootprintEstimate {
  input = validatePersonalAiInput(input);

  const scenario = input.energyScenario ?? "central";
  const region = input.region ?? "UNKNOWN";
  if (input.electricityFactorId && !resolveElectricityFactorForRegion(region, input.electricityFactorId)) {
    throw new Error("Le facteur électrique sélectionné ne correspond pas à la région déclarée.");
  }
  const executionEnv: ExecutionEnvironment = input.executionEnvironment ?? "cloud_api";
  const pue = executionEnv === "local_device" ? 1.0 : typeof input.pue === "number" ? input.pue : 1.15;

  const notes: string[] = [
    "Périmètre comptable : utilisation personnelle déclarée d'IA (PERSONAL_AI_USAGE). Strictement isolé des métriques du site CleanMyMap.",
  ];

  const { modelRecord, modelDetails, architectureScenario, availableArchitectureScenario } = resolveModelContext(input, notes);
  const { textModality, totals, comparisonAmounts, textDiagnostic, usedOfficialEcologitsFormula, ecologitsCalculationTrace } =
    computeTextImpacts(input, modelRecord, architectureScenario, pue, region, scenario, executionEnv, notes);
  const { imageModality, audioModality, videoModality } = buildNonTextModalities(input);

  const nonCalculableDeclaredModalities = resolveNonCalculableModalities(input);
  const modalityCoverage = resolvePersonalAiModalityCoverage(totals, nonCalculableDeclaredModalities);

  if (nonCalculableDeclaredModalities.length > 0) {
    notes.push(
      `Couverture partielle : les totaux physiques (physicalTotals) ne couvrent que la modalité texte ; ` +
      `les modalités multimodales déclarées (${nonCalculableDeclaredModalities.join(", ")}) ` +
      "restent non calculables (NA) faute de méthode physique sourcée.",
    );
  }

  const overallQuality = resolveOverallPersonalAiQuality(nonCalculableDeclaredModalities, textDiagnostic);

  const marketBasedDisclosure = resolveMarketBasedDisclosure(input, totals.facilityEnergyKwh, notes);

  const formulaTrace = resolvePersonalAiFormulaTrace(input, executionEnv, usedOfficialEcologitsFormula, totals);

  const methodologyTrace = buildPersonalAiMethodologyTrace(formulaTrace);

  const antiDoubleCountingCompliance = evaluateAntiDoubleCountingCompliance({
    input,
    totals,
    hasTextActivity: (textModality.activityCount ?? 0) > 0,
  });

  const scientificTrace = buildScientificTrace({
    input,
    scenario,
    region,
    executionEnv,
    pue,
    modelRecord,
    architectureScenario,
    availableArchitectureScenario,
    textDiagnostic,
    totals,
    textModality,
    usedOfficialEcologitsFormula,
    ecologitsCalculationTrace,
  });

  return {
    accountingScope: "PERSONAL_AI_USAGE",
    version: "personal-ai-estimator-2026.11-v4",
    generatedAt,
    scenario,
    region,
    pue,
    pueApplied: executionEnv === "cloud_api" && totals.itEnergyKwh !== null && totals.facilityEnergyKwh !== null,
    dataQuality: overallQuality,
    executionEnvironment: executionEnv,
    modelDetails,
    modalities: {
      text: textModality,
      image: imageModality,
      audio: audioModality,
      video: videoModality,
    },
    educationalComparisonAmounts: comparisonAmounts,
    physicalTotals: totals,
    marketBasedDisclosure,
    modalityCoverage,
    antiDoubleCountingCompliance,
    methodologyTrace,
    scientificTrace,
    methodologyNotes: notes,
  };
}

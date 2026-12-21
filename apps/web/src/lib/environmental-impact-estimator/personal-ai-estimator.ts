import { findAiModelSelection, findAiModelArchitectureReference, type AiModelArchitectureScenario, type AiModelRecord, type ExecutionEnvironment } from "./model-catalog";
import {
  computeEcologitsCompatibleImpacts,
  ECOLOGITS_METADATA,
  isEcologitsRequestGranularityQualified,
  type EcologitsImpactsResult,
} from "./ecologits-adapter";
import {
  evaluateDataQualityDiagnostic,
  getScientificFactor,
  resolveElectricityFactorForRegion,
  resolveIndirectWaterFactorForRegion,
  type EnvironmentalDataQualityDiagnostic,
  type MultimodalCategory,
} from "./scientific-registry";
import { roundPhysicalOutput } from "./physical-rounding";
import { resolveEcologitsDeployment } from "./ecologits-model-reference";
import { buildTraceEquations, buildTraceFactors, buildTraceIndicators, resolveTraceMethod, resolveTraceQualification } from "./personal-ai-trace";
import { evaluateAntiDoubleCountingCompliance, resolveMarketBasedDisclosure, resolvePersonalAiModalityCoverage } from "./personal-ai-estimator-derived";
import { resolveModelContext } from "./personal-ai-model-context";
import { validatePersonalAiInput } from "./personal-ai-estimator.validation";
import type { AiEnergyEvidence } from "./ai-cleanwalk-science";
import { calculateQualifiedEnergyImpacts } from "./ai-qualified-energy-impacts";

export { type EnergyScenario, type PersonalAiFootprintInput, type PersonalAiFootprintEstimate } from "./personal-ai-estimator.types";
import type { EnergyScenario, AccountingRegion, PersonalAiFootprintInput, PersonalAiFootprintEstimate, AiFootprintScientificTrace, ModalityEstimate, PersonalAiEducationalComparisonAmounts } from "./personal-ai-estimator.types";

const EMPTY_PHYSICAL_TOTALS: PersonalAiFootprintEstimate["physicalTotals"] = {
  itEnergyKwh: null, facilityEnergyKwh: null, localWallEnergyKwh: null, operationalKgCo2e: null, directWaterLiters: null, indirectWaterLiters: null,
  totalWaterLiters: null, embodiedKgCo2e: null, partialLcaKgCo2e: null, primaryEnergyMj: null, abioticDepletionKgSbEq: null,
};

interface TextImpactsResult {
  textModality: ModalityEstimate;
  totals: PersonalAiFootprintEstimate["physicalTotals"];
  comparisonAmounts: PersonalAiEducationalComparisonAmounts;
  textDiagnostic: EnvironmentalDataQualityDiagnostic;
  usedOfficialEcologitsFormula: boolean;
  ecologitsCalculationTrace?: EcologitsImpactsResult["calculationTrace"];
}

function buildTextImpactsResult(params: {
  activityCount: number | null;
  totals: PersonalAiFootprintEstimate["physicalTotals"];
  textDiagnostic: EnvironmentalDataQualityDiagnostic;
  methodologyNote: string;
  usedOfficialEcologitsFormula?: boolean;
  ecologitsCalculationTrace?: EcologitsImpactsResult["calculationTrace"];
  comparisonAmounts?: PersonalAiEducationalComparisonAmounts;
}): TextImpactsResult {
  const { activityCount, totals, textDiagnostic, methodologyNote } = params;
  return {
    textModality: {
      category: "text", hasSourcedPhysicalMethod: true, activityCount, activityUnit: "tokens",
      energyKwh: totals.facilityEnergyKwh ?? totals.localWallEnergyKwh ?? totals.itEnergyKwh, operationalKgCo2e: totals.operationalKgCo2e,
      indirectWaterLiters: totals.indirectWaterLiters, partialLcaKgCo2e: totals.partialLcaKgCo2e,
      qualityDiagnostic: textDiagnostic, methodologyNote,
    },
    totals,
    comparisonAmounts: params.comparisonAmounts ?? {
      residentialElectricityKwh: totals.facilityEnergyKwh ?? totals.localWallEnergyKwh ?? totals.itEnergyKwh,
      consumptionCarbonKgCo2e: totals.partialLcaKgCo2e,
      waterLiters: totals.totalWaterLiters,
      waterDirectLiters: totals.directWaterLiters,
      waterIndirectLiters: totals.indirectWaterLiters,
    },
    textDiagnostic,
    usedOfficialEcologitsFormula: params.usedOfficialEcologitsFormula ?? false,
    ecologitsCalculationTrace: params.ecologitsCalculationTrace,
  };
}

function buildUnmeasuredTextImpacts(activityCount: number | null, methodologyNote: string): TextImpactsResult {
  return buildTextImpactsResult({
    activityCount,
    totals: { ...EMPTY_PHYSICAL_TOTALS },
    textDiagnostic: evaluateDataQualityDiagnostic({ isMissingOrUnmeasured: true }),
    methodologyNote,
  });
}

export function computeRegionalPhysicalTotals(params: {
  itEnergyKwhRaw: number;
  pue: number;
  region: AccountingRegion;
  datacenterWue: number | null;
  includeCloudPartialLca: boolean;
  recordRegionalWaterGapNote: boolean;
  electricityFactorId?: string;
  notes: string[];
}): { totals: PersonalAiFootprintEstimate["physicalTotals"]; electricityFactorValue: number | null; comparisonAmounts: PersonalAiEducationalComparisonAmounts } {
  const { itEnergyKwhRaw, pue, region, datacenterWue, includeCloudPartialLca, notes } = params;
  const facilityEnergyKwhRaw = itEnergyKwhRaw * pue;
  const electricityFactor = resolveElectricityFactorForRegion(region, params.electricityFactorId);
  const directWaterRaw = typeof datacenterWue === "number" ? itEnergyKwhRaw * datacenterWue : null;
  let operationalCo2eRaw: number | null = null;
  let indirectWaterRaw: number | null = null;
  const waterFactor = resolveIndirectWaterFactorForRegion(region);
  if (waterFactor?.value != null) indirectWaterRaw = facilityEnergyKwhRaw * waterFactor.value;
  else if (params.recordRegionalWaterGapNote) notes.push(`Eau indirecte non calculée pour la région ${region} : aucun facteur hydrique régional compatible.`);
  let partialLcaCo2eRaw: number | null = null;

  if (electricityFactor && electricityFactor.value !== null) {
    operationalCo2eRaw = facilityEnergyKwhRaw * electricityFactor.value;
    if (includeCloudPartialLca) {
      const overheadFraction = getScientificFactor("ai-partial-lca-overhead-v1").value ?? 0.30;
      partialLcaCo2eRaw = operationalCo2eRaw * (1 + overheadFraction);
    }
  }

  return {
    electricityFactorValue: electricityFactor?.value ?? null,
    comparisonAmounts: {
      residentialElectricityKwh: facilityEnergyKwhRaw,
      consumptionCarbonKgCo2e: partialLcaCo2eRaw,
      waterLiters: directWaterRaw !== null && indirectWaterRaw !== null ? directWaterRaw + indirectWaterRaw : null,
      waterDirectLiters: directWaterRaw,
      waterIndirectLiters: indirectWaterRaw,
    },
    totals: {
      itEnergyKwh: roundPhysicalOutput(itEnergyKwhRaw),
      facilityEnergyKwh: roundPhysicalOutput(facilityEnergyKwhRaw),
      operationalKgCo2e: operationalCo2eRaw !== null ? roundPhysicalOutput(operationalCo2eRaw) : null,
      directWaterLiters: directWaterRaw !== null ? roundPhysicalOutput(directWaterRaw) : null,
      indirectWaterLiters: indirectWaterRaw !== null ? roundPhysicalOutput(indirectWaterRaw) : null,
      totalWaterLiters: directWaterRaw !== null && indirectWaterRaw !== null ? roundPhysicalOutput(directWaterRaw + indirectWaterRaw) : null,
      embodiedKgCo2e: null,
      partialLcaKgCo2e: partialLcaCo2eRaw !== null ? roundPhysicalOutput(partialLcaCo2eRaw) : null,
      primaryEnergyMj: null,
      abioticDepletionKgSbEq: null,
    },
  };
}

function computeDirectMeasuredTextImpacts(
  measuredEnergyKwh: number,
  pue: number,
  region: AccountingRegion,
  executionEnv: ExecutionEnvironment,
  datacenterWue: number | null,
  activityCount: number | null,
  electricityFactorId: string | undefined,
  evidence: AiEnergyEvidence,
  notes: string[],
): TextImpactsResult {
  const { totals, comparisonAmounts } = computeRegionalPhysicalTotals({
    itEnergyKwhRaw: measuredEnergyKwh,
    pue,
    region,
    datacenterWue: executionEnv === "cloud_api" ? datacenterWue : null,
    includeCloudPartialLca: executionEnv === "cloud_api",
    recordRegionalWaterGapNote: false,
    electricityFactorId,
    notes,
  });

  return buildTextImpactsResult({
    activityCount,
    totals,
    comparisonAmounts,
    textDiagnostic: evidence === "MEASURED" ? "MEASURED" : evidence === "DECLARED" ? "DECLARED" : "PROXY_SCENARIO",
    methodologyNote: evidence === "MEASURED"
      ? `Consommation électrique directe mesurée aux bornes (${totals.itEnergyKwh} kWh).`
      : evidence === "DECLARED"
        ? `Consommation électrique IT déclarée (${totals.itEnergyKwh} kWh).`
        : `Consommation électrique IT issue d'une hypothèse (${totals.itEnergyKwh} kWh).`,
  });
}

function computeEcologitsModelTextImpacts(
  input: PersonalAiFootprintInput,
  modelRecord: AiModelRecord | undefined,
  architectureScenario: AiModelArchitectureScenario | undefined,
  pue: number,
  region: AccountingRegion,
  scenario: EnergyScenario,
  executionEnv: ExecutionEnvironment,
  textTokens: number,
  outputTokens: number,
  notes: string[],
): TextImpactsResult {
  const textInput = input.textUsage;
  const reference = input.modelId ? findAiModelArchitectureReference(input.modelId) : undefined;
  const identity = modelRecord?.ecologitsReference ?? (reference?.evidence === "ECOLOGITS_REFERENCE" ? reference.ecologitsReference : undefined);
  const deployment = input.measuredDurationSeconds == null && input.tps == null && input.ttftSeconds == null
    ? resolveEcologitsDeployment(identity, input.hosterOperator) : null;
  const ecologitsImpacts = computeEcologitsCompatibleImpacts({
    model: modelRecord,
    customActiveParametersBillion: architectureScenario?.activeParametersBillion,
    customTotalParametersBillion: architectureScenario?.totalParametersBillion,
    architectureQualification: architectureScenario?.evidence === "ECOLOGITS_EXACT" ? undefined : architectureScenario?.evidence,
    inputTokens: textInput?.inputTokens ?? 0,
    outputTokens,
    cachedTokens: textInput?.cachedTokens ?? null,
    reasoningTokensIncluded: textInput?.reasoningTokensIncluded ?? null,
    usageGranularity: textInput?.granularity,
    requestCount: input.requestCount,
    durationSeconds: input.measuredDurationSeconds,
    tps: input.tps ?? deployment?.tps,
    ttft: input.ttftSeconds ?? deployment?.ttft,
    deploymentReference: deployment && ((input.tps == null && deployment.tps != null) || (input.ttftSeconds == null && deployment.ttft != null)) ? deployment : undefined,
    batchSize: input.batchSize,
    pue,
    datacenterWue: input.datacenterWue,
    region,
    electricityFactorId: input.electricityFactorId,
    scenario,
    executionEnvironment: executionEnv,
  });

  notes.push(...ecologitsImpacts.notes, ...ecologitsImpacts.warnings);

  return buildTextImpactsResult({
    activityCount: textTokens,
    totals: {
      itEnergyKwh: ecologitsImpacts.itEnergyKwh,
      facilityEnergyKwh: ecologitsImpacts.facilityEnergyKwh,
      operationalKgCo2e: ecologitsImpacts.operationalGwpKgCo2e,
      directWaterLiters: ecologitsImpacts.directWaterLiters,
      indirectWaterLiters: ecologitsImpacts.indirectWaterLiters,
      totalWaterLiters: ecologitsImpacts.totalWaterLiters,
      embodiedKgCo2e: ecologitsImpacts.embodiedGwpKgCo2e,
      partialLcaKgCo2e: ecologitsImpacts.totalGwpKgCo2e,
      primaryEnergyMj: ecologitsImpacts.embodiedPeMj,
      abioticDepletionKgSbEq: ecologitsImpacts.embodiedAdpeKgSbEq,
    },
    textDiagnostic: ecologitsImpacts.diagnostic,
    methodologyNote: `Architecture ${architectureScenario?.evidence ?? "catalogue"} (${architectureScenario?.activeParametersBillion ?? modelRecord?.architecture.activeParametersBillion}B paramètres actifs / ${architectureScenario?.totalParametersBillion ?? modelRecord?.architecture.totalParametersBillion}B totaux; source ${architectureScenario?.source ?? "catalogue CleanMyMap"}), évaluée sur ${outputTokens} tokens générés selon le DAG officiel EcoLogits ${ECOLOGITS_METADATA.version}.`,
    usedOfficialEcologitsFormula: ecologitsImpacts.isEcologitsCompliant,
    ecologitsCalculationTrace: ecologitsImpacts.calculationTrace,
  });
}

function computeGenericScenarioTextImpacts(
  textTokens: number,
  scenario: EnergyScenario,
  region: AccountingRegion,
  pue: number,
  datacenterWue: number | null,
  electricityFactorId: string | undefined,
  notes: string[],
): TextImpactsResult {
  const factorId =
    scenario === "low"
      ? "ai-inference-energy-scenario-low-v1"
      : scenario === "high"
        ? "ai-inference-energy-scenario-high-v1"
        : "ai-inference-energy-scenario-central-v1";
  const kwhPerMillion = getScientificFactor(factorId).value ?? 0.30;
  const { totals, electricityFactorValue, comparisonAmounts } = computeRegionalPhysicalTotals({
    itEnergyKwhRaw: (textTokens / 1_000_000) * kwhPerMillion,
    pue,
    region,
    datacenterWue,
    includeCloudPartialLca: true,
    recordRegionalWaterGapNote: true,
    electricityFactorId,
    notes,
  });

  if (electricityFactorValue === null) {
    notes.push("Infrastructure électrique inconnue : les coefficients d'émission régionaux ne sont pas appliqués arbitrairement (conformité Invariant 5).");
  }
  const textMethodNote =
    electricityFactorValue !== null
      ? `Calculé via scénario hypothétique ${scenario} (${kwhPerMillion} kWh/M tokens), PUE ${pue}, facteur carbone ${region} (${electricityFactorValue} kgCO₂e/kWh) et ACV partielle +30%.`
      : `Énergie IT/facility calculée (${totals.facilityEnergyKwh} kWh, scénario ${scenario}), mais carbone et eau non calculés : région d'infrastructure '${region}' inconnue ou non sourcée.`;

  return buildTextImpactsResult({
    activityCount: textTokens,
    totals,
    comparisonAmounts,
    textDiagnostic: evaluateDataQualityDiagnostic({ isScenarioOrRegionalProxy: true }),
    methodologyNote: textMethodNote,
  });
}

function computeZeroTokenTextImpacts(
  region: AccountingRegion,
  hasDocumentedModel: boolean,
  datacenterWue: number | null,
  notes: string[],
): TextImpactsResult {
  const hasRegionalFactor = resolveElectricityFactorForRegion(region) !== null;
  const textDiagnostic = !hasRegionalFactor
    ? evaluateDataQualityDiagnostic({ isMissingOrUnmeasured: true })
    : hasDocumentedModel
      ? evaluateDataQualityDiagnostic({ hasDocumentedModel: true })
      : evaluateDataQualityDiagnostic({ isScenarioOrRegionalProxy: true });
  const textOperationalKgCo2e = hasRegionalFactor ? 0 : null;
  const textDirectWaterLiters = typeof datacenterWue === "number" ? 0 : null;
  const textIndirectWaterLiters = resolveIndirectWaterFactorForRegion(region)?.value != null ? 0 : null;
  const textTotalWaterLiters = textDirectWaterLiters !== null && textIndirectWaterLiters !== null ? 0 : null;
  const textPartialLcaKgCo2e = hasRegionalFactor ? 0 : null;
  notes.push("Activité texte déclarée à zéro (0 token, sans mesure électrique directe aux bornes) : le zéro résulte d'une déclaration utilisateur.");

  return buildTextImpactsResult({
    activityCount: 0,
    totals: {
      itEnergyKwh: 0,
      facilityEnergyKwh: 0,
      operationalKgCo2e: textOperationalKgCo2e,
      directWaterLiters: textDirectWaterLiters,
      indirectWaterLiters: textIndirectWaterLiters,
      totalWaterLiters: textTotalWaterLiters,
      embodiedKgCo2e: hasDocumentedModel ? 0 : null,
      partialLcaKgCo2e: textPartialLcaKgCo2e,
      primaryEnergyMj: hasDocumentedModel ? 0 : null,
      abioticDepletionKgSbEq: hasDocumentedModel ? 0 : null,
    },
    textDiagnostic,
    methodologyNote: "Activité texte nulle déclarée (0 token, sans mesure électrique directe aux bornes).",
  });
}

function resolveTextActivityTokens(input: PersonalAiFootprintInput, notes: string[]): number | null {
  const textInput = input.textUsage;
  const textTokens = typeof textInput?.totalTokens === "number"
    ? textInput.totalTokens
    : typeof textInput?.inputTokens === "number" && typeof textInput?.outputTokens === "number"
      ? textInput.inputTokens + textInput.outputTokens
      : null;
  if (typeof textInput?.reasoningTokensIncluded === "number" && textInput.reasoningTokensIncluded > 0) {
    notes.push(`${textInput.reasoningTokensIncluded} tokens de raisonnement inclus dans le volume de génération (aucun surcoût multiplicateur arbitraire).`);
  }
  if (typeof textInput?.cachedTokens === "number" && textInput.cachedTokens > 0) {
    notes.push(typeof textInput.inputTokens === "number"
      ? `${textInput.cachedTokens} tokens d'entrée servis depuis le cache (sous-ensemble de inputTokens, non additionné).`
      : `${textInput.cachedTokens} tokens servis depuis le cache, mais leur ventilation entrée/sortie est inconnue ; non ajoutés au total ni utilisés pour EcoLogits.`);
  }
  return textTokens;
}

function computeTextImpacts(
  input: PersonalAiFootprintInput,
  modelRecord: AiModelRecord | undefined,
  architectureScenario: AiModelArchitectureScenario | undefined,
  pue: number,
  region: AccountingRegion,
  scenario: EnergyScenario,
  executionEnv: ExecutionEnvironment,
  notes: string[],
): TextImpactsResult {
  const textInput = input.textUsage;
  const resolvedInputTokens = textInput?.inputTokens;
  const resolvedOutputTokens = textInput?.outputTokens;
  const textTokens = resolveTextActivityTokens(input, notes);

  if (input.energyMeasurement || input.localPower) {
    if (input.localPower && executionEnv !== "local_device") throw new Error("Une mesure de puissance locale requiert local_device.");
    if (executionEnv === "local_device") notes.push("Énergie locale mesurée ou déclarée : aucune consommation de serveur distant ni empreinte matérielle n'est inférée.");
    const measured = calculateQualifiedEnergyImpacts({ input, region, activityCount: textTokens });
    notes.push(...measured.notes);
    return buildTextImpactsResult({
      activityCount: textTokens,
      totals: measured.totals,
      comparisonAmounts: measured.comparisonAmounts,
      textDiagnostic: measured.diagnostic,
      methodologyNote: measured.methodologyNote,
    });
  }

  if (typeof input.measuredEnergyKwh === "number" && input.measuredEnergyKwh >= 0) {
    if (executionEnv === "local_device") {
      const localBoundaryNote = "Mesure énergétique historique associée à local_device sans frontière physique qualifiée : elle n'est attribuée ni à IT_FULL, ni à FACILITY, ni à LOCAL_WALL ; impacts énergétiques et dérivés laissés à NA (null). Utiliser energyMeasurement avec une frontière explicitement établie.";
      notes.push(localBoundaryNote);
      return buildUnmeasuredTextImpacts(textTokens, localBoundaryNote);
    }
    return computeDirectMeasuredTextImpacts(
      input.measuredEnergyKwh,
      pue,
      region,
      executionEnv,
      input.datacenterWue ?? null,
      textTokens,
      input.electricityFactorId,
      "MEASURED",
      notes,
    );
  }

  if (executionEnv === "local_device") {
    const localNote = "Exécution locale (local_device) sans mesure électrique directe (measuredEnergyKwh) ni profil matériel local sourcé : aucune extrapolation de serveur cloud H100 n'est appliquée et les impacts (énergie, carbone opérationnel et matériel incorporé) restent non calculables (NA / null).";
    notes.push(localNote);
    return buildUnmeasuredTextImpacts(textTokens, localNote);
  }

  if (textTokens === null) {
    return buildUnmeasuredTextImpacts(null, "Aucune donnée de consommation de texte ni mesure électrique fournie.");
  }

  const resolvedArchitecture = architectureScenario ?? (input.architectureResolutionMode !== "GENERIC_FALLBACK" && modelRecord &&
    typeof modelRecord.architecture.activeParametersBillion === "number" &&
    modelRecord.architecture.activeParametersBillion > 0 &&
    typeof modelRecord.architecture.totalParametersBillion === "number" &&
    modelRecord.architecture.totalParametersBillion > 0 ? {
      activeParametersBillion: modelRecord.architecture.activeParametersBillion,
      totalParametersBillion: modelRecord.architecture.totalParametersBillion,
      evidence: "EXTERNAL_DOCUMENTED" as const,
      source: modelRecord.verifiableSources[0] ?? "catalogue historique CleanMyMap",
      notes: [],
    } : undefined);
  const hasDocumentedModel = Boolean(
    resolvedArchitecture &&
      Number.isFinite(resolvedArchitecture.activeParametersBillion) &&
      resolvedArchitecture.activeParametersBillion > 0 &&
      Number.isFinite(resolvedArchitecture.totalParametersBillion) &&
      resolvedArchitecture.totalParametersBillion > 0,
  );

  if (textTokens === 0) {
    return computeZeroTokenTextImpacts(region, hasDocumentedModel, input.datacenterWue ?? null, notes);
  }

  if ((modelRecord && hasDocumentedModel) || resolvedArchitecture) {
    if (
      typeof resolvedOutputTokens === "number" &&
      resolvedOutputTokens > 0 &&
      isEcologitsRequestGranularityQualified({
        usageGranularity: textInput?.granularity,
        requestCount: input.requestCount,
      })
    ) {
      const resolvedInput = { ...input, textUsage: { ...textInput, inputTokens: resolvedInputTokens, outputTokens: resolvedOutputTokens } };
      return computeEcologitsModelTextImpacts(resolvedInput, modelRecord, resolvedArchitecture, pue, region, scenario, executionEnv, textTokens, resolvedOutputTokens, notes);
    }
    if (typeof resolvedOutputTokens === "number" && resolvedOutputTokens > 0) {
      notes.push(`EcoLogits par requête non appliqué : seuls les ${resolvedOutputTokens} tokens générés sont pris comme volume de sortie, mais ils ne sont pas explicitement qualifiés PER_REQUEST pour une seule requête. L'agrégat non ventilé reste un scénario générique hypothétique (PROXY_SCENARIO).`);
    } else {
      notes.push(`Modèle ${modelRecord?.name ?? input.modelId ?? "inconnu"} sélectionné sans nombre de tokens générés explicite (outputTokens absent ou nul) : les tokens d'entrée ou totaux (${textTokens} tokens) ne sont jamais assimilés à des tokens de sortie dans EcoLogits ${ECOLOGITS_METADATA.version}. Bascule sur le scénario énergétique générique hypothétique (${scenario}, PROXY_SCENARIO).`);
    }
  } else if (modelRecord && !hasDocumentedModel) {
    notes.push(`L'architecture du modèle ${modelRecord.name} n'est pas publiée par son éditeur : aucune conformité EcoLogits ${ECOLOGITS_METADATA.version} n'est revendiquée ; bascule sur le scénario énergétique générique hypothétique (${scenario}, PROXY_SCENARIO).`);
  }

  return computeGenericScenarioTextImpacts(textTokens, scenario, region, pue, input.datacenterWue ?? null, input.electricityFactorId, notes);
}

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

function buildArchitectureTrace(
  modelRecord: AiModelRecord | undefined,
  architecture: AiModelArchitectureScenario | undefined,
): AiFootprintScientificTrace["architecture"] {
  return {
    type: modelRecord?.architecture.type ?? null,
    isReasoningModel: modelRecord?.architecture.isReasoningModel ?? null,
    evidence: architecture?.evidence ?? null,
    activeParametersBillion: architecture?.activeParametersBillion ?? null,
    totalParametersBillion: architecture?.totalParametersBillion ?? null,
    source: architecture?.source ?? null,
    sourceUrls: architecture?.sourceUrls ?? [],
    reviewedOn: architecture?.reviewedOn ?? null,
    confidence: architecture?.confidence ?? null,
    notes: architecture?.notes ?? [],
  };
}

function buildTraceUsage(input: PersonalAiFootprintInput, scenario: EnergyScenario, activityCount: number | null): AiFootprintScientificTrace["usage"] {
  const usage = input.textUsage;
  const inputTokens = usage?.inputTokens;
  const cachedTokens = usage?.cachedTokens;
  return {
    totalTokens: usage?.totalTokens ?? activityCount,
    inputTokens: inputTokens ?? null,
    outputTokens: usage?.outputTokens ?? null,
    cachedInputTokens: cachedTokens ?? null,
    uncachedInputTokens: typeof inputTokens === "number" && typeof cachedTokens === "number" ? inputTokens - cachedTokens : null,
    reasoningTokensIncludedInOutput: usage?.reasoningTokensIncluded ?? null,
    granularity: usage?.granularity ?? null,
    requestCount: input.requestCount ?? null,
    energyScenario: scenario,
    aggregation: null,
  };
}

function buildTraceInfrastructure(
  input: PersonalAiFootprintInput,
  executionEnvironment: ExecutionEnvironment,
  region: AccountingRegion,
  pue: number,
  totals: PersonalAiFootprintEstimate["physicalTotals"],
  ecologitsTrace?: EcologitsImpactsResult["calculationTrace"],
): AiFootprintScientificTrace["infrastructure"] {
  return {
    executionEnvironment,
    region,
    pue,
    pueApplied: executionEnvironment === "cloud_api" && totals.itEnergyKwh !== null && totals.facilityEnergyKwh !== null,
    datacenterWueLitersPerKwhIt: input.datacenterWue ?? null,
    measuredEnergyKwh: input.energyMeasurement?.kwh ?? input.measuredEnergyKwh ?? null,
    measurementBoundary: input.energyMeasurement?.boundary ?? null,
    measurementEvidence: input.energyMeasurement?.evidence ?? null,
    localWatts: input.localPower?.watts ?? null,
    localIdleWatts: input.localPower?.idleWatts ?? null,
    localDurationSeconds: input.localPower?.durationSeconds ?? null,
    batchSize: ecologitsTrace?.deployment.batchSize ?? input.batchSize ?? null,
    quantizationBits: ecologitsTrace?.deployment.quantizationBits ?? null,
    gpuMemoryGb: ecologitsTrace?.deployment.gpuMemoryGb ?? null,
    tokensPerSecond: ecologitsTrace?.deployment.tokensPerSecond ?? input.tps ?? null,
    timeToFirstTokenSeconds: ecologitsTrace?.deployment.timeToFirstTokenSeconds ?? input.ttftSeconds ?? null,
    durationSeconds: input.measuredDurationSeconds ?? null,
  };
}

function buildScientificTrace(params: {
  readonly input: PersonalAiFootprintInput;
  readonly scenario: EnergyScenario;
  readonly region: AccountingRegion;
  readonly executionEnv: ExecutionEnvironment;
  readonly pue: number;
  readonly modelRecord?: AiModelRecord;
  readonly architectureScenario?: AiModelArchitectureScenario;
  readonly availableArchitectureScenario?: AiModelArchitectureScenario;
  readonly textDiagnostic: EnvironmentalDataQualityDiagnostic;
  readonly totals: PersonalAiFootprintEstimate["physicalTotals"];
  readonly textModality: ModalityEstimate;
  readonly usedOfficialEcologitsFormula: boolean;
  readonly ecologitsCalculationTrace?: EcologitsImpactsResult["calculationTrace"];
}): AiFootprintScientificTrace {
  const { input, scenario, region, executionEnv, pue, modelRecord, architectureScenario, availableArchitectureScenario, textDiagnostic, totals, textModality, usedOfficialEcologitsFormula, ecologitsCalculationTrace } = params;
  const method = resolveTraceMethod({ textDiagnostic, usedOfficialEcologitsFormula, architectureScenario, totals });
  const qualification = resolveTraceQualification(textDiagnostic);
  const modelSelection = findAiModelSelection(input.modelId);
  const architectureAvailable = architectureScenario ?? availableArchitectureScenario ?? (modelRecord &&
    typeof modelRecord.architecture.activeParametersBillion === "number" &&
    typeof modelRecord.architecture.totalParametersBillion === "number"
    ? {
      activeParametersBillion: modelRecord.architecture.activeParametersBillion,
      totalParametersBillion: modelRecord.architecture.totalParametersBillion,
      evidence: "EXTERNAL_DOCUMENTED" as const,
      source: modelRecord.verifiableSources[0] ?? "catalogue historique CleanMyMap",
      notes: [],
    }
    : undefined);
  const architectureUsed = usedOfficialEcologitsFormula ? architectureAvailable : undefined;
  const appliedFactors = buildTraceFactors({ input, scenario, region, method, activityCount: textModality.activityCount, totals, ecologitsCalculationTrace });
  const indicatorIds = ["itEnergyKwh", "facilityEnergyKwh", "localWallEnergyKwh", "localIncrementalEnergyKwh", "operationalKgCo2e", "embodiedKgCo2e", "partialLcaKgCo2e", "directWaterLiters", "indirectWaterLiters", "totalWaterLiters", "primaryEnergyMj", "abioticDepletionKgSbEq"];
  const equations = buildTraceEquations(method, indicatorIds);
  const scientificTrace: AiFootprintScientificTrace = {
    schemaVersion: "ai-footprint-calculation-trace-v1",
    chain: "AI_ENVIRONMENTAL_FOOTPRINT",
    method,
    qualification,
    estimator: { id: "personal-ai-estimator", version: "personal-ai-estimator-2026.11-v4" },
    physicalEngine: { id: usedOfficialEcologitsFormula ? "ecologits-official-dag" : method === "GENERIC_FALLBACK" ? "cleanmymap-historical-fallback" : "none", packageVersion: usedOfficialEcologitsFormula ? ECOLOGITS_METADATA.version : null, coreVersion: usedOfficialEcologitsFormula ? ECOLOGITS_METADATA.coreVersion : null, sourceCommit: usedOfficialEcologitsFormula ? ECOLOGITS_METADATA.sourceCommit : null },
    model: {
      id: input.modelId ?? null,
      name: modelRecord?.name ?? modelSelection?.name ?? null,
      publisher: modelRecord?.publisher ?? modelSelection?.publisher ?? null,
      version: modelRecord?.version ?? modelSelection?.version ?? null,
    },
    architecture: buildArchitectureTrace(modelRecord, architectureUsed),
    availableArchitecture: architectureAvailable ? { evidence: architectureAvailable.evidence, activeParametersBillion: architectureAvailable.activeParametersBillion, totalParametersBillion: architectureAvailable.totalParametersBillion, source: architectureAvailable.source, sourceUrls: architectureAvailable.sourceUrls ?? [], reviewedOn: architectureAvailable.reviewedOn ?? null, confidence: architectureAvailable.confidence ?? null, notes: architectureAvailable.notes } : null,
    usage: buildTraceUsage(input, scenario, textModality.activityCount),
    infrastructure: buildTraceInfrastructure(input, executionEnv, region, pue, totals, ecologitsCalculationTrace),
    factors: appliedFactors,
    equations,
    indicators: buildTraceIndicators(totals, method, qualification, appliedFactors),
    scenario: { id: scenario, interpretation: "SENSITIVITY_NOT_CONFIDENCE_INTERVAL", alternatives: ["low", "central", "high"] },
    limits: [
      "Cette trace décrit uniquement la chaîne d'empreinte environnementale IA; elle ne contient aucune hypothèse de collecte.",
      "Les valeurs nulles sont indisponibles physiquement, jamais des zéros.",
      ...(usedOfficialEcologitsFormula ? ["Le DAG officiel EcoLogits calcule les impacts physiques de l'inférence; les tokens d'entrée, cache et raisonnement sont consignés comme données de qualification et ne deviennent pas des multiplicateurs non documentés."] : []),
      ...(method === "GENERIC_FALLBACK" ? ["Les facteurs génériques CleanMyMap ne sont pas des paramètres EcoLogits et ne décrivent pas une architecture de modèle."] : []),
      ...(qualification === "PROXY" ? ["Cette sortie est une sensibilité hypothétique et non un intervalle de confiance statistique."] : []),
    ],
  };
  return scientificTrace;
}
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

  const nonCalculableDeclaredModalities: MultimodalCategory[] = [];
  if ((input.imageUsage?.imageCount ?? 0) > 0) nonCalculableDeclaredModalities.push("image");
  if ((input.audioUsage?.durationMinutes ?? 0) > 0 || (input.audioUsage?.requestCount ?? 0) > 0) {
    nonCalculableDeclaredModalities.push("audio");
  }
  if ((input.videoUsage?.durationSeconds ?? 0) > 0 || (input.videoUsage?.generationCount ?? 0) > 0) {
    nonCalculableDeclaredModalities.push("video");
  }

  const modalityCoverage = resolvePersonalAiModalityCoverage(totals, nonCalculableDeclaredModalities);

  if (nonCalculableDeclaredModalities.length > 0) {
    notes.push(`Couverture partielle : les totaux physiques (physicalTotals) ne couvrent que la modalité texte ; les modalités multimodales déclarées (${nonCalculableDeclaredModalities.join(", ")}) restent non calculables (NA) faute de méthode physique sourcée.`);
  }

  const overallQuality: EnvironmentalDataQualityDiagnostic =
    nonCalculableDeclaredModalities.length > 0
      ? "NOT_CALCULABLE"
      : evaluateDataQualityDiagnostic({
          hasDirectMeasurement: textDiagnostic === "MEASURED",
          hasDeclaredInput: textDiagnostic === "DECLARED",
          hasDocumentedModel: textDiagnostic === "DOCUMENTED_MODEL",
          isScenarioOrRegionalProxy: textDiagnostic === "PROXY_SCENARIO",
          isMissingOrUnmeasured: textDiagnostic === "NOT_CALCULABLE",
        });

  const marketBasedDisclosure = resolveMarketBasedDisclosure(input, totals.facilityEnergyKwh, notes);

  let formulaTrace: string;
  if (input.energyMeasurement || input.localPower) {
    formulaTrace = input.localPower
      ? "E_local,murale = P_moyenne × durée ; E_incrémentale = max(0, P_charge − P_idle) × durée"
      : input.energyMeasurement?.boundary === "FACILITY"
        ? "E_site mesurée directement ; aucun PUE supplémentaire"
        : input.energyMeasurement?.boundary === "LOCAL_WALL"
          ? "E_locale,prise = énergie mesurée à la prise ; part incrémentale inconnue sans puissance à vide"
          : "E_site = E_IT mesurée × PUE";
  } else if (typeof input.measuredEnergyKwh === "number" && executionEnv === "local_device") {
    formulaTrace = "NA (mesure locale historique sans frontière énergétique qualifiée)";
  } else if (typeof input.measuredEnergyKwh === "number") {
    formulaTrace = "E_total = E_IT_mesurée × PUE ; GWP = E_total × f_grid";
  } else if (usedOfficialEcologitsFormula) {
    formulaTrace = "E_GPU = N_output × ((alpha × exp(beta × batch) × P_active + gamma) / 1000) × N_GPU ; E_IT = E_server + E_GPU ; E_total = E_IT × PUE ; GWP = E_total × f_grid + Embodied_GWP";
  } else if (totals.itEnergyKwh !== null) {
    formulaTrace = "E_total = (Tokens / 1M) × f_scenario × PUE ; GWP = E_total × f_grid ; LCA = GWP × 1,30";
  } else {
    formulaTrace = "NA (données physiques ou ventilation requises absentes : aucune extrapolation appliquée)";
  }

  const methodologyTrace = {
    formula: formulaTrace,
    sources: [
      `EcoLogits ${ECOLOGITS_METADATA.version} (Data For Good / GenAI Impact — packages/ecologits.js/src/impacts/llm.ts)`,
      "EPA eGRID / EIA 2024",
      "RTE Bilan électrique 2024 (émissions directes de production)",
      "LBNL 2024 United States Data Center Energy Usage Report",
      "CleanMyMap Rapport impact_IA (Annexe B)",
    ],
    date: "2026-05",
    version: "personal-ai-estimator-2026.11-v4",
    limitations: [
      `Les équations EcoLogits ${ECOLOGITS_METADATA.version} exigent des paramètres actifs/totaux publiés et un volume explicite de tokens générés (outputTokens > 0) ; à défaut, l'estimateur bascule sur un scénario générique ou NA sans substituer inputTokens à outputTokens.`,
      "La conformité EcoLogits exige une donnée textuelle explicitement qualifiée PER_REQUEST pour une seule requête ; tout agrégat non ventilé reste PROXY_SCENARIO ou NA.",
      "La mesure historique measuredEnergyKwh avec local_device n'a pas de frontière connue et n'est attribuée ni à l'IT, ni au site d'un datacenter, ni à LOCAL_WALL.",
      "Les frontières énergétiques IT_FULL, FACILITY et LOCAL_WALL sont distinctes; le facteur PUE n'est appliqué qu'à une mesure IT cloud avec une valeur de PUE disponible.",
      "L'eau totale (totalWaterLiters) n'est renseignée que lorsque l'eau directe sur site et l'eau indirecte réseau sont toutes deux calculables.",
      "Les facteurs physiques image, audio et vidéo restent NA faute de méthode sourcée reproductible.",
      "Le facteur électrique US n'est jamais propagé à une région inconnue ou non américaine.",
    ],
  };

  const antiDoubleCountingCompliance = evaluateAntiDoubleCountingCompliance({
    input,
    totals,
    hasTextActivity: (textModality.activityCount ?? 0) > 0,
  });

  const scientificTrace = buildScientificTrace({ input, scenario, region, executionEnv, pue, modelRecord, architectureScenario, availableArchitectureScenario, textDiagnostic, totals, textModality, usedOfficialEcologitsFormula, ecologitsCalculationTrace });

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

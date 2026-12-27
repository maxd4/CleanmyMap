import { evaluateDataQualityDiagnostic, type EnvironmentalDataQualityDiagnostic, type MultimodalCategory } from "./scientific-registry";
import { ECOLOGITS_METADATA } from "./ecologits-adapter";
import type { ExecutionEnvironment } from "./model-catalog";
import type { PersonalAiFootprintInput, PersonalAiFootprintEstimate } from "./personal-ai-estimator.types";

export function resolveNonCalculableModalities(input: PersonalAiFootprintInput): MultimodalCategory[] {
  const modalities: MultimodalCategory[] = [];
  if ((input.imageUsage?.imageCount ?? 0) > 0) modalities.push("image");
  if ((input.audioUsage?.durationMinutes ?? 0) > 0 || (input.audioUsage?.requestCount ?? 0) > 0) modalities.push("audio");
  if ((input.videoUsage?.durationSeconds ?? 0) > 0 || (input.videoUsage?.generationCount ?? 0) > 0) modalities.push("video");
  return modalities;
}

export function resolveOverallPersonalAiQuality(
  nonCalculableModalities: readonly MultimodalCategory[],
  textDiagnostic: EnvironmentalDataQualityDiagnostic,
): EnvironmentalDataQualityDiagnostic {
  if (nonCalculableModalities.length > 0) return "NOT_CALCULABLE";
  return evaluateDataQualityDiagnostic({
    hasDirectMeasurement: textDiagnostic === "MEASURED",
    hasDeclaredInput: textDiagnostic === "DECLARED",
    hasDocumentedModel: textDiagnostic === "DOCUMENTED_MODEL",
    isScenarioOrRegionalProxy: textDiagnostic === "PROXY_SCENARIO",
    isMissingOrUnmeasured: textDiagnostic === "NOT_CALCULABLE",
  });
}

export function resolvePersonalAiFormulaTrace(
  input: PersonalAiFootprintInput,
  executionEnv: ExecutionEnvironment,
  usedOfficialEcologitsFormula: boolean,
  totals: PersonalAiFootprintEstimate["physicalTotals"],
): string {
  if (input.energyMeasurement || input.localPower) {
    if (input.localPower) return "E_local,murale = P_moyenne × durée ; E_incrémentale = max(0, P_charge − P_idle) × durée";
    if (input.energyMeasurement?.boundary === "FACILITY") return "E_site mesurée directement ; aucun PUE supplémentaire";
    if (input.energyMeasurement?.boundary === "LOCAL_WALL") return "E_locale,prise = énergie mesurée à la prise ; part incrémentale inconnue sans puissance à vide";
    return "E_site = E_IT mesurée × PUE";
  }
  if (typeof input.measuredEnergyKwh === "number" && executionEnv === "local_device") {
    return "NA (mesure locale historique sans frontière énergétique qualifiée)";
  }
  if (typeof input.measuredEnergyKwh === "number") return "E_total = E_IT_mesurée × PUE ; GWP = E_total × f_grid";
  if (usedOfficialEcologitsFormula) return "E_GPU = N_output × ((alpha × exp(beta × batch) × P_active + gamma) / 1000) × N_GPU ; E_IT = E_server + E_GPU ; E_total = E_IT × PUE ; GWP = E_total × f_grid + Embodied_GWP";
  if (totals.itEnergyKwh !== null) return "E_total = (Tokens / 1M) × f_scenario × PUE ; GWP = E_total × f_grid ; LCA = GWP × 1,30";
  return "NA (données physiques ou ventilation requises absentes : aucune extrapolation appliquée)";
}

export function buildPersonalAiMethodologyTrace(formula: string) {
  return {
    formula,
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
}

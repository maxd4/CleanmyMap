/** Qualified public training evidence and hypothetical accounting scenarios.
 * This module is deliberately separate from personal footprint calculations.
 */
export type TrainingEnergyBoundary = "gpu_dynamic" | "it_total" | "facility_total" | "peak_capacity_estimate" | "unknown";
export type TrainingProof = {
  readonly recordId: string;
  readonly modelId: string;
  readonly modelVersion: string;
  readonly phase: "pretraining" | "post_training" | "inference";
  readonly energyKwh: number | null;
  readonly boundary: TrainingEnergyBoundary;
  readonly proofStatus: "OBSERVED" | "DERIVED" | "PROXY" | "NA";
  readonly sourceUrl: string;
  readonly publishedOn: string;
  readonly notes: string;
};

export const TRAINING_IMPACT_EVIDENCE: readonly TrainingProof[] = [
  { recordId: "bigscience/bloom:pretraining", modelId: "bigscience/bloom", modelVersion: "176B", phase: "pretraining", energyKwh: 433195, boundary: "gpu_dynamic", proofStatus: "OBSERVED", sourceUrl: "https://www.jmlr.org/papers/v24/23-0069.html", publishedOn: "2023", notes: "Énergie dynamique d'entraînement publiée; 24,7 tCO₂e sur cette frontière. L'estimation élargie 50,5 tCO₂e est une frontière alternative, non additive." },
  { recordId: "meta-llama/llama-3-8b-instruct:pretraining", modelId: "meta-llama/llama-3-8b-instruct", modelVersion: "Llama 3 8B", phase: "pretraining", energyKwh: 910000, boundary: "peak_capacity_estimate", proofStatus: "DERIVED", sourceUrl: "https://raw.githubusercontent.com/meta-llama/llama-models/main/models/llama3/MODEL_CARD.md", publishedOn: "2024", notes: "1,3 M GPU-heures × 700 W; estimation nominale de puissance de pointe, pas une mesure IT instrumentée. 390 tCO₂e déclarées séparément." },
  { recordId: "meta-llama/llama-3.1-8b-instruct:pretraining", modelId: "meta-llama/llama-3.1-8b-instruct", modelVersion: "Llama 3.1 8B", phase: "pretraining", energyKwh: 1022000, boundary: "peak_capacity_estimate", proofStatus: "DERIVED", sourceUrl: "https://raw.githubusercontent.com/meta-llama/llama-models/main/models/llama3_1/MODEL_CARD.md", publishedOn: "2024", notes: "1,46 M GPU-heures × 700 W; estimation nominale. 420 tCO₂e location-based publiées; 0 market-based ne signifie pas énergie nulle." },
  { recordId: "meta-llama/llama-3.2-3b-instruct:pretraining", modelId: "meta-llama/llama-3.2-3b-instruct", modelVersion: "Llama 3.2 3B", phase: "pretraining", energyKwh: null, boundary: "unknown", proofStatus: "NA", sourceUrl: "https://raw.githubusercontent.com/meta-llama/llama-models/main/models/llama3_2/MODEL_CARD.md", publishedOn: "2024", notes: "133 tCO₂e location-based publiées, mais énergie de cette phase non qualifiée ici; la phase QLoRA 0,461 tCO₂e est distincte." },
  { recordId: "meta-llama/llama-3.2-3b-instruct:qlora", modelId: "meta-llama/llama-3.2-3b-instruct", modelVersion: "Llama 3.2 3B QLoRA", phase: "post_training", energyKwh: null, boundary: "unknown", proofStatus: "NA", sourceUrl: "https://raw.githubusercontent.com/meta-llama/llama-models/main/models/llama3_2/MODEL_CARD.md", publishedOn: "2024", notes: "0,461 tCO₂e publiée pour QLoRA; énergie non publiée dans une frontière qualifiée, donc comparaison énergie-énergie NA." },
  { recordId: "google/gemini-apps-text:inference-median-2025-05", modelId: "google/gemini-apps-text", modelVersion: "Gemini Apps médiane, mai 2025", phase: "inference", energyKwh: null, boundary: "unknown", proofStatus: "NA", sourceUrl: "https://arxiv.org/abs/2508.15734", publishedOn: "2025-08", notes: "La source rapporte 0,24 Wh par requête médiane texte dans ce contexte. Ce n'est pas une valeur d'entraînement, ni une valeur applicable à toutes versions Gemini." },
];

export type EnergyInput = { readonly modelId: string; readonly modelVersion: string; readonly kwh: number | null; readonly boundary: TrainingEnergyBoundary; readonly methodologyCompatible?: boolean };
const validPositive = (value: number | null): value is number => value !== null && Number.isFinite(value) && value > 0;

/** Returns null unless both terms are positive and use the exact same boundary. */
export function comparableEnergyRatio(training: EnergyInput, usage: EnergyInput): number | null {
  if (!validPositive(training.kwh) || !validPositive(usage.kwh) || training.modelId !== usage.modelId || training.modelVersion !== usage.modelVersion || training.boundary !== usage.boundary || training.boundary === "unknown") return null;
  if (training.boundary === "peak_capacity_estimate" && (!training.methodologyCompatible || !usage.methodologyCompatible)) return null;
  return training.kwh / usage.kwh;
}

export function allocateTrainingEnergy(trainingKwh: number | null, people: number, days: number, inferencePerPersonDayKwh: number | null) {
  if (!validPositive(trainingKwh) || !validPositive(people) || !validPositive(days)) return null;
  const fleetDailyKwh = inferencePerPersonDayKwh !== null && validPositive(inferencePerPersonDayKwh)
    ? trainingKwh / (people * inferencePerPersonDayKwh) : null;
  return {
    perPersonKwh: trainingKwh / people,
    perPersonDayKwh: trainingKwh / (people * days),
    fleetPaybackDays: fleetDailyKwh,
    personalPaybackDays: inferencePerPersonDayKwh !== null && validPositive(inferencePerPersonDayKwh) ? trainingKwh / inferencePerPersonDayKwh : null,
  };
}

export function amortizationTasks(incrementalDevelopmentKwh: number | null, oldTaskKwh: number | null, newTaskKwh: number | null, comparable: boolean, qualityAcceptable: boolean): number | null {
  if (!comparable || !qualityAcceptable || !validPositive(incrementalDevelopmentKwh) || !validPositive(oldTaskKwh) || newTaskKwh === null || !Number.isFinite(newTaskKwh) || newTaskKwh < 0) return null;
  const savings = oldTaskKwh - newTaskKwh;
  return savings > 0 ? incrementalDevelopmentKwh / savings : null;
}

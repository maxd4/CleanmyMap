import type { ScientificFactorRecord } from "./scientific-registry";

const source = "OpenAI, Inference Water and Energy Use, 9 décembre 2026, tableau 1";
const sourceUrls = ["https://cdn.openai.com/pdf/inference-energy-and-water-use.pdf"];
const hypotheses = [
  "Interaction utilisateur ChatGPT/Codex entière en juillet 2026, corpus texte, image et audio.",
  "Référence comparative; ni mesure personnelle ni facteur par token.",
];

const statistics = [
  ["median", "médiane", 0.33],
  ["mean", "moyenne", 2.9],
  ["p90", "P90", 2.7],
 ] as const;

export const OPENAI_TOTAL_ENERGY_REFERENCE_FACTORS: readonly ScientificFactorRecord[] = statistics.map(([statistic, label, wattHours]) => ({
  id: `openai-inference-total-energy-${statistic}-2026`,
  version: "2026.12-v1",
  label: `OpenAI juillet 2026 : énergie totale ${label} par interaction`,
  source,
  sourceUrls,
  date: "2026-07",
  region: "GLOBAL",
  scope: "ai_query_reference_energy",
  unit: "kWh/query",
  value: wattHours / 1000,
  hypotheses,
  proofStatus: "PROXY",
  isProxy: true,
}));

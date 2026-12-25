import { getScientificFactor } from "@/lib/environmental-impact-estimator/scientific-registry";
import { buildReportProductionObservationSummary } from "@/lib/reports/report-production-observation-reference";

export const REPORT_PRODUCTION_FOOTPRINT_VERSION = "report-production-footprint-v1";

const INFERENCE_ENERGY_FACTOR_IDS = [
  "ai-inference-energy-scenario-low-v1",
  "ai-inference-energy-scenario-central-v1",
  "ai-inference-energy-scenario-high-v1",
] as const;

function inferenceEnergyScenarios() {
  return INFERENCE_ENERGY_FACTOR_IDS.map((id) => {
    const factor = getScientificFactor(id);
    return {
      id: factor.id,
      value: typeof factor.value === "number" ? factor.value : null,
      unit: factor.unit,
      status: factor.proofStatus,
      version: factor.version,
      date: factor.date,
      source: factor.source,
      sourceUrls: [...factor.sourceUrls],
      hypotheses: [...factor.hypotheses],
    };
  });
}
/** Shared source for the export confirmation, AI Markdown projection, and CURRENT docs. */
export function buildReportProductionFootprintReference() {
  const empiricalObservations = buildReportProductionObservationSummary();
  return {
    version: REPORT_PRODUCTION_FOOTPRINT_VERSION,
    empiricalObservations,
    markdownExport: {
      status: "UNAVAILABLE" as const,
      aiModelCalledByCleanMyMap: false,
      greenhouseGas: { value: null, unit: "gCO₂e" },
      water: { value: null, unit: "mL" },
      missing: [
        "Énergie serveur mesurée ou attribuée à la sérialisation de cet export.",
        "Facteur d’émission compatible avec le lieu et la période de production.",
        "Consommation d’eau directe et indirecte attribuable à cet export.",
      ],
    },
    externalPdf: {
      status: "PARTIAL" as const,
      actualProvider: null,
      actualModel: null,
      actualInputTokens: null,
      actualOutputTokens: null,
      referenceVolume: { value: 1_000_000, unit: "tokens textuels" },
      inferenceEnergy: {
        status: "PROXY_SCENARIO" as const,
        scenarios: inferenceEnergyScenarios(),
        interpretation: "Trois scénarios de sensibilité non calibrés, pas une moyenne mesurée, une distribution ni un intervalle de confiance.",
      },
      greenhouseGas: {
        status: "UNAVAILABLE" as const,
        value: null,
        unit: "gCO₂e",
        missing: [
          "Volume réel de tokens du fournisseur et du modèle utilisés.",
          "Région physique et période de l’inférence.",
          "Facteur électrique cohérent avec cette région, période et frontière.",
        ],
      },
      water: {
        status: "UNAVAILABLE" as const,
        value: null,
        unit: "mL",
        missing: [
          "Région physique et énergie de site de l’inférence.",
          "WUE direct du centre concerné.",
          "Facteur hydrique indirect compatible avec l’électricité et la région.",
        ],
      },
      toolsAndCompilation: {
        status: "UNAVAILABLE" as const,
        missing: [
          "Inventaire des appels d’outils, reprises et compilation réellement exécutés.",
          "Preuve de leur inclusion ou exclusion dans les métriques du fournisseur.",
        ],
      },
      total: { status: "PARTIAL" as const, value: null },
    },
    publishedComparator: {
      status: "SOURCE_REPORTED_MEASUREMENT" as const,
      provider: "Google",
      service: "Gemini Apps",
      workload: "Prompt textuel médian, mesure publiée pour mai 2025",
      energy: { value: 0.24, unit: "Wh" },
      greenhouseGas: { value: 0.03, unit: "gCO₂e" },
      water: { value: 0.26, unit: "mL" },
      source: "https://cloud.google.com/blog/products/infrastructure/measuring-the-environmental-impact-of-ai-inference",
      limitation: "Repère propre à Gemini Apps et à son protocole; ne décrit pas l’export Markdown ni le PDF d’un autre fournisseur.",
    },
    accountingRules: [
      "Séparer l’export Markdown sans appel IA de l’inférence d’un éventuel fournisseur externe.",
      "Demander les métriques d’inférence et celles des outils ou de la compilation séparément; ne pas additionner un poste déjà inclus.",
      "Un total avec un ou plusieurs postes indisponibles reste partiel.",
      "Le comparateur Gemini Apps reste propre à ce service et à son workload; ne pas le transférer à un autre fournisseur ou à un PDF sans preuve de comparabilité.",
      "Ne jamais rapprocher cette empreinte de production des impacts des actions de dépollution.",
    ],
  };
}

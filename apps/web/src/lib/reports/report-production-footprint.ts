import { getScientificFactor } from "@/lib/environmental-impact-estimator/scientific-registry";
import {
  buildReportProductionObservationSummary,
  type ReportProductionComponent,
} from "@/lib/reports/report-production-observation-reference";

const REPORT_PRODUCTION_FOOTPRINT_VERSION = "report-production-footprint-v2";

const INFERENCE_ENERGY_FACTOR_IDS = [
  "ai-inference-energy-scenario-low-v1",
  "ai-inference-energy-scenario-central-v1",
  "ai-inference-energy-scenario-high-v1",
] as const;

type ProductionStageStatus = "UNAVAILABLE" | "NOT_PRODUCED_BY_CLEANYMAP_V1" | "PROXY_SCENARIO";

function productionStage(
  id: ReportProductionComponent,
  label: { fr: string; en: string },
  status: ProductionStageStatus,
  missing: string,
) {
  return {
    id,
    label,
    status,
    energy: { value: null, unit: "Wh" },
    greenhouseGas: { value: null, unit: "gCO₂e" },
    waterDirect: { value: null, unit: "mL" },
    waterIndirect: { value: null, unit: "mL" },
    missing: [missing],
  };
}

const PRODUCTION_STAGES = [
  productionStage("data_preparation", { fr: "Préparation des données", en: "Data preparation" }, "UNAVAILABLE", "Énergie attribuable au calcul du rapport et à la projection serveur."),
  productionStage("markdown_generation", { fr: "Génération du Markdown", en: "Markdown generation" }, "UNAVAILABLE", "Énergie serveur mesurée ou attribuée à la sérialisation de cet export."),
  productionStage("map_generation", { fr: "Production des cartes", en: "Map production" }, "NOT_PRODUCED_BY_CLEANYMAP_V1", "Le paquet v1 omet les cartes; aucun rendu de carte n’est attribué."),
  productionStage("image_generation", { fr: "Production des images", en: "Image production" }, "NOT_PRODUCED_BY_CLEANYMAP_V1", "Le paquet v1 omet les photos; toute génération d’image externe reste hors observation."),
  productionStage("csv_generation", { fr: "Génération du CSV", en: "CSV generation" }, "UNAVAILABLE", "Énergie attribuable à la projection agrégée, à la sérialisation et aux octets produits."),
  productionStage("zip_archive", { fr: "Compression du ZIP", en: "ZIP compression" }, "UNAVAILABLE", "Énergie du processus, taille et durée mesurées sur le même paquet."),
  productionStage("storage", { fr: "Stockage", en: "Storage" }, "UNAVAILABLE", "Durée et région de stockage, octets stockés et attribution fournisseur."),
  productionStage("transfer", { fr: "Transfert", en: "Transfer" }, "UNAVAILABLE", "Octets transférés, facteur réseau, région et attribution fournisseur."),
  productionStage("external_inference", { fr: "Inférence IA externe", en: "External AI inference" }, "PROXY_SCENARIO", "Tokens réellement consommés, région physique et mesures ou facteurs compatibles."),
  productionStage("external_tools", { fr: "Outils complémentaires", en: "Complementary tools" }, "UNAVAILABLE", "Outils et appels effectivement exécutés, consommation et inclusion éventuelle dans la métrique fournisseur."),
  productionStage("pdf_compilation", { fr: "Compilation du PDF final", en: "Final PDF compilation" }, "UNAVAILABLE", "Moteur, durée, énergie et empreinte du PDF final réellement compilé."),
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

const FUNCTIONAL_UNIT = {
  name: "one-report-production-run",
  description: "Un rapport, avec sa configuration, son paquet d’entrée et ses sorties conservés pour permettre une comparaison à périmètre égal.",
  comparisonsRequire: ["same input package hash", "same report configuration", "same component boundary", "same evidence class", "same unit"],
} as const;

const FOOTPRINT_CONVERSIONS = {
  energy: { from: "kWh", to: "Wh", multiplier: 1000 },
  carbon: { formula: "energy_kWh × emission_factor_kgCO₂e_per_kWh × 1000", outputUnit: "gCO₂e" },
  waterIndirect: { formula: "energy_kWh × water_factor_L_per_kWh × 1000", outputUnit: "mL" },
  waterVolume: { from: "L", to: "mL", multiplier: 1000 },
} as const;

const PARTIAL_TOTAL = {
  status: "PARTIAL" as const,
  energy: { value: null, unit: "Wh" },
  greenhouseGas: { value: null, unit: "gCO₂e" },
  waterDirect: { value: null, unit: "mL" },
  waterIndirect: { value: null, unit: "mL" },
};

function buildMarkdownExportReference() {
  return {
    status: "UNAVAILABLE" as const,
    aiModelCalledByCleanMyMap: false,
    greenhouseGas: { value: null, unit: "gCO₂e" },
    water: {
      status: "UNAVAILABLE" as const,
      direct: { value: null, unit: "mL" },
      indirect: { value: null, unit: "mL" },
      total: { value: null, unit: "mL" },
    },
    missing: [
      "Énergie serveur mesurée ou attribuée à la sérialisation de cet export.",
      "Facteur d’émission compatible avec le lieu et la période de production.",
      "Consommation d’eau directe et indirecte attribuable à cet export.",
    ],
  };
}

function buildExternalPdfReference() {
  return {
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
      direct: { value: null, unit: "mL" },
      indirect: { value: null, unit: "mL" },
      total: { value: null, unit: "mL" },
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
  };
}

const PUBLISHED_COMPARATOR = {
  status: "SOURCE_REPORTED_MEASUREMENT" as const,
  evidenceClass: "PROVIDER_DECLARATION" as const,
  provider: "Google",
  service: "Gemini Apps",
  workload: "Prompt textuel médian, mesure publiée pour mai 2025",
  energy: { value: 0.24, unit: "Wh" },
  greenhouseGas: { value: 0.03, unit: "gCO₂e" },
  water: { value: 0.26, unit: "mL" },
  source: "https://cloud.google.com/blog/products/infrastructure/measuring-the-environmental-impact-of-ai-inference",
  limitation: "Repère propre à Gemini Apps et à son protocole; ne décrit pas l’export Markdown ni le PDF d’un autre fournisseur.",
} as const;

const ACCOUNTING_RULES = [
  "Séparer l’export Markdown sans appel IA de l’inférence d’un éventuel fournisseur externe.",
  "Demander les métriques d’inférence et celles des outils ou de la compilation séparément; ne pas additionner un poste déjà inclus.",
  "Un total avec un ou plusieurs postes indisponibles reste partiel.",
  "L’eau directe consommée et l’eau indirecte liée à l’électricité restent séparées; un total n’est calculé que si les deux contributions pertinentes sont quantifiées sans recouvrement.",
  "Les estimations conventionnelles, déclarations fournisseur et estimations d’IA restent des classes distinctes des mesures instrumentées.",
  "Le comparateur Gemini Apps reste propre à ce service et à son workload; ne pas le transférer à un autre fournisseur ou à un PDF sans preuve de comparabilité.",
  "Ne jamais rapprocher cette empreinte de production des impacts des actions de dépollution.",
] as const;

/** Shared source for the export confirmation, AI Markdown projection, and CURRENT docs. */
export function buildReportProductionFootprintReference() {
  return {
    version: REPORT_PRODUCTION_FOOTPRINT_VERSION,
    empiricalObservations: buildReportProductionObservationSummary(),
    functionalUnit: FUNCTIONAL_UNIT,
    conversions: FOOTPRINT_CONVERSIONS,
    total: PARTIAL_TOTAL,
    productionStages: PRODUCTION_STAGES,
    markdownExport: buildMarkdownExportReference(),
    externalPdf: buildExternalPdfReference(),
    publishedComparator: PUBLISHED_COMPARATOR,
    accountingRules: ACCOUNTING_RULES,
  };
}

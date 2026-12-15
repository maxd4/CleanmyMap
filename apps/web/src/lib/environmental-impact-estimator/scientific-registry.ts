/**
 * Registre canonique des facteurs environnementaux et contrats scientifiques.
 *
 * Partagé entre l'estimateur environnemental existant (CleanMyMap site & projet)
 * et « Mon empreinte IA » (utilisation personnelle déclarée & scénarios).
 *
 * INVARIANTS MAJEURS :
 * 1. Périmètres comptables étanches : Ne jamais fusionner fonctionnement CleanMyMap,
 *    développement projet, utilisation personnelle déclarée et scénarios.
 * 2. Unidirectionnalité physique : kWh × facteur -> CO2e / eau. Jamais de division inverse.
 * 3. Ne jamais convertir le proxy générique aiCalls en facteur par token.
 * 4. Ne jamais appliquer automatiquement les coefficients américains à une infrastructure inconnue.
 * 5. Seules les catégories disposant de méthodes sourcées produisent des estimations physiques.
 * 6. Diagnostic déterministe de qualité des données : aucun score de confiance numérique arbitraire.
 * 7. Absence totale de double comptage (IT vs PUE, eau directe/indirecte, carbone/ACV).
 */
import { OPENAI_TOTAL_ENERGY_REFERENCE_FACTORS } from "./openai-total-energy-reference-factors";

type ScientificProofStatus =
  | "OBSERVED"
  | "DERIVED"
  | "DECLARED"
  | "ASSUMPTION"
  | "PROXY"
  | "NA";

/** Qualitative confidence only; this is not a probability or a numerical correction. */
export type ScientificConfidenceLevel = "HIGH" | "MEDIUM" | "LOW";

export type AiModelAttentionArchitecture = "MHA" | "GQA" | "MQA" | "MLA" | "SLIDING_WINDOW" | "LOCAL_GLOBAL_HYBRID" | "SPARSE" | "COMPRESSED" | "LINEAR" | "UNKNOWN";
/** Versioned public configuration evidence; only supported global forms enter hybrid cache equations. */
export type AiModelDocumentedConfiguration = Readonly<{
  attention: AiModelAttentionArchitecture;
  layers: number | null;
  modelDimension: number | null;
  /** Derived query projection width; not necessarily equal to transformer hidden width. */
  queryProjectionDimension?: number | null;
  queryHeads: number | null;
  kvHeads: number | null;
  headDimension: number | null;
  kvCacheDimension: number | null;
  contextLengthTokens: number | null; maxInputTokens?: number | null; maxOutputTokens?: number | null;
  weightPrecisionBits: number | null;
  kvPrecisionBits: number | null;
  expertCount: number | null;
  activeExperts: number | null;
  layerPattern?: readonly string[];
  sourceVersion: string;
  reviewedOn: string;
  confidence: ScientificConfidenceLevel;
  limitations: readonly string[];
}>;

export type AiAcceleratorProfile = Readonly<{
  id: string;
  name: string;
  version: string;
  reviewedOn: string;
  memoryBytesPerAccelerator: number | null;
  memoryKind: "HBM" | "HBM_PLUS_HOST_MEMORY";
  memoryUnit: "decimal_GB" | "binary_GiB";
  source: string;
  confidence: ScientificConfidenceLevel;
  domain: string;
  limitations: readonly string[];
}>;

/** Physical capacity only: profiles never provide or transfer energy coefficients. */
export const AI_ACCELERATOR_PROFILES: readonly AiAcceleratorProfile[] = [
  { id: "nvidia-a100-40gb", name: "NVIDIA A100 40 GB", version: "A100 40GB PCIe/SXM", reviewedOn: "2026-12-13", memoryBytesPerAccelerator: 40_000_000_000, memoryKind: "HBM", memoryUnit: "decimal_GB", source: "https://www.nvidia.com/en-us/data-center/a100/", confidence: "HIGH", domain: "Physical GPU memory capacity", limitations: ["40 GB is physical memory; usable capacity is lower after runtime allocations.", "A model-fit check also needs device count, weight precision, KV precision, batch and context."] },
  { id: "nvidia-a100-80gb", name: "NVIDIA A100 80 GB", version: "A100 80GB PCIe/SXM", reviewedOn: "2026-12-13", memoryBytesPerAccelerator: 80_000_000_000, memoryKind: "HBM", memoryUnit: "decimal_GB", source: "https://www.nvidia.com/en-us/data-center/a100/", confidence: "HIGH", domain: "Physical GPU memory capacity", limitations: ["40 GB is a separate SKU and is not interchangeable.", "Physical memory is not all available to model weights or KV cache."] },
  { id: "nvidia-h100-80gb", name: "NVIDIA H100 80 GB", version: "H100 SXM 80GB", reviewedOn: "2026-12-13", memoryBytesPerAccelerator: 80_000_000_000, memoryKind: "HBM", memoryUnit: "decimal_GB", source: "https://docs.nvidia.com/reference-architectures/hgx-ai-factory-h100-h200-b200/components", confidence: "HIGH", domain: "Physical GPU memory capacity", limitations: ["SXM profile; other H100 form factors are separate SKUs.", "Does not establish a deployed server, GPU count or available memory."] },
  { id: "nvidia-h200-141gb", name: "NVIDIA H200 141 GB", version: "H200 SXM/NVL 141GB", reviewedOn: "2026-12-13", memoryBytesPerAccelerator: 141_000_000_000, memoryKind: "HBM", memoryUnit: "decimal_GB", source: "https://www.nvidia.com/en-us/data-center/h200/", confidence: "HIGH", domain: "Physical GPU memory capacity", limitations: ["SXM and NVL are separate form factors; 141 GB is device memory in either listed variant.", "Not an energy coefficient and not interchangeable with H100/Hopper coefficients."] },
  { id: "nvidia-gh200-96gb-hbm", name: "NVIDIA GH200 96 GB HBM", version: "GH200 Grace Hopper Superchip", reviewedOn: "2026-12-13", memoryBytesPerAccelerator: 96_000_000_000, memoryKind: "HBM_PLUS_HOST_MEMORY", memoryUnit: "decimal_GB", source: "https://www.nvidia.com/en-us/data-center/grace-hopper-superchip/", confidence: "HIGH", domain: "HBM plus unified CPU-memory system", limitations: ["HBM capacity is 96 GB; up to 480 GB LPDDR is distinct host memory and is not added as GPU HBM.", "The Vartziotis GH200 energy reference sizing remains unchanged; this profile only qualifies capacity metadata."] },
  { id: "nvidia-b200-180gb", name: "NVIDIA B200 180 GB", version: "B200 SXM", reviewedOn: "2026-12-13", memoryBytesPerAccelerator: 180_000_000_000, memoryKind: "HBM", memoryUnit: "decimal_GB", source: "https://docs.nvidia.com/reference-architectures/hgx-ai-factory-h100-h200-b200/components", confidence: "HIGH", domain: "Physical GPU memory capacity", limitations: ["HGX B200 SXM variant; do not generalize to every Blackwell SKU.", "Blackwell has no inherited Hopper energy coefficients in CleanMyMap."] },
  { id: "google-tpu-v5p-95gib", name: "Google TPU v5p 95 GiB", version: "TPU v5p", reviewedOn: "2026-12-13", memoryBytesPerAccelerator: 95 * 1024 ** 3, memoryKind: "HBM", memoryUnit: "binary_GiB", source: "https://docs.cloud.google.com/compute/docs/tpus/tpu-machines", confidence: "HIGH", domain: "HBM capacity per TPU chip", limitations: ["Capacity is per chip; pod and VM sizes specify multiple chips.", "TPU is not treated as an NVIDIA GPU for the GH200 energy equations."] },
  { id: "google-tpu-v6e-32gb", name: "Google TPU v6e 32 GB", version: "TPU v6e (Trillium)", reviewedOn: "2026-12-13", memoryBytesPerAccelerator: 32_000_000_000, memoryKind: "HBM", memoryUnit: "decimal_GB", source: "https://docs.cloud.google.com/tpu/docs/v6e", confidence: "HIGH", domain: "Physical HBM capacity per TPU chip", limitations: ["Usable HBM is documented as 31.25 GiB per chip; physical 32 GB is not wholly available.", "TPU is not treated as an NVIDIA GPU for the GH200 energy equations."] },
] as const;

export function findAiAcceleratorProfile(accelerator: string | null | undefined): AiAcceleratorProfile | undefined {
  if (!accelerator) return undefined;
  const normalized = accelerator.trim().toLowerCase().replaceAll(/[^a-z0-9]+/g, "");
  return AI_ACCELERATOR_PROFILES.find((profile) => profile.id.toLowerCase().replaceAll(/[^a-z0-9]+/g, "") === normalized
    || profile.name.toLowerCase().replaceAll(/[^a-z0-9]+/g, "").includes(normalized));
}

export type AccountingScopeType =
  | "CLEANMYMAP_PRODUCTION"
  | "CLEANMYMAP_DEVELOPMENT"
  | "PERSONAL_AI_USAGE"
  | "HYPOTHETICAL_SCENARIO"
  | "NOT_CALCULABLE";

export type ScientificFactorRegion = "US" | "FR" | "GLOBAL" | "UNKNOWN";

export type ScientificFactorScope =
  | "operational_scope_2"
  | "indirect_water"
  | "ai_query_reference_water"
  | "ai_query_reference_energy"
  | "ai_inference_energy"
  | "embodied_carbon_overhead"
  | "pedagogical_equivalence"
  | "multimodal_image"
  | "multimodal_audio"
  | "multimodal_video"
  | "collection_recycling"
  | "waste_treatment";

type ScientificPhysicalUnit =
  | "kgCO2e/kWh"
  | "L/kWh"
  | "L/query"
  | "kWh/query"
  | "kWh/million_tokens"
  | "kWh/image"
  | "kWh/minute"
  | "kWh/second"
  | "kgCO2e/100km"
  | "kgCO2e/kg_MPR"
  | "kgCO2e/kg"
  | "kgCO2e/butt"
  | "kWh_fossil/kg_MPR"
  | "kWh_total/kg_MPR"
  | "fraction";

export type MultimodalCategory = "text" | "image" | "audio" | "video";

export type EnvironmentalDataQualityDiagnostic =
  | "MEASURED"
  | "DECLARED"
  | "DOCUMENTED_MODEL"
  | "PROXY_SCENARIO"
  | "NOT_CALCULABLE";

export type ScientificFactorRecord = {
  readonly id: string;
  readonly version: string;
  readonly label: string;
  readonly source: string;
  readonly sourceUrls: readonly string[];
  readonly date: string;
  readonly region: ScientificFactorRegion;
  readonly scope: ScientificFactorScope;
  readonly unit: ScientificPhysicalUnit;
  readonly value: number | null;
  readonly hypotheses: readonly string[];
  readonly proofStatus: ScientificProofStatus;
  readonly isProxy: boolean;
};

export const ANTI_DOUBLE_COUNTING_RULES = [
  {
    id: "NO_IT_FACILITY_DOUBLE_COUNT",
    title: "Énergie IT vs Énergie totale Data Center (PUE)",
    rule: "L'énergie totale d'un centre de données inclut déjà l'énergie IT multipliée par le PUE (E_total = E_IT × PUE). Ne jamais additionner E_total et E_IT pour une même charge.",
  },
  {
    id: "NO_WATER_DOUBLE_COUNT",
    title: "Eau directe vs Eau indirecte",
    rule: "L'eau indirecte liée à la production d'électricité (kWh × f_W) ne s'ajoute à l'eau directe sur site que si cette dernière n'intègre pas déjà le cycle amont de la centrale électrique.",
  },
  {
    id: "NO_ACV_EMBODIED_DOUBLE_COUNT",
    title: "Carbone opérationnel vs Carbone incorporé",
    rule: "La majoration de sensibilité ACV partielle (+30%) s'applique au carbone opérationnel sans imputer à nouveau la fabrication des mêmes serveurs ou GPU dans un autre poste matériel.",
  },
  {
    id: "NO_CROSS_SCOPE_DOUBLE_COUNT",
    title: "Séparation hermétique des périmètres comptables",
    rule: "Les opérations du site CleanMyMap (CLEANMYMAP_PRODUCTION), son développement assisté par IA (CLEANMYMAP_DEVELOPMENT) et les usages personnels des utilisateurs (PERSONAL_AI_USAGE) sont des périmètres strictement indépendants. Aucun chevauchement ni double comptage n'est permis entre eux.",
  },
  {
    id: "NO_TOKEN_TIME_DOUBLE_COUNT",
    title: "Tokens vs Temps actif",
    rule: "Pour une même session ou activité IA, ne jamais sommer une estimation calculée sur les tokens et une estimation calculée sur la durée de conversation/session.",
  },
  {
    id: "NO_REVERSE_CO2_TO_KWH",
    title: "Unidirectionnalité physique de la conversion électrique",
    rule: "La conversion électrique ne s'effectue que dans le sens physique kWh réel × f_C = kgCO2e. Il est strictement interdit de diviser un CO2e proxy par un facteur d'émission pour fabriquer un prétendu 'kWh électrique mesuré'.",
  },
] as const;

export const SCIENTIFIC_FACTOR_REGISTRY: readonly ScientificFactorRecord[] = [
  {"id": "ademe-omr-incineration-impacts-reference", "version": "2026.12-v1", "label": "Collecte et traitement OMR par incinération", "source": "ADEME, facteur repris dans le rapport Banque de France 2024", "sourceUrls": ["https://www.banque-france.fr/system/files/2025-06/BDF-ACPR_Rapport-durabilite-2024_Complement-RSE.pdf#page=9", "https://prod-basecarbonesolo.ademe-dri.fr/documentation/UPLOAD_DOC_FR/ordures-menageres_2.htm"], "date": "2025", "region": "FR", "scope": "waste_treatment", "unit": "kgCO2e/kg", "value": 0.374, "hypotheses": ["Moyenne OMR France continentale; composition MODECOM 2017 et parc historique.", "Collecte/transfert et traitement inclus; émissions induites, pas un crédit.", "Utilisé en proxy pour la masse résiduelle additionnelle; non spécifique aux déchets de rue."], "proofStatus": "PROXY", "isProxy": true},
  {"id": "ademe-omr-landfill-impacts-reference", "version": "2026.12-v1", "label": "Collecte et traitement OMR par stockage", "source": "ADEME, facteur repris dans le rapport Banque de France 2024", "sourceUrls": ["https://www.banque-france.fr/system/files/2025-06/BDF-ACPR_Rapport-durabilite-2024_Complement-RSE.pdf#page=9", "https://prod-basecarbonesolo.ademe-dri.fr/documentation/UPLOAD_DOC_FR/ordures-menageres_2.htm"], "date": "2025", "region": "FR", "scope": "waste_treatment", "unit": "kgCO2e/kg", "value": 0.412, "hypotheses": ["Moyenne OMR France continentale; composition historique.", "Collecte/transfert et traitement inclus; émissions induites, pas un crédit.", "Utilisé en proxy pour la masse résiduelle additionnelle; non spécifique aux déchets de rue."], "proofStatus": "PROXY", "isProxy": true},
  {
    id: "oecd-plastic-incineration-direct-2022",
    version: "2022.1",
    label: "Incinération des plastiques, émissions directes OCDE",
    source: "OCDE, Global Plastics Outlook 2022, figure A A.6",
    sourceUrls: ["https://www.oecd.org/content/dam/oecd/en/publications/reports/2022/02/global-plastics-outlook_a653d1c9/de747aef-en.pdf#page=187"],
    date: "2022", region: "GLOBAL", scope: "waste_treatment", unit: "kgCO2e/kg", value: 2.3,
    hypotheses: ["Sensibilité exploratoire, émissions directes industrielles mondiales du traitement des plastiques.",
      "Frontière différente du proxy OMR français. Remplace ce proxy sur les mêmes refus plastiques incinérés. Aucun crédit énergétique."],
    proofStatus: "PROXY", isProxy: true,
  },
  {"id": "ademe-historical-heat-substitution-reference", "version": "2026.12-v1", "label": "Substitution de chaleur, repère historique", "source": "Documentation historique ADEME Base Carbone", "sourceUrls": ["https://prod-basecarbonesolo.ademe-dri.fr/documentation/UPLOAD_DOC_FR/repartition_par_filiere_2.htm"], "date": "historique non daté", "region": "FR", "scope": "waste_treatment", "unit": "kgCO2e/kWh", "value": 0.279, "hypotheses": ["Sensibilité illustrative exclusivement; ne décrit pas la chaleur marginale actuelle.", "Ne pas utiliser comme crédit automatique ou comme facteur régional de l’IA."], "proofStatus": "PROXY", "isProxy": true},
  {"id": "ademe-historical-electricity-substitution-reference", "version": "2026.12-v1", "label": "Substitution électrique, repère historique", "source": "Documentation historique ADEME Base Carbone", "sourceUrls": ["https://prod-basecarbonesolo.ademe-dri.fr/documentation/UPLOAD_DOC_FR/repartition_par_filiere_2.htm"], "date": "historique non daté", "region": "FR", "scope": "waste_treatment", "unit": "kgCO2e/kWh", "value": 0.084, "hypotheses": ["Sensibilité illustrative exclusivement; ne décrit pas l’électricité marginale actuelle.", "Ne pas utiliser comme crédit automatique ou comme facteur régional de l’IA."], "proofStatus": "PROXY", "isProxy": true},
  ...([
    ["direct", "median", "GLOBAL", "ai_query_reference_water", 0.002],
    ["direct", "mean", "GLOBAL", "ai_query_reference_water", 0.97],
    ["direct", "p90", "GLOBAL", "ai_query_reference_water", 1],
    ["indirect", "median", "US", "ai_query_reference_water", 0.91],
    ["indirect", "mean", "US", "ai_query_reference_water", 11],
    ["indirect", "p90", "US", "ai_query_reference_water", 11],
    ["indirect-no-hydro", "median", "US", "ai_query_reference_water", 0.55],
    ["indirect-no-hydro", "mean", "US", "ai_query_reference_water", 5.7],
    ["indirect-no-hydro", "p90", "US", "ai_query_reference_water", 4.9],
  ] as const).map(([component, statistic, region, scope, milliliters]): ScientificFactorRecord => ({
    id: `openai-inference-water-${component}-${statistic}-2026`,
    version: "2026.12-v1",
    label: `OpenAI juillet 2026 : eau ${component}, ${statistic}`,
    source: "OpenAI, Inference Water and Energy Use, 9 décembre 2026, tableau 1",
    sourceUrls: ["https://cdn.openai.com/pdf/inference-energy-and-water-use.pdf"],
    date: "2026-07",
    region,
    scope,
    unit: "L/query",
    value: milliliters / 1000,
    hypotheses: [
      "Requête utilisateur ChatGPT/Codex entière, pas un appel API ni un token; données de juillet 2026.",
      "Statistiques marginales distinctes; ne pas sommer les médianes ni les percentiles.",
      "Scénario de référence non attribuable à un autre fournisseur; aucune borne physique garantie.",
      component === "indirect-no-hydro" ? "Variante sans allocation de l'évaporation hydroélectrique, sites américains." : "Périmètre opérationnel d'inférence, hors entraînement et fabrication.",
    ],
    proofStatus: "PROXY",
    isProxy: true,
  })),
  ...OPENAI_TOTAL_ENERGY_REFERENCE_FACTORS,
  {
    id: "openai-inference-it-energy-mean-2026",
    version: "2026.12-v1",
    label: "OpenAI juillet 2026 : énergie IT moyenne par interaction",
    source: "OpenAI, Inference Water and Energy Use, 9 décembre 2026, section 4",
    sourceUrls: ["https://cdn.openai.com/pdf/inference-energy-and-water-use.pdf"],
    date: "2026-07",
    region: "GLOBAL",
    scope: "ai_query_reference_energy",
    unit: "kWh/query",
    value: 2.5 / 1000,
    hypotheses: ["Moyenne IT arrondie sur le même échantillon global; distincte de l'énergie totale du site.", "Aucun facteur par token ni mesure personnelle."],
    proofStatus: "PROXY",
    isProxy: true,
  },
  {
    id: "electricity-us-egrid-2024",
    version: "2024.1",
    label: "Électricité — Mix moyen États-Unis (EPA eGRID / EIA)",
    source: "EPA eGRID / EIA",
    sourceUrls: [
      "https://www.epa.gov/egrid",
      "https://www.eia.gov/tools/faqs/faq.php?id=74&t=11",
    ],
    date: "2024",
    region: "US",
    scope: "operational_scope_2",
    unit: "kgCO2e/kWh",
    value: 0.35,
    hypotheses: [
      "Proxy représentatif pour serveurs situés aux États-Unis lorsque le mix horaire ou local n'est pas mesuré.",
      "Ne doit jamais être appliqué automatiquement à une infrastructure de localisation inconnue ou non américaine.",
    ],
    proofStatus: "PROXY",
    isProxy: true,
  },
  {
    id: "electricity-fr-rte-2024",
    version: "2024.1",
    label: "Électricité — Intensité moyenne directe de production réseau France (RTE)",
    source: "RTE — Bilan électrique 2024 (émissions directes de production)",
    sourceUrls: [
      "https://analysesetdonnees.rte-france.com/bilan-electrique-2024/emissions",
    ],
    date: "2024",
    region: "FR",
    scope: "operational_scope_2",
    unit: "kgCO2e/kWh",
    value: 0.0217,
    hypotheses: [
      "21,7 gCO₂e/kWh correspond à l'intensité moyenne des émissions directes de la production électrique en France (distincte de 30,2 gCO₂e/kWh en analyse de cycle de vie).",
      "Ne constitue pas une mesure directe de l'électricité consommée par un data center donné : utilisé comme proxy régional d'analyse de sensibilité pour des infrastructures situées en France.",
    ],
    proofStatus: "PROXY",
    isProxy: true,
  },
  {
    id: "electricity-fr-rte-consumption-2025",
    version: "2025.1",
    label: "Électricité — Émissions directes de consommation France (RTE)",
    source: "RTE — Bilan électrique 2025, émissions liées à la consommation",
    sourceUrls: ["https://analysesetdonnees.rte-france.com/bilan-electrique-2025/emissions"],
    date: "2025",
    region: "FR",
    scope: "operational_scope_2",
    unit: "kgCO2e/kWh",
    value: 0.02,
    hypotheses: [
      "Scénario régional opt-in pour la consommation électrique France 2025 (20,0 gCO₂e/kWh).",
      "Ne prouve pas la localisation physique de l'inférence d'un fournisseur.",
      "Ne remplace pas le facteur historique 2024 utilisé par défaut.",
    ],
    proofStatus: "PROXY",
    isProxy: true,
  },
  {
    id: "ademe-bnr-plastic-incorporation-2021",
    version: "2021.1",
    label: "Substitution carbone — MPR plastique incorporée (ADEME BNR)",
    source: "ADEME Base nationale des ressources — plastiques",
    sourceUrls: ["https://economie-circulaire.ademe.fr/bnr/plastiques"],
    date: "2021",
    region: "FR",
    scope: "collection_recycling",
    unit: "kgCO2e/kg_MPR",
    value: 2.702,
    hypotheses: ["Facteur applicable à la matière recyclée effectivement réincorporée, pas à la masse collectée."],
    proofStatus: "PROXY",
    isProxy: true,
  },
  {
    id: "ademe-bnr-aluminium-incorporation-2021",
    version: "2021.1",
    label: "Substitution carbone — MPR aluminium incorporée (ADEME BNR)",
    source: "ADEME Base nationale des ressources — aluminium",
    sourceUrls: ["https://economie-circulaire.ademe.fr/bnr/aluminium"],
    date: "2021",
    region: "FR",
    scope: "collection_recycling",
    unit: "kgCO2e/kg_MPR",
    value: 6.407,
    hypotheses: ["Facteur applicable à la matière recyclée effectivement réincorporée, pas à la masse collectée."],
    proofStatus: "PROXY",
    isProxy: true,
  },
  {
    id: "ademe-bnr-glass-incorporation-2021",
    version: "2021.1",
    label: "Substitution carbone — MPR verre incorporée (ADEME BNR)",
    source: "ADEME Base nationale des ressources — verre",
    sourceUrls: ["https://economie-circulaire.ademe.fr/bnr/verre"],
    date: "2021",
    region: "FR",
    scope: "collection_recycling",
    unit: "kgCO2e/kg_MPR",
    value: 1.948,
    hypotheses: ["1 948 kgCO₂e par tonne de MPR verre incorporée ; pas par kg simplement ramassé."],
    proofStatus: "PROXY",
    isProxy: true,
  },
  {
    id: "ademe-bnr-glass-incorporation-2021-exploratory",
    version: "2021.2-exploratory",
    label: "BNR 2021 : verre moyen, candidat issu des résultats détaillés",
    source: "ADEME Bilan national du recyclage 2012-2021, section 9.4.2 p. 86",
    sourceUrls: ["https://www.ademe.fr/wp-content/uploads/2024/12/Bilan-national-du-recyclage-2012-2021.pdf#page=86"],
    date: "2021",
    region: "FR",
    scope: "collection_recycling",
    unit: "kgCO2e/kg_MPR",
    value: 0.948,
    hypotheses: [
      "Candidat exploratoire contesté : le tableau de bord p. 77 indique 1 948 kg/t, les résultats p. 86 indiquent 948 kg/t.",
      "2 410 ktCO2e / 2 540 kt de calcin et la moyenne pondérée de 928 et 1 095 kg/t convergent vers 0,948 kg/kg.",
      "Confirmation par l'évaluation détaillée ou l'ADEME requise avant qualification d'un objectif carbone. Frontières BNR incluant collecte, tri et recyclage.",
    ],
    proofStatus: "PROXY",
    isProxy: true,
  },
  {
    id: "ademe-bnr-steel-incorporation-2021",
    version: "2021.1",
    label: "BNR 2021 : Acier et fonte, incorporation",
    source: "ADEME Bilan national du recyclage 2012-2021",
    sourceUrls: ["https://economie-circulaire.ademe.fr/bnr/metaux-ferreux"],
    date: "2021",
    region: "FR",
    scope: "collection_recycling",
    unit: "kgCO2e/kg_MPR",
    value: 1.578,
    hypotheses: ["Bilan comparatif BNR 2021 par kg de matière secondaire effectivement incorporée ; pas par kg collecté.", "Frontière BNR incluant collecte, tri, préparation, fin de vie et substitution ; ne pas assimiler aux kWh électriques IA."],
    proofStatus: "PROXY",
    isProxy: true,
  },
  {
    id: "ademe-bnr-textile-incorporation-2021",
    version: "2021.1",
    label: "BNR 2021 : Textiles compatibles, incorporation",
    source: "ADEME Bilan national du recyclage 2012-2021",
    sourceUrls: ["https://economie-circulaire.ademe.fr/bnr/textile"],
    date: "2021",
    region: "FR",
    scope: "collection_recycling",
    unit: "kgCO2e/kg_MPR",
    value: 7.454,
    hypotheses: ["Bilan comparatif BNR 2021 par kg de matière secondaire effectivement incorporée ; pas par kg collecté.", "Frontière BNR incluant collecte, tri, préparation, fin de vie et substitution ; ne pas assimiler aux kWh électriques IA.", "Exclure chaussures, cuir et flux non compatibles ; confirmer la filière et la matière incorporée."],
    proofStatus: "PROXY",
    isProxy: true,
  },
  {
    id: "ademe-bnr-plastic-fossil-energy-2021",
    version: "2021.1",
    label: "BNR 2021 : Plastique, fossil-energy",
    source: "ADEME Bilan national du recyclage 2012-2021",
    sourceUrls: ["https://economie-circulaire.ademe.fr/bnr/plastiques"],
    date: "2021",
    region: "FR",
    scope: "collection_recycling",
    unit: "kWh_fossil/kg_MPR",
    value: 9.383,
    hypotheses: ["Bilan comparatif BNR 2021 par kg de matière secondaire effectivement incorporée ; pas par kg collecté.", "Frontière BNR incluant collecte, tri, préparation, fin de vie et substitution ; ne pas assimiler aux kWh électriques IA."],
    proofStatus: "PROXY",
    isProxy: true,
  },
  {
    id: "ademe-bnr-aluminium-fossil-energy-2021",
    version: "2021.1",
    label: "BNR 2021 : Aluminium, fossil-energy",
    source: "ADEME Bilan national du recyclage 2012-2021",
    sourceUrls: ["https://economie-circulaire.ademe.fr/bnr/aluminium"],
    date: "2021",
    region: "FR",
    scope: "collection_recycling",
    unit: "kWh_fossil/kg_MPR",
    value: 26.71,
    hypotheses: ["Bilan comparatif BNR 2021 par kg de matière secondaire effectivement incorporée ; pas par kg collecté.", "Frontière BNR incluant collecte, tri, préparation, fin de vie et substitution ; ne pas assimiler aux kWh électriques IA."],
    proofStatus: "PROXY",
    isProxy: true,
  },
  {
    id: "ademe-bnr-glass-fossil-energy-2021",
    version: "2021.1",
    label: "BNR 2021 : Verre, fossil-energy",
    source: "ADEME Bilan national du recyclage 2012-2021",
    sourceUrls: ["https://economie-circulaire.ademe.fr/bnr/verre"],
    date: "2021",
    region: "FR",
    scope: "collection_recycling",
    unit: "kWh_fossil/kg_MPR",
    value: 2.109,
    hypotheses: ["Bilan comparatif BNR 2021 par kg de matière secondaire effectivement incorporée ; pas par kg collecté.", "Frontière BNR incluant collecte, tri, préparation, fin de vie et substitution ; ne pas assimiler aux kWh électriques IA."],
    proofStatus: "PROXY",
    isProxy: true,
  },
  {
    id: "ademe-bnr-steel-fossil-energy-2021",
    version: "2021.1",
    label: "BNR 2021 : Acier et fonte, fossil-energy",
    source: "ADEME Bilan national du recyclage 2012-2021",
    sourceUrls: ["https://economie-circulaire.ademe.fr/bnr/metaux-ferreux"],
    date: "2021",
    region: "FR",
    scope: "collection_recycling",
    unit: "kWh_fossil/kg_MPR",
    value: 3.681,
    hypotheses: ["Bilan comparatif BNR 2021 par kg de matière secondaire effectivement incorporée ; pas par kg collecté.", "Frontière BNR incluant collecte, tri, préparation, fin de vie et substitution ; ne pas assimiler aux kWh électriques IA."],
    proofStatus: "PROXY",
    isProxy: true,
  },
  {
    id: "ademe-bnr-textile-fossil-energy-2021",
    version: "2021.1",
    label: "BNR 2021 : Textiles compatibles, fossil-energy",
    source: "ADEME Bilan national du recyclage 2012-2021",
    sourceUrls: ["https://economie-circulaire.ademe.fr/bnr/textile"],
    date: "2021",
    region: "FR",
    scope: "collection_recycling",
    unit: "kWh_fossil/kg_MPR",
    value: 7.527,
    hypotheses: ["Bilan comparatif BNR 2021 par kg de matière secondaire effectivement incorporée ; pas par kg collecté.", "Frontière BNR incluant collecte, tri, préparation, fin de vie et substitution ; ne pas assimiler aux kWh électriques IA.", "Exclure chaussures, cuir et flux non compatibles ; confirmer la filière et la matière incorporée."],
    proofStatus: "PROXY",
    isProxy: true,
  },
  {
    id: "ademe-bnr-paper-cardboard-fossil-energy-2021",
    version: "2021.1",
    label: "BNR 2021 : Papiers-cartons, fossil-energy",
    source: "ADEME Bilan national du recyclage 2012-2021",
    sourceUrls: ["https://economie-circulaire.ademe.fr/bnr/papiers-cartons"],
    date: "2021",
    region: "FR",
    scope: "collection_recycling",
    unit: "kWh_fossil/kg_MPR",
    value: -2.155,
    hypotheses: ["Bilan comparatif BNR 2021 par kg de matière secondaire effectivement incorporée ; pas par kg collecté.", "Frontière BNR incluant collecte, tri, préparation, fin de vie et substitution ; ne pas assimiler aux kWh électriques IA.", "Le bilan fossile peut être négatif ; indicateur énergie totale distinct du fossile."],
    proofStatus: "PROXY",
    isProxy: true,
  },
  {
    id: "ademe-bnr-paper-cardboard-total-energy-2021",
    version: "2021.1",
    label: "BNR 2021 : Papiers-cartons, total-energy",
    source: "ADEME Bilan national du recyclage 2012-2021",
    sourceUrls: ["https://economie-circulaire.ademe.fr/bnr/papiers-cartons"],
    date: "2021",
    region: "FR",
    scope: "collection_recycling",
    unit: "kWh_total/kg_MPR",
    value: 6.676,
    hypotheses: ["Bilan comparatif BNR 2021 par kg de matière secondaire effectivement incorporée ; pas par kg collecté.", "Frontière BNR incluant collecte, tri, préparation, fin de vie et substitution ; ne pas assimiler aux kWh électriques IA.", "Le bilan fossile peut être négatif ; indicateur énergie totale distinct du fossile."],
    proofStatus: "PROXY",
    isProxy: true,
  },
  {
    id: "tchaomegot-smet71-provider-carbon-claim-2023",
    version: "2023.1",
    label: "Allégation fournisseur de recyclage carbone par mégot",
    source: "SMET 71 — Rapport d'activité 2023",
    sourceUrls: ["https://www.smet71.fr/media/Documents/RA_2023.pdf"],
    date: "2023",
    region: "FR",
    scope: "collection_recycling",
    unit: "kgCO2e/butt",
    value: 63 / 18_000,
    hypotheses: ["Allégation fournisseur non vérifiée indépendamment; comparabilité CO₂/CO₂e à accepter explicitement."],
    proofStatus: "DECLARED",
    isProxy: true,
  },
  {
    id: "water-indirect-datacenter-us-2024",
    version: "2024.1",
    label: "Eau indirecte — Consommation liée à la production d'électricité pour data centers américains (LBNL)",
    source: "LBNL — 2024 United States Data Center Energy Usage Report",
    sourceUrls: [
      "https://doi.org/10.71468/P1WC7Q",
    ],
    date: "2024",
    region: "US",
    scope: "indirect_water",
    unit: "L/kWh",
    value: 4.52,
    hypotheses: [
      "Proxy moyen de consommation hydrique indirecte (évaporation amont en centrale électrique).",
      "Ne mesure pas l'eau directe sur site (tours de refroidissement).",
      "Spécifique au mix thermique/hydrique américain ; non applicable automatiquement à d'autres réseaux.",
    ],
    proofStatus: "PROXY",
    isProxy: true,
  },
  {
    id: "ai-inference-energy-scenario-low-v1",
    version: "2026.05-v1",
    label: "Énergie inférence IA — Scénario bas (modèles compacts / forte mise en cache / requêtes courtes)",
    source: "CleanMyMap impact_IA — Annexe B.7",
    sourceUrls: [
      "documentation/plans/rapport_impact/impact_IA/annexes/B-methodologie-calcul-incertitudes.md",
    ],
    date: "2026-05",
    region: "GLOBAL",
    scope: "ai_inference_energy",
    unit: "kWh/million_tokens",
    value: 0.06,
    hypotheses: [
      "Modèles légers, batching optimisé, cache d'entrée élevé (>95%) ou inférence compacte.",
      "Scénario de sensibilité basse pour l'inférence de texte.",
    ],
    proofStatus: "ASSUMPTION",
    isProxy: true,
  },
  {
    id: "ai-inference-energy-scenario-central-v1",
    version: "2026.05-v1",
    label: "Énergie inférence IA — Scénario central (modèles généralistes / flux agentique modéré)",
    source: "CleanMyMap impact_IA — Annexe B.7",
    sourceUrls: [
      "documentation/plans/rapport_impact/impact_IA/annexes/B-methodologie-calcul-incertitudes.md",
    ],
    date: "2026-05",
    region: "GLOBAL",
    scope: "ai_inference_energy",
    unit: "kWh/million_tokens",
    value: 0.30,
    hypotheses: [
      "Scénario central de sensibilité pour charges multi-modèles de développement et usage courant.",
      "Ancrage retenu pour le bilan des 35 Md token-équivalents de CleanMyMap (≈10,5 MWh).",
    ],
    proofStatus: "ASSUMPTION",
    isProxy: true,
  },
  {
    id: "ai-inference-energy-scenario-high-v1",
    version: "2026.05-v1",
    label: "Énergie inférence IA — Scénario haut (grands modèles de raisonnement / contextes longs / multi-agents intensifs)",
    source: "CleanMyMap impact_IA — Annexe B.7",
    sourceUrls: [
      "documentation/plans/rapport_impact/impact_IA/annexes/B-methodologie-calcul-incertitudes.md",
    ],
    date: "2026-05",
    region: "GLOBAL",
    scope: "ai_inference_energy",
    unit: "kWh/million_tokens",
    value: 0.60,
    hypotheses: [
      "Grands modèles de frontière, raisonnement étendu (extended thinking), contextes de centaines de milliers de tokens sans cache complet.",
    ],
    proofStatus: "ASSUMPTION",
    isProxy: true,
  },
  {
    id: "ai-partial-lca-overhead-v1",
    version: "2026.05-v1",
    label: "ACV partielle — Majoration de sensibilité carbone incorporé (+30%)",
    source: "CleanMyMap impact_IA — Annexe B.14",
    sourceUrls: [
      "documentation/plans/rapport_impact/impact_IA/annexes/B-methodologie-calcul-incertitudes.md",
    ],
    date: "2026-05",
    region: "GLOBAL",
    scope: "embodied_carbon_overhead",
    unit: "fraction",
    value: 0.30,
    hypotheses: [
      "Majoration de sensibilité de 30% sur le carbone opérationnel.",
      "Représente de manière prudente un ordre de grandeur de carbone incorporé du matériel cloud sans prétendre le mesurer.",
      "Ne constitue pas une ACV certifiée complète.",
    ],
    proofStatus: "ASSUMPTION",
    isProxy: true,
  },
  {
    id: "multimodal-image-unmeasured-v1",
    version: "2026.05-v1",
    label: "Génération d'images IA — Facteur physique non calculable (NA)",
    source: "CleanMyMap impact_IA — Annexe B.18",
    sourceUrls: [
      "documentation/plans/rapport_impact/impact_IA/annexes/B-methodologie-calcul-incertitudes.md",
    ],
    date: "2026-05",
    region: "GLOBAL",
    scope: "multimodal_image",
    unit: "kWh/image",
    value: null,
    hypotheses: [
      "Environ 130 générations/modifications d'images déclarées pour CleanMyMap.",
      "L'impact physique (kWh, CO2e, eau) reste NA faute de méthode sourcée reproductible pour ces architectures hétérogènes.",
    ],
    proofStatus: "NA",
    isProxy: false,
  },
  {
    id: "multimodal-audio-unmeasured-v1",
    version: "2026.05-v1",
    label: "Audio / Voix IA — Facteur physique non calculable (NA)",
    source: "CleanMyMap impact_IA — Annexe B",
    sourceUrls: [
      "documentation/plans/rapport_impact/impact_IA/annexes/B-methodologie-calcul-incertitudes.md",
    ],
    date: "2026-05",
    region: "GLOBAL",
    scope: "multimodal_audio",
    unit: "kWh/minute",
    value: null,
    hypotheses: [
      "Catégorie intégrée au contrat scientifique.",
      "Aucun facteur physique générique sourcé n'est applicable : statut NA.",
    ],
    proofStatus: "NA",
    isProxy: false,
  },
  {
    id: "multimodal-video-unmeasured-v1",
    version: "2026.05-v1",
    label: "Vidéo IA — Facteur physique non calculable (NA)",
    source: "CleanMyMap impact_IA — Annexe B",
    sourceUrls: [
      "documentation/plans/rapport_impact/impact_IA/annexes/B-methodologie-calcul-incertitudes.md",
    ],
    date: "2026-05",
    region: "GLOBAL",
    scope: "multimodal_video",
    unit: "kWh/second",
    value: null,
    hypotheses: [
      "Catégorie intégrée au contrat scientifique.",
      "Aucun facteur physique générique sourcé n'est applicable : statut NA.",
    ],
    proofStatus: "NA",
    isProxy: false,
  },
  {
    id: "digital-car-equivalent-ademe-v1",
    version: "2026.05-v1",
    label: "Équivalence pédagogique — Voiture thermique moyenne (Base Empreinte ADEME / Impact CO₂)",
    source: "ADEME / Impact CO₂",
    sourceUrls: [
      "https://impactco2.fr/outils/transport/itineraire?iframe=1",
    ],
    date: "2025",
    region: "FR",
    scope: "pedagogical_equivalence",
    unit: "kgCO2e/100km",
    value: 14.2,
    hypotheses: [
      "Repère d'interface pédagogique (1,42 kgCO2e pour 10 km, ou 10 kgCO2e ≈ 70 km).",
      "Ne constitue pas une conversion des données CleanMyMap ni une distance réelle.",
    ],
    proofStatus: "PROXY",
    isProxy: true,
  },
] as const;

/**
 * Récupère un facteur scientifique par son identifiant et optionnellement sa version.
 */
export function getScientificFactor(id: string, version?: string): ScientificFactorRecord {
  const factor = SCIENTIFIC_FACTOR_REGISTRY.find(
    (item) => item.id === id && (!version || item.version === version),
  );
  if (!factor) {
    throw new Error(
      `Facteur scientifique introuvable dans le registre canonique : id="${id}"${version ? ` version="${version}"` : ""}.`,
    );
  }
  return factor;
}

/**
 * Récupère la valeur numérique garantie d'un facteur scientifique canonique.
 */
export function requireNumericScientificFactorValue(id: string, version?: string): number {
  const factor = getScientificFactor(id, version);
  if (typeof factor.value !== "number" || !Number.isFinite(factor.value)) {
    throw new Error(
      `Le facteur scientifique "${id}" ne possède pas de valeur numérique exploitable.`,
    );
  }
  return factor.value;
}

/**
 * Filtre les facteurs du registre canonique par région ou périmètre.
 */
export function listScientificFactors(filter?: {
  region?: ScientificFactorRegion;
  scope?: ScientificFactorScope;
}): ScientificFactorRecord[] {
  return SCIENTIFIC_FACTOR_REGISTRY.filter((factor) => {
    if (filter?.region && factor.region !== filter.region) return false;
    if (filter?.scope && factor.scope !== filter.scope) return false;
    return true;
  });
}

/**
 * GARDE-FOU SCIENTIFIQUE 1 :
 * Interdiction absolue de convertir le proxy générique aiCalls en facteur par token.
 */
export function assertNoGenericAiCallsToTokensConversion(params: {
  metricKey: string;
  targetUnit: string;
}): void {
  if (
    params.metricKey.toLowerCase().includes("aicalls") &&
    params.targetUnit.toLowerCase().includes("token")
  ) {
    throw new Error(
      "VIOLATION DU CONTRAT SCIENTIFIQUE : Le proxy générique aiCalls (détections photos / inférences applicatives) ne doit jamais être converti en facteur par token LLM.",
    );
  }
}

/**
 * GARDE-FOU SCIENTIFIQUE 2 :
 * Résolution rigoureuse du facteur électrique régional.
 * Si l'infrastructure est inconnue, les coefficients américains NE SONT PAS appliqués automatiquement.
 */
export function resolveElectricityFactorForRegion(
  region: ScientificFactorRegion | string | null | undefined,
  factorId?: string,
): ScientificFactorRecord | null {
  if (!region || region === "UNKNOWN") {
    // Infrastructure inconnue : aucun facteur imposé arbitrairement
    return null;
  }
  if (region === "US") {
    const factor = getScientificFactor(factorId ?? "electricity-us-egrid-2024");
    return factor.region === "US" && factor.scope === "operational_scope_2" ? factor : null;
  }
  if (region === "FR") {
    const factor = getScientificFactor(factorId ?? "electricity-fr-rte-2024");
    return factor.region === "FR" && factor.scope === "operational_scope_2" ? factor : null;
  }
  return null;
}

/**
 * Évalue le diagnostic déterministe de qualité des données.
 * Conforme à la règle : Aucun score de confiance numérique arbitraire.
 */
export function evaluateDataQualityDiagnostic(params: {
  hasDirectMeasurement?: boolean;
  hasDeclaredInput?: boolean;
  hasDocumentedModel?: boolean;
  isScenarioOrRegionalProxy?: boolean;
  isMissingOrUnmeasured?: boolean;
}): EnvironmentalDataQualityDiagnostic {
  if (params.isMissingOrUnmeasured) {
    return "NOT_CALCULABLE";
  }
  if (params.hasDirectMeasurement) {
    return "MEASURED";
  }
  if (params.hasDeclaredInput) {
    return "DECLARED";
  }
  if (params.hasDocumentedModel) {
    return "DOCUMENTED_MODEL";
  }
  if (params.isScenarioOrRegionalProxy) {
    return "PROXY_SCENARIO";
  }
  return "NOT_CALCULABLE";
}
export const AI_MODEL_REASONING_CONTROLS = [
  { modelId: "openai/gpt-6-luna", levels: ["none", "low", "medium", "high", "xhigh", "max"], source: "https://developers.openai.com/api/docs/models/gpt-6-luna" },
  { modelId: "openai/gpt-6-astra", levels: ["low", "medium", "high", "xhigh", "max"], source: "https://developers.openai.com/api/docs/models/gpt-6-astra" },
  { modelId: "openai/gpt-6-sol", levels: ["none", "low", "medium", "high", "xhigh", "max"], source: "https://developers.openai.com/api/docs/models/gpt-6-sol" },
  { modelId: "openai/gpt-6.2-astra", levels: ["low", "medium", "high", "xhigh", "max"], source: "https://developers.openai.com/api/docs/models/gpt-6.2-astra" },
  { modelId: "openai/gpt-6.2-sol", levels: ["low", "medium", "high", "xhigh", "max"], source: "https://developers.openai.com/api/docs/models/gpt-6.2-sol" },
  { modelId: "openai/gpt-6.3-astra", levels: ["low", "medium", "high", "xhigh", "max"], source: "https://developers.openai.com/api/docs/models/gpt-6.3-astra" }, { modelId: "openai/gpt-5.6-sol", levels: ["none", "low", "medium", "high", "xhigh", "max"], source: "https://developers.openai.com/api/docs/models/gpt-5.6-sol" }, { modelId: "anthropic/claude-sonnet-5", levels: ["low", "medium", "high", "xhigh", "max"], source: "https://platform.claude.com/docs/en/build-with-claude/effort" }, { modelId: "minimax/minimax-m3.1-flash", levels: ["low", "medium", "high", "xhigh", "max"], source: "https://huggingface.co/MiniMaxAI/MiniMax-M3.1-Flash/blob/main/README.md" },
  { modelId: "anthropic/claude-opus-5.5", levels: ["low", "medium", "high", "xhigh", "max"], source: "https://platform.claude.com/docs/en/build-with-claude/effort" },
  { modelId: "anthropic/claude-sonnet-5.5", levels: ["low", "medium", "high", "xhigh", "max"], source: "https://platform.claude.com/docs/en/build-with-claude/effort" },
  { modelId: "anthropic/claude-fable-5.1", levels: ["low", "medium", "high", "xhigh", "max"], source: "https://platform.claude.com/docs/en/build-with-claude/effort" },
  { modelId: "anthropic/claude-fable-5.2", levels: ["low", "medium", "high", "xhigh", "max"], source: "https://platform.claude.com/docs/en/build-with-claude/effort" },
  { modelId: "anthropic/claude-haiku-5.5", levels: ["low", "medium", "high", "xhigh", "max"], source: "https://platform.claude.com/docs/en/build-with-claude/effort" },
  { modelId: "anthropic/claude-opus-5", levels: ["low", "medium", "high", "xhigh", "max"], source: "https://platform.claude.com/docs/en/build-with-claude/effort" },
  { modelId: "zai/glm-5.3-flash", levels: ["high", "max"], source: "https://huggingface.co/zai-org/GLM-5.3-Flash/blob/main/README.md" },
  { modelId: "deepseek/deepseek-v4-pro-0813", levels: ["low", "high", "max"], source: "https://api-docs.deepseek.com/news/news260813/" },
  { modelId: "deepseek/deepseek-flash", levels: ["low", "high", "max"], source: "https://api-docs.deepseek.com/guides/thinking_mode/" },
  { modelId: "openai/gpt-6.1-terra", levels: ["none", "low", "medium", "high", "xhigh", "max"], source: "https://developers.openai.com/api/docs/models/gpt-6.1-terra" },
  { modelId: "moonshotai/kimi-k3.1-pro", levels: ["max"], source: "https://huggingface.co/moonshotai/Kimi-K3.1-Pro" },
] as const;

export type AiModelArchitectureScenario = {
  readonly activeParametersBillion: number;
  readonly totalParametersBillion: number;
  readonly evidence: "ECOLOGITS_EXACT" | "EXTERNAL_DOCUMENTED" | "ECOLOGITS_ESTIMATE" | "CMM_HYPOTHESIS" | "VALIDATED_EQUIVALENCE";
  readonly source: string;
  readonly notes: readonly string[];
  readonly confidence?: ScientificConfidenceLevel;
  readonly sourceUrls?: readonly string[];
  readonly reviewedOn?: string;
};

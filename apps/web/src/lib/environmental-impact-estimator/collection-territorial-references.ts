/** Contextual mass statistics only. Never imported by the V2 calculation engine
 * or used as default routing, treatment or incorporation probabilities. */
export const TERRITORIAL_WASTE_REFERENCE_VERSION = "territorial-waste-2026.12-v1";
const PARIS = "https://cdn.paris.fr/paris/2025/12/22/rpqs-dechets-2024-03-10-25-bd-qHlT.pdf";
const MODECOM = "https://obdec-normandie.org/sites/obdec/files/2026-01/ADEME-MODECOM-2024-caracterisation-dechet-synthese.pdf";
const INSEE = "https://www.insee.fr/fr/statistiques/2658597";
const ORDIF = "https://www.ordif.fr/nos-ressources/publications/les-dechets-menagers-assimiles-en-ile-de-france-2024/";
const EMPAP = "https://librairie.ademe.fr/economie-circulaire-et-dechets/9282-11065-emballages-menagers-et-papiers-graphiques-donnees-2024.html";
const text = (fr: string, en: string) => ({ fr, en });
export type TerritorialWasteMetric = "TOTAL_RECYCLING" | "CAPTURE" | "SORT_OUTPUT" | "RECYCLING_ROUTE_OVER_GISEMENT" | "PACKAGING_RECYCLING" | "PAPER_RECYCLING" | "RESIDUAL_POTENTIAL" | "RESIDUAL_INCINERATION" | "RESIDUAL_INCINERATION_NO_RECOVERY" | "RESIDUAL_LANDFILL" | "RESIDUAL_OTHER";
export const TERRITORIAL_WASTE_METRICS = {
  TOTAL_RECYCLING: text("Recyclage matière et organique / déchets totaux du périmètre", "Material and organic recycling / total waste in scope"),
  CAPTURE: text("Collecte séparée du flux / gisement de ce flux", "Separately collected stream / total generation of that stream"),
  SORT_OUTPUT: text("Sortie dirigée au recyclage / collecte multimatériaux entrante", "Output sent to recycling / incoming mixed-recyclables collection"),
  RECYCLING_ROUTE_OVER_GISEMENT: text("Masse dirigée au recyclage / gisement du flux", "Mass sent to recycling / total generation of the stream"),
  PACKAGING_RECYCLING: text("Emballages recyclés / gisement de la filière REP", "Packaging recycled / packaging EPR stream generation"),
  PAPER_RECYCLING: text("Papiers graphiques recyclés / gisement de la filière REP", "Graphic paper recycled / graphic paper EPR stream generation"),
  RESIDUAL_POTENTIAL: text("Masse des OMR potentiellement valorisable autrement / masse des OMR", "Residual-bin mass potentially recoverable by other routes / residual-bin mass"),
  RESIDUAL_INCINERATION: text("Masse incinérée avec récupération d’énergie / flux résiduel du rapport", "Mass incinerated with energy recovery / residual stream in report"),
  RESIDUAL_LANDFILL: text("Masse enfouie / flux résiduel du rapport", "Mass landfilled / residual stream in report"),
  RESIDUAL_INCINERATION_NO_RECOVERY: text("Masse incinérée sans récupération / OMR collectées", "Mass incinerated without recovery / residual waste collected"),
  RESIDUAL_OTHER: text("Autres destinations / OMR collectées", "Other destinations / residual waste collected"),
} as const satisfies Record<TerritorialWasteMetric, { fr: string; en: string }>;

type Reference = {
  id: string; territory: "PARIS" | "FR" | "FR_METROPOLITAN" | "FR_METROPOLITAN_REUNION" | "IDF";
  year: number; metric: TerritorialWasteMetric; stream: { fr: string; en: string };
  scope: { fr: string; en: string }; percent: number; source: string;
  sourceLocation: string; calculation?: { numeratorTonnes: number; denominatorTonnes: number };
  qualification: "REPORTED" | "DERIVED";
};
const cityTotal = text("Rapport parisien, déchets collectés incluant les flux municipaux", "Paris report, collected waste including municipal-service streams");
const cityDma = text("DMA du service public parisien; captage brut publié", "Paris municipal household and similar waste; published gross capture");
const metro = text("France métropolitaine, OMR et collectes séparées; flux conformes, hors déchèteries", "Metropolitan France, residual and separate collections; conforming streams, excluding drop-off centres");
const mixed = text("Emballages et papiers hors verre", "Packaging and paper excluding glass");
const glass = text("Emballages en verre", "Glass packaging");
const omr = text("Ordures ménagères résiduelles", "Residual household waste");
const frOmr2021 = text("France métropolitaine et La Réunion; destinations des OMR collectées, enquête Collecte 2021", "Metropolitan France and Réunion; destinations of collected residual waste, 2021 collection survey");
const FR_OMR_2021 = "https://www.insee.fr/fr/statistiques/8574484";
const derive = (n: number, d: number) => ({ percent: 100 * n / d, calculation: { numeratorTonnes: n, denominatorTonnes: d }, qualification: "DERIVED" as const });
export const TERRITORIAL_WASTE_REFERENCES: readonly Reference[] = [
  { id: "paris-total-2024", territory: "PARIS", year: 2024, metric: "TOTAL_RECYCLING", stream: text("Tous flux du rapport", "All report streams"), scope: cityTotal, percent: 21, source: PARIS, sourceLocation: "p. 12", qualification: "REPORTED" },
  { id: "idf-total-2024", territory: "IDF", year: 2024, metric: "TOTAL_RECYCLING", stream: text("DMA", "Household and similar waste"), scope: text("DMA franciliens selon ORDIF", "Île-de-France household and similar waste, ORDIF"), percent: 26.1, source: ORDIF, sourceLocation: "Bilan 2024", qualification: "REPORTED" },
  { id: "fr-total-2023", territory: "FR", year: 2023, metric: "TOTAL_RECYCLING", stream: text("Déchets municipaux", "Municipal waste"), scope: text("Indicateur ODD 11 SDES/ADEME, France, valeur estimée publiée", "SDG 11 SDES/ADEME, France, published estimate"), percent: 41.7, source: INSEE, sourceLocation: "Déchets municipaux", qualification: "REPORTED" },
  { id: "paris-capture-mixed-2024", territory: "PARIS", year: 2024, metric: "CAPTURE", stream: mixed, scope: cityDma, percent: 29, source: PARIS, sourceLocation: "p. 14", qualification: "REPORTED" },
  { id: "fr-capture-mixed-2024", territory: "FR_METROPOLITAN", year: 2024, metric: "CAPTURE", stream: mixed, scope: metro, percent: 42, source: MODECOM, sourceLocation: "p. 30", qualification: "REPORTED" },
  { id: "paris-capture-glass-2024", territory: "PARIS", year: 2024, metric: "CAPTURE", stream: glass, scope: cityDma, percent: 59, source: PARIS, sourceLocation: "p. 14", qualification: "REPORTED" },
  { id: "fr-capture-glass-2024", territory: "FR_METROPOLITAN", year: 2024, metric: "CAPTURE", stream: glass, scope: metro, percent: 73, source: MODECOM, sourceLocation: "p. 29-30; estimation verre", qualification: "REPORTED" },
  { id: "paris-sort-output-2024", territory: "PARIS", year: 2024, metric: "SORT_OUTPUT", stream: mixed, scope: cityTotal, ...derive(77695, 106364), source: PARIS, sourceLocation: "p. 15" },
  { id: "paris-mixed-recycling-route-2024", territory: "PARIS", year: 2024, metric: "RECYCLING_ROUTE_OVER_GISEMENT", stream: mixed, scope: text("Rapprochement p. 14-15 du même rapport, pas masse MPR incorporée", "Cross-reference of pages 14-15 of same report, not incorporated recycled material"), ...derive(77695, 363172), source: PARIS, sourceLocation: "p. 14-15" },
  { id: "paris-glass-recycling-route-2024", territory: "PARIS", year: 2024, metric: "RECYCLING_ROUTE_OVER_GISEMENT", stream: glass, scope: text("Rapprochement p. 14-15, pas masse MPR incorporée", "Cross-reference of pages 14-15, not incorporated recycled material"), ...derive(71214, 121066), source: PARIS, sourceLocation: "p. 14-15" },
  { id: "fr-packaging-recycling-2024", territory: "FR", year: 2024, metric: "PACKAGING_RECYCLING", stream: text("Emballages ménagers", "Household packaging"), scope: text("Filière REP EMPAP, ADEME/SYDEREP", "EMPAP EPR stream, ADEME/SYDEREP"), percent: 69.6, source: EMPAP, sourceLocation: "Données 2024", qualification: "REPORTED" },
  { id: "fr-paper-recycling-2024", territory: "FR", year: 2024, metric: "PAPER_RECYCLING", stream: text("Papiers graphiques", "Graphic paper"), scope: text("Filière REP EMPAP, ADEME/SYDEREP", "EMPAP EPR stream, ADEME/SYDEREP"), percent: 66.9, source: EMPAP, sourceLocation: "Données 2024", qualification: "REPORTED" },
  { id: "paris-residual-potential-2024", territory: "PARIS", year: 2024, metric: "RESIDUAL_POTENTIAL", stream: omr, scope: text("Caractérisation Syctom; potentiel selon la Ville, incluant d’autres formes de valorisation", "Syctom characterization; potential per City, including other recovery routes"), percent: 85, source: PARIS, sourceLocation: "p. 37", qualification: "REPORTED" },
  { id: "fr-residual-potential-2024", territory: "FR_METROPOLITAN", year: 2024, metric: "RESIDUAL_POTENTIAL", stream: omr, scope: text("MODECOM; comprend biodéchets et filières dédiées", "MODECOM; includes biowaste and dedicated streams"), percent: 69, source: MODECOM, sourceLocation: "p. 3-5", qualification: "REPORTED" },
  { id: "paris-residual-incineration-2024", territory: "PARIS", year: 2024, metric: "RESIDUAL_INCINERATION", stream: omr, scope: cityTotal, ...derive(692463, 711142), source: PARIS, sourceLocation: "p. 15" },
  { id: "paris-residual-landfill-2024", territory: "PARIS", year: 2024, metric: "RESIDUAL_LANDFILL", stream: omr, scope: cityTotal, ...derive(18679, 711142), source: PARIS, sourceLocation: "p. 15" },
  { id: "fr-residual-incineration-2021", territory: "FR_METROPOLITAN_REUNION", year: 2021, metric: "RESIDUAL_INCINERATION", stream: omr, scope: frOmr2021, percent: 67.9, source: FR_OMR_2021, sourceLocation: "Figure 3", qualification: "REPORTED" },
  { id: "fr-residual-incineration-no-recovery-2021", territory: "FR_METROPOLITAN_REUNION", year: 2021, metric: "RESIDUAL_INCINERATION_NO_RECOVERY", stream: omr, scope: frOmr2021, percent: 0.3, source: FR_OMR_2021, sourceLocation: "Figure 3", qualification: "REPORTED" },
  { id: "fr-residual-landfill-2021", territory: "FR_METROPOLITAN_REUNION", year: 2021, metric: "RESIDUAL_LANDFILL", stream: omr, scope: frOmr2021, percent: 23.1, source: FR_OMR_2021, sourceLocation: "Figure 3", qualification: "REPORTED" },
  { id: "fr-residual-other-2021", territory: "FR_METROPOLITAN_REUNION", year: 2021, metric: "RESIDUAL_OTHER", stream: omr, scope: frOmr2021, percent: 8.7, source: FR_OMR_2021, sourceLocation: "Figure 3", qualification: "DERIVED" },
];

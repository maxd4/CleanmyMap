import { getScientificFactor } from "./scientific-registry";

export const CONTRIBUTION_REFERENCE_VERSION = "2026.12-v1";
export const CONTRIBUTION_REVIEWED_ON = "2026-12-11";
const france = getScientificFactor("electricity-fr-rte-consumption-2025", "2025.1");
const usa = getScientificFactor("electricity-us-egrid-2024", "2024.1");
const car = getScientificFactor("digital-car-equivalent-ademe-v1");

// Commercial references, not physical factors. No purchase, conversion of currencies or claim of delivery.
export const CLIMATE_CONTRIBUTION_OFFERS = [
  { id: "goodplanet", name: "GoodPlanet", kind: "AVOIDANCE", perTonne: 28, currency: "EUR", url: "https://www.goodplanet.org/fr/calculateurs-carbone/", source: "https://www.goodplanet.org/fr/calculateurs-carbone/", note: { fr: "Contribution à des projets; pas un retrait de CO₂.", en: "Project contribution; not CO₂ removal." } },
  { id: "label-bas-carbone", name: "Label bas-carbone", kind: "PROJECT", perTonne: null, currency: "EUR", url: "https://label-bas-carbone.ecologie.gouv.fr/financer-un-projet", source: "https://label-bas-carbone.ecologie.gouv.fr/financer-un-projet", note: { fr: "Contacter un porteur de projet; prix et méthode propres au projet.", en: "Contact the project operator; price and method depend on the project." } },
  { id: "biochar", name: "Remove Carbon Today (biochar)", kind: "REMOVAL", perTonne: 198, currency: "EUR", url: "https://www.removecarbontoday.com/pages/carbon-removal-price", source: "https://www.removecarbontoday.com/pages/carbon-removal-price", note: { fr: "Tarif TTC affiché; le prestataire annonce un retrait déjà réalisé et une preuve de retrait du crédit Puro.earth.", en: "Advertised VAT-inclusive price; seller states removal is already delivered with Puro.earth retirement proof." } },
  { id: "climeworks-nature", name: "Climeworks Nature", kind: "REMOVAL", perTonne: 100, currency: "USD", url: "https://climeworks.com/actnow", source: "https://climeworks.com/faq/climeworks-online-portfolio-solutions", note: { fr: "90 % nature / 10 % technologie; livraison annoncée sous sept ans.", en: "90% nature / 10% technology; delivery advertised within seven years." } },
  { id: "climeworks-balanced", name: "Climeworks Nature + Technology", kind: "REMOVAL", perTonne: 250, currency: "USD", url: "https://climeworks.com/actnow", source: "https://climeworks.com/faq/climeworks-online-portfolio-solutions", note: { fr: "70 % nature / 30 % technologie; livraison annoncée sous sept ans.", en: "70% nature / 30% technology; delivery advertised within seven years." } },
  { id: "climeworks-tech", name: "Climeworks Technology", kind: "REMOVAL", perTonne: 500, currency: "USD", url: "https://climeworks.com/actnow", source: "https://climeworks.com/faq/climeworks-online-portfolio-solutions", note: { fr: "100 % technologie; livraison annoncée sous sept ans.", en: "100% technology; delivery advertised within seven years." } },
] as const;

export const CLOUD_ALTERNATIVES = [
  { name: "Scaleway", location: { fr: "Paris (serverless, actuellement)", en: "Paris (serverless, currently)" }, evidence: "COUNTRY_DECLARED", url: "https://www.scaleway.com/fr/generative-apis/", source: "https://www.scaleway.com/en/docs/generative-apis/faq/" },
  { name: "Infomaniak", location: { fr: "Suisse", en: "Switzerland" }, evidence: "COUNTRY_DECLARED", url: "https://www.infomaniak.com/en/hosting/ai-services", source: "https://www.infomaniak.com/en/support/faq/2845/ai-services-discover-the-sovereign-ai-platform-and-its-usage-modes" },
  { name: "BlixAI", location: { fr: "Norvège", en: "Norway" }, evidence: "COUNTRY_DECLARED", url: "https://blix.com/blixai/", source: "https://blix.com/blixai/" },
  { name: "Mistral AI", location: { fr: "Endpoint UE / AELE; pays exact non établi", en: "EU / EFTA endpoint; exact country not established" }, evidence: "REGION_ONLY", url: "https://mistral.ai/fr/cloud/inference/", source: "https://docs.mistral.ai/inference/regional-inference" },
  { name: "OVHcloud", location: { fr: "Union européenne; pays exact non établi", en: "European Union; exact country not established" }, evidence: "REGION_ONLY", url: "https://www.ovhcloud.com/fr/public-cloud/ai-endpoints/", source: "https://www.ovhcloud.com/en/public-cloud/ai-endpoints/" },
] as const;

export const CLIMATE_ACTIONS = [
  { name: "Repair Café Paris", fr: "Réparation et réemploi : consulter les ateliers et proposer son aide.", en: "Repair and reuse: browse workshops and volunteer.", url: "https://www.academie.repaircafeparis.fr/index.php/calendar/" },
  { name: "LPO", fr: "Plantation de haies, restauration de milieux naturels : consulter les chantiers et missions.", en: "Hedgerow planting, habitat restoration: browse volunteer projects.", url: "https://www.lpo.fr/s-engager-a-nos-cotes/devenir-benevole/missions-de-benevolat" },
  { name: "Vite Plus d'Arbres", fr: "Collecte et replantation de jeunes arbres : consulter les chantiers.", en: "Collecting and replanting young trees: browse projects.", url: "https://viteplusdarbres.fr/regions/ile-de-france/" },
] as const;

// Structural subset: does not modify or persist an estimate, including historical snapshots.
export type ContributionEstimate = {
  executionEnvironment?: string;
  region?: string;
  physicalTotals: { facilityEnergyKwh?: number | null; operationalKgCo2e?: number | null; partialLcaKgCo2e?: number | null };
  scientificTrace?: { infrastructure?: { executionEnvironment?: string } };
};
function nonNegative(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}
function product(a: number | null, b: number | null): number | null {
  return a === null || b === null ? null : nonNegative(a * b);
}
export function calculateClimateContributions(estimate: ContributionEstimate) {
  const execution = estimate.scientificTrace?.infrastructure?.executionEnvironment ?? estimate.executionEnvironment;
  if (execution !== "cloud_api") return null;
  const current = nonNegative(estimate.physicalTotals.operationalKgCo2e);
  const partial = nonNegative(estimate.physicalTotals.partialLcaKgCo2e);
  const energy = nonNegative(estimate.physicalTotals.facilityEnergyKwh);
  const fr = product(energy, france.value);
  const us = product(energy, usa.value);
  // Use same facility kWh; never reverse-infer kWh from carbon. Comparison concerns electricity only.
  const reduction = us !== null && us > 0 && fr !== null ? (us - fr) / us * 100 : null;
  const targets = { current, fr, us, partial };
  const columns = (factor: number | null) => Object.fromEntries(Object.entries(targets).map(([key, target]) => [key, product(target, factor)])) as Record<keyof typeof targets, number | null>;
  const costs = CLIMATE_CONTRIBUTION_OFFERS.map(offer => ({ ...offer, amounts: columns(offer.perTonne === null ? null : offer.perTonne / 1000) }));
  return { version: CONTRIBUTION_REFERENCE_VERSION, energy, targets, reduction, costs, carKm: columns(car.value !== null && car.value > 0 ? 100 / car.value : null), factors: { france, usa, car } };
}

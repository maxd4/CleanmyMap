/** Public, documented offer information, not a quotation or admission authorization. */
export type CigaretteButtOfferRole =
  | "collection" | "transport" | "consolidation" | "intermediary"
  | "material_recovery" | "energy_recovery" | "epr" | "awareness";

type OfferPriceDetails = {
  fees: string | null;
  commitment: string | null;
};

export type CigaretteButtOfferPrice = OfferPriceDetails & (
  | { kind: "unknown" | "quote"; amount: null; currency: null; tax: null; unit: null }
  | { kind: "published"; amount: number; currency: "EUR"; tax: "HT" | "TTC" | null; unit: "kit" | "pickup" | "kg" | "container" | "subscription" }
  | { kind: "conditional_free"; amount: 0; currency: "EUR"; tax: null; unit: "pickup"; commitment: string }
);

export type PublicCigaretteButtOffer = {
  id: string;
  actorId: string;
  roles: readonly CigaretteButtOfferRole[];
  territory: string;
  audiences: readonly string[];
  groundButtsAcceptance: "confirmed" | "refused" | "unknown";
  delivery: { dropOff: string | null; pickup: string | null; returnShipping: string | null };
  packaging: string | null;
  commercialCapacity: { liters: number | null; advertisedButts: number | null } | null;
  minimumLotKg: number | null;
  acceptanceConditions: string | null;
  destinations: readonly { actorId: string | null; process: "material" | "energy" | "unknown"; description: string }[];
  price: CigaretteButtOfferPrice;
  sources: readonly { url: string; reviewedAt: string; evidence: "official_scheme" | "operator_statement" }[];
};

const checked = "2026-12-17";
const statement = (url: string) => ({ url, reviewedAt: checked, evidence: "operator_statement" as const });
const quote = (): CigaretteButtOfferPrice => ({ kind: "quote", amount: null, currency: null, tax: null, unit: null, fees: null, commitment: null });
const unknownPrice = (): CigaretteButtOfferPrice => ({ kind: "unknown", amount: null, currency: null, tax: null, unit: null, fees: null, commitment: null });
const unknownDelivery = { dropOff: null, pickup: null, returnShipping: null };

const OFFERS: readonly PublicCigaretteButtOffer[] = [
  {
    id: "alcome-municipal-pickup", actorId: "asso-megots-alcome",
    roles: ["epr", "intermediary", "awareness"],
    territory: "France", audiences: ["collectivités sous contrat"],
    groundButtsAcceptance: "unknown",
    delivery: { ...unknownDelivery, pickup: "Enlèvement optionnel par un prestataire sélectionné par ALCOME." },
    packaging: null, commercialCapacity: null, minimumLotKg: 100,
    acceptanceConditions: "Collectivité sous contrat, option d’enlèvement et lot massifié. Admission des lots citoyens à confirmer.",
    destinations: [{ actorId: null, process: "unknown", description: "Prestataire et traitement du lot à confirmer." }],
    price: { kind: "conditional_free", amount: 0, currency: "EUR", tax: null, unit: "pickup", fees: null, commitment: "Contrat collectivité et option d’enlèvement." },
    sources: [{ url: "https://alcome.eco/nos-soutiens/", reviewedAt: checked, evidence: "official_scheme" }],
  },
  {
    id: "ecomegot-collection", actorId: "asso-megots-ecomegot",
    roles: ["collection", "transport", "energy_recovery", "awareness"],
    territory: "France, desserte locale à confirmer", audiences: ["structures", "collectivités", "événements"],
    groundButtsAcceptance: "unknown",
    delivery: { ...unknownDelivery, pickup: "Tournées de collecte annoncées, selon devis." },
    packaging: "Cendriers et contenants de transport adaptés.", commercialCapacity: null, minimumLotKg: null,
    acceptanceConditions: null,
    destinations: [{ actorId: null, process: "energy", description: "Combustible solide de substitution annoncé ; atelier matière historique (2020-2025), non retenu comme traitement actuel." }],
    price: quote(), sources: [statement("https://ecomegot.com/solution-ecomegot/")],
  },
  {
    id: "cyclope-collection", actorId: "asso-megots-cyclope",
    roles: ["collection", "transport", "energy_recovery", "awareness"],
    territory: "Île-de-France et réseau national", audiences: ["entreprises", "collectivités", "lieux accueillant du public"],
    groundButtsAcceptance: "unknown",
    delivery: { ...unknownDelivery, pickup: "Collectes adaptées au site et à la fréquence convenue." },
    packaging: "Cendriers et conditionnement de transport spécialisé.", commercialCapacity: null, minimumLotKg: null,
    acceptanceConditions: null,
    destinations: [{ actorId: null, process: "energy", description: "Valorisation énergétique annoncée, pas de recyclage matière attribué." }],
    price: quote(), sources: [statement("https://www.cy-clope.com/prix-collecte-recyclage-megot/"), statement("https://www.cy-clope.com/collecte-de-megots/"), statement("https://www.cy-clope.com/faq/")],
  },
  {
    id: "tchaomegot-kit-5l", actorId: "asso-megots-tchaomegot",
    roles: ["material_recovery"],
    territory: "Retour à Bresles (Oise), conditions d'expédition à confirmer", audiences: ["particuliers"],
    groundButtsAcceptance: "unknown",
    delivery: { ...unknownDelivery, returnShipping: "Retour du contenant à la charge de l’acheteur ; aucun dépôt public déduit." },
    packaging: "Contenant 5 L, étanche et fermable, selon la fiche commerciale.",
    commercialCapacity: { liters: 5, advertisedButts: 3500 }, minimumLotKg: null,
    acceptanceConditions: "Acceptation des lots ramassés au sol et modalités de retour à confirmer.",
    destinations: [{ actorId: "asso-megots-tchaomegot", process: "material", description: "Dépollution et transformation en isolant annoncées." }],
    price: { kind: "published", amount: 55, currency: "EUR", tax: null, unit: "kit", fees: "Transport retour à la charge de l’acheteur ; montant inconnu.", commitment: null },
    sources: [statement("https://tchaomegot.com/produit/kit-recyclage-5l-3-500-megots/")],
  },
  {
    id: "ckfd-collection", actorId: "operator-ckfd",
    roles: ["collection", "transport", "consolidation", "intermediary"],
    territory: "Île-de-France, regroupement à Gennevilliers", audiences: ["communes", "entreprises"],
    groundButtsAcceptance: "unknown",
    delivery: { ...unknownDelivery, pickup: "Collecte sur cendriers annoncée." },
    packaging: "Cendriers existants ou installés par l’opérateur.", commercialCapacity: null, minimumLotKg: null,
    acceptanceConditions: "Admission directe des petits lots associatifs à confirmer.",
    destinations: [{ actorId: "operator-mego", process: "material", description: "Filière bretonne annoncée ; aucun transfert de lot CleanMyMap prouvé." }],
    price: quote(), sources: [statement("https://www.ckfd.fr/recyclage-dechets/megot-de-cigarette")],
  },
  {
    id: "mego-material-recovery", actorId: "operator-mego",
    roles: ["collection", "material_recovery", "awareness"],
    territory: "Saint-Divy, réseau national annoncé", audiences: ["professionnels"],
    groundButtsAcceptance: "unknown",
    delivery: unknownDelivery,
    packaging: null, commercialCapacity: null, minimumLotKg: null,
    acceptanceConditions: "Conditions d’admission, collecte et reprise à confirmer ; aucun dépôt parisien présumé.",
    destinations: [{ actorId: "operator-mego", process: "material", description: "Recyclage matière des filtres usagés annoncé." }],
    price: unknownPrice(), sources: [statement("https://www.me-go.fr/a-propos/"), statement("https://www.me-go.fr/contact/")],
  },
];

/** Only explicitly editorial public offers, looked up by canonical ID, never by name. */
export function getPublicCigaretteButtOffers(actorId: string): PublicCigaretteButtOffer[] {
  return OFFERS.filter((offer) => offer.actorId === actorId);
}

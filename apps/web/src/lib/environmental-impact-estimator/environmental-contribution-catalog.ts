import { CONTRIBUTION_REFERENCE_VERSION, CLIMATE_ACTIONS, CLIMATE_CONTRIBUTION_OFFERS, CONTRIBUTION_REVIEWED_ON } from "./ai-climate-contributions";

export const ENVIRONMENTAL_CONTRIBUTION_CATALOG_VERSION = "2026.12-v2";
export const ENVIRONMENTAL_CONTRIBUTION_CATALOG_REVIEWED_ON = "2026-12-14";

export type ContributionActor = "individual" | "company" | "association" | "school";
export type ContributionCategory = "ai-reduction" | "digital-sobriety" | "waste-prevention" | "repair-reuse" | "mobility" | "energy" | "climate-finance" | "ecological-restoration" | "awareness" | "administrative";
export type ContributionEvidence = "OFFICIAL_GUIDANCE" | "VERIFIED_PROJECT_FRAMEWORK" | "QUALITATIVE";
export type ContributionIndicator = "operational-carbon" | "avoided-carbon" | "removal-carbon" | "energy" | "water" | "biodiversity" | "waste" | "local-pollution";

export type QualifiedQuantity = {
  value: number | null;
  unit: string;
  scope: string;
  sourceId: string;
  sourceUrl: string;
  reviewedOn: string;
  evidence: ContributionEvidence;
  referenceScenario: string;
  status: "QUANTIFIED" | "NA";
};

export type ContributionEffort = {
  amount: number | null;
  unit: "EUR" | "EUR/tonne" | "USD/tonne" | "person-hour" | "calendar-day" | "participant" | "action-unit";
  basis: "FIXED" | "PER_PARTICIPANT" | "PER_UNIT" | "RECURRING";
  recurrence: "ONCE" | "MONTHLY" | "ANNUAL" | "AS_NEEDED";
  limit: number | null;
  scope: string;
  sourceId: string;
  sourceUrl: string;
  reviewedOn: string;
  evidence: ContributionEvidence;
  referenceScenario: string;
};

export type EnvironmentalContribution = {
  id: string;
  version: string;
  category: ContributionCategory;
  actors: readonly ContributionActor[];
  applicationConditions: readonly string[];
  steps: readonly string[];
  cost: ContributionEffort;
  duration: ContributionEffort;
  humanResources: ContributionEffort;
  impactClass: "SOURCE_REDUCTION" | "POTENTIAL_SUBSTITUTION" | "PROJECT_FINANCE" | "FINANCE_VERIFIED_REDUCTION" | "SEQUESTRATION" | "ECOLOGICAL_NON_CARBON" | "AWARENESS";
  reversibility: "NOT_APPLICABLE" | "PROJECT_DEPENDENT" | "LONG_TERM_RISK";
  benefits: Readonly<Partial<Record<ContributionIndicator, QualifiedQuantity>>>;
  sourceIds: readonly string[];
  incompatibilityGroup?: string;
  notes: readonly string[];
  localized: Readonly<Record<"fr" | "en", { title: string; conditions: readonly string[]; steps: readonly string[]; notes: readonly string[] }>>;
};

const ACTORS: readonly ContributionActor[] = ["individual", "company", "association", "school"];
const NA = (indicator: ContributionIndicator, scope: string, sourceId: string, sourceUrl: string, evidence: ContributionEvidence = "QUALITATIVE"): QualifiedQuantity => ({
  value: null, unit: indicator === "energy" ? "kWh" : indicator.includes("carbon") ? "kgCO2e" : indicator === "water" ? "L" : indicator === "waste" ? "kg" : "qualitative",
  scope, sourceId, sourceUrl, reviewedOn: ENVIRONMENTAL_CONTRIBUTION_CATALOG_REVIEWED_ON,
  evidence, referenceScenario: "Comparaison à établir pour chaque action; aucun bénéfice individuel universel documenté.", status: "NA",
});
const UNKNOWN_EFFORT = (unit: ContributionEffort["unit"]): ContributionEffort => ({ amount: null, unit, basis: "FIXED", recurrence: "AS_NEEDED", limit: null, scope: "Effort par action; aucun montant ou délai individualisé établi.", sourceId: "ademe-dacc", sourceUrl: "https://accompagner-changements-comportements.ademe.fr/catalogue-des-actions", reviewedOn: ENVIRONMENTAL_CONTRIBUTION_CATALOG_REVIEWED_ON, evidence: "OFFICIAL_GUIDANCE", referenceScenario: "Aucune quantité universelle documentée pour une action générique; devis, accès, site et organisation à confirmer localement." });
const ADEME_DACC = "https://accompagner-changements-comportements.ademe.fr/catalogue-des-actions";
const ADEME_TRANSITION = "https://agirpourlatransition.ademe.fr/";
const IMPACT_CO2 = "https://impactco2.fr/";
const LBC = "https://label-bas-carbone.ecologie.gouv.fr/financer-un-projet";
const SERVICE_ASSOCIATION = "https://www.service-public.gouv.fr/particuliers/vosdroits/F31613";

const ENGLISH_ACTIONS: Readonly<Record<string, EnvironmentalContribution["localized"]["en"]>> = {
  "administration.environmental-procedure": { title: "Complete an environmental procedure", conditions: ["Identify the competent authority."],
    steps: ["Complete the procedure.", "Record the milestone and date."], notes: ["A procedure alone establishes no physical benefit."] },
  "ai.reduce-unnecessary-inference": { title: "Reduce unnecessary AI inference", conditions: ["Identify a use that is unnecessary or replaceable without loss of function."], steps: ["Remove redundant calls.", "Reduce the context sent.", "Use more resource-intensive models only when justified by the task."], notes: ["Professional profile personalizes advice only; it does not change physical factors.", "Do not claim savings without measuring the use removed."] },
  "digital.reduce-device-renewal": { title: "Extend digital device use", conditions: ["The device works and can be kept for the intended use."], steps: ["Review actual use.", "Avoid premature replacement.", "Reduce unused storage, transfers and equipment."], notes: ["Do not convert device lifetime into CO2e without a reference scenario and life-cycle data."] },
  "waste.prevent-single-use": { title: "Prevent single-use waste", conditions: ["A suitable, washable reusable option is available and will actually be reused."], steps: ["Review disposable material flows.", "Set up a reusable option and washing arrangements.", "Track purchases and returns."], notes: ["Reuse benefits depend on the number of uses and suitable end-of-life treatment."] },
  "repair.extend-product-life": { title: "Repair and reuse products", conditions: ["The product is repairable or reusable and a suitable service is accessible."], steps: ["Assess its condition.", "Find a repair café, reuse service or repair professional.", "Record the repair and additional service life."], notes: ["Repair is a substitution only when it avoids a new purchase."] },
  "mobility.shift-lower-carbon": { title: "Choose lower-carbon travel", conditions: ["Route, accessibility, safety and schedule are compatible."], steps: ["List the journeys.", "Consider walking, cycling, public transport, car-pooling or remote participation.", "Compare with the reference journey."], notes: ["ImpactCO2 comparison depends on the route and selected reference scenario."] },
  "energy.reduce-building-demand": { title: "Reduce building energy demand", conditions: ["You are authorized to act on the building and installation safety is ensured."], steps: ["Review available consumption data.", "Apply suitable advice or contact a professional.", "Compare periods with similar weather."], notes: ["Do not quantify savings without measurement or a suitable method."] },
  "climate.finance-labelled-project": { title: "Fund a labelled climate project", conditions: ["Review the methodology, scope, registry, unit status and permanence risks."], steps: ["Choose a labelled project.", "Check its units, documentation and schedule.", "Keep purchase evidence and delivery or retirement status."], notes: ["Funding supports a project; it does not by itself establish a verified reduction attributable to the funder.", "Prices, timelines and volumes vary by project; there is no universal carbon price."] },
  "ecology.restore-habitat": { title: "Restore habitats and protect biodiversity", conditions: ["The land manager or owner supervises the project; native species, season, permits and safety are checked."], steps: ["Contact a nature-conservation organization.", "Choose an appropriate supervised activity.", "Monitor ecological condition and maintenance."], notes: ["Biodiversity protection has no automatic carbon equivalence.", "Any sequestration is distinct, slow and reversible depending on the project."] },
  "collective.run-awareness-workshop": { title: "Run an awareness workshop", conditions: ["Learning goal, audience, accessibility and practical follow-up are defined."], steps: ["Choose a format from the ADEME catalogue.", "Arrange a facilitator and participants.", "Review participation and follow-up without converting it into avoided tonnes."], notes: ["Awareness does not automatically produce a quantified physical benefit."] },
};
const FRENCH_TITLES: Readonly<Record<string, string>> = {
  "administration.environmental-procedure": "Effectuer une démarche administrative environnementale",
  "ai.reduce-unnecessary-inference": "Réduire les inférences IA superflues",
  "digital.reduce-device-renewal": "Prolonger l'usage des équipements numériques",
  "waste.prevent-single-use": "Prévenir les déchets à usage unique",
  "repair.extend-product-life": "Réparer et réemployer les produits",
  "mobility.shift-lower-carbon": "Choisir des déplacements moins carbonés",
  "energy.reduce-building-demand": "Réduire les besoins énergétiques des bâtiments",
  "climate.finance-labelled-project": "Financer un projet climatique labellisé",
  "ecology.restore-habitat": "Restaurer les habitats et protéger la biodiversité",
  "collective.run-awareness-workshop": "Organiser un atelier de sensibilisation",
};

function action(input: Omit<EnvironmentalContribution, "version" | "localized"> & { localized?: EnvironmentalContribution["localized"] }): EnvironmentalContribution {
  const english = ENGLISH_ACTIONS[input.id];
  const localized = input.localized ?? {
    fr: { title: FRENCH_TITLES[input.id] ?? input.id, conditions: input.applicationConditions, steps: input.steps, notes: input.notes },
    en: english ?? { title: input.id, conditions: input.applicationConditions, steps: input.steps, notes: input.notes },
  };
  return { ...input, localized, version: ENVIRONMENTAL_CONTRIBUTION_CATALOG_VERSION };
}

export const ENVIRONMENTAL_CONTRIBUTIONS: readonly EnvironmentalContribution[] = [
  action({ id: "ai.reduce-unnecessary-inference", category: "ai-reduction", actors: ACTORS, applicationConditions: ["Identifier un usage non nécessaire ou substituable sans perte fonctionnelle."], steps: ["Supprimer les appels redondants.", "Réduire le contexte transmis.", "Réserver les modèles plus coûteux aux tâches qui le justifient."], cost: UNKNOWN_EFFORT("EUR"), duration: UNKNOWN_EFFORT("person-hour"), humanResources: UNKNOWN_EFFORT("person-hour"), impactClass: "SOURCE_REDUCTION", reversibility: "NOT_APPLICABLE", benefits: { energy: NA("energy", "Énergie d'inférence évitée; dépend du service et des requêtes réellement supprimées.", "ai-personal-estimator", ADEME_TRANSITION), "operational-carbon": NA("operational-carbon", "Émissions opérationnelles futures; facteur dépend du service et de la région.", "ai-personal-estimator", ADEME_TRANSITION) }, sourceIds: ["ai-personal-estimator", "ademe-transition"], notes: ["Profil professionnel : conseil seulement; aucune modification de facteur physique.", "Pas d'équivalence de gain sans mesure de l'usage supprimé."] }),
  action({ id: "digital.reduce-device-renewal", category: "digital-sobriety", actors: ACTORS, applicationConditions: ["Appareil fonctionnel et usage compatible avec sa conservation."], steps: ["Évaluer l'usage réel.", "Éviter le renouvellement anticipé.", "Réduire stockage, transferts et équipements inutilisés."], cost: UNKNOWN_EFFORT("EUR"), duration: UNKNOWN_EFFORT("person-hour"), humanResources: UNKNOWN_EFFORT("person-hour"), impactClass: "SOURCE_REDUCTION", reversibility: "NOT_APPLICABLE", benefits: { "avoided-carbon": NA("avoided-carbon", "Fabrication et usage évités par rapport à un renouvellement défini.", "ademe-dacc", ADEME_DACC), waste: NA("waste", "Équipements électroniques non remplacés; masse et durée de référence non établies.", "ademe-dacc", ADEME_DACC) }, sourceIds: ["ademe-dacc", "ademe-transition"], notes: ["Ne pas convertir une durée conservée en CO2e sans scénario de référence et données de cycle de vie."] }),
  action({ id: "waste.prevent-single-use", category: "waste-prevention", actors: ACTORS, applicationConditions: ["Alternative réutilisable adaptée, lavable et effectivement réutilisée."], steps: ["Évaluer les flux jetables.", "Mettre en place une alternative et une organisation de lavage.", "Suivre achats et retours."], cost: UNKNOWN_EFFORT("EUR"), duration: UNKNOWN_EFFORT("person-hour"), humanResources: UNKNOWN_EFFORT("person-hour"), impactClass: "SOURCE_REDUCTION", reversibility: "NOT_APPLICABLE", benefits: { waste: NA("waste", "Masse d'emballages évitée, à mesurer par flux et période.", "ademe-dacc", ADEME_DACC), water: NA("water", "Eau de lavage et cycle de vie comparatifs non documentés.", "ademe-dacc", ADEME_DACC) }, sourceIds: ["ademe-dacc", "ademe-transition"], notes: ["Le réemploi n'est bénéfique qu'avec un nombre d'usages et une fin de vie appropriés."] }),
  action({ id: "repair.extend-product-life", category: "repair-reuse", actors: ACTORS, applicationConditions: ["Produit réparable ou réemployable et filière accessible."], steps: ["Diagnostiquer l'état.", "Consulter Repair Café, réemploi ou réparateur.", "Documenter réparation et durée d'usage supplémentaire."], cost: UNKNOWN_EFFORT("EUR"), duration: UNKNOWN_EFFORT("person-hour"), humanResources: UNKNOWN_EFFORT("person-hour"), impactClass: "POTENTIAL_SUBSTITUTION", reversibility: "NOT_APPLICABLE", benefits: { "avoided-carbon": NA("avoided-carbon", "Fabrication d'un achat substitué; produit et scénario de remplacement à établir.", "ademe-dacc", ADEME_DACC), waste: NA("waste", "Masse détournée d'une filière de déchet; à mesurer.", "ademe-dacc", ADEME_DACC) }, sourceIds: ["ademe-dacc", "ademe-transition"], notes: ["La réparation ne vaut substitution que si elle évite un achat."] }),
  action({ id: "mobility.shift-lower-carbon", category: "mobility", actors: ACTORS, applicationConditions: ["Trajet, accessibilité, sécurité et horaires compatibles."], steps: ["Recenser les trajets.", "Étudier marche, vélo, transport collectif, covoiturage ou téléconférence.", "Comparer avec le trajet de référence."], cost: UNKNOWN_EFFORT("EUR"), duration: UNKNOWN_EFFORT("person-hour"), humanResources: UNKNOWN_EFFORT("participant"), impactClass: "POTENTIAL_SUBSTITUTION", reversibility: "NOT_APPLICABLE", benefits: { "avoided-carbon": NA("avoided-carbon", "Trajet substitué; distance, mode et taux d'occupation requis.", "impactco2", IMPACT_CO2), energy: NA("energy", "Énergie par trajet; mode, distance et occupation requis.", "impactco2", IMPACT_CO2), "local-pollution": NA("local-pollution", "Émissions locales; trajet et motorisation requis.", "impactco2", IMPACT_CO2) }, sourceIds: ["impactco2", "ademe-dacc"], notes: ["ImpactCO2 fournit des outils de comparaison; les résultats dépendent du trajet et du scénario choisi."] }),
  action({ id: "energy.reduce-building-demand", category: "energy", actors: ACTORS, applicationConditions: ["Droit d'intervenir sur le bâtiment et sécurité des installations."], steps: ["Lire les consommations disponibles.", "Appliquer les conseils adaptés ou solliciter un professionnel.", "Comparer à une période météorologiquement comparable."], cost: UNKNOWN_EFFORT("EUR"), duration: UNKNOWN_EFFORT("person-hour"), humanResources: UNKNOWN_EFFORT("person-hour"), impactClass: "SOURCE_REDUCTION", reversibility: "NOT_APPLICABLE", benefits: { energy: NA("energy", "kWh économisés; mesure avant/après nécessaire.", "ademe-transition", ADEME_TRANSITION), "operational-carbon": NA("operational-carbon", "Émissions selon énergie et facteur du site; non assimilables à l'électricité d'inférence.", "ademe-transition", ADEME_TRANSITION) }, sourceIds: ["ademe-transition"], notes: ["Aucune économie chiffrée sans mesure ou méthode adaptée."] }),
  action({ id: "climate.finance-labelled-project", category: "climate-finance", actors: ACTORS, applicationConditions: ["Examiner méthodologie, périmètre, registre, statut des crédits et risque de non-permanence."], steps: ["Choisir un projet labellisé.", "Vérifier ses unités, documents et calendrier.", "Conserver preuve d'achat et statut de livraison/retrait."], cost: UNKNOWN_EFFORT("EUR"), duration: UNKNOWN_EFFORT("calendar-day"), humanResources: UNKNOWN_EFFORT("person-hour"), impactClass: "PROJECT_FINANCE", reversibility: "PROJECT_DEPENDENT", benefits: { "operational-carbon": NA("operational-carbon", "Financement de projet; non attribuable automatiquement au financeur.", "label-bas-carbone", LBC) }, sourceIds: ["label-bas-carbone"], notes: ["Le financement soutient un projet; il ne constitue pas à lui seul une réduction vérifiée et attribuable au financeur.", "Prix, délais et volumes varient par projet; aucun prix universel du carbone."] }),
  action({ id: "ecology.restore-habitat", category: "ecological-restoration", actors: ACTORS, applicationConditions: ["Projet encadré par le gestionnaire/propriétaire; espèces locales, saison, autorisations et sécurité validées."], steps: ["Contacter une structure de protection de la nature.", "Choisir une mission adaptée et encadrée.", "Suivre état écologique et entretien."], cost: UNKNOWN_EFFORT("EUR"), duration: UNKNOWN_EFFORT("calendar-day"), humanResources: UNKNOWN_EFFORT("person-hour"), impactClass: "ECOLOGICAL_NON_CARBON", reversibility: "LONG_TERM_RISK", benefits: { biodiversity: NA("biodiversity", "Bénéfice local dépendant de l'habitat, du protocole et du suivi.", "lpo-actions", "https://www.lpo.fr/s-engager-a-nos-cotes/devenir-benevole/missions-de-benevolat"), water: NA("water", "Effet hydrologique dépendant du site; non quantifié.", "ademe-dacc", ADEME_DACC) }, sourceIds: ["lpo-actions", "ademe-dacc"], notes: ["Aucune équivalence carbone avec la protection/restauration de biodiversité.", "La séquestration éventuelle est distincte, lente et réversible selon projet."] }),
  action({ id: "collective.run-awareness-workshop", category: "awareness", actors: ACTORS, applicationConditions: ["Objectif pédagogique, public, accessibilité et suite concrète définis."], steps: ["Choisir un format adapté dans le catalogue ADEME.", "Mobiliser un animateur et les participants.", "Évaluer participation et suites, sans convertir en tonnes évitées."], cost: UNKNOWN_EFFORT("EUR"), duration: UNKNOWN_EFFORT("calendar-day"), humanResources: UNKNOWN_EFFORT("person-hour"), impactClass: "AWARENESS", reversibility: "NOT_APPLICABLE", benefits: { biodiversity: NA("biodiversity", "Sensibilisation et mobilisation; résultat écologique non quantifié.", "ademe-dacc", ADEME_DACC), "avoided-carbon": NA("avoided-carbon", "Changement futur non établi sans suivi contrefactuel.", "ademe-dacc", ADEME_DACC) }, sourceIds: ["ademe-dacc", "impactco2"], notes: ["Aucun bénéfice physique automatique n'est attribué à la sensibilisation."] }),
  ...CLIMATE_ACTIONS.map((item, index) => {
    const sourceId = item.name === "Repair Café Paris" ? "repair-cafe-paris" : item.name === "Vite Plus d'Arbres" ? "vite-plus-d-arbres" : "lpo-actions";
    return action({ id: `climate.existing-action-${index + 1}`, category: item.name === "Repair Café Paris" ? "repair-reuse" : "ecological-restoration", actors: ACTORS, applicationConditions: ["Consulter l'organisateur pour les conditions, dates, places et encadrement."], steps: [item.fr], cost: UNKNOWN_EFFORT("EUR"), duration: UNKNOWN_EFFORT("calendar-day"), humanResources: UNKNOWN_EFFORT("person-hour"), impactClass: "ECOLOGICAL_NON_CARBON", reversibility: "PROJECT_DEPENDENT", benefits: { biodiversity: NA("biodiversity", "Bénéfice local non quantifié.", sourceId, item.url) }, sourceIds: [sourceId], notes: [item.fr], localized: { fr: { title: item.name, conditions: ["Consulter l'organisateur pour les conditions, dates, places et encadrement."], steps: [item.fr], notes: [item.fr] }, en: { title: item.name, conditions: ["Check the organizer for eligibility, dates, places and supervision."], steps: [item.en], notes: [item.en] } } });
  }),
  action({ id: "administration.environmental-procedure", category: "administrative", actors: ACTORS,
    applicationConditions: ["Identifier la démarche et l’autorité compétente."],
    steps: ["Effectuer la démarche.", "Consigner le jalon et sa date."],
    cost: UNKNOWN_EFFORT("EUR"), duration: UNKNOWN_EFFORT("calendar-day"), humanResources: UNKNOWN_EFFORT("person-hour"),
    impactClass: "AWARENESS", reversibility: "NOT_APPLICABLE",
    benefits: { "avoided-carbon": NA("avoided-carbon", "Aucun bénéfice physique déduit d’une démarche.", "ademe-dacc", ADEME_DACC) },
    sourceIds: ["ademe-dacc"], notes: ["Le jalon décrit la réalisation de la démarche."] }),
  ...CLIMATE_CONTRIBUTION_OFFERS.map((offer) => action({ id: `climate.offer-${offer.id}`, category: "climate-finance", actors: ACTORS, applicationConditions: ["Vérifier livraison, méthodologie, statut du crédit et conditions commerciales à la date d'achat."], steps: [offer.note.fr, "Comparer le projet et les preuves avant tout achat."], cost: { amount: offer.perTonne, unit: offer.currency === "EUR" ? "EUR/tonne" : "USD/tonne", basis: "PER_UNIT", recurrence: "ONCE", limit: null, scope: "Prix affiché par tonne par l'offre, taxes et conditions selon la source; ne constitue pas un bénéfice carbone.", sourceId: "ai-climate-contributions", sourceUrl: offer.source, reviewedOn: CONTRIBUTION_REVIEWED_ON, evidence: "QUALITATIVE", referenceScenario: "Tarif affiché dans le registre commercial à la date de revue; disponibilité, livraison et retrait à revalider auprès du fournisseur." }, duration: UNKNOWN_EFFORT("calendar-day"), humanResources: UNKNOWN_EFFORT("person-hour"), impactClass: offer.kind === "REMOVAL" ? "SEQUESTRATION" : "PROJECT_FINANCE", reversibility: offer.kind === "REMOVAL" ? "LONG_TERM_RISK" : "PROJECT_DEPENDENT", benefits: { "operational-carbon": NA("operational-carbon", "Prix catalogue daté dans ai-climate-contributions; projet, livraison et attribution financeur non établis ici.", "ai-climate-contributions", offer.source, "QUALITATIVE") }, sourceIds: ["ai-climate-contributions"], notes: [offer.note.fr, `Prix affiché ${offer.perTonne ?? "NA"} ${offer.currency}/t dans la référence ${CONTRIBUTION_REFERENCE_VERSION}, revue ${CONTRIBUTION_REVIEWED_ON}; prix variable, pas un prix universel du carbone.`], localized: { fr: { title: offer.name, conditions: ["Vérifier livraison, méthodologie, statut du crédit et conditions commerciales à la date d'achat."], steps: [offer.note.fr, "Comparer le projet et les preuves avant tout achat."], notes: [offer.note.fr] }, en: { title: offer.name, conditions: ["Verify delivery, methodology, credit status and commercial terms at purchase."], steps: [offer.note.en, "Compare the project and evidence before purchase."], notes: [offer.note.en] } } })),
];

export const ENVIRONMENTAL_CONTRIBUTION_SOURCES = {
  "ademe-dacc": { url: ADEME_DACC, reviewedOn: ENVIRONMENTAL_CONTRIBUTION_CATALOG_REVIEWED_ON },
  "ademe-transition": { url: ADEME_TRANSITION, reviewedOn: ENVIRONMENTAL_CONTRIBUTION_CATALOG_REVIEWED_ON },
  impactco2: { url: IMPACT_CO2, reviewedOn: ENVIRONMENTAL_CONTRIBUTION_CATALOG_REVIEWED_ON },
  "label-bas-carbone": { url: LBC, reviewedOn: ENVIRONMENTAL_CONTRIBUTION_CATALOG_REVIEWED_ON },
  "service-public-association": { url: SERVICE_ASSOCIATION, reviewedOn: ENVIRONMENTAL_CONTRIBUTION_CATALOG_REVIEWED_ON },
  "ai-personal-estimator": { url: "https://agirpourlatransition.ademe.fr/particuliers/maison/numerique/sobriete-numerique", reviewedOn: ENVIRONMENTAL_CONTRIBUTION_CATALOG_REVIEWED_ON },
  "ai-climate-contributions": { url: "./ai-climate-contributions", reviewedOn: CONTRIBUTION_REVIEWED_ON },
  "lpo-actions": { url: "https://www.lpo.fr/s-engager-a-nos-cotes/devenir-benevole/missions-de-benevolat", reviewedOn: ENVIRONMENTAL_CONTRIBUTION_CATALOG_REVIEWED_ON },
  "repair-cafe-paris": { url: "https://www.academie.repaircafeparis.fr/index.php/calendar/", reviewedOn: ENVIRONMENTAL_CONTRIBUTION_CATALOG_REVIEWED_ON },
  "vite-plus-d-arbres": { url: "https://viteplusdarbres.fr/regions/ile-de-france/", reviewedOn: ENVIRONMENTAL_CONTRIBUTION_CATALOG_REVIEWED_ON },
} as const;

export function validateEnvironmentalContributionCatalog(catalog: readonly EnvironmentalContribution[] = ENVIRONMENTAL_CONTRIBUTIONS): string[] {
  const errors: string[] = [];
  const ids = new Set<string>();
  for (const item of catalog) {
    if (!/^[a-z0-9]+(?:[.-][a-z0-9]+)+$/.test(item.id)) errors.push(`${item.id}: invalid stable identifier`);
    if (ids.has(item.id)) errors.push(`${item.id}: duplicate identifier`);
    ids.add(item.id);
    if (!item.version || !item.actors.length || !item.sourceIds.length) errors.push(`${item.id}: missing version, actor, or source`);
    if (!item.localized.fr.title || !item.localized.en.title || !item.localized.fr.steps.length || !item.localized.en.steps.length) errors.push(`${item.id}: missing French or English content`);
    for (const sourceId of item.sourceIds) if (!(sourceId in ENVIRONMENTAL_CONTRIBUTION_SOURCES)) errors.push(`${item.id}: unknown source ${sourceId}`);
    if (item.cost.amount !== null && (!Number.isFinite(item.cost.amount) || item.cost.amount < 0)) errors.push(`${item.id}: invalid cost`);
    if (item.duration.amount !== null && (!Number.isFinite(item.duration.amount) || item.duration.amount < 0)) errors.push(`${item.id}: invalid duration`);
    for (const [kind, effort] of [["cost", item.cost], ["duration", item.duration], ["humanResources", item.humanResources]] as const) {
      if (!effort.unit || !effort.scope || !effort.sourceId || !effort.sourceUrl || !effort.reviewedOn || !effort.evidence || !effort.referenceScenario) errors.push(`${item.id}.${kind}: incomplete quantity provenance`);
      if (!(effort.sourceId in ENVIRONMENTAL_CONTRIBUTION_SOURCES)) errors.push(`${item.id}.${kind}: unknown source ${effort.sourceId}`);
      if (effort.amount === null && effort.referenceScenario.trim().length === 0) errors.push(`${item.id}.${kind}: NA quantity needs a reason`);
    }
    for (const [indicator, benefit] of Object.entries(item.benefits)) {
      if (!benefit || !benefit.unit || !benefit.scope || !benefit.sourceId || !benefit.sourceUrl || !benefit.referenceScenario) errors.push(`${item.id}.${indicator}: incomplete evidence`);
      if (benefit?.status === "NA" && benefit.value !== null) errors.push(`${item.id}.${indicator}: NA benefit must not contain a numeric value`);
      if (benefit?.status === "QUANTIFIED" && (benefit.value === null || !Number.isFinite(benefit.value))) errors.push(`${item.id}.${indicator}: quantified benefit needs a finite value`);
    }
  }
  return errors;
}

export function listEnvironmentalContributionsForActor(actor: ContributionActor): readonly EnvironmentalContribution[] {
  return ENVIRONMENTAL_CONTRIBUTIONS.filter((item) => item.actors.includes(actor));
}

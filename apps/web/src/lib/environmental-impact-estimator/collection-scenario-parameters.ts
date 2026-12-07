/** Versioned assumptions for the V2 collection scenario. */
export const COLLECTION_ASSUMPTIONS_VERSION = 'collection-assumptions-v2.0';
export type ScenarioLevel = 'low' | 'central' | 'high';
export type Assumption = Readonly<{
    id: string;
    version: string;
    unit: string;
    low: number;
    central: number;
    high: number;
    solidity: number;
    provenance: string;
    scope: string;
    sources: readonly string[];
}>;
export const COLLECTION_ASSUMPTIONS_PROVENANCE = 'Hypothèses élaborées par GPT-6.2 Sol en raisonnement élevé | 2026-12-04 | HYPOTHESIS/PROXY | non calibré expérimentalement';
const provenance = COLLECTION_ASSUMPTIONS_PROVENANCE;
const base = { version: COLLECTION_ASSUMPTIONS_VERSION, provenance } as const;
export const COLLECTION_ASSUMPTIONS = {
    wasteRate: { ...base, id: 'waste-rate', unit: 'kg/person-hour', low: 2, central: 5, high: 9.9, solidity: 2, scope: 'Déchets hors mégots, temps effectivement affecté; 9.9 est un proxy historique, pas un maximum.', sources: ['documentation/product/SCIENTIFIC_PROTOCOL.md', 'documentation/specs/empreinte-ia/SPECIFICATIONS_PLAN/19_SCENARIOS_OPENAI_15_MILLIARDS_ET_FIN_DE_VIE.md'] },
    buttRate: { ...base, id: 'butt-rate', unit: 'butts/person-hour', low: 60, central: 180, high: 380, solidity: 2, scope: 'Temps effectivement affecté aux mégots; 380 est un proxy historique non calibré.', sources: ['documentation/product/SCIENTIFIC_PROTOCOL.md', 'documentation/specs/empreinte-ia/SPECIFICATIONS_PLAN/19_SCENARIOS_OPENAI_15_MILLIARDS_ET_FIN_DE_VIE.md'] },
    recyclingFraction: { ...base, id: 'recycling-fraction', unit: 'fraction', low: .3, central: .6, high: .9, solidity: 1, scope: 'Part orientée vers le recyclage si filière sélectionnée, pas taux national.', sources: [] },
    incorporationYield: { ...base, id: 'incorporation-yield', unit: 'fraction', low: .5, central: .75, high: .9, solidity: 1, scope: 'Part incorporée après orientation, pas rendement industriel mesuré.', sources: [] },
    buttTreatmentFraction: { ...base, id: 'butt-treatment-fraction', unit: 'fraction', low: .3, central: .6, high: .9, solidity: 1, scope: 'Part effectivement traitée par filière qualifiée choisie; aucune activation implicite.', sources: [] },
} as const satisfies Record<string, Assumption>;
export function collectionScenario(level: ScenarioLevel) {
    return Object.fromEntries(Object.entries(COLLECTION_ASSUMPTIONS).map(([key, a]) => [key, a[level]])) as Record<keyof typeof COLLECTION_ASSUMPTIONS, number>;
}
/** Alternatives exploratoires de composition (pas des extrema physiques). */
export const COLLECTION_ILLUSTRATIVE_MIX = {
    id: 'illustrative-composition', version: COLLECTION_ASSUMPTIONS_VERSION, solidity: 1,
    provenance, scope: 'Mix fictifs en masse hors mégots, conditionnés à une collecte sûre des matériaux identifiés.',
    plasticHeavy: { PLASTIC: .7, ALUMINIUM: .05, GLASS: .25 },
    central: { PLASTIC: .5, ALUMINIUM: .1, GLASS: .4 },
    metalRich: { PLASTIC: .3, ALUMINIUM: .3, GLASS: .4 },
} as const;

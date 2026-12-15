/** Versioned assumptions for the V2 collection scenario. */
export const COLLECTION_ASSUMPTIONS_VERSION = 'collection-mixed-profiles-v3.0';
export type ScenarioLevel = 'low' | 'central' | 'high';
export type CollectionProfileId = 'butts-dominant' | 'central' | 'waste-dominant';
export const COLLECTION_PROFILES = [
    { id: 'butts-dominant', label: 'Dominante mégots', wasteKgPerPersonHour: 5, buttsPerPersonHour: 300, ratio: 60 },
    { id: 'central', label: 'Central', wasteKgPerPersonHour: 5, buttsPerPersonHour: 200, ratio: 40 },
    { id: 'waste-dominant', label: 'Dominante déchets', wasteKgPerPersonHour: 5, buttsPerPersonHour: 100, ratio: 20 },
] as const;
export const COLLECTION_TIME_BUDGETS = { day: 1, week: 2, month: 4, quarter: 6, halfYear: 8, year: 10 } as const;
export const COLLECTION_DIVERSIFICATION_THRESHOLD_PERSON_HOURS = 10;
export type CollectionTimePeriod = keyof typeof COLLECTION_TIME_BUDGETS;
export type CollectionSchedule = {
    consumptionPeriod: CollectionTimePeriod;
    deliveryHorizon: CollectionTimePeriod;
    individualAvailabilityHours: number;
    cleanwalkDurationHours: number;
    participants: number;
    cleanwalkCount: number;
    cumulativeAvailablePersonHours: number | null;
    preparationHours: number;
};
export function resolveCollectionSchedule(schedule: CollectionSchedule) {
    const values = [schedule.individualAvailabilityHours, schedule.cleanwalkDurationHours, schedule.preparationHours];
    if (values.some((value) => !Number.isFinite(value) || value < 0) || !Number.isSafeInteger(schedule.participants) || schedule.participants < 0 || !Number.isSafeInteger(schedule.cleanwalkCount) || schedule.cleanwalkCount < 1 || (schedule.cumulativeAvailablePersonHours !== null && (!Number.isFinite(schedule.cumulativeAvailablePersonHours) || schedule.cumulativeAvailablePersonHours < 0))) throw new Error('Invalid collection schedule');
    const oneEventPersonHours = schedule.cleanwalkDurationHours * schedule.participants;
    const scheduledPersonHours = oneEventPersonHours * schedule.cleanwalkCount;
    const availabilityProven = schedule.cleanwalkCount === 1 || schedule.cumulativeAvailablePersonHours !== null;
    const cumulative = schedule.cleanwalkCount === 1 ? scheduledPersonHours : schedule.cumulativeAvailablePersonHours;
    const individualBudgetPersonHours = schedule.individualAvailabilityHours * schedule.participants;
    return { oneEventPersonHours, scheduledPersonHours, cumulativePersonHours: cumulative, maxPersonHours: availabilityProven ? Math.min(scheduledPersonHours, cumulative ?? 0, individualBudgetPersonHours) : null, availabilityProven, preparationHoursExcluded: schedule.preparationHours };
}
export function profileQuantities(profileId: CollectionProfileId, personHours: number) {
    if (!Number.isFinite(personHours) || personHours < 0) throw new Error('Invalid person-hours');
    const profile = collectionProfile(profileId);
    const wasteKg = profile.wasteKgPerPersonHour * personHours;
    return { wasteKg, buttsCount: Math.floor(wasteKg * (profile.buttsPerPersonHour / profile.wasteKgPerPersonHour)), ratio: profile.buttsPerPersonHour / profile.wasteKgPerPersonHour };
}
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
export const COLLECTION_ASSUMPTIONS_PROVENANCE = 'Profils hypothétiques élaborés par GPT-6.2 Sol en raisonnement élevé | 2026-12-14 | HYPOTHESIS/PROXY | non calibré expérimentalement';
const provenance = COLLECTION_ASSUMPTIONS_PROVENANCE;
const base = { version: COLLECTION_ASSUMPTIONS_VERSION, provenance } as const;
export const COLLECTION_ASSUMPTIONS = {
    recyclingFraction: { ...base, id: 'recycling-fraction', unit: 'fraction', low: .3, central: .6, high: .9, solidity: 1, scope: 'Part orientée vers le recyclage si filière sélectionnée, pas taux national.', sources: [] },
    incorporationYield: { ...base, id: 'incorporation-yield', unit: 'fraction', low: .5, central: .75, high: .9, solidity: 1, scope: 'Part incorporée après orientation, pas rendement industriel mesuré.', sources: [] },
    buttTreatmentFraction: { ...base, id: 'butt-treatment-fraction', unit: 'fraction', low: .3, central: .6, high: .9, solidity: 1, scope: 'Part effectivement traitée par filière qualifiée choisie; aucune activation implicite.', sources: [] },
} as const satisfies Record<string, Assumption>;
export function collectionScenario(level: ScenarioLevel): Record<keyof typeof COLLECTION_ASSUMPTIONS, number> & { wasteRate: number; buttRate: number } {
    return { ...Object.fromEntries(Object.entries(COLLECTION_ASSUMPTIONS).map(([key, a]) => [key, a[level]])), wasteRate: 5, buttRate: 200 } as Record<keyof typeof COLLECTION_ASSUMPTIONS, number> & { wasteRate: number; buttRate: number };
}
export const collectionProfile = (id: CollectionProfileId) => COLLECTION_PROFILES.find((profile) => profile.id === id)!;
/** Alternatives exploratoires de composition (pas des extrema physiques). */
export const COLLECTION_ILLUSTRATIVE_MIX = {
    id: 'illustrative-composition', version: COLLECTION_ASSUMPTIONS_VERSION, solidity: 1,
    provenance, scope: 'Mix fictifs en masse hors mégots, conditionnés à une collecte sûre des matériaux identifiés.',
    plasticHeavy: { PLASTIC: .7, ALUMINIUM: .05, GLASS: .25 },
    central: { PLASTIC: .5, ALUMINIUM: .1, GLASS: .4 },
    metalRich: { PLASTIC: .3, ALUMINIUM: .3, GLASS: .4 },
} as const;

/** Separate from the historical illustrative mix and productivity versions. */
export const COLLECTION_CLIMATE_REFERENCE = {
    version: 'collection-climate-exploratory-2026.12-v1',
    qualification: 'HYPOTHESIS/PROXY',
    provenance: 'Hypothèses exploratoires du porteur, 15 décembre 2026, non calibrées sur des actions.',
    // Exact fractions avoid rounding 16.67% and 33.33% during mass conservation.
    shares: { PLASTIC: 0.5 * 0.7, ALUMINIUM: 0.5 * 0.2, STEEL: 0.5 * 0.1, GLASS: 1 / 6, MIXED_RESIDUAL: 1 / 3 },
    admission: { low: .30, central: .60, high: .90 },
    incorporation: { low: .50, central: .75, high: .90 },
    glassAdmission: { low: .60, central: .85, high: .95 },
    glassIncorporation: { low: .85, central: .95, high: .98 },
} as const;

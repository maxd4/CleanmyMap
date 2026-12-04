/** CANDIDATE: scenario factory using canonical factors; no assertion of observed collection. */
import type { Factor, Input, Target, MaterialFlow, ButtFlow } from './ai-cleanwalk-goal-solver-v2';
import { COLLECTION_ASSUMPTIONS, COLLECTION_ASSUMPTIONS_VERSION, COLLECTION_ILLUSTRATIVE_MIX, collectionScenario, type ScenarioLevel } from './collection-scenario-parameters';
import type { Variation } from './collection-sensitivity-analysis';
export type IllustrativeOptions = {
    targets: Input['targets'];
    preferredPercent: number;
    maxPersonHours: number | null;
    useRecyclingScenario: boolean;
    useQualifiedButtScenario: boolean;
    /** Explicit scenario only; zero BNR benefit is not zero treatment impact. */
    residualDestination: 'UNKNOWN' | 'NO_RECYCLING_CREDIT' | 'INCINERATION_WITH_RECOVERY' | 'INCINERATION_NO_RECOVERY' | 'LANDFILL';
    unqualifiedButtDestination: 'UNKNOWN' | 'NO_RECYCLING_CREDIT' | 'INCINERATION_WITH_RECOVERY' | 'INCINERATION_NO_RECOVERY' | 'LANDFILL';
    factors: {
        plastic: Factor;
        aluminium: Factor;
        glass: Factor;
        providerButt: Factor | null;
        risk: Factor;
        fossilEnergy?: Partial<Record<'PLASTIC' | 'ALUMINIUM' | 'GLASS', Factor>>;
    };
    mix?: 'plasticHeavy' | 'central' | 'metalRich';
};
export function illustrativeInput(options: IllustrativeOptions, level: ScenarioLevel = 'central', override: Partial<ReturnType<typeof collectionScenario>> = {}): Input {
    const s = { ...collectionScenario(level), ...override };
    const composition = COLLECTION_ILLUSTRATIVE_MIX[options.mix ?? 'central'];
    const mix = [['PLASTIC', composition.PLASTIC, options.factors.plastic], ['ALUMINIUM', composition.ALUMINIUM, options.factors.aluminium], ['GLASS', composition.GLASS, options.factors.glass]] as const;
    const materials: MaterialFlow[] = options.useRecyclingScenario ? mix.flatMap(([material, share, f]) => [
        { id: `${material}-recycling`, material, share: share * s.recyclingFraction, destination: 'RECYCLING', collectionAllowed: true, incorporationYield: s.incorporationYield, carbonPerKgMpr: f, waterPerKgMpr: null, fossilEnergyPerKgMpr: options.factors.fossilEnergy?.[material] ?? null },
        { id: `${material}-residual`, material, share: share * (1 - s.recyclingFraction), destination: options.residualDestination, collectionAllowed: true, incorporationYield: null, carbonPerKgMpr: null, waterPerKgMpr: null },
    ]) : [{ id: 'mixed-residual', material: 'OTHER', share: 1, destination: 'UNKNOWN', collectionAllowed: true, incorporationYield: null, carbonPerKgMpr: null, waterPerKgMpr: null }];
    // An assumed non-recycling residual scenario is a separate explicit choice. Do not silently convert UNKNOWN to zero.
    const buttFlows: ButtFlow[] = options.useQualifiedButtScenario ? [{ id: 'qualified-provider', share: 1, destination: 'SPECIALIZED', treatedFraction: s.buttTreatmentFraction, acceptsComparability: options.factors.providerButt !== null, carbonPerTreatedButt: options.factors.providerButt, waterPerTreatedButt: null }] : [{ id: 'no-qualified-recycling', share: 1, destination: options.unqualifiedButtDestination, treatedFraction: null, acceptsComparability: false, carbonPerTreatedButt: null, waterPerTreatedButt: null }];
    // The residual destinations are explicit scenarios, never an inferred observation.
    return { targets: options.targets, materials, buttFlows, wasteRate: s.wasteRate, buttRate: s.buttRate, rateVersion: COLLECTION_ASSUMPTIONS_VERSION, preferredPercent: options.preferredPercent, maxPersonHours: options.maxPersonHours, riskLitersPerButt: options.factors.risk };
}
export function scenarioVariations(options: IllustrativeOptions): Variation[] {
    const variations: Variation[] = Object.entries(COLLECTION_ASSUMPTIONS).filter(([key]) => options.useRecyclingScenario || !['recyclingFraction', 'incorporationYield'].includes(key)).filter(([key]) => options.useQualifiedButtScenario || key !== 'buttTreatmentFraction').map(([key, a]) => ({ id: a.id, solidity: a.solidity, low: illustrativeInput(options, 'central', { [key]: a.low }), high: illustrativeInput(options, 'central', { [key]: a.high }) }));
    if (options.useRecyclingScenario)
        variations.push({ id: COLLECTION_ILLUSTRATIVE_MIX.id, solidity: COLLECTION_ILLUSTRATIVE_MIX.solidity, low: illustrativeInput({ ...options, mix: 'plasticHeavy' }), high: illustrativeInput({ ...options, mix: 'metalRich' }) });
    return variations;
}
export function targetFromEstimate(value: number | null, enabled: boolean): Target {
    return !enabled ? { mode: 'DISABLED' } : value === null ? { mode: 'UNKNOWN' } : { mode: 'ACTIVE', value };
}

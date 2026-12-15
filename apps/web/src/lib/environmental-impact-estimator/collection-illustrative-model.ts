/** Scenario factory using canonical factors; no assertion of observed collection. */
import type { Factor, Input, MaterialFlow, ButtFlow } from './ai-cleanwalk-goal-solver-v2';
import { COLLECTION_ASSUMPTIONS, COLLECTION_ASSUMPTIONS_VERSION, COLLECTION_CLIMATE_REFERENCE, COLLECTION_ILLUSTRATIVE_MIX, collectionProfile, collectionScenario, type CollectionProfileId, type ScenarioLevel } from './collection-scenario-parameters';
import { resolveCollectionMaterialFactors, type QualifiedMaterial } from './collection-science-adapter';
import type { CollectionClimateScenario } from './collection-treatment-ledger';
import type { Variation } from './collection-sensitivity-analysis';

/** Build a hypothetical mass composition only when no characterized flows were
 * supplied. Existing observed flows retain their own shares and qualifications. */
export function referenceCollectionClimateInput(
    base: Input, level: ScenarioLevel, residualDestination: 'UNKNOWN' | 'NO_RECYCLING_CREDIT' | 'INCINERATION_WITH_RECOVERY' | 'INCINERATION_NO_RECOVERY' | 'LANDFILL',
    climateScenario: CollectionClimateScenario, characterizedMaterials?: readonly MaterialFlow[],
): Input {
    const ref = COLLECTION_CLIMATE_REFERENCE;
    const materials: MaterialFlow[] = characterizedMaterials ? [...characterizedMaterials] : [];
    if (!characterizedMaterials) {
        const categories = { PLASTIC: 'plastic', ALUMINIUM: 'metal', STEEL: 'metal', GLASS: 'glass' } as const;
        for (const material of Object.keys(categories) as (keyof typeof categories)[]) {
            const factors = resolveCollectionMaterialFactors(material as QualifiedMaterial, categories[material], true);
            materials.push({
                id: `${material}-recycling`, material, share: ref.shares[material],
                destination: 'RECYCLING', collectionAllowed: true,
                admissionFraction: material === 'GLASS' ? ref.glassAdmission[level] : ref.admission[level],
                treatedFraction: 1, // Hypothesis of treatment of all admitted material.
                incorporationYield: material === 'GLASS' ? ref.glassIncorporation[level] : ref.incorporation[level],
                carbonPerKgMpr: factors.carbon, waterPerKgMpr: null, fossilEnergyPerKgMpr: factors.fossilEnergy,
            });
        }
        materials.push({
            id: 'mixed-residual-extra', material: 'MIXED_RESIDUAL', share: ref.shares.MIXED_RESIDUAL,
            destination: residualDestination, collectionAllowed: true, treatedFraction: null,
            incorporationYield: null, carbonPerKgMpr: null, waterPerKgMpr: null,
        });
    }
    return { ...base, materials, climateScenario, residualDestination,
        collectionClimateReferenceVersion: characterizedMaterials ? undefined : ref.version,
        scientificContext: characterizedMaterials ? base.scientificContext
            : { scenarioLevel: level, provenance: `${ref.version} · ${ref.provenance}` } };
}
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
    profileId?: CollectionProfileId;
};
export function illustrativeInput(options: IllustrativeOptions, level: ScenarioLevel = 'central', override: Partial<ReturnType<typeof collectionScenario>> = {}): Input {
    const s = { ...collectionScenario(level), ...override };
    const profile = collectionProfile(options.profileId ?? 'central');
    const composition = COLLECTION_ILLUSTRATIVE_MIX[options.mix ?? 'central'];
    const mix = [['PLASTIC', composition.PLASTIC, options.factors.plastic], ['ALUMINIUM', composition.ALUMINIUM, options.factors.aluminium], ['GLASS', composition.GLASS, options.factors.glass]] as const;
    const materials: MaterialFlow[] = options.useRecyclingScenario ? mix.flatMap(([material, share, f]) => [
        { id: `${material}-recycling`, material, share: share * s.recyclingFraction, destination: 'RECYCLING', collectionAllowed: true, incorporationYield: s.incorporationYield, carbonPerKgMpr: f, waterPerKgMpr: null, fossilEnergyPerKgMpr: options.factors.fossilEnergy?.[material] ?? null },
        { id: `${material}-residual`, material, share: share * (1 - s.recyclingFraction), destination: options.residualDestination, collectionAllowed: true, incorporationYield: null, carbonPerKgMpr: null, waterPerKgMpr: null },
    ]) : [{ id: 'mixed-residual', material: 'OTHER', share: 1, destination: 'UNKNOWN', collectionAllowed: true, incorporationYield: null, carbonPerKgMpr: null, waterPerKgMpr: null }];
    // An assumed non-recycling residual scenario is a separate explicit choice. Do not silently convert UNKNOWN to zero.
    const buttFlows: ButtFlow[] = options.useQualifiedButtScenario ? [{ id: 'qualified-provider', share: 1, destination: 'SPECIALIZED', treatedFraction: s.buttTreatmentFraction, acceptsComparability: options.factors.providerButt !== null, carbonPerTreatedButt: options.factors.providerButt, waterPerTreatedButt: null }] : [{ id: 'no-qualified-recycling', share: 1, destination: options.unqualifiedButtDestination, treatedFraction: null, acceptsComparability: false, carbonPerTreatedButt: null, waterPerTreatedButt: null }];
    // The residual destinations are explicit scenarios, never an inferred observation.
    return { targets: options.targets, materials, buttFlows, wasteRate: profile.wasteKgPerPersonHour, buttRate: profile.buttsPerPersonHour, collectionProfileId: profile.id, rateVersion: COLLECTION_ASSUMPTIONS_VERSION, preferredPercent: profile.ratio, maxPersonHours: options.maxPersonHours, riskLitersPerButt: options.factors.risk, residualDestination: options.residualDestination };
}
export function scenarioVariations(options: IllustrativeOptions): Variation[] {
    const variations: Variation[] = Object.entries(COLLECTION_ASSUMPTIONS).filter(([key]) => options.useRecyclingScenario || !['recyclingFraction', 'incorporationYield'].includes(key)).filter(([key]) => options.useQualifiedButtScenario || key !== 'buttTreatmentFraction').map(([key, a]) => ({ id: a.id, solidity: a.solidity, low: illustrativeInput(options, 'central', { [key]: a.low }), high: illustrativeInput(options, 'central', { [key]: a.high }) }));
    if (options.useRecyclingScenario)
        variations.push({ id: COLLECTION_ILLUSTRATIVE_MIX.id, solidity: COLLECTION_ILLUSTRATIVE_MIX.solidity, low: illustrativeInput({ ...options, mix: 'plasticHeavy' }), high: illustrativeInput({ ...options, mix: 'metalRich' }) });
    return variations;
}

/**
 * Vary the canonical collection parameters around an already-built simulation
 * input. This preserves its characterized materials, targets, destinations,
 * factors and provenance; the illustrative mix is intentionally not substituted
 * for the user's current composition.
 */
export function scenarioVariationsForInput(input: Input): Variation[] {
    if (input.collectionClimateReferenceVersion === COLLECTION_CLIMATE_REFERENCE.version) {
        const reference = COLLECTION_CLIMATE_REFERENCE;
        const vary = (glass: boolean, key: "admissionFraction" | "incorporationYield", value: number): Input => ({
            ...input,
            materials: input.materials.map(flow => flow.destination === "RECYCLING" && (flow.material === "GLASS") === glass
                ? { ...flow, [key]: value } : flow),
        });
        return [
            { id: "reference-non-glass-admission", solidity: 1, low: vary(false, "admissionFraction", reference.admission.low), high: vary(false, "admissionFraction", reference.admission.high) },
            { id: "reference-non-glass-incorporation", solidity: 1, low: vary(false, "incorporationYield", reference.incorporation.low), high: vary(false, "incorporationYield", reference.incorporation.high) },
            { id: "reference-glass-admission", solidity: 1, low: vary(true, "admissionFraction", reference.glassAdmission.low), high: vary(true, "admissionFraction", reference.glassAdmission.high) },
            { id: "reference-glass-incorporation", solidity: 1, low: vary(true, "incorporationYield", reference.glassIncorporation.low), high: vary(true, "incorporationYield", reference.glassIncorporation.high) },
        ];
    }
    const recyclingUnavailable = input.materials.some((flow) => flow.id.endsWith('-no-credit'))
        || !input.materials.some((flow) => flow.id.endsWith('-recycling'));
    const buttTreatmentUnavailable = !input.buttFlows.some((flow) => flow.destination === 'SPECIALIZED');
    return Object.entries(COLLECTION_ASSUMPTIONS).map(([key, assumption]) => {
        const apply = (value: number): Input => {
            if (key === 'wasteRate') return { ...input, wasteRate: value };
            if (key === 'buttRate') return { ...input, buttRate: value };
            if (key === 'recyclingFraction') {
                if (recyclingUnavailable) return input;
                const byCategory = new Map<string, number>();
                for (const flow of input.materials) {
                    const category = flow.id.replace(/-(?:recycling|residual)$/, '');
                    byCategory.set(category, (byCategory.get(category) ?? 0) + flow.share);
                }
                const materials = input.materials.filter((flow) => !flow.id.endsWith('-recycling') && !flow.id.endsWith('-residual'));
                for (const [category, total] of byCategory) {
                    const recyclingFlow = input.materials.find((flow) => flow.id === `${category}-recycling`);
                    const residualFlow = input.materials.find((flow) => flow.id === `${category}-residual`);
                    if (!recyclingFlow) continue;
                    materials.push({ ...recyclingFlow, share: total * value });
                    materials.push(residualFlow
                        ? { ...residualFlow, share: total * (1 - value) }
                        : { id: `${category}-residual`, material: recyclingFlow.material, share: total * (1 - value), destination: input.residualDestination ?? 'UNKNOWN', collectionAllowed: recyclingFlow.collectionAllowed, treatedFraction: null, incorporationYield: null, carbonPerKgMpr: null, waterPerKgMpr: null, fossilEnergyPerKgMpr: null });
                }
                return { ...input, materials };
            }
            if (key === 'incorporationYield') return recyclingUnavailable ? input : { ...input, materials: input.materials.map((flow) => flow.destination === 'RECYCLING' ? { ...flow, incorporationYield: value } : flow) };
            return { ...input, buttFlows: input.buttFlows.map((flow) => flow.destination === 'SPECIALIZED' ? { ...flow, treatedFraction: value } : flow) };
        };
        const incompatible = ((key === 'recyclingFraction' || key === 'incorporationYield') && recyclingUnavailable)
            || (key === 'buttTreatmentFraction' && buttTreatmentUnavailable);
        return { id: assumption.id, solidity: assumption.solidity, low: apply(assumption.low), high: apply(assumption.high), ...(incompatible ? { compatibilityIssue: 'SCIENTIFIC_BOUNDARY_INCOMPATIBLE' } : {}) };
    });
}
